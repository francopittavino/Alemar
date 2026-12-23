// Ventas y presupuestos: guardar, listar, ver, pasar a venta, anular y texto para WhatsApp.
import type { DatabaseSync } from 'node:sqlite'
import { leerConfig, precioContado, precioLista, r2, stockActual, valorCuota, type ConfigPrecios } from './precios'
import { coincide } from './texto'

export type TipoOperacion = 'venta' | 'presupuesto'
export type ModoPrecio = 'contado' | 'lista'

export interface ItemOperacion {
  producto_id: number | null
  codigo?: string | null
  descripcion: string
  cantidad: number
  /** Precio contado unitario (con IVA). Si es de un producto y no se cambió, el del catálogo. */
  precio_contado: number
}

export interface PagoOperacion {
  medio_id: number
  importe: number
}

export interface DatosOperacion {
  id?: number | null
  tipo: TipoOperacion
  fecha: string // YYYY-MM-DD
  cliente_id: number | null
  nombre: string | null // si no hay cliente cargado
  vehiculo: string | null
  titulo: string | null
  modo_precio: ModoPrecio
  descuento: number
  son_opciones: boolean
  nota: string | null
  items: ItemOperacion[]
  pagos: PagoOperacion[]
  /** Venta que sale de un presupuesto: al guardarla, el presupuesto queda vendido. */
  presupuesto_id?: number | null
}

export interface ItemCalculado extends ItemOperacion {
  unitario: number // lo que se cobra por unidad según el modo (antes del descuento)
  subtotal: number // unitario × cantidad
  contado_total: number // con descuento
  lista_total: number // con descuento
  cuota: number
  costo: number | null
  bajo_costo: boolean
}

export interface Totales {
  items: ItemCalculado[]
  bruto: number // suma de subtotales (en el modo elegido)
  descuento_importe: number
  total: number // a cobrar en el modo elegido
  total_contado: number
  total_lista: number
  cuota: number
  cuotas: number
  sumar: boolean // false si son opciones para elegir
}

const hoy = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Precios de cada ítem y totales, sin guardar nada (lo usa el editor en vivo y el guardado). */
export function calcularTotales(
  db: DatabaseSync,
  d: Pick<DatosOperacion, 'items' | 'modo_precio' | 'descuento' | 'son_opciones'>
): Totales {
  const cfg = leerConfig<ConfigPrecios>(db, 'precios')
  const factor = 1 - Math.min(100, Math.max(0, d.descuento || 0)) / 100
  const costoDe = db.prepare('SELECT costo, iva FROM productos WHERE id = ?')
  const items = d.items.map((it): ItemCalculado => {
    const listaUnit = precioLista(cfg, it.precio_contado)
    const unitario = d.modo_precio === 'lista' ? listaUnit : it.precio_contado
    const contado_total = r2(it.precio_contado * it.cantidad * factor)
    const lista_total = precioLista(cfg, contado_total)
    const c = it.producto_id ? (costoDe.get(it.producto_id) as { costo: number | null; iva: number } | undefined) : undefined
    const costo = c?.costo ?? null
    return {
      ...it,
      unitario,
      subtotal: r2(unitario * it.cantidad),
      contado_total,
      lista_total,
      cuota: valorCuota(cfg, lista_total),
      costo,
      bajo_costo: costo != null && it.precio_contado * factor < costo * (1 + (c?.iva ?? 21) / 100) - 0.5
    }
  })
  const bruto = r2(items.reduce((s, i) => s + i.subtotal, 0))
  const total = r2(bruto * factor)
  const total_contado = r2(items.reduce((s, i) => s + i.contado_total, 0))
  const total_lista = items.reduce((s, i) => s + i.lista_total, 0)
  return {
    items,
    bruto,
    descuento_importe: r2(bruto - total),
    total,
    total_contado,
    total_lista,
    cuota: valorCuota(cfg, total_lista),
    cuotas: cfg.cuotas,
    sumar: !d.son_opciones || items.length < 2
  }
}

