import { obtenerCliente, obtenerModelo } from "./client";
import { env } from "./env";
import { logError, logInfo } from "./logger";
import { RegistroDeTools } from "./registry";
import { cargarSesion, guardarSesion } from "./sessions";
import { ChatMessage, Dominio, RespuestaAgente, ToolContext } from "./types";

export interface OpcionesAgente {
  dominio: Dominio;
  sessionId: string;
  canal: string;
  usuario?: Record<string, unknown>;
  maxIteraciones?: number;
}

// Loop ReAct: llama al modelo, ejecuta las tools que pide, y repite hasta que
// el modelo responde en texto plano o se agotan las iteraciones.
export class Agente {
  private readonly dominio: Dominio;
  private readonly registro: RegistroDeTools;
  private readonly ctx: ToolContext;
  private readonly maxIteraciones: number;
  private readonly systemPrompt: string;

  constructor(opts: OpcionesAgente) {
    this.dominio = opts.dominio;
    this.registro = new RegistroDeTools(opts.dominio.tools);
    this.ctx = {
      sessionId: opts.sessionId,
      canal: opts.canal,
      usuario: opts.usuario,
    };
    this.maxIteraciones = opts.maxIteraciones ?? env.maxIteraciones;
    this.systemPrompt = opts.dominio.prompt();
  }

  private async historial(): Promise<ChatMessage[]> {
    const guardado = await cargarSesion(this.dominio.id, this.ctx.sessionId);
    if (guardado && guardado.length > 0) return guardado;
    return [{ role: "system", content: this.systemPrompt }];
  }

  async responder(textoUsuario: string): Promise<RespuestaAgente> {
    const historial = await this.historial();
    historial.push({ role: "user", content: textoUsuario });

    const toolsUsadas: string[] = [];
    let escalado = false;
    let iteraciones = 0;

    // `iteraciones` cuenta las llamadas al modelo, no las vueltas del for.
    while (iteraciones < this.maxIteraciones) {
      iteraciones += 1;
      const response = await obtenerCliente().chat.completions.create({
        model: obtenerModelo(),
        messages: historial as any,
        tools: this.registro.definiciones() as any,
        tool_choice: "auto",
        temperature: env.temperatura,
      });

      const msg = response.choices?.[0]?.message;
      if (!msg) {
        logError("RESPUESTA_VACIA", { sessionId: this.ctx.sessionId });
        return {
          respuesta:
            "Disculpa, el servicio de respuestas tiene un problema. Intenta de nuevo en un momento.",
          sessionId: this.ctx.sessionId,
          iteraciones,
          toolsUsadas,
          escalado: false,
        };
      }

      if (!msg.tool_calls || msg.tool_calls.length === 0) {
        const respuesta = msg.content || "";
        historial.push({ role: "assistant", content: respuesta });
        await guardarSesion(this.dominio.id, this.ctx.sessionId, historial, this.ctx.usuario);
        logInfo("RESPUESTA_FINAL", { sessionId: this.ctx.sessionId, tools: toolsUsadas });
        return { respuesta, sessionId: this.ctx.sessionId, iteraciones, toolsUsadas, escalado };
      }

      historial.push({
        role: "assistant",
        content: msg.content || "",
        tool_calls: msg.tool_calls as any,
      });

      for (const toolCall of msg.tool_calls) {
        const nombre = toolCall.function.name;
        toolsUsadas.push(nombre);

        let args: Record<string, any> = {};
        try {
          args = JSON.parse(toolCall.function.arguments || "{}");
        } catch {
          logError("ARGS_INVALIDOS", { tool: nombre, raw: toolCall.function.arguments });
        }

        logInfo("TOOL_CALL", { tool: nombre, args });
        const resultado = await this.registro.ejecutar(nombre, args, this.ctx);
        logInfo("TOOL_RESULT", { tool: nombre, resultado });

        try {
          if (JSON.parse(resultado)?.escalado === true) escalado = true;
        } catch {
          // una tool que devuelve algo que no es JSON no puede marcar escalado
        }

        historial.push({
          role: "tool",
          tool_call_id: toolCall.id,
          name: nombre,
          content: resultado,
        });
      }

      // Se persiste despues de cada tanda de tools: si el proceso se cae, no se
      // pierde lo avanzado de la conversacion.
      await guardarSesion(this.dominio.id, this.ctx.sessionId, historial, this.ctx.usuario);
    }

    logError("MAX_ITERACIONES", { sessionId: this.ctx.sessionId, tools: toolsUsadas });
    return {
      respuesta:
        "Disculpa, tuve un problema para resolver tu consulta. Te derivo con una persona del equipo.",
      sessionId: this.ctx.sessionId,
      iteraciones,
      toolsUsadas,
      escalado: true,
    };
  }

  async reiniciar(): Promise<void> {
    await guardarSesion(this.dominio.id, this.ctx.sessionId, [
      { role: "system", content: this.systemPrompt },
    ]);
  }

  saludo(): string {
    return this.dominio.saludo ? this.dominio.saludo() : "";
  }
}
