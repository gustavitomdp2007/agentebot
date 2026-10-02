import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { Agente } from "../src/core/agent";
import { crearCanalSalidaUrl, crearCanalWeb, obtenerCanal, secretoValido } from "../src/core/channel";
import { crearServidor } from "../src/core/server";
import { Dominio } from "../src/core/types";

const respuestas: Record<string, unknown>[] = [];
const llamadas: any[] = [];
const create = vi.fn((args: any) => {
  llamadas.push({ ...args, messages: [...(args?.messages || [])] });
  return Promise.resolve({ choices: [{ message: respuestas.shift() || { content: "ok" } }] });
});

vi.mock("../src/core/client", () => ({
  obtenerCliente: () => ({ chat: { completions: { create } } }),
  obtenerModelo: () => "modelo-test",
}));

const dominio: Dominio = {
  id: "inventario",
  nombre: "test",
  descripcion: "dominio de prueba",
  prompt: () => "prompt de test",
  tools: [],
  migraciones: [],
};

const app = crearServidor({ dominio, canal: crearCanalWeb() });

beforeEach(() => {
  respuestas.length = 0;
  create.mockClear();
  llamadas.length = 0;
  delete process.env.WEBHOOK_SECRET;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("servidor HTTP", () => {
  it("GET /health informa estado y dominio", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, servicio: "agentebot", dominio: "inventario" });
  });

  it("GET /dominio describe el dominio y sus tools", async () => {
    const appConTools = crearServidor({
      dominio: { ...dominio, tools: [crearServidorTool()] },
      canal: crearCanalWeb(),
    });
    const res = await request(appConTools).get("/dominio");
    expect(res.body.tools).toEqual(["consultar_stock"]);
  });

  it("POST /webhook responde con la respuesta del agente", async () => {
    respuestas.push({ content: "Hola! Hay 48 unidades." });

    const res = await request(app)
      .post("/webhook")
      .send({ from: "kiosco-1", message: "cuanto hay de gaseosa?" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      ok: true,
      from: "kiosco-1",
      respuesta: "Hola! Hay 48 unidades.",
    });
  });

  it("POST /webhook acepta sessionId y session_id", async () => {
    respuestas.push({ content: "a" }, { content: "b" });
    await request(app).post("/webhook").send({ sessionId: "k", message: "hola" });
    const res = await request(app).post("/webhook").send({ session_id: "k2", message: "hola" });
    expect(res.body.ok).toBe(true);
  });

  it("POST /webhook rechaza payload incompleto con 400", async () => {
    expect((await request(app).post("/webhook").send({ message: "hola" })).status).toBe(400);
    expect((await request(app).post("/webhook").send({ from: "k" })).status).toBe(400);
    expect((await request(app).post("/webhook").send({ from: " ", message: " " })).status).toBe(400);
  });

  it("POST /webhook corta el historial si el agente explota", async () => {
    create.mockImplementationOnce(() => Promise.reject(new Error("modelo caido")));

    const res = await request(app).post("/webhook").send({ from: "k", message: "hola" });

    expect(res.status).toBe(500);
    expect(res.body.ok).toBe(false);
  });

  it("POST /reset limpia la sesion", async () => {
    respuestas.push({ content: "primera" }, { content: "segunda" });
    await request(app).post("/webhook").send({ from: "kiosco-1", message: "hola" });

    const res = await request(app).post("/reset").send({ from: "kiosco-1" });
    expect(res.status).toBe(200);

    await request(app).post("/webhook").send({ from: "kiosco-1", message: "hola" });
    const segunda = llamadas[1];
    expect((segunda.messages as any[]).filter((m) => m.role === "user")).toHaveLength(1);
  });

  it("POST /reset sin sesion devuelve 400", async () => {
    expect((await request(app).post("/reset").send({})).status).toBe(400);
  });

  it("exige el secreto cuando WEBHOOK_SECRET esta configurado", async () => {
    process.env.WEBHOOK_SECRET = "s3cr3t";

    const sinSecreto = await request(app)
      .post("/webhook")
      .send({ from: "k", message: "hola" });
    expect(sinSecreto.status).toBe(401);

    const conSecreto = await request(app)
      .post("/webhook")
      .set("x-webhook-secret", "s3cr3t")
      .send({ from: "k", message: "hola" });
    expect(conSecreto.status).toBe(200);
  });

  it("ruta inexistente devuelve 404 en JSON", async () => {
    const res = await request(app).get("/no-existe");
    expect(res.status).toBe(404);
    expect(res.body.ok).toBe(false);
  });
});

