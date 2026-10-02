import { env } from "../core/env";
import { Dominio } from "../core/types";
import { dominioInventario } from "./inventario";

// Para sumar un dominio nuevo: implementalo en src/domains/<nombre>/ con su
// prompt, sus tools y sus migraciones, y agregalo a este mapa.
export const DOMINIOS: Record<string, Dominio> = {
  inventario: dominioInventario,
};

export function dominiosDisponibles(): string[] {
  return Object.keys(DOMINIOS);
}

export function obtenerDominio(id: string = env.dominio): Dominio {
  const dominio = DOMINIOS[id];
  if (!dominio) {
    throw new Error(
      `Dominio desconocido: "${id}". Disponibles: ${dominiosDisponibles().join(", ")}`
    );
  }
  return dominio;
}

export function logDominios(): void {
  for (const [id, d] of Object.entries(DOMINIOS)) {
    console.log(`  ${id.padEnd(12)} ${d.nombre} (${d.tools.length} tools)`);
  }
}
