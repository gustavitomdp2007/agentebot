import { query, withTransaction } from "../../core/db";

const PRODUCTOS = [
  ["K001", "Gaseosa 500ml", "Bebidas", 120000, 48, 10],
  ["K002", "Agua mineral 500ml", "Bebidas", 80000, 120, 24],
  ["K003", "Cerveza amber 473cc", "Bebidas", 350000, 6, 12],
  ["P010", "Pan lactal 400g", "Almacen", 450000, 4, 8],
  ["P011", "Fideos spaghetti 500g", "Almacen", 189900, 22, 6],
  ["P012", "Arroz 1kg", "Almacen", 720000, 3, 5],
  ["P013", "Azucar 1kg", "Almacen", 385000, 15, 5],
  ["P014", "Aceite 900ml", "Almacen", 950000, 9, 4],
  ["C020", "Detergente 3L", "Limpieza", 1450000, 7, 3],
  ["C021", "Lavandina 1L", "Limpieza", 265000, 2, 6],
] as const;

// BORRA el catalogo y las ventas antes de cargar. Nunca correr sobre datos reales.
export async function seedInventario(): Promise<{ productos: number }> {
  await withTransaction(async (client) => {
    await client.query("TRUNCATE movimientos_stock, detalle_venta, ventas, productos RESTART IDENTITY CASCADE");
    for (const [sku, nombre, categoria, precio, stock, minimo] of PRODUCTOS) {
      await client.query(
        `INSERT INTO productos (sku, nombre, categoria, precio_centavos, stock, stock_minimo)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [sku, nombre, categoria, precio, stock, minimo]
      );
    }
  });

  const total = await query<{ total: string }>("SELECT COUNT(*)::text AS total FROM productos");
  return { productos: Number(total[0].total) };
}