describe("canales", () => {
  it("web normaliza from y message", () => {
    const canal = crearCanalWeb();
    expect(canal.normalizar({ from: "  k1 ", message: " hola " })).toEqual({
      sessionId: "k1",
      texto: "hola",
      usuario: undefined,
    });
    expect(canal.normalizar({ from: "k1" })).toBeNull();
    expect(canal.normalizar({})).toBeNull();
  });

  it("salida-url entrega la respuesta por HTTP y no por el body", async () => {
    const fetchSpy = vi.spyOn(global, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
    } as Response);

    const canal = crearCanalSalidaUrl();
    const mensaje = canal.normalizar({
      from: "k1",
      message: "hola",
      respuesta_url: "https://ejemplo.test/respuesta",
    })!;

    await canal.entregar(mensaje, "respuesta del bot");

    expect(fetchSpy).toHaveBeenCalledOnce();
    const [url, opciones] = fetchSpy.mock.calls[0] as [string, any];
    expect(url).toBe("https://ejemplo.test/respuesta");
    expect(JSON.parse(opciones.body).texto).toBe("respuesta del bot");
  });

  it("si la entrega por HTTP falla, la respuesta vuelve igual en el body", async () => {
    vi.spyOn(global, "fetch").mockRejectedValue(new Error("sin red"));

    const entregado: string[] = [];
    const canal = crearCanalSalidaUrl();
    const mensaje = canal.normalizar({
      from: "k1",
      message: "hola",
      respuesta_url: "https://ejemplo.test/respuesta",
    })!;

    await canal.entregar(mensaje, "respuesta del bot", async (t) => {
      entregado.push(t);
    });

    expect(entregado).toEqual(["respuesta del bot"]);
  });

  it("obtenerCanal devuelve canales conocidos y falla con los desconocidos", () => {
    expect(obtenerCanal("web").nombre).toBe("web");
    expect(obtenerCanal("salida-url").nombre).toBe("salida-url");
    expect(() => obtenerCanal("telegram")).toThrow(/desconocido/);
  });

  it("secretoValido sin secreto configurado siempre pasa", () => {
    expect(secretoValido(undefined)).toBe(true);
  });

  it("secretoValido rechaza longitudes distintas sin lanzar", () => {
    process.env.WEBHOOK_SECRET = "abcd";
    expect(secretoValido("ab")).toBe(false);
    expect(secretoValido("abcde")).toBe(false);
    expect(secretoValido("abcd")).toBe(true);
  });
});

describe("crearServidor con agente inyectado", () => {
  it("permite testear sin tocar el modelo", async () => {
    const responder = vi.fn().mockResolvedValue({
      respuesta: "respuesta fake",
      sessionId: "k1",
      iteraciones: 1,
      toolsUsadas: ["consultar_stock"],
      escalado: false,
    });
    const appInyectado = crearServidor({
      dominio,
      canal: crearCanalWeb(),
      crearAgente: ((sessionId: string) => ({ responder }) as unknown) as (
        s: string
      ) => Agente,
    });

    const res = await request(appInyectado)
      .post("/webhook")
      .send({ from: "k1", message: "hola" });

    expect(res.body.respuesta).toBe("respuesta fake");
    expect(res.body.tools).toEqual(["consultar_stock"]);
    expect(responder).toHaveBeenCalledWith("hola");
  });
});

function crearServidorTool() {
  return {
    definition: {
      type: "function" as const,
      function: {
        name: "consultar_stock",
        description: "stock",
        parameters: { type: "object" as const, properties: {}, required: [] },
      },
    },
    execute: () => "{}",
  };
}
