// Actualización de precios desde listas de proveedores (o el catálogo propio) y aumentos en masa.
// Todo se hace en dos pasos: un plan que muestra qué cambia (sin tocar nada) y la aplicación,
// que vuelve a calcular el plan y guarda solo las filas que el usuario dejó marcadas.
import type { DatabaseSync } from 'node:sqlite'
import type { Campo, Tabla } from '../importacion/leer'
import { calcularContado, contadoDesdeLista, leerConfig, r2, redondear, type ConfigPrecios } from './precios'
import { leerNumero, norm, normCodigo } from './texto'

export interface OpcionesImportacion {
  mapeo: Partial<Record<Campo, number>>
  /** Crear los productos que no están (el catálogo propio); en las listas de proveedores suele ir apagado. */
  crearNuevos: boolean
  /** Pisar nombre, categoría y marca de los productos que ya existen. */
  actualizarDatos: boolean
  proveedorId: number | null
  /** % de descuento que el proveedor le hace al negocio sobre su lista. */
  bonificacion: number
  /** Los costos de la lista traen IVA incluido. */
  costoConIva: boolean
  /** Si cambia el costo de un producto con precio fijo: subir el precio en la misma proporción o dejarlo. */
  precioFijo: 'escalar' | 'mantener'
  /** Categoría para los productos nuevos que no traen una. */
  categoria: string | null
  marca: string | null
}

export type Accion = 'crear' | 'actualizar' | 'igual' | 'omitir'

export interface FilaPlan {
  fila: number // índice en la tabla
  codigo: string | null
  nombre: string
  productoId: number | null
  accion: Accion
  motivo?: string
  costo: [number | null, number | null]
  contado: [number | null, number | null]
  /** Variación % del precio contado (null si no hay antes o después). */
  variacion: number | null
  datos: string[] // otros cambios (nombre, categoría, marca)
  /** El precio contado queda por debajo del costo con IVA. */
  bajoCosto?: boolean
}

export interface Plan {
  filas: FilaPlan[]
  resumen: Record<Accion, number> & { suben: number; bajan: number; bajoCosto: number }
}

interface Producto {
  id: number
  codigo: string | null
  codigo_proveedor: string | null
  nombre: string
  categoria_id: number | null
  categoria: string | null
  marca: string | null
  costo: number | null
  iva: number
  margen: number | null
  margen_categoria: number | null
  precio_fijo: number | null
  es_combo: number
}

interface Cambio {
  costo?: number | null
  precio_fijo?: number | null
  nombre?: string
  categoria?: string
  marca?: string
}

interface FilaInterna extends FilaPlan {
  cambio: Cambio
  nuevo?: { nombre: string; categoria: string | null; marca: string | null; costo: number | null; precio_fijo: number | null; stock: number | null }
}

const texto = (v: unknown): string | null => {
  const s = v == null ? '' : String(v).replace(/\s+/g, ' ').trim()
  return s || null
}
const distinto = (a: number | null | undefined, b: number | null | undefined): boolean =>
  (a == null) !== (b == null) || (a != null && b != null && Math.abs(a - b) > 0.005)

function cargarProductos(db: DatabaseSync): Map<string, Producto> {
  const filas = db
    .prepare(
      `SELECT p.id, p.codigo, p.codigo_proveedor, p.nombre, p.categoria_id, c.nombre AS categoria, p.marca, p.costo, p.iva,
              p.margen, c.margen AS margen_categoria, p.precio_fijo, p.es_combo
       FROM productos p LEFT JOIN categorias c ON c.id = p.categoria_id WHERE p.activo = 1`
    )
    .all() as unknown as Producto[]
  const mapa = new Map<string, Producto>()
  // El código del proveedor primero, así el código propio tiene prioridad si coinciden.
  for (const p of filas) if (p.codigo_proveedor) mapa.set(normCodigo(p.codigo_proveedor), p)
  for (const p of filas) if (p.codigo) mapa.set(normCodigo(p.codigo), p)
  return mapa
}

