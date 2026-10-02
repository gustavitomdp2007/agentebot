import { describe, expect, it } from "vitest";
import { cargarSesion, borrarSesion, guardarSesion, listarSesiones } from "../src/core/sessions";
import { ChatMessage } from "../src/core/types";

const msg = (content: string): ChatMessage[] => [{ role: "system", content }];

describe("sesiones", () => {
  it("guarda, lee y sobreescribe", async () => {
    await guardarSesion("inventario", "kiosco-1", msg("hola"));
    expect(await cargarSesion("inventario", "kiosco-1")).toEqual(msg("hola"));

    await guardarSesion("inventario", "kiosco-1", msg("chau"));
    expect((await cargarSesion("inventario", "kiosco-1"))![0].content).toBe("chau");
  });

  it("aisla sesiones de dominios distintos con el mismo id", async () => {
    await guardarSesion("inventario", "compartido", msg("inventario"));
    await guardarSesion("otro", "compartido", msg("otro"));

    expect((await cargarSesion("inventario", "compartido"))![0].content).toBe("inventario");
    expect((await cargarSesion("otro", "compartido"))![0].content).toBe("otro");
  });

  it("devuelve null para sesiones inexistentes", async () => {
    expect(await cargarSesion("inventario", "nope")).toBeNull();
  });

  it("borra una sesion puntual sin tocar las demas", async () => {
    await guardarSesion("inventario", "a", msg("a"));
    await guardarSesion("inventario", "b", msg("b"));

    await borrarSesion("inventario", "a");

    expect(await cargarSesion("inventario", "a")).toBeNull();
    expect(await cargarSesion("inventario", "b")).toEqual(msg("b"));
  });

  it("lista las sesiones de un dominio", async () => {
    await guardarSesion("inventario", "a", msg("a"));
    await guardarSesion("inventario", "b", msg("b"));
    await guardarSesion("otro", "c", msg("c"));

    const ids = await listarSesiones("inventario");
    expect(ids.sort()).toEqual(["a", "b"]);
  });
});
