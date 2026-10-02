import express, { Express } from "express";
import { Agente } from "./agent";
import { secretoValido } from "./channel";
import { verificarDb } from "./db";
import { logError, logInfo } from "./logger";
import { Canal, Dominio } from "./types";

export interface OpcionesServidor {
  dominio: Dominio;
  canal: Canal;
  // Permite inyectar un agente falso en los tests sin tocar el modelo.
  crearAgente?: (sessionId: string, usuario?: Record<string, unknown>) => Agente;
}

export function crearServidor(opts: OpcionesServidor): Express {
  const { dominio, canal } = opts;
  const inicio = Date.now();

  const nuevoAgente =
    opts.crearAgente ??
    ((sessionId: string, usuario?: Record<string, unknown>) =>
      new Agente({ dominio, sessionId, canal: canal.nombre, usuario }));

  const app = express();
  app.use(express.json({ limit: "256kb" }));

  app.get("/health", async (_req, res) => {
    res.json({
      ok: true,
      servicio: "agentebot",
      dominio: dominio.id,
      canal: canal.nombre,
      uptime_seg: Math.floor((Date.now() - inicio) / 1000),
      db: await verificarDb(),
      ahora: new Date().toISOString(),
    });
  });

  // Auto-descripcion del dominio: util para debuggear y para que un cliente
  // (o un kiosco) sepa que puede pedir.
  app.get("/dominio", (_req, res) => {
    res.json({
      id: dominio.id,
      nombre: dominio.nombre,
      descripcion: dominio.descripcion,
      tools: dominio.tools.map((t) => t.definition.function.name),
    });
  });

  app.post("/webhook", async (req, res) => {
    if (!secretoValido(req.header("x-webhook-secret"))) {
      res.status(401).json({ ok: false, error: "Secreto invalido." });
      return;
    }

    const mensaje = canal.normalizar(req.body);
    if (!mensaje) {
      res.status(400).json({
        ok: false,
        error: `Payload invalido. Se espera { "from"|"sessionId": "...", "message": "..." }`,
      });
      return;
    }

    logInfo("WEBHOOK_ENTRADA", { canal: canal.nombre, sessionId: mensaje.sessionId });

    try {
      const agente = nuevoAgente(mensaje.sessionId, mensaje.usuario);
      const salida = await agente.responder(mensaje.texto);
      logInfo("WEBHOOK_SALIDA", { sessionId: mensaje.sessionId, tools: salida.toolsUsadas });

      await canal.entregar(mensaje, salida.respuesta, async (texto) => {
        res.json({
          ok: true,
          from: mensaje.sessionId,
          respuesta: texto,
          escalado: salida.escalado,
          tools: salida.toolsUsadas,
        });
      });
    } catch (err) {
      logError("WEBHOOK_ERROR", { sessionId: mensaje.sessionId, error: String(err) });
      res.status(500).json({ ok: false, error: "Error procesando el mensaje. Intenta de nuevo." });
    }
  });

  app.post("/reset", async (req, res) => {
    const body = req.body || {};
    const sessionId = body.from || body.sessionId || body.session_id;
    if (typeof sessionId !== "string" || !sessionId.trim()) {
      res.status(400).json({ ok: false, error: "Falta el campo 'from'." });
      return;
    }
    await nuevoAgente(sessionId.trim()).reiniciar();
    res.json({ ok: true, mensaje: `Conversacion de ${sessionId.trim()} reiniciada.` });
  });

  app.use((_req, res) => res.status(404).json({ ok: false, error: "Ruta inexistente." }));

  return app;
}
