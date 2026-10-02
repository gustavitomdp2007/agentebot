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

  for (const dominio of selected) {
    const nuevas = await aplicarMigraciones(dominio.id, dominio.migraciones);
    console.log(
      nuevas.length
        ? `${dominio.id}: migraciones aplicadas -> ${nuevas.join(", ")}`
        : `${dominio.id}: schema al dia`
    );
  }

  await cerrarPool();
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