function margenesCategorias(db: DatabaseSync): Map<string, number | null> {
  const filas = db.prepare('SELECT nombre, margen FROM categorias').all() as { nombre: string; margen: number | null }[]
  return new Map(filas.map((c) => [norm(c.nombre), c.margen]))
}

function planInterno(db: DatabaseSync, tabla: Tabla, op: OpcionesImportacion): FilaInterna[] {
  const cfg = leerConfig<ConfigPrecios>(db, 'precios')
  const productos = cargarProductos(db)
  const margenCat = margenesCategorias(db)
  const m = op.mapeo
  const col = (f: (string | number | null)[], campo: Campo): string | number | null => (m[campo] == null ? null : f[m[campo]!])
  const vistos = new Set<string>()

  return tabla.filas.map((f, i): FilaInterna => {
    const codigo = texto(col(f, 'codigo')) ? normCodigo(col(f, 'codigo')) : null
    const nombreFila = texto(col(f, 'nombre'))
    const base: FilaInterna = {
      fila: i,
      codigo,
      nombre: nombreFila ?? '',
      productoId: null,
      accion: 'omitir',
      costo: [null, null],
      contado: [null, null],
      variacion: null,
      datos: [],
      cambio: {}
    }
    if (!codigo) return { ...base, motivo: 'Sin código' }
    if (vistos.has(codigo)) return { ...base, motivo: 'Código repetido en la lista' }
    vistos.add(codigo)

    // Costo que paga el negocio: precio de lista del proveedor, sin IVA y con su bonificación.
    const p = productos.get(codigo)
    const iva = p?.iva ?? 21
    let costoNuevo: number | null = null
    if (m.costo != null) {
      const v = leerNumero(col(f, 'costo'))
      if (v != null && v > 0) costoNuevo = r2((op.costoConIva ? v / (1 + iva / 100) : v) * (1 - op.bonificacion / 100))
    }
    let contadoNuevo: number | null = null
    if (m.contado != null) contadoNuevo = leerNumero(col(f, 'contado'))
    if (contadoNuevo == null && m.lista != null) {
      const l = leerNumero(col(f, 'lista'))
      if (l != null && l > 0) contadoNuevo = contadoDesdeLista(cfg, l)
    }
    if (contadoNuevo != null && contadoNuevo <= 0) contadoNuevo = null

    if (!p) {
      if (!op.crearNuevos) return { ...base, motivo: 'No está en tus productos' }
      if (!nombreFila) return { ...base, motivo: 'Producto nuevo sin descripción' }
      if (costoNuevo == null && contadoNuevo == null) return { ...base, motivo: 'Sin precio' }
      const categoria = texto(col(f, 'categoria')) ?? op.categoria
      const marca = texto(col(f, 'marca')) ?? op.marca
      const mc = categoria ? (margenCat.get(norm(categoria)) ?? null) : null
      const calculado = calcularContado(cfg, { costo: costoNuevo, iva: 21, margen: null, margen_categoria: mc, precio_fijo: null })
      const fijo = contadoNuevo != null && contadoNuevo !== calculado ? contadoNuevo : null
      const stock = leerNumero(col(f, 'stock'))
      return {
        ...base,
        accion: 'crear',
        costo: [null, costoNuevo],
        contado: [null, contadoNuevo ?? calculado],
        nuevo: { nombre: nombreFila, categoria, marca, costo: costoNuevo, precio_fijo: fijo, stock }
      }
    }

    base.productoId = p.id
    base.nombre = p.nombre
    if (p.es_combo) return { ...base, motivo: 'Es un combo: su precio sale de sus componentes' }

    const cambio: Cambio = {}
    const costoFinal = costoNuevo ?? p.costo
    if (costoNuevo != null && distinto(costoNuevo, p.costo)) cambio.costo = costoNuevo

    let fijoFinal = p.precio_fijo
    if (contadoNuevo != null) {
      // Si el precio que trae la lista sale solo con el margen, no hace falta fijarlo.
      const calculado = calcularContado(cfg, { ...p, costo: costoFinal, precio_fijo: null })
      fijoFinal = calculado === contadoNuevo ? null : contadoNuevo
    } else if (cambio.costo !== undefined && p.precio_fijo != null && op.precioFijo === 'escalar' && p.costo && costoNuevo) {
      fijoFinal = redondear((p.precio_fijo * costoNuevo) / p.costo, cfg.redondeo)
    }
    if (distinto(fijoFinal, p.precio_fijo)) cambio.precio_fijo = fijoFinal

    const datos: string[] = []
    if (op.actualizarDatos) {
      if (nombreFila && nombreFila !== p.nombre) {
        cambio.nombre = nombreFila
        datos.push(`Nombre: ${nombreFila}`)
      }
      const cat = texto(col(f, 'categoria'))
      if (cat && norm(cat) !== norm(p.categoria)) {
        cambio.categoria = cat
        datos.push(`Categoría: ${cat}`)
      }
      const marca = texto(col(f, 'marca'))
      if (marca && norm(marca) !== norm(p.marca)) {
        cambio.marca = marca
        datos.push(`Marca: ${marca}`)
      }
    }

    const antes = calcularContado(cfg, p)
    const despues = calcularContado(cfg, { ...p, costo: costoFinal, precio_fijo: fijoFinal })
    const hay = Object.keys(cambio).length > 0
    return {
      ...base,
      nombre: cambio.nombre ?? p.nombre,
      accion: hay ? 'actualizar' : 'igual',
      costo: [p.costo, costoFinal],
      contado: [antes, despues],
      variacion: antes && despues ? r2(((despues - antes) / antes) * 100) : null,
      datos,
      cambio
    }
  })
}

