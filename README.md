# AgenteBot

Framework de agentes de atención (tool-calling, loop tipo ReAct) con **dominios
de negocio plugables**. El core no sabe nada del negocio: cada dominio define su
prompt, sus tools y su schema de base de datos.

Viene con un dominio de ejemplo, **`inventario`**, para kioscos y mostradores:
consulta precios y stock, registra ventas, repone mercadería y responde
preguntas de caja.

```
src/
  core/            -> todo lo reutilizable (nada del negocio)
    types.ts         contratos: Dominio, ToolHandler, Canal, Migracion...
    env.ts           configuracion centralizada por variables de entorno
    logger.ts        logs a consola + archivo con rotacion
    db.ts            Pool de `pg`, query(), withTransaction()
    migrations.ts    migraciones versionadas (tabla `_migraciones`)
    sessions.ts      historial de conversacion persistido por sesion
    client.ts        cliente OpenAI-compatible (OpenCode Zen/Go o el que sea)
    validators.ts    helpers de validacion y formato (fechas, moneda, enteros)
    tools.ts         crearTool(): fabrica de tools con confirmacion y errores
    registry.ts      RegistroDeTools
    agent.ts         Agente: el loop ReAct
    channel.ts       canales (web, salida-url) + verificacion de secreto
    server.ts        servidor Express: /webhook /health /dominio /reset
  domains/
    index.ts         registro de dominios disponibles
    inventario/      el dominio de kiosco
      index.ts         define el Dominio (prompt + tools + migraciones)
      prompt.ts        prompt R.T.C.F.R. del dominio
      tools.ts         las tools del dominio
      migrations.ts    schema (productos, ventas, detalle_venta, movimientos)
      seed.ts          datos de prueba
      types.ts         tipos del dominio
  cli.ts            agente por consola
  server.ts         webhook HTTP (npm run serve)
  simulate.ts       cliente de prueba del canal
  scripts/          createdb / migrate / seed
test/               vitest (base propia agentebot_test, nunca la de dev)
```

## Puesta en marcha

```bash
npm install
docker compose up -d                      # Postgres local
cp .env.example .env                     # completar OPENCODE_API_KEY
npm run db:create                        # crea la base agentebot
npm run db:migrate                       # aplica el schema
npm run seed                             # datos de prueba (BORRA los del dominio)
```

Luego, con el servidor levantado:

```bash
npm run serve                            # webhook en http://localhost:3000
npm run simulate "hola, cuanto sale la cerveza?"
npm run simulate -- --from kiosco-2 --msg "registrame 2 gaseosas y 1 pan"
```

O por consola:

```bash
npm run cli                              # interactivo (Ctrl+C para salir)
npm run cli -- --tools                   # lista las tools del dominio
npm run cli -- --msg "hay stock de arroz?" --session kiosco-3
npm run cli -- --migrar --msg "hola"
```

Tests (usan la base `agentebot_test`, isolated de la de desarrollo):

```bash
npm run db:create -- agentebot_test
npm test
```

## HTTP

| Ruta | Qué hace |
|---|---|
| `POST /webhook` | `{ "from": "<sesion>", "message": "..." }` → `{ ok, respuesta, tools, escalado }` |
| `GET /health` | estado del servicio, dominio, canal, uptime y si la base responde |
| `GET /dominio` | nombre, descripción y lista de tools del dominio |
| `POST /reset` | `{ "from": "<sesion>" }` reinicia el historial |

Si se define `WEBHOOK_SECRET`, el webhook exige el header `X-Webhook-Secret`
(comparación en tiempo constante).

## Agregar un dominio nuevo

1. Crear `src/domains/<nombre>/` con `prompt.ts`, `tools.ts`, `migrations.ts`
   y `index.ts` que exporte un `Dominio`:

```ts
import { Dominio } from "../../core/types";
import { crearTool, crearToolEscalar } from "../../core/tools";
import { ok } from "../../core/validators";

const consultarSaldo = crearTool({
  nombre: "consultar_saldo",
  descripcion: "Devuelve el saldo de una cuenta.",
  propiedades: { cuenta: { type: "string", description: "Numero de cuenta" } },
  requeridos: ["cuenta"],
  ejecutar: async (args) => ok({ cuenta: args.cuenta, saldo: 0 }),
});

export const dominioBanca: Dominio = {
  id: "banca",
  nombre: "Banca",
  descripcion: "Consultas de saldo y transferencias.",
  prompt: () => "...",
  tools: [consultarSaldo, crearToolEscalar()],
  migraciones: [{ nombre: "0001_cuentas", sql: "CREATE TABLE ..." }],
};
```

2. Registrarlo en `src/domains/index.ts`:

```ts
export const DOMINIOS = { inventario: dominioInventario, banca: dominioBanca };
```

Listo: `npm run db:migrate -- --dominio banca`, `npm run serve -- --dominio banca`.
Ningún archivo del core cambia.

## Herramientas del core

