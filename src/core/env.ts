import "dotenv/config";

// Lectura centralizada de configuracion. Los dominios agregan sus propias
// variables acá para que todo el proyecto use el mismo mecanismo.
export const env = {
  dominio: process.env.DOMINIO || "inventario",

  opencodeBaseUrl: process.env.OPENCODE_BASE_URL || "https://opencode.ai/zen/v1",
  opencodeApiKey: process.env.OPENCODE_API_KEY || "",
  modelo: process.env.MODEL_ID || "opencode/minimax-m3",
  temperatura: Number(process.env.TEMPERATURA ?? 0.2),
  maxIteraciones: Number(process.env.MAX_ITERACIONES ?? 8),

  databaseUrl:
    process.env.AGENTEBOT_DATABASE_URL ||
    process.env.DATABASE_URL ||
    "postgres://postgres:postgres@localhost:5432/agentebot",

  puerto: Number(process.env.PORT || 3000),
  webhookSecret: process.env.WEBHOOK_SECRET || "",

  logNivel: process.env.LOG_NIVEL || "info",
  logArchivo: process.env.LOG_ARCHIVO || "agentebot.log",
  logMaxBytes: Number(process.env.LOG_MAX_BYTES || 5 * 1024 * 1024),
};

export function hayApiKey(): boolean {
  return Boolean(env.opencodeApiKey);
}
