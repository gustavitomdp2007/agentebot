import { query } from "./db";
import { ChatMessage } from "./types";

// Historial por sesion, persistido en Postgres. La clave es (dominio, sessionId)
// asi varios dominios pueden compartir la misma base sin pisarse.
export async function cargarSesion(
  dominio: string,
  sessionId: string
): Promise<ChatMessage[] | null> {
  const filas = await query<{ mensajes: ChatMessage[] | string }>(
    "SELECT mensajes FROM sesiones WHERE dominio = $1 AND id = $2",
    [dominio, sessionId]
  );
  if (!filas[0]) return null;
  const raw = filas[0].mensajes;
  if (Array.isArray(raw)) return raw;
  try {
    return JSON.parse(raw) as ChatMessage[];
  } catch {
    return null;
  }
}

export async function guardarSesion(
  dominio: string,
  sessionId: string,
  mensajes: ChatMessage[],
  usuario?: Record<string, unknown>
): Promise<void> {
  await query(
    `INSERT INTO sesiones (dominio, id, usuario, mensajes)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (dominio, id) DO UPDATE
       SET mensajes = EXCLUDED.mensajes,
           usuario = COALESCE(EXCLUDED.usuario, sesiones.usuario),
           actualizada_en = now()`,
    [dominio, sessionId, usuario ? JSON.stringify(usuario) : null, JSON.stringify(mensajes)]
  );
}

export async function borrarSesion(dominio: string, sessionId: string): Promise<void> {
  await query("DELETE FROM sesiones WHERE dominio = $1 AND id = $2", [dominio, sessionId]);
}

export async function listarSesiones(dominio: string): Promise<string[]> {
  const filas = await query<{ id: string }>(
    "SELECT id FROM sesiones WHERE dominio = $1 ORDER BY actualizada_en DESC",
    [dominio]
  );
  return filas.map((f) => f.id);
}
