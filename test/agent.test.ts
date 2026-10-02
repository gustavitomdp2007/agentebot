import { beforeEach, describe, expect, it, vi } from "vitest";
import { Agente } from "../src/core/agent";
import { cargarSesion } from "../src/core/sessions";
import { Dominio } from "../src/core/types";
import { seedInventario } from "../src/domains/inventario/seed";
import { TOOLS_INVENTARIO } from "../src/domains/inventario/tools";
import { query } from "../src/core/db";

// Modelo falso: cada test encola las respuestas que el agente deberia recibir.
type RespuestaModelo = Record<string, unknown>;
const respuestas: RespuestaModelo[] = [];
// Snapshot de cada llamada al modelo: el agente reutiliza el mismo array de
// mensajes entre vueltas del loop, asi que hay que copiarlo para poder
// inspeccionar como quedo cada llamada.
const llamadas: any[] = [];
const create = vi.fn((args: any) => {
  llamadas.push({ ...args, messages: [...(args?.messages || [])] });
  const siguiente = (respuestas.shift() || { content: "listo" }) as any;
  // `{ crudo: true }` permite encolar una respuesta completa (ej. sin choices).
  return Promise.resolve(siguiente.crudo ? siguiente : { choices: [{ message: siguiente }] });
});

vi.mock("../src/core/client", () => ({
  obtenerCliente: () => ({ chat: { completions: { create } } }),
  obtenerModelo: () => "modelo-test",
}));

function toolCall(id: string, name: string, args: Record<string, unknown>) {
  return {
    tool_calls: [
      { id, type: "function", function: { name, arguments: JSON.stringify(args) } },
    ],
  };
}

function texto(content: string) {
  return { content };
}

const dominio: Dominio = {
  id: "inventario",
  nombre: "test",
  descripcion: "test",
  prompt: () => "system prompt de test",
  tools: TOOLS_INVENTARIO,
  migraciones: [],
  saludo: () => "hola",
};

beforeEach(async () => {
  respuestas.length = 0;
  create.mockClear();
  llamadas.length = 0;
  await seedInventario();
});

