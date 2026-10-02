import { obtenerPool, query } from "./db";
import { Migracion } from "./types";

// Migraciones versionadas: cada una corre una sola vez y queda registrada en
// `_migraciones`. Es la unica fuente de verdad del schema.
export async function initEsquema(): Promise<void> {
  await query(`
    CREATE TABLE IF NOT EXISTS _migraciones (
      dominio TEXT NOT NULL,
      nombre TEXT NOT NULL,
      aplicada_en TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (dominio, nombre)
    );

    CREATE TABLE IF NOT EXISTS sesiones (
      dominio TEXT NOT NULL,
      id TEXT NOT NULL,
      usuario JSONB,
      mensajes JSONB NOT NULL,
      creada_en TIMESTAMPTZ NOT NULL DEFAULT now(),
      actualizada_en TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (dominio, id)
    );
  `);
}

export async function migracionesAplicadas(dominio: string): Promise<string[]> {
  const filas = await query<{ nombre: string }>(
    "SELECT nombre FROM _migraciones WHERE dominio = $1",
    [dominio]
  );
  return filas.map((f) => f.nombre);
}

export async function aplicarMigraciones(
  dominio: string,
  migraciones: Migracion[]
): Promise<string[]> {
  await initEsquema();
  const aplicadas = new Set(await migracionesAplicadas(dominio));
  const nuevas: string[] = [];

  for (const migracion of migraciones) {
    if (aplicadas.has(migracion.nombre)) continue;

    // Cada migracion corre en su propia transaccion junto con el registro de
    // "aplicada": si el SQL falla, no queda marcada como aplicada.
    const client = await obtenerPool().connect();
    try {
      await client.query("BEGIN");
      await client.query(migracion.sql);
      await client.query(
        "INSERT INTO _migraciones (dominio, nombre) VALUES ($1, $2)",
        [dominio, migracion.nombre]
      );
      await client.query("COMMIT");
      nuevas.push(migracion.nombre);
    } catch (err) {
      await client.query("ROLLBACK");
      throw new Error(
        `Fallo la migracion "${dominio}/${migracion.nombre}": ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    } finally {
      client.release();
    }
  }

  return nuevas;
}
