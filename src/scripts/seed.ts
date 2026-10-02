import { cerrarPool } from "../core/db";
import { aplicarMigraciones } from "../core/migrations";
import { DOMINIOS, obtenerDominio } from "../domains";

function arg(nombre: string): string | undefined {
  const i = process.argv.indexOf(`--${nombre}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const id = arg("dominio");
  const selected = id ? [obtenerDominio(id)] : Object.values(DOMINIOS);

  console.log("ATENCION: el seed BORRA los datos del dominio y los vuelve a cargar.\n");

  for (const dominio of selected) {
    if (!dominio.seed) {
      console.log(`${dominio.id}: sin seed.`);
      continue;
    }
    await aplicarMigraciones(dominio.id, dominio.migraciones);
    const resultado = await dominio.seed();
    console.log(`${dominio.id}: datos de prueba cargados`, resultado);
  }

  await cerrarPool();
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
