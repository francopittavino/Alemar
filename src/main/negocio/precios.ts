import type { DatabaseSync } from 'node:sqlite'

export interface ConfigPrecios {
  recargoLista: number // % de lista sobre contado
  redondeo: number // redondear hacia arriba a este múltiplo
  cuotas: number
  validezPresupuesto: number
}

export function leerConfig<T>(db: DatabaseSync, clave: string): T {
  const fila = db.prepare('SELECT valor FROM config WHERE clave = ?').get(clave) as { valor: string } | undefined
  if (!fila) throw new Error(`Falta la configuración "${clave}"`)
  return JSON.parse(fila.valor) as T
}

export const redondear = (n: number, paso: number): number => Math.ceil(n / paso - 1e-9) * paso
export const r2 = (n: number): number => Math.round(n * 100) / 100

interface FilaPrecio {
  id: number
  costo: number | null
  iva: number
  margen: number | null
  margen_categoria: number | null
  precio_fijo: number | null
  es_combo: number
}

/** Precio contado con IVA de un producto (o null si no se puede calcular). */
export function precioContado(db: DatabaseSync, cfg: ConfigPrecios, productoId: number): number | null {
  const p = db
    .prepare(
      `SELECT p.id, p.costo, p.iva, p.margen, c.margen AS margen_categoria, p.precio_fijo, p.es_combo
       FROM productos p LEFT JOIN categorias c ON c.id = p.categoria_id WHERE p.id = ?`
    )
    .get(productoId) as FilaPrecio | undefined
  if (!p) return null
  if (p.es_combo) {
    const partes = db.prepare('SELECT producto_id, cantidad FROM combo_items WHERE combo_id = ?').all(p.id) as {
      producto_id: number
      cantidad: number
    }[]
    let total = 0
    for (const x of partes) {
      const v = precioContado(db, cfg, x.producto_id)
      if (v == null) return null
      total += v * x.cantidad
    }
    return total
  }
  return calcularContado(cfg, p)
}

/** Precio contado de un producto simple a partir de sus datos (sin leer la base). */
export function calcularContado(
  cfg: ConfigPrecios,
  p: { costo: number | null; iva: number; margen: number | null; margen_categoria: number | null; precio_fijo: number | null }
): number | null {
  if (p.precio_fijo != null) return p.precio_fijo
  const margen = p.margen ?? p.margen_categoria
  if (p.costo == null || margen == null) return null
  return redondear(p.costo * (1 + p.iva / 100) * (1 + margen / 100), cfg.redondeo)
}

/** Contado que corresponde a un precio de lista (el inverso de precioLista, al múltiplo de redondeo). */
export function contadoDesdeLista(cfg: ConfigPrecios, lista: number): number {
  const base = Math.floor(lista / (1 + cfg.recargoLista / 100) / cfg.redondeo) * cfg.redondeo
  for (const c of [base, base + cfg.redondeo, base - cfg.redondeo]) if (c > 0 && precioLista(cfg, c) === lista) return c
  return Math.round(lista / (1 + cfg.recargoLista / 100) / cfg.redondeo) * cfg.redondeo
}

export const precioLista = (cfg: ConfigPrecios, contado: number): number =>
  redondear(contado * (1 + cfg.recargoLista / 100), cfg.redondeo)

export const valorCuota = (cfg: ConfigPrecios, lista: number): number => Math.ceil(lista / cfg.cuotas)

/** Stock actual: inicial + compras/ajustes − ventas (no cuenta anuladas). null = sin contar. */
export function stockActual(db: DatabaseSync, productoId: number): number | null {
  const p = db.prepare('SELECT stock_inicial, es_combo FROM productos WHERE id = ?').get(productoId) as
    | { stock_inicial: number | null; es_combo: number }
    | undefined
  if (!p) return null
  if (p.es_combo) {
    const partes = db.prepare('SELECT producto_id, cantidad FROM combo_items WHERE combo_id = ?').all(productoId) as {
      producto_id: number
      cantidad: number
    }[]
    let min = Infinity
    for (const x of partes) {
      const s = stockActual(db, x.producto_id)
      if (s == null) return null
      min = Math.min(min, Math.floor(s / x.cantidad))
    }
    return partes.length ? min : null
  }
  if (p.stock_inicial == null) return null
  const mov = db
    .prepare(
      // Movimientos propios + los de los combos que lo incluyen (vender un combo descuenta sus componentes).
      `SELECT COALESCE(SUM(CASE o.tipo WHEN 'venta' THEN -m.cant ELSE m.cant END), 0) AS m
       FROM (
         SELECT i.operacion_id, i.cantidad AS cant FROM operacion_items i WHERE i.producto_id = ?
         UNION ALL
         SELECT i.operacion_id, i.cantidad * ci.cantidad FROM operacion_items i
           JOIN combo_items ci ON ci.combo_id = i.producto_id WHERE ci.producto_id = ?
       ) m JOIN operaciones o ON o.id = m.operacion_id
       WHERE o.anulada = 0 AND o.tipo IN ('venta','compra','ajuste_stock')`
    )
    .get(productoId, productoId) as { m: number }
  return r2(p.stock_inicial + mov.m)
}
