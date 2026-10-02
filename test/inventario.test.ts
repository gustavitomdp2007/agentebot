import { beforeEach, describe, expect, it } from "vitest";
import { query } from "../src/core/db";
import { RegistroDeTools } from "../src/core/registry";
import { TOOLS_INVENTARIO } from "../src/domains/inventario/tools";
import { seedInventario } from "../src/domains/inventario/seed";

const registro = new RegistroDeTools(TOOLS_INVENTARIO);
const ctx = { sessionId: "kiosco-1", canal: "kiosco" };

const correr = async (tool: string, args: Record<string, unknown> = {}) =>
  JSON.parse(await registro.ejecutar(tool, args, ctx));

async function stockDe(sku: string): Promise<number> {
  const filas = await query<{ stock: number }>("SELECT stock FROM productos WHERE sku = $1", [sku]);
  return filas[0].stock;
}

async function cantidadVentas(): Promise<number> {
  const filas = await query<{ n: string }>("SELECT COUNT(*)::text AS n FROM ventas");
  return Number(filas[0].n);
}

beforeEach(async () => {
  await seedInventario();
});

describe("dominio inventario", () => {
  it("seed carga el catalogo de prueba", async () => {
    const filas = await query<{ n: string }>("SELECT COUNT(*)::text AS n FROM productos");
    expect(Number(filas[0].n)).toBe(10);
  });

  it("consultar_stock resuelve por nombre y por sku", async () => {
    const porNombre = await correr("consultar_stock", { producto: "Gaseosa 500ml" });
    expect(porNombre.ok).toBe(true);
    expect(porNombre.producto.sku).toBe("K001");
    expect(porNombre.stock_disponible).toBe(48);
    expect(porNombre.producto.precio_centavos).toBe(120000);

    const porSku = await correr("consultar_stock", { producto: "k001", cantidad: 3 });
    expect(porSku.alcanza).toBe(true);
    expect(porSku.total_estimado).toBe("$3.600,00");
  });

  it("consultar_stock responde Stock insuficiente=false sinodalizar", async () => {
    const r = await correr("consultar_stock", { producto: "K001", cantidad: 99 });
    expect(r.alcanza).toBe(false);
  });

  it("consultar_stock sugiere productos parecidos cuando no existe", async () => {
    const r = await correr("consultar_stock", { producto: "gaseosa" });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/No existe el producto/);
    expect(r.error).toMatch(/Gaseosa 500ml/);
  });

  it("buscar_productos filtra por termino y respeta el limite", async () => {
    const todas = await correr("buscar_productos", {});
    expect(todas.cantidad).toBe(10);

    const filtradas = await correr("buscar_productos", { termino: "bebida", limite: 5 });
    expect(filtradas.cantidad).toBe(3);
    expect(filtradas.productos[0].categoria).toBe("Bebidas");

    expect((await correr("buscar_productos", { limite: 0 })).ok).toBe(false);
  });

  it("registrar_venta exige confirmacion explicita y no toca el stock", async () => {
    const r = await correr("registrar_venta", {
      items: [{ producto: "K001", cantidad: 2 }],
    });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/confirmacion/i);
    expect(await stockDe("K001")).toBe(48);
    expect(await cantidadVentas()).toBe(0);
  });

  it("registrar_venta descuenta stock, guarda venta y movimiento", async () => {
    const r = await correr("registrar_venta", {
      items: [{ producto: "K001", cantidad: 2 }],
      confirmado: true,
    });

    expect(r.ok).toBe(true);
    expect(r.total_centavos).toBe(240000);
    expect(r.total).toBe("$2.400,00");
    expect(await stockDe("K001")).toBe(46);
    expect(await cantidadVentas()).toBe(1);

    const detalle = await query("SELECT * FROM detalle_venta WHERE venta_id = $1", [r.venta_id]);
    expect(detalle).toHaveLength(1);

    const movimientos = await query("SELECT * FROM movimientos_stock WHERE referencia = $1", [
      `venta:${r.venta_id}`,
    ]);
    expect(movimientos).toHaveLength(1);
    expect(movimientos[0].cantidad).toBe(-2);
  });

  it("registrar_venta usa el precio de la base, no el que manda el modelo", async () => {
    const r = await correr("registrar_venta", {
      items: [{ producto: "K001", cantidad: 1, precio_unitario_centavos: 1 }],
      confirmado: true,
    });
    expect(r.total_centavos).toBe(120000);
  });

  it("registrar_venta rechaza stock insuficiente sin registrar nada", async () => {
    const r = await correr("registrar_venta", {
      items: [{ producto: "K001", cantidad: 1000 }],
      confirmado: true,
    });

    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Stock insuficiente/);
    expect(await stockDe("K001")).toBe(48);
    expect(await cantidadVentas()).toBe(0);
  });

  it("registrar_venta es todo o nada: un item sin stock revierte el otro", async () => {
    const r = await correr("registrar_venta", {
      items: [
        { producto: "K001", cantidad: 2 },
        { producto: "K003", cantidad: 100 },
      ],
      confirmado: true,
    });

    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/Stock insuficiente de Cerveza/);
    expect(await stockDe("K001")).toBe(48);
    expect(await stockDe("K003")).toBe(6);
    expect(await cantidadVentas()).toBe(0);
  });

  it("no deja el stock en negativo bajo ventas concurrentes", async () => {
    await query("UPDATE productos SET stock = 5 WHERE sku = 'K001'");

    const ventas = await Promise.all(
      Array.from({ length: 5 }, () =>
        correr("registrar_venta", {
          items: [{ producto: "K001", cantidad: 2 }],
          confirmado: true,
        })
      )
    );

    const exitosas = ventas.filter((v) => v.ok).length;
    expect(exitosas).toBe(2);
    expect(await stockDe("K001")).toBe(1);
    expect(await cantidadVentas()).toBe(2);
  });

  it("registrar_venta valida la forma de los items", async () => {
    expect((await correr("registrar_venta", { items: [], confirmado: true })).ok).toBe(false);
    expect(
      (await correr("registrar_venta", { items: [{ producto: "K001" }], confirmado: true })).ok
    ).toBe(false);
    expect(
      (await correr("registrar_venta", { items: [{ producto: "K001", cantidad: 0 }], confirmado: true }))
        .ok
    ).toBe(false);
  });

  it("reponer_stock exige confirmacion y suma unidades", async () => {
    const sinConfirmar = await correr("reponer_stock", { producto: "K001", cantidad: 10 });
    expect(sinConfirmar.ok).toBe(false);
    expect(await stockDe("K001")).toBe(48);

    const r = await correr("reponer_stock", {
      producto: "K001",
      cantidad: 12,
      stock_minimo: 20,
      nota: "lote lunes",
      confirmado: true,
    });

    expect(r.ok).toBe(true);
    expect(r.stock_actual).toBe(60);
    expect(r.stock_minimo).toBe(20);
    expect(await stockDe("K001")).toBe(60);

    const movs = await query("SELECT * FROM movimientos_stock WHERE tipo = 'reposicion'");
    expect(movs).toHaveLength(1);
    expect(movs[0].nota).toBe("lote lunes");
  });

  it("listar_stock_bajo marca los que hay que reponer", async () => {
    const r = await correr("listar_stock_bajo");
    const skus = r.productos.map((p: any) => p.sku);
    expect(skus).toContain("K003");
    expect(skus).toContain("P010");
    expect(skus).not.toContain("K002");
    for (const p of r.productos) expect(p.stock).toBeLessThanOrEqual(p.stock_minimo);
  });

  it("consultar_ventas resume el dia", async () => {
    await correr("registrar_venta", {
      items: [
        { producto: "K001", cantidad: 2 },
        { producto: "P010", cantidad: 1 },
      ],
      confirmado: true,
    });

    const r = await correr("consultar_ventas", {});
    expect(r.ventas).toBe(1);
    expect(r.unidades_vendidas).toBe(3);
    expect(r.total_centavos).toBe(240000 + 450000);
    expect(r.por_producto[0].producto).toBe("Pan lactal 400g");
    expect(r.ultimas_ventas[0].items).toBe(2);
  });

  it("consultar_ventas filtra por session_id", async () => {
    await correr("registrar_venta", {
      items: [{ producto: "K001", cantidad: 1 }],
      confirmado: true,
    });

    const r = await correr("consultar_ventas", { session_id: "otro-kiosco" });
    expect(r.ventas).toBe(0);
    expect(r.total_centavos).toBe(0);
  });

  it("consultar_ventas rechaza fechas invalidas", async () => {
    expect((await correr("consultar_ventas", { fecha: "ayer" })).ok).toBe(false);
  });

  it("consultar_movimientos muestra el historial del producto", async () => {
    await correr("registrar_venta", {
      items: [{ producto: "K001", cantidad: 2 }],
      confirmado: true,
    });
    await correr("reponer_stock", { producto: "K001", cantidad: 5, confirmado: true });

    const r = await correr("consultar_movimientos", { producto: "K001" });
    expect(r.stock_actual).toBe(51);
    expect(r.movimientos.map((m: any) => m.tipo)).toEqual(["reposicion", "venta"]);
  });

  it("consultar_catalogo resume productos y valor de stock", async () => {
    const r = await correr("consultar_catalogo", {});
    expect(r.productos_activos).toBe(10);
    expect(r.productos_stock_bajo).toBeGreaterThan(0);
    expect(r.valor_stock).toMatch(/^\$/);
  });

  it("escalar_a_humano esta disponible en el dominio", async () => {
    const r = await correr("escalar_a_humano", { motivo: "pedido grande al por mayor" });
    expect(r.escalado).toBe(true);
  });
});
