import { obtenerCanal } from "./core/channel";
import { env } from "./core/env";
import { crearServidor } from "./core/server";
import { aplicarMigraciones } from "./core/migrations";
import { cerrarPool } from "./core/db";
import { obtenerDominio } from "./domains";
import { logError, logInfo } from "./core/logger";

// Levanta el webhook HTTP del dominio elegido:
//   npm run serve
//   npm run serve -- --dominio inventario --canal salida-url --migrar
function arg(nombre: string, porDefecto?: string): string | undefined {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  return porDefecto;
}

export async function mainServe(): Promise<void> {
  const dominio = obtenerDominio(arg("dominio"));
  const canal = obtenerCanal(arg("canal", "web")!);

  if (process.argv.includes("--migrar")) {
    const nuevas = await aplicarMigraciones(dominio.id, dominio.migraciones);
    logInfo("MIGRACIONES", { aplicadas: nuevas });
  }

  const app = crearServidor({ dominio, canal });
  app.listen(env.puerto, () => {
    console.log(`\n  agentebot — dominio "${dominio.id}" (${dominio.nombre})`);
    console.log(`  canal: ${canal.nombre}   escuchando en http://localhost:${env.puerto}`);
    console.log(`  POST /webhook  -> { "from": "<sesion>", "message": "..." }`);
    console.log(`  GET  /health   -> estado del servicio`);
    console.log(`  GET  /dominio  -> tools disponibles`);
    console.log(`  POST /reset    -> { "from": "<sesion>" }\n`);
  });
}

if (require.main === module) {
  mainServe()
    .then(() => {
      const cerrar = async () => {
        await cerrarPool();
        process.exit(0);
      };
      process.on("SIGINT", cerrar);
      process.on("SIGTERM", cerrar);
    })
    .catch((err) => {
      logError("ARRANQUE_FALLIDO", String(err));
      console.error(
        "\nNo pude arrancar. Revisa la conexion a Postgres (docker compose up -d, npm run db:create)."
      );
      process.exit(1);
    });
}
