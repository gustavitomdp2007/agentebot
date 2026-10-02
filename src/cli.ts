import readline from "readline";
import { Agente } from "./core/agent";
import { obtenerCanal } from "./core/channel";
import { hayApiKey } from "./core/env";
import { cerrarPool } from "./core/db";
import { aplicarMigraciones } from "./core/migrations";
import { dominiosDisponibles, obtenerDominio } from "./domains";

// CLI para probar el agente por consola:
//   npm run cli
//   npm run cli -- --dominio inventario --session kiosco-1 --msg " cuanto sale la Coca?"
function arg(nombre: string, porDefecto?: string): string | undefined {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  return porDefecto;
}

function flag(nombre: string): boolean {
  return process.argv.includes(`--${nombre}`);
}

export async function mainCli(): Promise<void> {
  if (flag("help")) {
    console.log(`
Uso: npm run cli -- [opciones]

  --dominio <id>    dominio a probar (${dominiosDisponibles().join(", ")})
  --session <id>    id de sesion (default: consola)
  --msg <texto>     envia un mensaje y sale
  --migrar          aplica las migraciones del dominio antes de empezar
  --seed            carga datos de prueba (BORRA los datos del dominio)
  --tools           lista las tools del dominio y sale
`);
    return;
  }

  const dominio = obtenerDominio(arg("dominio"));
  const sessionId = arg("session", "consola")!;

  if (flag("tools")) {
    console.log(`\n${dominio.nombre} — tools:`);
    for (const t of dominio.tools) {
      console.log(`  ${t.definition.function.name.padEnd(24)} ${t.definition.function.description}`);
    }
    return;
  }

  console.log(`\n${dominio.nombre} (${dominio.id})`);
  console.log(`Sesion: ${sessionId}   Tools: ${dominio.tools.length}`);
  console.log(`Ctrl+C para salir. El historial queda guardado en la base.\n`);

  if (flag("migrar")) {
    const nuevas = await aplicarMigraciones(dominio.id, dominio.migraciones);
    console.log(nuevas.length ? `Migraciones aplicadas: ${nuevas.join(", ")}` : "Schema al dia.");
  }

  if (!hayApiKey()) {
    console.error("Falta OPENCODE_API_KEY en .env (copia .env.example).");
    process.exitCode = 1;
    return;
  }

  const agente = new Agente({ dominio, sessionId, canal: obtenerCanal("web").nombre });

  const mensaje = arg("msg");
  if (mensaje) {
    const salida = await agente.responder(mensaje);
    console.log(`\nbot> ${salida.respuesta}`);
    console.log(`   (tools: ${salida.toolsUsadas.join(", ") || "ninguna"})\n`);
    await cerrarPool();
    return;
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  if (agente.saludo()) console.log(`bot> ${agente.saludo()}`);

  const preguntar = (texto: string) =>
    new Promise<string>((resolve) => rl.question(texto, resolve));

  while (true) {
    const linea = (await preguntar("\ntú> ")).trim();
    if (!linea) continue;
    if (["salir", "exit", "quit"].includes(linea.toLowerCase())) break;
    if (linea === "/reset") {
      await agente.reiniciar();
      console.log("bot> Conversación reiniciada.");
      continue;
    }
    try {
      const salida = await agente.responder(linea);
      console.log(`bot> ${salida.respuesta}`);
    } catch (err) {
      console.error(`bot> Error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  rl.close();
  await cerrarPool();
}

if (require.main === module) {
  mainCli().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
