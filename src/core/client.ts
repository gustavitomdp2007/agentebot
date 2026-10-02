import OpenAI from "openai";
import { env, hayApiKey } from "./env";

let cliente: OpenAI | null = null;

export function obtenerCliente(): OpenAI {
  if (!hayApiKey()) {
    throw new Error(
      "Falta OPENCODE_API_KEY. Copia .env.example a .env y completa la key del modelo."
    );
  }
  if (!cliente) {
    cliente = new OpenAI({ baseURL: env.opencodeBaseUrl, apiKey: env.opencodeApiKey });
  }
  return cliente;
}

export const obtenerModelo = (): string => env.modelo;
