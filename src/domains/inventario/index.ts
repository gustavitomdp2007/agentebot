import { Dominio } from "../../core/types";
import { MIGRACIONES } from "./migrations";
import { promptInventario, saludoInventario } from "./prompt";
import { seedInventario } from "./seed";
import { TOOLS_INVENTARIO } from "./tools";

export const dominioInventario: Dominio = {
  id: "inventario",
  nombre: "Kiosco / Inventario",
  descripcion:
    "Agente de mostrador y kiosco: consulta precios y stock, registra ventas, repone mercaderia y responde preguntas de caja.",
  prompt: promptInventario,
  tools: TOOLS_INVENTARIO,
  migraciones: MIGRACIONES,
  seed: seedInventario,
  saludo: saludoInventario,
};
