import { Pool, PoolClient } from "pg";
import { env } from "./env";
import { logError } from "./logger";

let pool: Pool | null = null;

export function obtenerPool(): Pool {
  if (!pool) {
    pool = new Pool({ connectionString: env.databaseUrl });
    // Un cliente muerto por error idle no debe tumbar el proceso.
    pool.on("error", (err) => logError("PG_POOL_ERROR", String(err)));
  }
  return pool;
}

export async function cerrarPool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

export async function query<T = any>(text: string, params: unknown[] = []): Promise<T[]> {
  const res = await obtenerPool().query(text, params as any[]);
  return res.rows as T[];
}

export async function queryOne<T = any>(text: string, params: unknown[] = []): Promise<T | null> {
  const filas = await query<T>(text, params);
  return filas[0] ?? null;
}

// Toda operacion que toca varias filas tiene que pasar por aca: o se aplica
// entera o no se aplica nada (ej. una venta con sus items y el descuento de stock).
export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await obtenerPool().connect();
  try {
    await client.query("BEGIN");
    const resultado = await fn(client);
    await client.query("COMMIT");
    return resultado;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackErr) {
      logError("PG_ROLLBACK_ERROR", String(rollbackErr));
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function verificarDb(): Promise<boolean> {
  try {
    await query("SELECT 1");
    return true;
  } catch {
    return false;
  }
}
