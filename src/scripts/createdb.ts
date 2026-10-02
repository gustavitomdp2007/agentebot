import { Client } from "pg";
import { env } from "../core/env";

// Crea la base si no existe. Acepta el nombre como argumento:
//   npm run db:create
//   npm run db:create -- agentebot_test
export async function main(): Promise<void> {
  const nombre = process.argv[2] || nuevaUrl().pathname.replace(/^\//, "") || "agentebot";

  const admin = nuevaUrl();
  admin.pathname = "/postgres";

  const client = new Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    const existe = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [nombre]);
    if (existe.rowCount) {
      console.log(`La base "${nombre}" ya existe.`);
      return;
    }
    await client.query(`CREATE DATABASE "${nombre}"`);
    console.log(`Base "${nombre}" creada.`);
  } finally {
    await client.end();
  }
}

function nuevaUrl(): URL {
  try {
    return new URL(env.databaseUrl);
  } catch {
    throw new Error(`AGENTEBOT_DATABASE_URL no es una URL valida: ${env.databaseUrl}`);
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    console.error("¿Está corriendo Postgres? (docker compose up -d)");
    process.exit(1);
  });
}
