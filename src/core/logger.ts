import fs from "fs";
import path from "path";
import { env } from "./env";

const NIVELES = { debug: 10, info: 20, warn: 30, error: 40 } as const;
type Nivel = keyof typeof NIVELES;

function nivelActivo(): Nivel {
  const n = env.logNivel as Nivel;
  return n in NIVELES ? n : "info";
}

function archivarSiCumplio(): void {
  try {
    if (!env.logArchivo || !fs.existsSync(env.logArchivo)) return;
    if (fs.statSync(env.logArchivo).size < env.logMaxBytes) return;
    fs.renameSync(env.logArchivo, `${env.logArchivo}.1`);
  } catch {
    // Si el log no se puede rotar no debe tumbar el proceso.
  }
}

export function log(nivel: Nivel, evento: string, datos?: unknown): void {
  if (NIVELES[nivel] < NIVELES[nivelActivo()]) return;

  const linea = `${new Date().toISOString()} [${nivel.toUpperCase()}] ${evento}${
    datos === undefined ? "" : ` ${JSON.stringify(datos)}`
  }`;

  if (nivel === "error" || nivel === "warn") console.error(linea);
  else console.log(linea);

  if (!env.logArchivo) return;
  try {
    archivarSiCumplio();
    fs.mkdirSync(path.dirname(path.resolve(env.logArchivo)), { recursive: true });
    fs.appendFileSync(env.logArchivo, `${linea}\n`, "utf8");
  } catch {
    // escribir a archivo es best-effort
  }
}

export const logDebug = (e: string, d?: unknown) => log("debug", e, d);
export const logInfo = (e: string, d?: unknown) => log("info", e, d);
export const logWarn = (e: string, d?: unknown) => log("warn", e, d);
export const logError = (e: string, d?: unknown) => log("error", e, d);
