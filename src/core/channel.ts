import crypto from "crypto";
import { env } from "./env";
import { logWarn } from "./logger";
import { Canal, MensajeEntrante } from "./types";

function textoDe(payload: any): string | null {
  const texto = payload?.message ?? payload?.texto ?? payload?.body ?? payload?.text;
  return typeof texto === "string" && texto.trim() ? texto.trim() : null;
}

function usuarioDe(payload: any): Record<string, unknown> | undefined {
  const usuario = payload?.usuario ?? payload?.user;
  return usuario && typeof usuario === "object" ? usuario : undefined;
}

// Canal web simple (webhooks genericos, kiosco, tests). La respuesta vuelve en
// el body de la respuesta HTTP.
export function crearCanalWeb(opciones: { campos?: string[] } = {}): Canal {
  const campos = opciones.campos || ["from", "sessionId", "session_id"];
  return {
    nombre: "web",
    normalizar: (payload) => {
      const p = payload as any;
      const sessionId = campos.map((c) => p?.[c]).find((v) => typeof v === "string" && v.trim());
      const texto = textoDe(p);
      if (!sessionId || !texto) return null;
      return { sessionId: String(sessionId).trim(), texto, usuario: usuarioDe(p) };
    },
    entregar: async (_mensaje, texto, entrega) => {
      await entrega?.(texto);
    },
  };
}

// Canal asincrono estilo webhook de platforms: si el payload trae `respuesta_url`
// (o `reply_to`), la respuesta se entrega por HTTP a esa URL; si no, vuelve en el
// body de la respuesta. Sirve para WhatsApp/Twilio sin tocar el core.
export function crearCanalSalidaUrl(): Canal {
  const base = crearCanalWeb();
  return {
    nombre: "salida-url",
    normalizar: (payload) => {
      const mensaje = base.normalizar(payload);
      if (!mensaje) return null;
      const url = (payload as any)?.respuesta_url ?? (payload as any)?.reply_to;
      return {
        ...mensaje,
        usuario: { ...(mensaje.usuario || {}), ...(url ? { respuesta_url: url } : {}) },
      };
    },
    entregar: async (mensaje, texto, entrega) => {
      const url = mensaje.usuario?.respuesta_url;
      if (typeof url !== "string" || !url.startsWith("http")) {
        await entrega?.(texto);
        return;
      }
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ sessionId: mensaje.sessionId, texto }),
        });
        if (!res.ok) logWarn("CANAL_SALIDA_URL_ERROR", { status: res.status, url });
      } catch (err) {
        logWarn("CANAL_SALIDA_URL_ERROR", { url, error: String(err) });
        await entrega?.(texto);
      }
    },
  };
}

export const CANALES: Record<string, () => Canal> = {
  web: () => crearCanalWeb(),
  "salida-url": () => crearCanalSalidaUrl(),
};

export function obtenerCanal(nombre: string): Canal {
  const factory = CANALES[nombre];
  if (!factory) throw new Error(`Canal desconocido: ${nombre}. Disponibles: ${Object.keys(CANALES).join(", ")}`);
  return factory();
}

// Verificacion de secreto compartido para que el webhook no sea publico.
// Se lee process.env en cada llamada (y no env.webhookSecret) para que el
// secreto pueda rotarse sin reiniciar el proceso.
export function secretoValido(recibido: unknown): boolean {
  const esperado = process.env.WEBHOOK_SECRET;
  if (!esperado) return true;
  if (typeof recibido !== "string" || recibido.length !== esperado.length) return false;
  return crypto.timingSafeEqual(Buffer.from(recibido), Buffer.from(esperado));
}
