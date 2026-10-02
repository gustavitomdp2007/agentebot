import { afterAll, beforeAll, beforeEach } from "vitest";

// Los tests NUNCA tocan la base de desarrollo: apuntan a una base dedicada.
process.env.NODE_ENV = "test";
process.env.AGENTEBOT_DATABASE_URL =
  process.env.TEST_DATABASE_URL ||
  "postgres://postgres:postgres@localhost:5432/agentebot_test";
process.env.OPENCODE_API_KEY = "test-key";
process.env.LOG_NIVEL = process.env.TEST_LOG_LEVEL || "error";
process.env.LOG_ARCHIVO = "";

import { cerrarPool, query } from "../src/core/db";
import { aplicarMigraciones } from "../src/core/migrations";
import { DOMINIOS } from "../src/domains";

const TABLAS_POR_DOMINIO: Record<string, string[]> = {
  inventario: ["productos", "ventas", "detalle_venta", "movimientos_stock"],
};

const TABLAS_TEST = Object.values(TABLAS_POR_DOMINIO).flat();

beforeAll(async () => {
  for (const dominio of Object.values(DOMINIOS)) {
    await aplicarMigraciones(dominio.id, dominio.migraciones);
  }
});

beforeEach(async () => {
  await query(`TRUNCATE ${["sesiones", ...TABLAS_TEST].join(", ")} RESTART IDENTITY CASCADE`);
});

afterAll(async () => {
  await cerrarPool();
});
