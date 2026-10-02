import { afterEach, describe, expect, it } from "vitest";
import { query } from "../src/core/db";
import { aplicarMigraciones, initEsquema, migracionesAplicadas } from "../src/core/migrations";

const migracion = (nombre: string) => ({
  nombre,
  sql: `CREATE TABLE IF NOT EXISTS tabla_prueba_${nombre.replace(/\W/g, "_")} (id SERIAL PRIMARY KEY)`,
});

const dominiosUsados: string[] = [];

async function aplicarEnDominioDeTest(nombre: string) {
  const dominio = `test_${nombre}_${Date.now()}_${dominiosUsados.length}`;
  dominiosUsados.push(dominio);
  await query("DELETE FROM _migraciones WHERE dominio = $1", [dominio]);
  return dominio;
}

afterEach(async () => {
  if (!dominiosUsados.length) return;
  await query("DELETE FROM _migraciones WHERE dominio = ANY($1)", [dominiosUsados]);
  dominiosUsados.length = 0;
});

describe("migraciones", () => {
  it("crea el esquema base de sesiones y migraciones", async () => {
    await initEsquema();
    const filas = await query<{ tabla: string }>(
      `SELECT table_name AS tabla FROM information_schema.tables
       WHERE table_name IN ('sesiones', '_migraciones')`
    );
    expect(filas.map((f) => f.tabla).sort()).toEqual(["_migraciones", "sesiones"]);
  });

  it("aplica las migraciones pendientes y las marca", async () => {
    const dominio = await aplicarEnDominioDeTest("aplica");
    const nuevas = await aplicarMigraciones(dominio, [migracion("a"), migracion("b")]);

    expect(nuevas).toEqual(["a", "b"]);
    expect(await migracionesAplicadas(dominio)).toEqual(["a", "b"]);
  });

  it("es idempotente: no reaplica una migracion ya aplicada", async () => {
    const dominio = await aplicarEnDominioDeTest("idem");
    const sql = `CREATE TABLE solo_una_vez (id SERIAL PRIMARY KEY)`;

    const primera = await aplicarMigraciones(dominio, [{ nombre: "x", sql }]);
    const segunda = await aplicarMigraciones(dominio, [{ nombre: "x", sql }]);

    expect(primera).toEqual(["x"]);
    expect(segunda).toEqual([]);
  });

  it("no marca como aplicada una migracion que falla", async () => {
    const dominio = await aplicarEnDominioDeTest("falla");

    await expect(
      aplicarMigraciones(dominio, [{ nombre: "rota", sql: "SELECT esto_no_existe()" }])
    ).rejects.toThrow(new RegExp(`${dominio}/rota`));

    expect(await migracionesAplicadas(dominio)).toEqual([]);
  });

  it("el inventario declara el schema que espera el dominio", async () => {
    const { dominioInventario } = await import("../src/domains/inventario");
    const tablas = await query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_name IN ('productos', 'ventas', 'detalle_venta', 'movimientos_stock')`
    );
    expect(tablas.map((t) => t.table_name).sort()).toEqual(
      ["detalle_venta", "movimientos_stock", "productos", "ventas"].filter((t) =>
        dominioInventario.migraciones.some((m) => m.sql.includes(t))
      )
    );
  });
});
