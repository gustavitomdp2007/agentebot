// Helpers de validacion compartidos. Las tools los usan para que ni el modelo
// ni un usuario malicioso puedan meter datos invalidos en la base.

export function ok(datos: Record<string, unknown> = {}): string {
  return JSON.stringify({ ok: true, ...datos });
}

export function error(mensaje: string, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ ok: false, error: mensaje, ...extra });
}

export function noVacio(valor: unknown, campo: string): string {
  if (typeof valor !== "string" || !valor.trim()) throw new Error(`Falta ${campo}.`);
  return valor.trim();
}

export function enteroPositivo(valor: unknown, campo: string): number {
  const n = typeof valor === "string" ? Number(valor) : valor;
  if (typeof n !== "number" || !Number.isInteger(n) || n <= 0) {
    throw new Error(`${campo} debe ser un numero entero mayor a 0.`);
  }
  return n;
}

const RE_FECHA = /^\d{4}-\d{2}-\d{2}$/;

export function fechaISO(valor: unknown, campo = "la fecha"): string {
  const fecha = noVacio(valor, campo);
  if (!RE_FECHA.test(fecha)) {
    throw new Error(`${campo} debe tener formato YYYY-MM-DD.`);
  }
  const d = new Date(`${fecha}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== fecha) {
    throw new Error(`${campo} no es una fecha valida (YYYY-MM-DD).`);
  }
  return fecha;
}

const RE_HORA = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function horaHHMM(valor: unknown, campo = "la hora"): string {
  const hora = noVacio(valor, campo);
  if (!RE_HORA.test(hora)) throw new Error(`${campo} debe tener formato HH:MM.`);
  return hora;
}

export function listaDeTexto(valor: unknown, campo: string, minimo = 1): string[] {
  if (!Array.isArray(valor)) throw new Error(`${campo} debe ser una lista.`);
  const lista = valor.map((v) => noVacio(v, campo)).filter(Boolean);
  if (lista.length < minimo) throw new Error(`${campo} necesita al menos ${minimo} elemento(s).`);
  return lista;
}

export function objeto(valor: unknown, campo: string): Record<string, unknown> {
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) {
    throw new Error(`${campo} debe ser un objeto.`);
  }
  return valor as Record<string, unknown>;
}

// Centavos enteros, nunca floats: el stock y el precio no toleran errores de
// punto flotante.
export function centavos(valor: unknown, campo: string, minimo = 0): number {
  const n = typeof valor === "string" ? Math.round(Number(valor)) : valor;
  if (typeof n !== "number" || !Number.isFinite(n) || !Number.isInteger(n) || n < minimo) {
    throw new Error(`${campo} debe ser un numero entero >= ${minimo}.`);
  }
  return n;
}

export function formatearMoneda(valor: number, simbolo = "$"): string {
  const negativo = valor < 0;
  const abs = Math.abs(valor);
  const texto = `${simbolo}${(abs / 100).toLocaleString("es-AR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
  return negativo ? `-${texto}` : texto;
}

// El negocio trabaja con fechas locales YYYY-MM-DD (no UTC), asi que se arma a
// mano en vez de usar toISOString.
export function hoyISO(ahora = new Date()): string {
  const mes = String(ahora.getMonth() + 1).padStart(2, "0");
  const dia = String(ahora.getDate()).padStart(2, "0");
  return `${ahora.getFullYear()}-${mes}-${dia}`;
}