const resumir = (filas: FilaPlan[]): Plan['resumen'] => ({
  crear: filas.filter((f) => f.accion === 'crear').length,
  actualizar: filas.filter((f) => f.accion === 'actualizar').length,
  igual: filas.filter((f) => f.accion === 'igual').length,
  omitir: filas.filter((f) => f.accion === 'omitir').length,
  suben: filas.filter((f) => (f.variacion ?? 0) > 0).length,
  bajan: filas.filter((f) => (f.variacion ?? 0) < 0).length,
  bajoCosto: filas.filter((f) => f.bajoCosto).length
})

/** Marca las filas donde el contado queda por debajo del costo con IVA (suele faltar la bonificación). */
function marcarBajoCosto<T extends FilaPlan>(filas: T[]): T[] {
  for (const f of filas) {
    const [c, p] = [f.costo[1], f.contado[1]]
    if (c != null && p != null && p < c * 1.21 - 0.5) f.bajoCosto = true
  }
  return filas
}

export function planImportacion(db: DatabaseSync, tabla: Tabla, op: OpcionesImportacion): Plan {
  const filas = marcarBajoCosto(planInterno(db, tabla, op).map(({ cambio: _c, nuevo: _n, ...f }) => f))
  return { filas, resumen: resumir(filas) }
}

function idCategoria(db: DatabaseSync, nombre: string | null): number | null {
  if (!nombre) return null
  const todas = db.prepare('SELECT id, nombre FROM categorias').all() as { id: number; nombre: string }[]
  const hallada = todas.find((c) => norm(c.nombre) === norm(nombre))
  if (hallada) return hallada.id
  return Number(db.prepare('INSERT INTO categorias (nombre) VALUES (?)').run(nombre.trim()).lastInsertRowid)
}