/** Saldo del cliente: lo que debe (positivo) o tiene a favor (negativo). */
export function saldoCliente(db: DatabaseSync, clienteId: number): number {
  const c = db.prepare('SELECT saldo_inicial FROM clientes WHERE id = ?').get(clienteId) as { saldo_inicial: number } | undefined
  if (!c) return 0
  const r = db
    .prepare(
      `SELECT COALESCE(SUM(CASE o.tipo
          WHEN 'venta' THEN o.total - COALESCE((SELECT SUM(importe) FROM operacion_pagos p WHERE p.operacion_id = o.id), 0)
          WHEN 'cobro' THEN -o.total
          WHEN 'ajuste_cliente' THEN o.total
          ELSE 0 END), 0) AS s
       FROM operaciones o WHERE o.cliente_id = ? AND o.anulada = 0`
    )
    .get(clienteId) as { s: number }
  return r2(c.saldo_inicial + r.s)
}

export function guardarOperacion(db: DatabaseSync, d: DatosOperacion): { id: number; numero: number } {
  if (d.tipo !== 'venta' && d.tipo !== 'presupuesto') throw new Error('Tipo de operación no válido.')
  const items = d.items.filter((i) => i.descripcion?.trim() || i.producto_id)
  if (!items.length) throw new Error('Agregá al menos un producto.')
  items.forEach((it, i) => {
    if (!(it.cantidad > 0)) throw new Error(`Renglón ${i + 1}: la cantidad tiene que ser mayor a 0.`)
    if (!(it.precio_contado >= 0)) throw new Error(`Renglón ${i + 1}: falta el precio.`)
    if (!it.descripcion?.trim()) throw new Error(`Renglón ${i + 1}: falta la descripción.`)
  })
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.fecha)) throw new Error('La fecha no es válida.')

  const t = calcularTotales(db, { ...d, items })
  const medios = new Map(
    (db.prepare('SELECT id, nombre, cuenta, recargo FROM medios_pago').all() as { id: number; nombre: string; cuenta: string; recargo: number }[]).map((m) => [m.id, m])
  )
  const pagos = d.tipo === 'venta' ? d.pagos.filter((p) => p.importe > 0) : []
  for (const p of pagos) if (!medios.has(p.medio_id)) throw new Error('Medio de pago desconocido.')
  const pagado = r2(pagos.reduce((s, p) => s + p.importe, 0))
  if (d.tipo === 'venta') {
    if (pagado > t.total + 0.5 && !d.cliente_id)
      throw new Error('Los pagos superan el total. Poné el importe justo (el vuelto no se registra) o elegí un cliente para dejarlo a favor.')
    if (pagado < t.total - 0.5 && !d.cliente_id)
      throw new Error(`Falta cobrar ${pesosTxt(t.total - pagado)}. Para dejarlo en cuenta corriente elegí un cliente cargado.`)
  }

  let nombre = d.nombre?.trim() || 'Consumidor final'
  if (d.cliente_id) {
    const c = db.prepare('SELECT nombre FROM clientes WHERE id = ?').get(d.cliente_id) as { nombre: string } | undefined
    if (!c) throw new Error('El cliente elegido no existe.')
    nombre = c.nombre
  }

  db.exec('BEGIN')
  try {
    let id = d.id ?? null
    let numero: number
    const total = d.tipo === 'presupuesto' ? (t.sumar ? t.total : 0) : t.total
    if (id) {
      const ant = db.prepare('SELECT tipo, numero, anulada FROM operaciones WHERE id = ?').get(id) as
        | { tipo: string; numero: number; anulada: number }
        | undefined
      if (!ant || ant.tipo !== d.tipo) throw new Error('No se encontró la operación a editar.')
      if (ant.anulada) throw new Error('Está anulada: recuperala antes de editarla.')
      numero = ant.numero
      db.prepare(
        `UPDATE operaciones SET fecha = ?, cliente_id = ?, nombre = ?, vehiculo = ?, titulo = ?, modo_precio = ?, descuento = ?,
           total = ?, son_opciones = ?, nota = ? WHERE id = ?`
      ).run(d.fecha, d.cliente_id, nombre, d.vehiculo?.trim() || null, d.titulo?.trim() || null, d.modo_precio, d.descuento || 0, total, d.son_opciones ? 1 : 0, d.nota?.trim() || null, id)
      db.prepare('DELETE FROM operacion_items WHERE operacion_id = ?').run(id)
      db.prepare('DELETE FROM operacion_pagos WHERE operacion_id = ?').run(id)
    } else {
      numero = (db.prepare('SELECT COALESCE(MAX(numero), 0) + 1 AS n FROM operaciones WHERE tipo = ?').get(d.tipo) as { n: number }).n
      id = Number(
        db
          .prepare(
            `INSERT INTO operaciones (tipo, numero, fecha, cliente_id, nombre, vehiculo, titulo, modo_precio, descuento, total, son_opciones, estado, presupuesto_id, nota)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            d.tipo,
            numero,
            d.fecha,
            d.cliente_id,
            nombre,
            d.vehiculo?.trim() || null,
            d.titulo?.trim() || null,
            d.modo_precio,
            d.descuento || 0,
            total,
            d.son_opciones ? 1 : 0,
            d.tipo === 'presupuesto' ? 'abierto' : null,
            d.presupuesto_id ?? null,
            d.nota?.trim() || null
          ).lastInsertRowid
      )
      if (d.tipo === 'venta' && d.presupuesto_id) {
        db.prepare("UPDATE operaciones SET estado = 'vendido' WHERE id = ? AND tipo = 'presupuesto'").run(d.presupuesto_id)
      }
    }
    const insItem = db.prepare(
      `INSERT INTO operacion_items (operacion_id, producto_id, codigo, descripcion, cantidad, precio_contado, precio_unitario, costo, iva)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    for (const i of t.items) insItem.run(id, i.producto_id, i.codigo ?? null, i.descripcion.trim(), i.cantidad, i.precio_contado, i.unitario, i.costo, 21)
    const insPago = db.prepare('INSERT INTO operacion_pagos (operacion_id, medio_id, cuenta, importe, neto) VALUES (?, ?, ?, ?, ?)')
    for (const p of pagos) {
      const m = medios.get(p.medio_id)!
      insPago.run(id, p.medio_id, m.cuenta, r2(p.importe), r2(p.importe / (1 + m.recargo / 100)))
    }
    db.exec('COMMIT')
    return { id, numero }
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}

const pesosTxt = (n: number): string => '$ ' + Math.round(n).toLocaleString('es-AR')

export interface FiltroOperaciones {
  tipo: TipoOperacion
  texto?: string
  mes?: string | null // YYYY-MM
  estado?: string | null // presupuestos: abierto/vendido/perdido · ventas: con_saldo/anuladas
}

export interface OperacionListada {
  id: number
  numero: number
  fecha: string
  nombre: string
  cliente_id: number | null
  vehiculo: string | null
  titulo: string | null
  resumen: string
  total: number
  pagado: number
  saldo: number
  estado: string | null
  anulada: boolean
  son_opciones: boolean
}

export function listarOperaciones(db: DatabaseSync, f: FiltroOperaciones): OperacionListada[] {
  const where = ['o.tipo = ?']
  const vals: (string | number)[] = [f.tipo]
  if (f.mes) (where.push("substr(o.fecha, 1, 7) = ?"), vals.push(f.mes))
  if (f.estado === 'anuladas') where.push('o.anulada = 1')
  else if (f.estado && f.estado !== 'todas') where.push('o.anulada = 0')
  if (f.tipo === 'presupuesto' && f.estado && ['abierto', 'vendido', 'perdido'].includes(f.estado)) (where.push('o.estado = ?'), vals.push(f.estado))
  const filas = db
    .prepare(
      `SELECT o.id, o.numero, o.fecha, o.nombre, o.cliente_id, o.vehiculo, o.titulo, o.total, o.estado, o.anulada, o.son_opciones,
              (SELECT group_concat(CASE WHEN cantidad <> 1 THEN cantidad || ' × ' ELSE '' END || descripcion, ' · ') FROM operacion_items WHERE operacion_id = o.id) AS resumen,
              COALESCE((SELECT SUM(importe) FROM operacion_pagos WHERE operacion_id = o.id), 0) AS pagado
       FROM operaciones o WHERE ${where.join(' AND ')} ORDER BY o.fecha DESC, o.numero DESC LIMIT 2000`
    )
    .all(...vals) as unknown as (Omit<OperacionListada, 'anulada' | 'son_opciones' | 'saldo'> & { anulada: number; son_opciones: number })[]
  return filas
    .map((o) => ({ ...o, resumen: o.resumen ?? '', anulada: !!o.anulada, son_opciones: !!o.son_opciones, saldo: f.tipo === 'venta' ? r2(o.total - o.pagado) : 0 }))
    .filter((o) => (f.estado === 'con_saldo' ? o.saldo > 0.5 : true))
    .filter((o) => !f.texto || coincide([o.numero, o.nombre, o.vehiculo, o.titulo, o.resumen].join(' '), f.texto))
}

export interface OperacionCompleta {
  id: number
  tipo: TipoOperacion
  numero: number
  fecha: string
  cliente_id: number | null
  nombre: string
  telefono: string | null
  vehiculo: string | null
  titulo: string | null
  modo_precio: ModoPrecio
  descuento: number
  son_opciones: boolean
  estado: string | null
  nota: string | null
  anulada: boolean
  presupuesto_id: number | null
  presupuesto_numero: number | null
  venta: { id: number; numero: number } | null
  totales: Totales
  pagos: { medio: string; cuenta: string; importe: number; neto: number }[]
  pagado: number
  saldo: number
  validez_dias: number
}

export function obtenerOperacion(db: DatabaseSync, id: number): OperacionCompleta {
  const o = db
    .prepare(
      `SELECT o.*, c.telefono, p.numero AS presupuesto_numero FROM operaciones o
       LEFT JOIN clientes c ON c.id = o.cliente_id LEFT JOIN operaciones p ON p.id = o.presupuesto_id WHERE o.id = ?`
    )
    .get(id) as Record<string, unknown> | undefined
  if (!o || (o.tipo !== 'venta' && o.tipo !== 'presupuesto')) throw new Error('No existe esa operación.')
  const items = (
    db.prepare('SELECT producto_id, codigo, descripcion, cantidad, precio_contado FROM operacion_items WHERE operacion_id = ? ORDER BY id').all(id) as unknown as ItemOperacion[]
  ).map((i) => ({ ...i }))
  const modo = (o.modo_precio as ModoPrecio) ?? 'contado'
  const totales = calcularTotales(db, { items, modo_precio: modo, descuento: o.descuento as number, son_opciones: !!o.son_opciones })
  const pagos = db
    .prepare('SELECT m.nombre AS medio, p.cuenta, p.importe, p.neto FROM operacion_pagos p LEFT JOIN medios_pago m ON m.id = p.medio_id WHERE p.operacion_id = ? ORDER BY p.id')
    .all(id) as unknown as OperacionCompleta['pagos']
  const pagado = r2(pagos.reduce((s, p) => s + p.importe, 0))
  const venta = db.prepare("SELECT id, numero FROM operaciones WHERE presupuesto_id = ? AND tipo = 'venta' AND anulada = 0 ORDER BY id DESC").get(id) as
    | { id: number; numero: number }
    | undefined
  return {
    id,
    tipo: o.tipo as TipoOperacion,
    numero: o.numero as number,
    fecha: o.fecha as string,
    cliente_id: (o.cliente_id as number) ?? null,
    nombre: o.nombre as string,
    telefono: (o.telefono as string) ?? null,
    vehiculo: (o.vehiculo as string) ?? null,
    titulo: (o.titulo as string) ?? null,
    modo_precio: modo,
    descuento: o.descuento as number,
    son_opciones: !!o.son_opciones,
    estado: (o.estado as string) ?? null,
    nota: (o.nota as string) ?? null,
    anulada: !!o.anulada,
    presupuesto_id: (o.presupuesto_id as number) ?? null,
    presupuesto_numero: (o.presupuesto_numero as number) ?? null,
    venta: venta ?? null,
    totales,
    pagos,
    pagado,
    saldo: o.tipo === 'venta' ? r2(totales.total - pagado) : 0,
    validez_dias: leerConfig<ConfigPrecios>(db, 'precios').validezPresupuesto
  }
}

/** Datos para abrir el editor: una operación existente, o una venta nueva a partir de un presupuesto. */
export function datosParaEditar(db: DatabaseSync, id: number, pasarAVenta: boolean): DatosOperacion {
  const o = obtenerOperacion(db, id)
  const cfg = leerConfig<ConfigPrecios>(db, 'precios')
  const items = o.totales.items.map((i) => ({
    producto_id: i.producto_id,
    codigo: i.codigo,
    descripcion: i.descripcion,
    cantidad: i.cantidad,
    // Al pasar a venta, el precio se actualiza al de hoy si cambió el catálogo.
    precio_contado: pasarAVenta && i.producto_id ? (precioContado(db, cfg, i.producto_id) ?? i.precio_contado) : i.precio_contado
  }))
  if (pasarAVenta) {
    if (o.tipo !== 'presupuesto') throw new Error('Solo se pasan a venta los presupuestos.')
    return {
      tipo: 'venta',
      fecha: hoy(),
      cliente_id: o.cliente_id,
      nombre: o.cliente_id ? null : o.nombre === 'Consumidor final' ? null : o.nombre,
      vehiculo: o.vehiculo,
      titulo: null,
      modo_precio: o.modo_precio,
      descuento: o.descuento,
      son_opciones: false,
      nota: o.nota,
      // Si eran opciones, el vendedor deja solo la elegida.
      items,
      pagos: [],
      presupuesto_id: o.id
    }
  }
  const pagos = db.prepare('SELECT medio_id, importe FROM operacion_pagos WHERE operacion_id = ? ORDER BY id').all(id) as unknown as PagoOperacion[]
  return {
    id: o.id,
    tipo: o.tipo,
    fecha: o.fecha,
    cliente_id: o.cliente_id,
    nombre: o.cliente_id ? null : o.nombre === 'Consumidor final' ? null : o.nombre,
    vehiculo: o.vehiculo,
    titulo: o.titulo,
    modo_precio: o.modo_precio,
    descuento: o.descuento,
    son_opciones: o.son_opciones,
    nota: o.nota,
    items: o.totales.items.map((i) => ({ producto_id: i.producto_id, codigo: i.codigo, descripcion: i.descripcion, cantidad: i.cantidad, precio_contado: i.precio_contado })),
    pagos,
    presupuesto_id: o.presupuesto_id
  }
}

export function cambiarEstadoPresupuesto(db: DatabaseSync, id: number, estado: 'abierto' | 'perdido' | 'vendido'): void {
  db.prepare("UPDATE operaciones SET estado = ? WHERE id = ? AND tipo = 'presupuesto'").run(estado, id)
}

export function anularOperacion(db: DatabaseSync, id: number, anular: boolean): void {
  const o = db.prepare('SELECT tipo, presupuesto_id FROM operaciones WHERE id = ?').get(id) as { tipo: string; presupuesto_id: number | null } | undefined
  if (!o) throw new Error('No existe esa operación.')
  const factura = db.prepare("SELECT 1 FROM comprobantes WHERE operacion_id = ? AND estado = 'aprobado'").get(id)
  if (anular && factura) throw new Error('Tiene factura electrónica: para anularla hay que hacer una nota de crédito.')
  db.exec('BEGIN')
  try {
    db.prepare('UPDATE operaciones SET anulada = ? WHERE id = ?').run(anular ? 1 : 0, id)
    // Si se anula la venta de un presupuesto, el presupuesto vuelve a estar abierto.
    if (o.tipo === 'venta' && o.presupuesto_id)
      db.prepare("UPDATE operaciones SET estado = ? WHERE id = ? AND tipo = 'presupuesto'").run(anular ? 'abierto' : 'vendido', o.presupuesto_id)
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}

const p$ = (n: number): string => '$' + Math.round(n).toLocaleString('es-AR')

/** Texto para pegar en WhatsApp (con negritas de WhatsApp). */
export function textoWhatsApp(db: DatabaseSync, id: number): string {
  const o = obtenerOperacion(db, id)
  const cfg = leerConfig<ConfigPrecios>(db, 'precios')
  const neg = leerConfig<{ nombre: string; direccion: string; whatsapp: string }>(db, 'negocio')
  const off = Math.round(100 - 100 / (1 + cfg.recargoLista / 100))
  const t = o.totales
  const l: string[] = []
  if (o.tipo === 'presupuesto') {
    const primer = o.nombre && o.nombre !== 'Consumidor final' ? o.nombre.split(' ')[0] : ''
    l.push(`¡Hola${primer ? ' ' + primer : ''}! Te paso el presupuesto${o.vehiculo ? ` para tu *${o.vehiculo}*` : ''}:`)
    l.push('')
    t.items.forEach((i, k) => {
      const pre = t.sumar ? '•' : `*Opción ${k + 1}:*`
      l.push(`${pre} ${i.cantidad !== 1 ? i.cantidad + ' × ' : ''}${i.descripcion}`)
      l.push(`   Contado (${off}% OFF): *${p$(i.contado_total)}*`)
      l.push(`   Lista: ${p$(i.lista_total)} o ${cfg.cuotas} cuotas fijas de ${p$(i.cuota)}`)
    })
    if (t.sumar && t.items.length > 1) {
      l.push('')
      l.push(`*Total contado: ${p$(t.total_contado)}*`)
      l.push(`Total lista: ${p$(t.total_lista)} o ${cfg.cuotas} cuotas fijas de ${p$(t.cuota)}`)
    }
    if (o.descuento) l.push(`(Incluye ${o.descuento}% de descuento)`)
    l.push('')
    l.push('✅ Colocación sin cargo')
    l.push(`✅ Contado: efectivo o transferencia · Lista: hasta ${cfg.cuotas} cuotas fijas con tarjeta`)
    l.push('✅ Precios con IVA incluido')
    l.push(`Presupuesto N° ${o.numero}, válido por ${o.validez_dias} días.`)
  } else {
    l.push(`*${neg.nombre}* · Comprobante de venta N° ${o.numero}`)
    l.push(`${o.nombre}${o.vehiculo ? ' · ' + o.vehiculo : ''}`)
    l.push('')
    for (const i of t.items) l.push(`• ${i.cantidad !== 1 ? i.cantidad + ' × ' : ''}${i.descripcion}: ${p$(i.subtotal)}`)
    if (o.descuento) l.push(`Descuento ${o.descuento}%: −${p$(t.descuento_importe)}`)
    l.push(`*Total: ${p$(t.total)}*`)
    for (const p of o.pagos) l.push(`Pagó ${p$(p.importe)} con ${p.medio}`)
    if (o.saldo > 0.5) l.push(`Saldo pendiente: *${p$(o.saldo)}*`)
    l.push('')
    l.push('¡Gracias por tu compra!')
  }
  if (o.nota) l.push('', o.nota)
  return l.join('\n')
}

// ---------- Buscador del editor ----------

export interface ProductoBuscado {
  id: number
  codigo: string | null
  nombre: string
  marca: string | null
  categoria: string | null
  contado: number | null
  lista: number | null
  stock: number | null
}

export function buscarParaVender(db: DatabaseSync, texto: string, limite = 30): ProductoBuscado[] {
  if (!texto.trim()) return []
  const cfg = leerConfig<ConfigPrecios>(db, 'precios')
  const filas = db
    .prepare(
      `SELECT p.id, p.codigo, p.codigo_proveedor, p.nombre, p.marca, c.nombre AS categoria FROM productos p
       LEFT JOIN categorias c ON c.id = p.categoria_id WHERE p.activo = 1`
    )
    .all() as { id: number; codigo: string | null; codigo_proveedor: string | null; nombre: string; marca: string | null; categoria: string | null }[]
  const q = texto.trim().toUpperCase()
  const hallados = filas.filter((p) => coincide([p.codigo, p.codigo_proveedor, p.nombre, p.marca, p.categoria].join(' '), texto))
  const res = hallados.map((p) => {
    const contado = precioContado(db, cfg, p.id)
    return {
      id: p.id,
      codigo: p.codigo,
      nombre: p.nombre,
      marca: p.marca,
      categoria: p.categoria,
      contado,
      lista: contado == null ? null : precioLista(cfg, contado),
      stock: stockActual(db, p.id)
    }
  })
  // Primero el código exacto, después los que tienen stock.
  res.sort((a, b) => Number(b.codigo?.toUpperCase() === q) - Number(a.codigo?.toUpperCase() === q) || Number((b.stock ?? 0) > 0) - Number((a.stock ?? 0) > 0))
  return res.slice(0, limite)
}

// ---------- Clientes (lo mínimo para el editor) ----------

export interface ClienteBuscado {
  id: number
  nombre: string
  documento: string | null
  telefono: string | null
  condicion_iva: string
  vehiculos: string[]
  saldo: number
}

export function buscarClientes(db: DatabaseSync, texto: string, limite = 12): ClienteBuscado[] {
  const filas = db
    .prepare(
      `SELECT c.id, c.nombre, c.documento, c.telefono, c.localidad, c.condicion_iva,
              (SELECT group_concat(trim(modelo || ' ' || COALESCE(anio, '')), '|') FROM vehiculos v WHERE v.cliente_id = c.id) AS vehiculos
       FROM clientes c WHERE c.activo = 1 ORDER BY c.nombre`
    )
    .all() as { id: number; nombre: string; documento: string | null; telefono: string | null; localidad: string | null; condicion_iva: string; vehiculos: string | null }[]
  return filas
    .filter((c) => !texto.trim() || coincide([c.nombre, c.documento, c.telefono, c.localidad, c.vehiculos].join(' '), texto))
    .slice(0, limite)
    .map((c) => ({
      id: c.id,
      nombre: c.nombre,
      documento: c.documento,
      telefono: c.telefono,
      condicion_iva: c.condicion_iva,
      vehiculos: c.vehiculos ? c.vehiculos.split('|') : [],
      saldo: saldoCliente(db, c.id)
    }))
}

export function crearClienteRapido(db: DatabaseSync, d: { nombre: string; telefono?: string | null; vehiculo?: string | null }): number {
  const nombre = d.nombre?.trim()
  if (!nombre) throw new Error('Poné el nombre del cliente.')
  db.exec('BEGIN')
  try {
    const id = Number(db.prepare('INSERT INTO clientes (nombre, telefono) VALUES (?, ?)').run(nombre, d.telefono?.trim() || null).lastInsertRowid)
    if (d.vehiculo?.trim()) db.prepare('INSERT INTO vehiculos (cliente_id, modelo) VALUES (?, ?)').run(id, d.vehiculo.trim())
    db.exec('COMMIT')
    return id
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}

export interface MedioPago {
  id: number
  nombre: string
  cuenta: string
  recargo: number
}

export const mediosPago = (db: DatabaseSync): MedioPago[] =>
  db.prepare('SELECT id, nombre, cuenta, recargo FROM medios_pago WHERE activo = 1 ORDER BY orden, id').all() as unknown as MedioPago[]

// ---------- Inicio ----------

export interface ResumenInicio {
  mes: { total: number; ventas: number }
  hoy: number
  teDeben: { total: number; clientes: number }
  efectivo: number
  abiertos: { id: number; numero: number; fecha: string; nombre: string; vehiculo: string | null; titulo: string | null; total: number; son_opciones: boolean }[]
  paraPedir: { id: number; nombre: string; codigo: string | null; stock: number; minimo: number | null }[]
}

export function resumenInicio(db: DatabaseSync): ResumenInicio {
  const f = hoy()
  const mes = db
    .prepare("SELECT COALESCE(SUM(total), 0) AS total, count(*) AS ventas FROM operaciones WHERE tipo = 'venta' AND anulada = 0 AND substr(fecha, 1, 7) = ?")
    .get(f.slice(0, 7)) as { total: number; ventas: number }
  const delDia = db.prepare("SELECT COALESCE(SUM(total), 0) AS t FROM operaciones WHERE tipo = 'venta' AND anulada = 0 AND fecha = ?").get(f) as { t: number }
  const clientes = db.prepare('SELECT id FROM clientes WHERE activo = 1').all() as { id: number }[]
  const saldos = clientes.map((c) => saldoCliente(db, c.id)).filter((s) => s > 0.5)
  const efectivo = db
    .prepare("SELECT COALESCE(SUM(p.neto), 0) AS t FROM operacion_pagos p JOIN operaciones o ON o.id = p.operacion_id WHERE o.anulada = 0 AND p.cuenta = 'Caja'")
    .get() as { t: number }
  const abiertos = (
    db
      .prepare(
        "SELECT id, numero, fecha, nombre, vehiculo, titulo, total, son_opciones FROM operaciones WHERE tipo = 'presupuesto' AND estado = 'abierto' AND anulada = 0 ORDER BY fecha DESC, numero DESC LIMIT 8"
      )
      .all() as unknown as (Omit<ResumenInicio['abiertos'][number], 'son_opciones'> & { son_opciones: number })[]
  ).map((a) => ({ ...a, son_opciones: !!a.son_opciones }))
  const contados = db.prepare('SELECT id, nombre, codigo, stock_minimo FROM productos WHERE activo = 1 AND es_combo = 0 AND stock_inicial IS NOT NULL').all() as {
    id: number
    nombre: string
    codigo: string | null
    stock_minimo: number | null
  }[]
  const paraPedir = contados
    .map((p) => ({ id: p.id, nombre: p.nombre, codigo: p.codigo, stock: stockActual(db, p.id) ?? 0, minimo: p.stock_minimo }))
    .filter((p) => p.stock < 0 || (p.minimo != null && p.stock < p.minimo))
    .slice(0, 12)
  return {
    mes,
    hoy: delDia.t,
    teDeben: { total: r2(saldos.reduce((s, x) => s + x, 0)), clientes: saldos.length },
    efectivo: r2(efectivo.t),
    abiertos,
    paraPedir
  }
}
