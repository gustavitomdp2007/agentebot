import { obtenerPool, withTransaction } from "../../core/db";
import { crearTool, crearToolEscalar } from "../../core/tools";
import {
  centavos,
  fechaISO,
  formatearMoneda,
  hoyISO,
  noVacio,
  objeto,
  ok,
} from "../../core/validators";
import { Producto, ProductoRef } from "./types";

const simbolo = () => (process.env.INVENTARIO_SIMBOLO_MONEDA || "$").trim();

type Ejecutor = { query: (texto: string, params?: any[]) => Promise<{ rows: any[] }> };

const db = (): Ejecutor => obtenerPool();

function precioTexto(valor: number): string {
  return formatearMoneda(valor, simbolo());
}

function limites(valor: unknown, porDefecto: number, max: number): number {
  if (valor === undefined || valor === null || valor === "") return porDefecto;
  const n = typeof valor === "string" ? Number(valor) : valor;
  if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > max) {
    throw new Error(`limite debe ser un entero entre 1 y ${max}.`);
  }
  return n;
}

// Resuelve por SKU o por nombre exacto. Si no encuentra, el error trae los
// productos parecidos: el modelo puede reintentar solo sin molestar al cliente.
async function resolverProducto(exec: Ejecutor, ref: string): Promise<Producto> {
  const exacto = await exec.query(
    `SELECT * FROM productos
     WHERE activo = TRUE AND (lower(sku) = lower($1) OR lower(nombre) = lower($1))
     LIMIT 1`,
    [ref]
  );
  if (exacto.rows[0]) return exacto.rows[0] as Producto;

  const parecidos = await exec.query(
    `SELECT sku, nombre, stock FROM productos
     WHERE activo = TRUE AND (nombre ILIKE '%' || $1 || '%' OR sku ILIKE '%' || $1 || '%')
     ORDER BY nombre LIMIT 5`,
    [ref]
  );
  const sugerencia = parecidos.rows.length
    ? ` Productos parecidos: ${parecidos.rows
        .map((p: any) => `${p.nombre} (${p.sku}, stock ${p.stock})`)
        .join("; ")}.`
    : "";
  throw new Error(
    `No existe el producto "${ref}".${sugerencia} Consulta el catalogo con buscar_productos.`
  );
}

function normalizarItems(valor: unknown): ProductoRef[] {
  if (!Array.isArray(valor) || valor.length === 0) {
    throw new Error("items debe ser una lista con al menos un producto.");
  }
  return valor.map((crudo, i) => {
    const item = objeto(crudo, `items[${i}]`);
    const producto = noVacio(item.producto, `items[${i}].producto`);
    const cantidad =
      typeof item.cantidad === "number" ? item.cantidad : Number(item.cantidad);
    if (!Number.isInteger(cantidad) || cantidad <= 0) {
      throw new Error(`items[${i}].cantidad debe ser un entero mayor a 0.`);
    }
    return { producto, cantidad };
  });
}

const consultarInfoKiosco = crearTool({
  nombre: "consultar_info_kiosco",
  descripcion:
    "Datos del negocio: nombre, ubicacion, horario de atencion y moneda de los precios. Usar para preguntas generales del negocio, NO para precios o stock de un producto puntual.",
  ejecutar: () =>
    ok({
      nombre: process.env.INVENTARIO_NEGOCIO_NOMBRE || "el kiosco",
      ubicacion: process.env.INVENTARIO_UBICACION || "no configurada",
      horario: process.env.INVENTARIO_HORARIO || "no configurado",
      moneda: process.env.INVENTARIO_MONEDA || "ARS",
    }),
});

const consultarCatalogo = crearTool({
  nombre: "consultar_catalogo",
  descripcion:
    "Resumen rapido del catalogo: cantidad de productos activos, cuantos tienen stock bajo y el valor del stock. Usar cuando el cliente pida como viene el kiosco o quiera un panorama general.",
  ejecutar: async () => {
    const { rows } = await db().query(
      `SELECT COUNT(*)::int AS productos,
              COUNT(*) FILTER (WHERE stock <= stock_minimo)::int AS stock_bajo,
              COALESCE(SUM(stock * precio_centavos), 0)::int AS valor_stock_centavos
       FROM productos WHERE activo = TRUE`
    );
    const r = rows[0];
    return ok({
      productos_activos: r.productos,
      productos_stock_bajo: r.stock_bajo,
      valor_stock: precioTexto(r.valor_stock_centavos),
    });
  },
});

