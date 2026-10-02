// Punto de entrada para usar el core como libreria desde otro proyecto:
//   const { Agente, obtenerDominio } = require("agentebot");
export * from "./core/types";
export { Agente } from "./core/agent";
export { RegistroDeTools } from "./core/registry";
export { crearTool, crearToolEscalar } from "./core/tools";
export { crearServidor } from "./core/server";
export { obtenerCanal, crearCanalWeb, crearCanalSalidaUrl, CANALES } from "./core/channel";
export { aplicarMigraciones, migracionesAplicadas } from "./core/migrations";
export * as validators from "./core/validators";
export { obtenerPool, query, withTransaction, cerrarPool } from "./core/db";
export { cargarSesion, guardarSesion, borrarSesion } from "./core/sessions";
export { DOMINIOS, obtenerDominio, dominiosDisponibles } from "./domains";
export { dominioInventario } from "./domains/inventario";
