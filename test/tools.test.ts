import { describe, expect, it } from "vitest";
import { RegistroDeTools } from "../src/core/registry";
import { crearTool, crearToolEscalar } from "../src/core/tools";
import { ToolContext } from "../src/core/types";

const ctx: ToolContext = { sessionId: "s1", canal: "web" };
const parse = (s: string) => JSON.parse(s);

describe("crearTool", () => {
  it("arma la definicion OpenAI-compatible", async () => {
    const tool = crearTool({
      nombre: "saludar",
      descripcion: "saluda",
      propiedades: { nombre: { type: "string" } },
      requeridos: ["nombre"],
      ejecutar: () => JSON.stringify({ ok: true }),
    });

    expect(tool.definition).toEqual({
      type: "function",
      function: {
        name: "saludar",
        description: "saluda",
        parameters: {
          type: "object",
          properties: { nombre: { type: "string" } },
          required: ["nombre"],
        },
      },
    });
  });

  it("confirmacion agrega el flag obligatorio y bloquea la ejecucion", async () => {
    let ejecutada = false;
    const tool = crearTool({
      nombre: "borrar",
      descripcion: "borra",
      confirmacion: "Falta confirmar con el cliente.",
      ejecutar: () => {
        ejecutada = true;
        return JSON.stringify({ ok: true });
      },
    });

    expect(tool.definition.function.parameters.required).toContain("confirmado");
    expect(tool.definition.function.parameters.properties.confirmado).toBeTruthy();

    const sinConfirmar = parse(await tool.execute({}, ctx));
    expect(sinConfirmar.ok).toBe(false);
    expect(sinConfirmar.error).toBe("Falta confirmar con el cliente.");
    expect(ejecutada).toBe(false);

    const confirmado = parse(await tool.execute({ confirmado: true }, ctx));
    expect(confirmado.ok).toBe(true);
    expect(ejecutada).toBe(true);
  });

  it("un flag confirmado en string no cuenta como confirmacion", async () => {
    const tool = crearTool({
      nombre: "cobrar",
      descripcion: "cobrar",
      confirmacion: "Falta confirmar.",
      ejecutar: () => JSON.stringify({ ok: true }),
    });
    const r = parse(await tool.execute({ confirmado: "true" }, ctx));
    expect(r.ok).toBe(false);
  });

  it("convierte excepciones de validar/ejecutar en error para el modelo", async () => {
    const tool = crearTool({
      nombre: "reventar",
      descripcion: "falla siempre",
      validar: () => {
        throw new Error("dato invalido");
      },
      ejecutar: () => {
        throw new Error("boom");
      },
    });
    expect(parse(await tool.execute({}, ctx)).error).toBe("dato invalido");

    const sinValidar = crearTool({
      nombre: "reventar2",
      descripcion: "falla siempre",
      ejecutar: () => {
        throw new Error("boom");
      },
    });
    expect(parse(await sinValidar.execute({}, ctx)).error).toBe("boom");
  });
});

describe("crearToolEscalar", () => {
  it("devuelve escalado=true para que el canal lo sepa", async () => {
    const r = parse(await crearToolEscalar().execute({ motivo: "reclamo" }, ctx));
    expect(r.ok).toBe(true);
    expect(r.escalado).toBe(true);
  });

  it("exige motivo", async () => {
    expect(parse(await crearToolEscalar().execute({}, ctx)).ok).toBe(false);
  });
});

describe("RegistroDeTools", () => {
  const a = crearTool({ nombre: "a", descripcion: "", ejecutar: () => "a" });
  const b = crearTool({ nombre: "b", descripcion: "", ejecutar: () => "b" });

  it("rechaza tools duplicadas", () => {
    const registro = new RegistroDeTools([a]);
    expect(() => registro.registrar(a)).toThrow(/duplicada/);
  });

  it("devuelve error controlado ante tool desconocida", async () => {
    const registro = new RegistroDeTools([a, b]);
    const r = parse(await registro.ejecutar("zzz", {}, ctx));
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/desconocida/);
  });

  it("expone las definiciones para el loop", () => {
    const registro = new RegistroDeTools([a, b]);
    expect(registro.nombres()).toEqual(["a", "b"]);
    expect(registro.definiciones()).toHaveLength(2);
  });
});