const buscarProductos = crearTool({
  nombre: "buscar_productos",
  descripcion:
    "Busca productos del catalogo por nombre, sku o categoria. Sin termino devuelve el catalogo completo. Usar cuando el cliente pide un producto que todavia no fue identificado con exactitud, o quiere ver que hay disponible.",
  propiedades: {
    termino: {
      type: "string",
      description: "Texto a buscar en nombre, sku o categoria. Opcional.",
    },
    limite: { type: "integer", description: "Cantidad maxima de resultados (1 a 50). Default 10." },
  },
  ejecutar: async (args) => {
    const limite = limites(args.limite, 10, 50);
    const termino = args.termino ? noVacio(args.termino, "termino") : "";

    const { rows } = await db().query(
      `SELECT sku, nombre, categoria, precio_centavos, stock, stock_minimo
       FROM productos
       WHERE activo = TRUE
         AND ($1 = '' OR nombre ILIKE '%' || $1 || '%' OR sku ILIKE '%' || $1 || '%'
              OR COALESCE(categoria, '') ILIKE '%' || $1 || '%')
       ORDER BY nombre LIMIT $2`,
      [termino, limite]
    );

    return ok({
      cantidad: rows.length,
      productos: rows.map((p: any) => ({
        sku: p.sku,
        nombre: p.nombre,
        categoria: p.categoria,
        precio: precioTexto(p.precio_centavos),
        precio_centavos: p.precio_centavos,
        stock: p.stock,
        stock_minimo: p.stock_minimo,
        stock_bajo: p.stock <= p.stock_minimo,
      })),
    });
  },
});

const consultarStock = crearTool({
  nombre: "consultar_stock",
  descripcion:
    "Consulta el stock disponible de UN producto, identificado por SKU o por nombre exacto, y el precio unitario. Opcionalmente indica una cantidad para saber si alcanza. Usar SIEMPRE antes de prometer disponibilidad o de registrar una venta.",
  propiedades: {
    producto: { type: "string", description: "SKU o nombre exacto del producto" },
    cantidad: {
      type: "integer",
      description: "Cantidad que el cliente quiere. Si se omite, se informa el stock total.",
    },
  },
  requeridos: ["producto"],
  validar: (args) => {
    if (args.cantidad !== undefined && args.cantidad !== null) {
      const n = typeof args.cantidad === "string" ? Number(args.cantidad) : args.cantidad;
      if (!Number.isInteger(n) || n <= 0) throw new Error("cantidad debe ser un entero mayor a 0.");
    }
  },
  ejecutar: async (args) => {
    const producto = await resolverProducto(db(), noVacio(args.producto, "producto"));
    const cantidad = args.cantidad ? Number(args.cantidad) : null;
    const total = cantidad ? producto.precio_centavos * cantidad : null;

    return ok({
      producto: {
        sku: producto.sku,
        nombre: producto.nombre,
        categoria: producto.categoria,
        precio: precioTexto(producto.precio_centavos),
        precio_centavos: producto.precio_centavos,
      },
      stock_disponible: producto.stock,
      stock_minimo: producto.stock_minimo,
      stock_bajo: producto.stock <= producto.stock_minimo,
      cantidad_pedida: cantidad,
      alcanza: cantidad ? producto.stock >= cantidad : null,
      total_estimado: total === null ? null : precioTexto(total),
    });
  },
});

