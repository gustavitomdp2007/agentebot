import { describe, expect, it } from "vitest";
import {
  centavos,
  fechaISO,
  formatearMoneda,
  horaHHMM,
  hoyISO,
  enteroPositivo,
  listaDeTexto,
  noVacio,
  objeto,
} from "../src/core/validators";

describe("validators", () => {
  it("noVacio recorta y rechaza vacios", () => {
    expect(noVacio("  hola  ", "el nombre")).toBe("hola");
    expect(() => noVacio("   ", "el nombre")).toThrow(/Falta el nombre/);
    expect(() => noVacio(undefined, "el nombre")).toThrow(/Falta el nombre/);
  });

  it("enteroPositivo acepta numeros y strings numericos", () => {
    expect(enteroPositivo(3, "cantidad")).toBe(3);
    expect(enteroPositivo("3", "cantidad")).toBe(3);
    expect(() => enteroPositivo(0, "cantidad")).toThrow();
    expect(() => enteroPositivo(-1, "cantidad")).toThrow();
    expect(() => enteroPositivo(1.5, "cantidad")).toThrow();
  });

  it("fechaISO valida el formato y el calendario", () => {
    expect(fechaISO("2026-09-02")).toBe("2026-09-02");
    expect(() => fechaISO("2026-13-01")).toThrow();
    expect(() => fechaISO("2026-02-30")).toThrow();
    expect(() => fechaISO("02/09/2026")).toThrow();
  });

  it("horaHHMM valida 24h", () => {
    expect(horaHHMM("09:30")).toBe("09:30");
    expect(() => horaHHMM("24:00")).toThrow();
    expect(() => horaHHMM("9:30")).toThrow();
  });

  it("listaDeTexto exige lista no vacia", () => {
    expect(listaDeTexto(["a", " b "], "nombres")).toEqual(["a", "b"]);
    expect(() => listaDeTexto([], "nombres")).toThrow(/al menos 1/);
    expect(() => listaDeTexto("a", "nombres")).toThrow(/debe ser una lista/);
  });

  it("objeto rechaza arrays y null", () => {
    expect(objeto({ a: 1 }, "item")).toEqual({ a: 1 });
    expect(() => objeto([], "item")).toThrow(/debe ser un objeto/);
  });

  it("centavos exige enteros y piso configurable", () => {
    expect(centavos(1250, "precio")).toBe(1250);
    expect(centavos("1250.4", "precio")).toBe(1250);
    expect(() => centavos(1250.5, "precio")).toThrow();
    expect(() => centavos(-1, "precio", 1)).toThrow();
  });

  it("formatearMoneda maneja negativos y centavos", () => {
    expect(formatearMoneda(1250)).toBe("$12,50");
    expect(formatearMoneda(0)).toBe("$0,00");
    expect(formatearMoneda(-500)).toBe("-$5,00");
  });

  it("hoyISO devuelve la fecha local YYYY-MM-DD", () => {
    expect(hoyISO(new Date(2026, 8, 2))).toBe("2026-09-02");
  });
});