**Migraciones versionadas.** Cada migración corre una sola vez dentro de una
transacción junto con su registro en `_migraciones`. Si el SQL falla, no queda
marcada como aplicada. Para cambiar el schema: agregar una migración nueva al
final de la lista, nunca editar una ya aplicada.

**`crearTool()`** arma la definición OpenAI-compatible y envuelve la ejecución
para que **nunca lance**: los errores vuelven al modelo como `{ ok: false, error }`
y el loop puede corregir y reintentar. Dos features resolving lo importante:

- `confirmacion: "..."` agrega el flag `confirmado` obligatorio y bloquea la
  acción hasta que el usuario confirmó explícitamente (protección contra
  acciones irreversibles; el prompt solo sugiere, esto obliga).
- `validar: (args) => void` para chequeos previos, con helpers de
  `core/validators` (fechas, horas, enteros, centavos, listas, objetos).

**`withTransaction()`** para todo lo que toca varias filas. En el dominio
inventario es lo que garantiza que una venta con varios items sea todo o nada y
que el stock nunca quede negativo:

```sql
UPDATE productos SET stock = stock - $2 WHERE id = $1 AND stock >= $2 RETURNING stock
```

**Canales.** `core/channel.ts` traduce el payload crudo de una plataforma al
mensaje normalizado y entrega la respuesta de vuelta. Hoy hay `web` (respuesta
en el body) y `salida-url` (POST a `respuesta_url` del payload). Conectar
WhatsApp, Twilio o Telegram es escribir un `Canal` más y registrar el dominio con
`--canal`.

**Sesiones.** El historial vive en la tabla `sesiones`, con clave
`(dominio, session_id)`, así varios dominios comparten base sin pisarse y el
historial sobrevive reinicios del proceso. El `sessionId` lo define el canal
(teléfono en WhatsApp, terminal en un kiosco) y llega por `ctx`, nunca lo escribe
el modelo.

**Dinero en centavos.** Precios y totales son enteros, nunca floats. El total de
una venta lo calcula la base, no el modelo.

## Herramientas del dominio inventario

| Tool | Qué hace |
|---|---|
| `consultar_info_kiosco` | Datos del negocio (nombre, ubicación, horario, moneda) |
| `consultar_catalogo` | Cantidad de productos, stock bajo y valor del stock |
| `buscar_productos` | Búsqueda por nombre, sku o categoría |
| `consultar_stock` | Stock y precio de un producto; dice si alcanza una cantidad |
| `registrar_venta` | Registra la venta y descuenta stock (transaccional) |
| `reponer_stock` | Suma unidades (llegada de mercadería) y registra el movimiento |
| `listar_stock_bajo` | Productos en o por debajo del mínimo |
| `consultar_ventas` | Resumen del día: total, unidades, top productos |
| `consultar_movimientos` | Historial de movimientos de un producto |
| `escalar_a_humano` | Deriva a una persona (viene del core) |

`registrar_venta` y `reponer_stock` exigen `confirmado=true`.

## Variables de entorno

| Variable | Default | Para qué |
|---|---|---|
| `DOMINIO` | `inventario` | Dominio que levanta el CLI y el servidor |
| `OPENCODE_BASE_URL` | `https://opencode.ai/zen/v1` | Endpoint OpenAI-compatible |
| `OPENCODE_API_KEY` | — | Key del modelo (obligatoria) |
| `MODEL_ID` | `opencode/minimax-m3` | Modelo a usar |
| `TEMPERATURA` | `0.2` | Temperatura del modelo |
| `MAX_ITERACIONES` | `8` | Corte de seguridad del loop |
| `AGENTEBOT_DATABASE_URL` | Postgres de docker-compose | Conexión |
| `PORT` | `3000` | Puerto del webhook |
| `WEBHOOK_SECRET` | — | Si se define, el webhook pide `X-Webhook-Secret` |
| `LOG_NIVEL` / `LOG_ARCHIVO` / `LOG_MAX_BYTES` | `info` / `agentebot.log` / 5MB | Logs |
| `INVENTARIO_*` | ver `.env.example` | Config del kiosco inyectada en el prompt |
| `TEST_DATABASE_URL` | `agentebot_test` | Base usada por los tests |

## Estado y pendientes

Listo: core reutilizable, dominios plugables, migraciones versionadas, sesiones
persistidas, confirmación obligatoria en acciones irreversibles, validación de
inputs, logs con rotación, tests (base aislada) y CI con Postgres.

Antes de atender clientes reales:

- **Canal real**: hoy el webhook responde en el body. Falta un `Canal` para
  WhatsApp Business (Meta) o Twilio, y servirlo con HTTPS.
- **Auth y multi-tenant**: `WEBHOOK_SECRET` es un único secreto compartido. Con
  varios negocios hace falta auth por cliente y `negocio_id` en las tablas.
- **Auditoría**: `movimientos_stock` cubre el inventario. Para el resto de
  dominios, una tabla de auditoría de llamadas a tools (quién pidió qué).
- **Precios y stock**: hoy el precio sale de la tabla `productos`; falta lista de
  precios por fecha/cliente y control de merma.
