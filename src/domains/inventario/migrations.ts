import { Migracion } from "../../core/types";

// Cada migracion corre una sola vez (se registran en `_migraciones`). Para
// cambiar el schema en el futuro: agregar una migracion nueva al final de la
// lista, nunca editar una que ya se aplico.
export const MIGRACIONES: Migracion[] = [
  {
    nombre: "0001_productos_ventas",
    sql: `
      CREATE TABLE productos (
        id SERIAL PRIMARY KEY,
        sku TEXT NOT NULL UNIQUE,
        nombre TEXT NOT NULL,
        categoria TEXT,
        precio_centavos INTEGER NOT NULL CHECK (precio_centavos >= 0),
        stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
        stock_minimo INTEGER NOT NULL DEFAULT 0 CHECK (stock_minimo >= 0),
        activo BOOLEAN NOT NULL DEFAULT TRUE,
        creado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
        actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
      );

      CREATE TABLE ventas (
        id SERIAL PRIMARY KEY,
        fecha TEXT NOT NULL,
        canal TEXT NOT NULL DEFAULT 'kiosco',
        session_id TEXT,
        total_centavos INTEGER NOT NULL,
        creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
      );

      CREATE TABLE detalle_venta (
        id SERIAL PRIMARY KEY,
        venta_id INTEGER NOT NULL REFERENCES ventas(id) ON DELETE CASCADE,
        producto_id INTEGER NOT NULL REFERENCES productos(id),
        cantidad INTEGER NOT NULL CHECK (cantidad > 0),
        precio_unitario_centavos INTEGER NOT NULL,
        subtotal_centavos INTEGER NOT NULL
      );

      CREATE TABLE movimientos_stock (
        id SERIAL PRIMARY KEY,
        producto_id INTEGER NOT NULL REFERENCES productos(id),
        tipo TEXT NOT NULL CHECK (tipo IN ('venta', 'reposicion', 'ajuste')),
        cantidad INTEGER NOT NULL,
        referencia TEXT,
        nota TEXT,
        creado_en TIMESTAMPTZ NOT NULL DEFAULT now()
      );

      CREATE INDEX idx_ventas_fecha ON ventas(fecha);
      CREATE INDEX idx_movimientos_producto ON movimientos_stock(producto_id, creado_en DESC);
    `,
  },
];
