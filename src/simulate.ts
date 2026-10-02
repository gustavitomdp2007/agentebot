// Cliente de prueba del canal HTTP: manda mensajes al webhook como si llegaran
// de un cliente real. Es la forma mas rapida de probar el agente sin abrir el
// navegador ni usar el modelo a mano.
//
//   npm run serve                        (en otra terminal)
//   npm run simulate "hola"
//   npm run simulate -- --from kiosco-1 --msg "cuanto sale la cerveza?"

function arg(nombre: string, porDefecto?: string): string {
  const i = process.argv.indexOf(`--${nombre}`);
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1];
  return porDefecto ?? "";
}

function mensajesPosicionales(): string {
  return process.argv.slice(2).filter((a) => !a.startsWith("--")).join(" ").trim();
}

async function main(): Promise<void> {
  const url = process.env.WEBHOOK_URL || "http://localhost:3000";
  const from = arg("from", process.env.SIMULA_SESSION_ID || "kiosco-1");
  const mensaje = arg("msg") || mensajesPosicionales();

  if (!mensaje) {
    console.error('Falta el mensaje. Ej: npm run simulate "hola, cuanto sale la cerveza?"');
    process.exit(1);
  }

  const res = await fetch(`${url}/webhook`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(process.env.WEBHOOK_SECRET ? { "x-webhook-secret": process.env.WEBHOOK_SECRET } : {}),
    },
    body: JSON.stringify({ from, message: mensaje }),
  });

  const body: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`Error ${res.status}:`, body);
    process.exit(1);
  }

  console.log(`\ntú  (${from})> ${mensaje}`);
  console.log(`bot> ${body.respuesta}`);
  if (body.tools?.length) console.log(`     tools: ${body.tools.join(", ")}`);
  if (body.escalado) console.log(`     (escalado a humano)`);
}

main().catch((err) => {
  console.error("No pude conectarme al webhook. ¿Está corriendo `npm run serve`?", err.message);
  process.exit(1);
});