/** Aplica el plan. `filas` = índices elegidos por el usuario (null = todos los que cambian). */
export function aplicarImportacion(
  db: DatabaseSync,
  tabla: Tabla,
  op: OpcionesImportacion,
  filas: number[] | null,
  archivo: string
): { creados: number; actualizados: number } {
  const elegidas = filas ? new Set(filas) : null
  const plan = planInterno(db, tabla, op).filter(
    (f) => (f.accion === 'crear' || f.accion === 'actualizar') && (!elegidas || elegidas.has(f.fila))
  )
  let creados = 0
  let actualizados = 0
  db.exec('BEGIN')
  try {
    const imp = Number(
      db
        .prepare('INSERT INTO importaciones (tipo, archivo, proveedor_id, detalle) VALUES (?, ?, ?, ?)')
        .run('lista', archivo, op.proveedorId, JSON.stringify(op)).lastInsertRowid
    )
    const historial = db.prepare(
      `INSERT INTO cambios_precio (importacion_id, producto_id, costo_antes, costo_despues, fijo_antes, fijo_despues, contado_antes, contado_despues)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    for (const f of plan) {
      if (f.accion === 'crear' && f.nuevo) {
        const n = f.nuevo
        const id = Number(
          db
            .prepare(
              `INSERT INTO productos (codigo, nombre, categoria_id, marca, costo, precio_fijo, stock_inicial, proveedor_id, precio_actualizado)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now','localtime'))`
            )
            .run(f.codigo, n.nombre, idCategoria(db, n.categoria), n.marca, n.costo, n.precio_fijo, n.stock, op.proveedorId)
            .lastInsertRowid
        )
        historial.run(imp, id, null, n.costo, null, n.precio_fijo, null, f.contado[1])
        creados++
      } else if (f.productoId) {
        const c = f.cambio
        const sets: string[] = []
        const vals: (string | number | null)[] = []
        const poner = (campo: string, v: string | number | null): void => {
          sets.push(`${campo} = ?`)
          vals.push(v)
        }
        if (c.costo !== undefined) poner('costo', c.costo)
        if (c.precio_fijo !== undefined) poner('precio_fijo', c.precio_fijo)
        if (c.nombre !== undefined) poner('nombre', c.nombre)
        if (c.marca !== undefined) poner('marca', c.marca)
        if (c.categoria !== undefined) poner('categoria_id', idCategoria(db, c.categoria))
        if (op.proveedorId) sets.push(`proveedor_id = COALESCE(proveedor_id, ${Number(op.proveedorId)})`)
        if (c.costo !== undefined || c.precio_fijo !== undefined) {
          sets.push(`precio_actualizado = datetime('now','localtime')`)
          const antes = db.prepare('SELECT costo, precio_fijo FROM productos WHERE id = ?').get(f.productoId) as {
            costo: number | null
            precio_fijo: number | null
          }
          historial.run(imp, f.productoId, antes.costo, f.costo[1], antes.precio_fijo, c.precio_fijo !== undefined ? c.precio_fijo : antes.precio_fijo, f.contado[0], f.contado[1])
        }
        db.prepare(`UPDATE productos SET ${sets.join(', ')} WHERE id = ?`).run(...vals, f.productoId)
        actualizados++
      }
    }
    db.prepare('UPDATE importaciones SET creados = ?, actualizados = ? WHERE id = ?').run(creados, actualizados, imp)
    if (op.proveedorId) {
      // Recordar cómo se lee la lista de este proveedor para la próxima vez.
      db.prepare('UPDATE proveedores SET bonificacion = ?, lista_con_iva = ? WHERE id = ?').run(op.bonificacion, op.costoConIva ? 1 : 0, op.proveedorId)
    }
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  return { creados, actualizados }
}

// ---------- Aumento en masa ----------

export interface OpcionesAumento {
  porcentaje: number
  categoriaId: number | null
  marca: string | null
  proveedorId: number | null
  /** costo: solo el costo (los que tienen precio fijo no cambian de precio); precio: solo el precio fijo; ambos. */
  aplicarA: 'ambos' | 'costo' | 'precio'
}

