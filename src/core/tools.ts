import { logError } from "./logger";
import { ToolContext, ToolHandler } from "./types";
import { error } from "./validators";

export interface OpcionesTool {
  nombre: string;
  descripcion: string;
  propiedades?: Record<string, unknown>;
  requeridos?: string[];
  // Si se define, la tool recibe un flag `confirmado` obligatorio y se niega a
  // ejecutar hasta que el usuario haya confirmado explicitamente en el chat.
  confirmacion?: string;
  validar?: (args: Record<string, any>, ctx: ToolContext) => void;
  ejecutar: (args: Record<string, any>, ctx: ToolContext) => Promise<string> | string;
}

// Fabrica de tools: arma la definicion OpenAI-compatible y envuelve la
// ejecucion para que NUNCA lance. Todo fallo vuelve al modelo como
// `{ ok: false, error }`, asi el loop puede corregir y reintentar.
export function crearTool(opts: OpcionesTool): ToolHandler {
  const propiedades = { ...(opts.propiedades || {}) };
  const requeridos = [...(opts.requeridos || [])];

  if (opts.confirmacion) {
    propiedades.confirmado = {
      type: "boolean",
      description: `true SOLO si el usuario ya confirmo explicitamente. Si falta: ${opts.confirmacion}`,
    };
    requeridos.push("confirmado");
  }

  const definition: ToolHandler["definition"] = {
    type: "function",
    function: {
      name: opts.nombre,
      description: opts.descripcion,
      parameters: { type: "object", properties: propiedades, required: requeridos },
    },
  };

  return {
    definition,
    execute: async (args, ctx) => {
      try {
        if (opts.confirmacion && args.confirmado !== true) {
          return error(opts.confirmacion);
        }
        if (opts.validar) opts.validar(args, ctx);
        return await opts.ejecutar(args, ctx);
      } catch (err) {
        const mensaje = err instanceof Error ? err.message : String(err);
        logError("TOOL_ERROR", { tool: opts.nombre, error: mensaje });
        return error(mensaje);
      }
    },
  };
}

// Tool estandar de todos los dominios: derivar a un humano.
export function crearToolEscalar(): ToolHandler {
  return crearTool({
    nombre: "escalar_a_humano",
    descripcion:
      "Deriva la conversacion a una persona del equipo. Usar SIEMPRE que el pedido no este cubierto por las otras tools, haya un reclamo o una situacion que exceda lo que el bot puede hacer, o quede una ambigidad que no se puede resolver con una pregunta de aclaracion.",
    propiedades: {
      motivo: { type: "string", description: "Motivo breve de la derivacion" },
    },
    requeridos: ["motivo"],
    validar: (args) => {
      if (!args.motivo || typeof args.motivo !== "string") throw new Error("Falta el motivo.");
    },
    ejecutar: (args) =>
      JSON.stringify({
        ok: true,
        escalado: true,
        mensaje: `Conversacion derivada a una persona del equipo. Motivo: ${args.motivo}`,
      }),
  });
}
