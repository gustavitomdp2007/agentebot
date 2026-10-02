export interface Producto {
  id: number;
  sku: string;
  nombre: string;
  categoria: string | null;
  precio_centavos: number;
  stock: number;
  stock_minimo: number;
  activo: boolean;
}

export interface ItemVenta {
  producto_id: number;
  sku: string;
  nombre: string;
  cantidad: number;
  precio_unitario_centavos: number;
  subtotal_centavos: number;
}

export interface Venta {
  id: number;
  fecha: string;
  canal: string;
  session_id: string | null;
  total_centavos: number;
  items: ItemVenta[];
}

export interface MovimientoStock {
  id: number;
  producto_id: number;
  tipo: "venta" | "reposicion" | "ajuste";
  cantidad: number;
  referencia: string | null;
  nota: string | null;
  creado_en: string;
}

export interface ProductoRef {
  producto: string;
  cantidad: number;
}