describe("Agente (loop ReAct)", () => {
  it("responde en texto plano y persiste el historial con el system prompt", async () => {
    respuestas.push(texto("Hola!"));

    const agente = new Agente({ dominio, sessionId: "kiosco-1", canal: "kiosco" });
    const salida = await agente.responder("buenos dias");

    expect(salida.respuesta).toBe("Hola!");
    expect(salida.iteraciones).toBe(1);
    expect(salida.toolsUsadas).toEqual([]);
    expect(create).toHaveBeenCalledTimes(1);

    const guardado = await cargarSesion("inventario", "kiosco-1");
    expect(guardado!.map((m) => m.role)).toEqual(["system", "user", "assistant"]);
    expect(guardado![0].content).toBe("system prompt de test");
  });

  it("ejecuta la tool pedida y vuelve a llamar al modelo con el resultado", async () => {
    respuestas.push(toolCall("1", "consultar_stock", { producto: "K001", cantidad: 2 }));
    respuestas.push(texto("Hay 48 unidades a $1.200,00"));

    const agente = new Agente({ dominio, sessionId: "kiosco-2", canal: "kiosco" });
    const salida = await agente.responder("cuanto hay de gaseosa?");

    expect(salida.toolsUsadas).toEqual(["consultar_stock"]);
    expect(salida.iteraciones).toBe(2);
    expect(salida.respuesta).toContain("48 unidades");

    const segundaLlamada = llamadas[1];
    const ultimo = segundaLlamada.messages[segundaLlamada.messages.length - 1];
    expect(ultimo.role).toBe("tool");
    expect(ultimo.tool_call_id).toBe("1");
    expect(JSON.parse(ultimo.content).stock_disponible).toBe(48);
  });

  it("manda las definiciones de todas las tools del dominio", async () => {
    respuestas.push(texto("ok"));
    const agente = new Agente({ dominio, sessionId: "kiosco-3", canal: "kiosco" });
    await agente.responder("hola");

    const llamada = llamadas[0];
    expect(llamada.tools).toHaveLength(TOOLS_INVENTARIO.length);
    expect(llamada.model).toBe("modelo-test");
  });

  it("sigue el historial entre mensajes de la misma sesion", async () => {
    respuestas.push(texto("primera"), texto("segunda"));

    const agente = new Agente({ dominio, sessionId: "kiosco-4", canal: "kiosco" });
    await agente.responder("mensaje 1");
    await agente.responder("mensaje 2");

    const segunda = llamadas[1];
    const mensajes = segunda.messages as any[];
    expect(mensajes.filter((m) => m.role === "user").map((m) => m.content)).toEqual([
      "mensaje 1",
      "mensaje 2",
    ]);
  });

  it("las sesiones de kioscos distintos no se mezclan", async () => {
    respuestas.push(texto("soy el kiosco A"), texto("soy el kiosco B"));

    await new Agente({ dominio, sessionId: "A", canal: "kiosco" }).responder("hola");
    await new Agente({ dominio, sessionId: "B", canal: "kiosco" }).responder("hola");

    const guardadoB = await cargarSesion("inventario", "B");
    expect(guardadoB!.map((m) => m.role)).toEqual(["system", "user", "assistant"]);
    expect(guardadoB![1].content).toBe("hola");
  });

  it("marca escalado=true cuando el modelo deriva a un humano", async () => {
    respuestas.push(toolCall("1", "escalar_a_humano", { motivo: "reclamo" }));
    respuestas.push(texto("Te paso con alguien del equipo"));

    const agente = new Agente({ dominio, sessionId: "kiosco-5", canal: "kiosco" });
    const salida = await agente.responder("quiero reclamar");

    expect(salida.escalado).toBe(true);
  });

  it("corta el loop y deriva si el modelo nunca termina", async () => {
    for (let i = 0; i < 5; i++) {
      respuestas.push(toolCall(`c${i}`, "consultar_catalogo", {}));
    }

    const agente = new Agente({ dominio, sessionId: "kiosco-6", canal: "kiosco", maxIteraciones: 3 });
    const salida = await agente.responder("loop");

    expect(create).toHaveBeenCalledTimes(3);
    expect(salida.escalado).toBe(true);
    expect(salida.respuesta).toMatch(/derivo/);
  });

  it("avisa cuando el modelo devuelve una respuesta vacia", async () => {
    respuestas.push({ crudo: true, choices: [] });

    const agente = new Agente({ dominio, sessionId: "kiosco-7", canal: "kiosco" });
    const salida = await agente.responder("hola?");

    expect(salida.respuesta).toMatch(/problema/);
  });

  it("los errores de una tool vuelven al modelo como observacion, no cortan", async () => {
    respuestas.push(toolCall("1", "registrar_venta", { items: [{ producto: "K001", cantidad: 1 }] }));
    respuestas.push(texto("Falta la confirmacion"));

    const agente = new Agente({ dominio, sessionId: "kiosco-8", canal: "kiosco" });
    const salida = await agente.responder("vendo una gaseosa");

    const segunda = llamadas[1];
    const ultimo = segunda.messages[segunda.messages.length - 1];
    expect(JSON.parse(ultimo.content).ok).toBe(false);
    expect(salida.respuesta).toBe("Falta la confirmacion");

    const ventas = await query("SELECT COUNT(*)::text AS n FROM ventas");
    expect(Number(ventas[0].n)).toBe(0);
  });

  it("reiniciar deja solo el system prompt", async () => {
    respuestas.push(texto("hola"));
    const agente = new Agente({ dominio, sessionId: "kiosco-9", canal: "kiosco" });
    await agente.responder("mensaje");
    await agente.reiniciar();

    const guardado = await cargarSesion("inventario", "kiosco-9");
    expect(guardado).toEqual([{ role: "system", content: "system prompt de test" }]);
  });

  it("expone el saludo del dominio para el primer mensaje", () => {
    const agente = new Agente({ dominio, sessionId: "kiosco-10", canal: "kiosco" });
    expect(agente.saludo()).toBe("hola");
  });
});