const registrarVenta = crearTool({
  nombre: "registrar_venta",
  descripcion:
    "Registra una venta y descuenta el stock. Los precios salen de la base: NO se mandan. IMPORTANTE: solo llamala si el cliente ya confirmo los items y el total, y pasa confirmado=true. Si no alcanza el stock de algun item, la venta NO se registra y la tool devuelve el error: offerle otra cantidad.",
  confirmacion:
    "Falta la confirmacion del cliente. Repetile los items y el total y pedile que confirme antes de registrar la venta.",
  propiedades: {
    items: {
      type: "array",
      description: "Items de la venta",
      items: {
        type: "object",
        properties: {
          producto: { type: "string", description: "SKU o nombre exacto del producto" },
          cantidad: { type: "integer", description: "Unidades (entero mayor a 0)" },
        },
        required: ["producto", "cantidad"],
      },
    },
    canal: {
      type: "string",
      description:
        "Origen de la venta (mostrador, kiosco, whatsapp). Si se omite se usa el canal de la conversacion.",
    },
    nota: { type: "string", description: "Observacion opcional de la venta" },
  },
  requeridos: ["items"],
  ejecutar: async (args, ctx) => {
    const items = normalizarItems(args.items);
    const canal = args.canal ? noVacio(args.canal, "canal") : ctx.canal;
    const nota = args.nota ? noVacio(args.nota, "nota") : null;

    // Todo o nada: si un item no tiene stock, no se descuenta ninguno.
    const resultado = await withTransaction(async (client) => {
      const resueltos: { producto: Producto; cantidad: number }[] = [];
      for (const item of items) {
        resueltos.push({
          producto: await resolverProducto(client, item.producto),
          cantidad: item.cantidad,
        });
      }
      // Orden estable por id: evita deadlocks entre ventas concurrentes.
      resueltos.sort((a, b) => a.producto.id - b.producto.id);

      let totalCentavos = 0;
      for (const { producto, cantidad } of resueltos) {
        const upd = await client.query(
          `UPDATE productos SET stock = stock - $2, actualizado_en = now()
           WHERE id = $1 AND stock >= $2 RETURNING stock`,
          [producto.id, cantidad]
        );
        if (!upd.rows[0]) {
          const actual = await client.query("SELECT stock FROM productos WHERE id = $1", [
            producto.id,
          ]);
          const disponible = actual.rows[0]?.stock ?? producto.stock;
          throw new Error(
            `Stock insuficiente de ${producto.nombre} (${producto.sku}): hay ${disponible} y ` +
              `la venta pide ${cantidad}. La venta NO se registro.`
          );
        }
        totalCentavos += producto.precio_centavos * cantidad;
      }

      const venta = await client.query(
        `INSERT INTO ventas (fecha, canal, session_id, total_centavos)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [hoyISO(), canal, ctx.sessionId, totalCentavos]
      );
      const ventaId = venta.rows[0].id as number;

      for (const { producto, cantidad } of resueltos) {
        await client.query(
          `INSERT INTO detalle_venta (venta_id, producto_id, cantidad, precio_unitario_centavos, subtotal_centavos)
           VALUES ($1, $2, $3, $4, $5)`,
          [
            ventaId,
            producto.id,
            cantidad,
            producto.precio_centavos,
            producto.precio_centavos * cantidad,
          ]
        );
        await client.query(
          `INSERT INTO movimientos_stock (producto_id, tipo, cantidad, referencia)
           VALUES ($1, 'venta', $2, $3)`,
          [producto.id, -cantidad, `venta:${ventaId}`]
        );
      }

      return { ventaId, totalCentavos, resueltos };
    });

    const detalle = resultado.resueltos.map(({ producto, cantidad }) => ({
      producto: producto.nombre,
      sku: producto.sku,
      cantidad,
      precio_unitario: precioTexto(producto.precio_centavos),
      subtotal: precioTexto(producto.precio_centavos * cantidad),
    }));

    return ok({
      venta_id: resultado.ventaId,
      total_centavos: resultado.totalCentavos,
      total: precioTexto(resultado.totalCentavos),
      items: detalle,
      mensaje:
        `Venta registrada: ${detalle
          .map((d) => `${d.cantidad} x ${d.producto}`)
          .join(", ")}. Total ${precioTexto(resultado.totalCentavos)}.`,
    });
  },
});

const reponerStock = crearTool({
  nombre: "reponer_stock",
  descripcion:
    "Suma unidades al stock de un producto (llegada de mercaderia). IMPORTANTE: confirmale al cliente el producto y la cantidad antes de llamar, y pasa confirmado=true solo con su confirmacion explicita.",
  confirmacion:
    "Falta la confirmacion. Repetile el producto y la cantidad que vas a reponer y pedile que confirme.",
  propiedades: {
    producto: { type: "string", description: "SKU o nombre exacto del producto" },
    cantidad: { type: "integer", description: "Unidades a sumar (entero mayor a 0)" },
    nota: { type: "string", description: "Nota opcional (ej: lote, proveedor)" },
    stock_minimo: {
      type: "integer",
      description: "Opcional: nuevo stock minimo para alertas.",
    },
  },
  requeridos: ["producto", "cantidad"],
  ejecutar: async (args) => {
    const productoRef = noVacio(args.producto, "producto");
    const cantidad = Number(args.cantidad);
    if (!Number.isInteger(cantidad) || cantidad <= 0) {
      throw new Error("cantidad debe ser un entero mayor a 0.");
    }
    const stockMinimo =
      args.stock_minimo === undefined || args.stock_minimo === null
        ? null
        : centavos(args.stock_minimo, "stock_minimo");
    const nota = args.nota ? noVacio(args.nota, "nota") : null;

    const resultado = await withTransaction(async (client) => {
      const producto = await resolverProducto(client, productoRef);
      const upd = await client.query(
        `UPDATE productos
         SET stock = stock + $2,
             stock_minimo = COALESCE($3, stock_minimo),
             actualizado_en = now()
         WHERE id = $1
         RETURNING stock, stock_minimo, nombre, sku`,
        [producto.id, cantidad, stockMinimo]
      );
      const fila = upd.rows[0];
      await client.query(
        `INSERT INTO movimientos_stock (producto_id, tipo, cantidad, nota)
         VALUES ($1, 'reposicion', $2, $3)`,
        [producto.id, cantidad, nota]
      );
      return {
        nombre: fila.nombre,
        sku: fila.sku,
        stock: fila.stock,
        stock_minimo: fila.stock_minimo,
      };
    });

    return ok({
      producto: resultado.nombre,
      sku: resultado.sku,
      unidades_agregadas: cantidad,
      stock_actual: resultado.stock,
      stock_minimo: resultado.stock_minimo,
      mensaje: `Reposicion registrada: ${cantidad} unidades de ${resultado.nombre}. Stock actual: ${resultado.stock}.`,
    });
  },
});

const listarStockBajo = crearTool({
  nombre: "listar_stock_bajo",
  descripcion:
    "Lista los productos cuyo stock esta en su minimo o por debajo (los que hay que reponer). Usar cuando el cliente pida que falta, o para revisar el estado del deposito.",
  propiedades: {
    limite: { type: "integer", description: "Cantidad maxima de productos (1 a 50). Default 20." },
  },
  ejecutar: async (args) => {
    const limite = limites(args.limite, 20, 50);
    const { rows } = await db().query(
      `SELECT sku, nombre, categoria, stock, stock_minimo, precio_centavos
       FROM productos
       WHERE activo = TRUE AND stock <= stock_minimo
       ORDER BY stock ASC, nombre ASC LIMIT $1`,
      [limite]
    );
    return ok({
      cantidad: rows.length,
      productos: rows.map((p: any) => ({
        sku: p.sku,
        nombre: p.nombre,
        stock: p.stock,
        stock_minimo: p.stock_minimo,
        faltan: p.stock_minimo - p.stock,
        precio: precioTexto(p.precio_centavos),
      })),
    });
  },
});

const consultarVentas = crearTool({
  nombre: "consultar_ventas",
  descripcion:
    "Resumen de las ventas de una fecha (por defecto hoy): total facturado, unidades y que productos mas se vendieron, mas el detalle de las ultimas ventas. Usar para preguntas de caja o de ventas del dia.",
  propiedades: {
    fecha: { type: "string", description: "Fecha en formato YYYY-MM-DD. Default: hoy." },
    session_id: {
      type: "string",
      description: "Opcional: limita el resumen a las ventas de una sesion de conversacion.",
    },
    limite: { type: "integer", description: "Cuantas ventas listar (1 a 50). Default 10." },
  },
  validar: (args) => {
    if (args.fecha) fechaISO(args.fecha);
  },
  ejecutar: async (args) => {
    const fecha = args.fecha ? fechaISO(args.fecha) : hoyISO();
    const sesion = args.session_id ? noVacio(args.session_id, "session_id") : null;
    const limite = limites(args.limite, 10, 50);

    const [resumen, porProducto, ultimas] = await Promise.all([
      db().query(
        `SELECT COUNT(*)::int AS ventas,
                COALESCE(SUM(total_centavos), 0)::int AS total_centavos
         FROM ventas WHERE fecha = $1 AND ($2::text IS NULL OR session_id = $2)`,
        [fecha, sesion]
      ),
      db().query(
        `SELECT p.nombre, p.sku, SUM(d.cantidad)::int AS unidades,
                SUM(d.subtotal_centavos)::int AS subtotal_centavos
         FROM detalle_venta d
         JOIN ventas v ON v.id = d.venta_id
         JOIN productos p ON p.id = d.producto_id
         WHERE v.fecha = $1 AND ($2::text IS NULL OR v.session_id = $2)
         GROUP BY p.nombre, p.sku
         ORDER BY subtotal_centavos DESC LIMIT 10`,
        [fecha, sesion]
      ),
      db().query(
        `SELECT v.id, v.total_centavos, v.canal, v.creado_en,
                (SELECT COUNT(*)::int FROM detalle_venta d WHERE d.venta_id = v.id) AS items
         FROM ventas v
         WHERE v.fecha = $1 AND ($2::text IS NULL OR v.session_id = $2)
         ORDER BY v.id DESC LIMIT $3`,
        [fecha, sesion, limite]
      ),
    ]);

    const r = resumen.rows[0];
    return ok({
      fecha,
      session_id: sesion,
      ventas: r.ventas,
      unidades_vendidas: porProducto.rows.reduce((acc: number, f: any) => acc + f.unidades, 0),
      total_centavos: r.total_centavos,
      total: precioTexto(r.total_centavos),
      por_producto: porProducto.rows.map((f: any) => ({
        producto: f.nombre,
        sku: f.sku,
        unidades: f.unidades,
        subtotal: precioTexto(f.subtotal_centavos),
      })),
      ultimas_ventas: ultimas.rows.map((f: any) => ({
        venta_id: f.id,
        items: f.items,
        total: precioTexto(f.total_centavos),
        canal: f.canal,
        hora: new Date(f.creado_en).toISOString().slice(11, 16),
      })),
    });
  },
});

const consultarMovimientos = crearTool({
  nombre: "consultar_movimientos",
  descripcion:
    "Historial de movimientos de stock de un producto (ventas y reposiciones) para auditar o ubicar un faltante. Usar cuando el cliente pregunta por que cambio el stock.",
  propiedades: {
    producto: { type: "string", description: "SKU o nombre exacto del producto" },
    limite: { type: "integer", description: "Cuantos movimientos listar (1 a 50). Default 10." },
  },
  requeridos: ["producto"],
  ejecutar: async (args) => {
    const producto = await resolverProducto(db(), noVacio(args.producto, "producto"));
    const limite = limites(args.limite, 10, 50);

    const { rows } = await db().query(
      `SELECT tipo, cantidad, referencia, nota, creado_en
       FROM movimientos_stock
       WHERE producto_id = $1
       ORDER BY id DESC LIMIT $2`,
      [producto.id, limite]
    );

    return ok({
      producto: producto.nombre,
      sku: producto.sku,
      stock_actual: producto.stock,
      movimientos: rows.map((m: any) => ({
        tipo: m.tipo,
        cantidad: m.cantidad,
        referencia: m.referencia,
        nota: m.nota,
        fecha: new Date(m.creado_en).toISOString().slice(0, 19).replace("T", " "),
      })),
    });
  },
});

export const TOOLS_INVENTARIO = [
  consultarInfoKiosco,
  consultarCatalogo,
  buscarProductos,
  consultarStock,
  registrarVenta,
  reponerStock,
  listarStockBajo,
  consultarVentas,
  consultarMovimientos,
  crearToolEscalar(),
];
