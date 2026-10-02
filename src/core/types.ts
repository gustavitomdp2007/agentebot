// Tipos compartidos por el core y por los dominios de negocio.

export interface ParametrosJsonSchema {
  type: "object";
  properties: Record<string, unknown>;
  required: string[];
}

export interface ToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: ParametrosJsonSchema;
  };
}

// Contexto que el core inyecta a cada tool. Es la unica via por la que una tool
// sabe de quien es la conversacion, sin que el modelo pueda inventarlo.
export interface ToolContext {
  sessionId: string;
  canal: string;
  usuario?: Record<string, unknown>;
}

export interface ToolHandler {
  definition: ToolDefinition;
  execute: (args: Record<string, any>, ctx: ToolContext) => Promise<string> | string;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_call_id?: string;
  name?: string;
  tool_calls?: {
    id: string;
    type: "function";
    function: { name: string; arguments: string };
  }[];
}

// Migracion versionada e idempotente. Se aplica una sola vez por dominio y se
// registra en la tabla `_migraciones`.
export interface Migracion {
  nombre: string;
  sql: string;
}

// Un dominio es un plugin: prompt + tools + schema. El core no sabe nada del
// negocio, solo ejecuta lo que el dominio declara.
export interface Dominio {
  id: string;
  nombre: string;
  descripcion: string;
  prompt: () => string;
  tools: ToolHandler[];
  migraciones: Migracion[];
  seed?: () => Promise<unknown>;
  saludo?: () => string;
}

// Mensaje entrante ya normalizado por un canal.
export interface MensajeEntrante {
  sessionId: string;
  texto: string;
  usuario?: Record<string, unknown>;
}

// Un canal traduce el payload crudo de una plataforma (web, WhatsApp, Twilio,
// kiosk) al mensaje entrante, y entrega la respuesta de vuelta.
export interface Canal {
  nombre: string;
  normalizar: (payload: unknown) => MensajeEntrante | null;
  entregar: (mensaje: MensajeEntrante, texto: string, entrega?: (t: string) => Promise<void>) => Promise<void>;
}

export interface RespuestaAgente {
  respuesta: string;
  sessionId: string;
  iteraciones: number;
  toolsUsadas: string[];
  escalado: boolean;
}