function planAumentoInterno(db: DatabaseSync, op: OpcionesAumento): (FilaPlan & { cambio: Cambio })[] {
  const cfg = leerConfig<ConfigPrecios>(db, 'precios')
  const filtros = ['p.activo = 1', 'p.es_combo = 0']
  const vals: (number | string)[] = []
  if (op.categoriaId) (filtros.push('p.categoria_id = ?'), vals.push(op.categoriaId))
  if (op.marca) (filtros.push('lower(p.marca) = lower(?)'), vals.push(op.marca))
  if (op.proveedorId) (filtros.push('p.proveedor_id = ?'), vals.push(op.proveedorId))
  const productos = db
    .prepare(
      `SELECT p.id, p.codigo, p.nombre, p.costo, p.iva, p.margen, c.margen AS margen_categoria, p.precio_fijo
       FROM productos p LEFT JOIN categorias c ON c.id = p.categoria_id WHERE ${filtros.join(' AND ')} ORDER BY p.nombre`
    )
    .all(...vals) as unknown as (Producto & { codigo: string | null })[]
  const k = 1 + op.porcentaje / 100
  return productos.map((p) => {
    const cambio: Cambio = {}
    if (op.aplicarA !== 'precio' && p.costo != null) cambio.costo = r2(p.costo * k)
    if (op.aplicarA !== 'costo' && p.precio_fijo != null) cambio.precio_fijo = redondear(p.precio_fijo * k, cfg.redondeo)
    const antes = calcularContado(cfg, p)
    const despues = calcularContado(cfg, { ...p, costo: cambio.costo ?? p.costo, precio_fijo: cambio.precio_fijo ?? p.precio_fijo })
    const hay = distinto(cambio.costo ?? p.costo, p.costo) || distinto(cambio.precio_fijo ?? p.precio_fijo, p.precio_fijo)
    return {
      fila: p.id,
      codigo: p.codigo,
      nombre: p.nombre,
      productoId: p.id,
      accion: hay ? 'actualizar' : 'igual',
      motivo: p.costo == null && p.precio_fijo == null ? 'Sin costo ni precio fijo para ajustar' : undefined,
      costo: [p.costo, cambio.costo ?? p.costo],
      contado: [antes, despues],
      variacion: antes && despues ? r2(((despues - antes) / antes) * 100) : null,
      datos: [],
      cambio
    }
  })
}

export function planAumento(db: DatabaseSync, op: OpcionesAumento): Plan {
  const filas = marcarBajoCosto(planAumentoInterno(db, op).map(({ cambio: _c, ...f }) => f))
  return { filas, resumen: resumir(filas) }
}

export function aplicarAumento(db: DatabaseSync, op: OpcionesAumento, ids: number[] | null): { actualizados: number } {
  if (!Number.isFinite(op.porcentaje) || op.porcentaje === 0) throw new Error('Poné un porcentaje distinto de cero.')
  const elegidos = ids ? new Set(ids) : null
  const plan = planAumentoInterno(db, op).filter((f) => f.accion === 'actualizar' && (!elegidos || elegidos.has(f.fila)))
  db.exec('BEGIN')
  try {
    const imp = Number(
      db.prepare('INSERT INTO importaciones (tipo, proveedor_id, detalle, actualizados) VALUES (?, ?, ?, ?)').run('aumento', op.proveedorId, JSON.stringify(op), plan.length)
        .lastInsertRowid
    )
    const upd = db.prepare(
      `UPDATE productos SET costo = ?, precio_fijo = ?, precio_actualizado = datetime('now','localtime') WHERE id = ?`
    )
    const hist = db.prepare(
      `INSERT INTO cambios_precio (importacion_id, producto_id, costo_antes, costo_despues, fijo_antes, fijo_despues, contado_antes, contado_despues)
       SELECT ?, id, costo, ?, precio_fijo, ?, ?, ? FROM productos WHERE id = ?`
    )
    for (const f of plan) {
      const actual = db.prepare('SELECT costo, precio_fijo FROM productos WHERE id = ?').get(f.productoId!) as { costo: number | null; precio_fijo: number | null }
      const costo = f.cambio.costo ?? actual.costo
      const fijo = f.cambio.precio_fijo ?? actual.precio_fijo
      hist.run(imp, costo, fijo, f.contado[0], f.contado[1], f.productoId!)
      upd.run(costo, fijo, f.productoId!)
    }
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  return { actualizados: plan.length }
}
