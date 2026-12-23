// Clientes, proveedores, cuentas corrientes, caja e informes.
// Nada se guarda calculado: saldos y caja salen siempre de las operaciones no anuladas.
import type { DatabaseSync } from 'node:sqlite'
import { r2 } from './precios'
import { coincide } from './texto'
import { saldoCliente, saldoProveedor } from './operaciones'

const hoy = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const validarFecha = (f: string): void => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) throw new Error('La fecha no es válida.')
}
const p$ = (n: number): string => '$ ' + Math.round(n).toLocaleString('es-AR')
const siguienteNumero = (db: DatabaseSync, tipo: string): number =>
  (db.prepare('SELECT COALESCE(MAX(numero), 0) + 1 AS n FROM operaciones WHERE tipo = ?').get(tipo) as { n: number }).n

function enTransaccion<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN')
  try {
    const r = fn()
    db.exec('COMMIT')
    return r
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}

// ---------- Clientes ----------

export type CondicionIva = 'RI' | 'MT' | 'EX' | 'CF'

export interface Vehiculo {
  id?: number
  modelo: string
  anio: string | null
  patente: string | null
  color: string | null
  nota: string | null
}

export interface DatosCliente {
  id?: number
  nombre: string
  tipo_doc: 'CUIT' | 'CUIL' | 'DNI' | null
  documento: string | null
  condicion_iva: CondicionIva
  domicilio: string | null
  localidad: string | null
  telefono: string | null
  email: string | null
  nota: string | null
  saldo_inicial: number
  saldo_inicial_fecha: string | null
  activo: boolean
  vehiculos: Vehiculo[]
}

export interface ClienteListado {
  id: number
  nombre: string
  telefono: string | null
  documento: string | null
  localidad: string | null
  condicion_iva: CondicionIva
  vehiculos: string | null
  saldo: number
  ultima: string | null // fecha de la última venta
  activo: boolean
}

export interface FiltroCuentas {
  texto?: string
  conSaldo?: boolean
  bajas?: boolean
}

export function listarClientes(db: DatabaseSync, f: FiltroCuentas = {}): ClienteListado[] {
  const filas = db
    .prepare(
      `SELECT c.id, c.nombre, c.telefono, c.documento, c.localidad, c.condicion_iva, c.activo, c.domicilio, c.email,
              (SELECT group_concat(modelo || COALESCE(' ' || anio, '') || COALESCE(' · ' || patente, ''), ' / ') FROM vehiculos v WHERE v.cliente_id = c.id) AS vehiculos,
              (SELECT MAX(fecha) FROM operaciones o WHERE o.cliente_id = c.id AND o.tipo = 'venta' AND o.anulada = 0) AS ultima
       FROM clientes c WHERE c.activo = ? ORDER BY c.nombre COLLATE NOCASE`
    )
    .all(f.bajas ? 0 : 1) as unknown as (Omit<ClienteListado, 'saldo' | 'activo'> & { activo: number; domicilio: string | null; email: string | null })[]
  const res: ClienteListado[] = []
  for (const c of filas) {
    if (f.texto && !coincide([c.nombre, c.telefono, c.documento, c.localidad, c.vehiculos, c.domicilio, c.email].join(' '), f.texto)) continue
    const saldo = saldoCliente(db, c.id)
    if (f.conSaldo && Math.abs(saldo) < 0.5) continue
    res.push({ id: c.id, nombre: c.nombre, telefono: c.telefono, documento: c.documento, localidad: c.localidad, condicion_iva: c.condicion_iva, vehiculos: c.vehiculos, saldo, ultima: c.ultima, activo: !!c.activo })
  }
  return res
}

export function obtenerCliente(db: DatabaseSync, id: number): DatosCliente {
  const c = db.prepare('SELECT * FROM clientes WHERE id = ?').get(id) as (Omit<DatosCliente, 'activo' | 'vehiculos'> & { activo: number }) | undefined
  if (!c) throw new Error('No existe ese cliente.')
  const vehiculos = db.prepare('SELECT id, modelo, anio, patente, color, nota FROM vehiculos WHERE cliente_id = ? ORDER BY id').all(id) as unknown as Vehiculo[]
  return { ...c, activo: !!c.activo, vehiculos }
}

/** Solo dígitos para CUIT/CUIL/DNI. Valida el dígito verificador del CUIT/CUIL. */
export function normalizarDocumento(tipo: DatosCliente['tipo_doc'], doc: string | null): string | null {
  const d = (doc ?? '').replace(/\D/g, '')
  if (!d) return null
  if (tipo === 'CUIT' || tipo === 'CUIL') {
    if (d.length !== 11) throw new Error(`El ${tipo} tiene que tener 11 números.`)
    const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]
    const suma = pesos.reduce((s, p, i) => s + p * Number(d[i]), 0)
    let dv = 11 - (suma % 11)
    if (dv === 11) dv = 0
    if (dv === 10 || dv !== Number(d[10])) throw new Error(`El ${tipo} ${d} no es válido (revisá los números).`)
  } else if (tipo === 'DNI' && (d.length < 6 || d.length > 9)) throw new Error('El DNI no parece válido.')
  return d
}

const texto = (s: string | null | undefined): string | null => s?.trim() || null

export function guardarCliente(db: DatabaseSync, d: DatosCliente): number {
  const nombre = d.nombre?.trim()
  if (!nombre) throw new Error('El cliente necesita un nombre.')
  const documento = normalizarDocumento(d.tipo_doc, d.documento)
  if (documento) {
    const otro = db.prepare('SELECT nombre FROM clientes WHERE documento = ? AND activo = 1 AND id <> ?').get(documento, d.id ?? 0) as { nombre: string } | undefined
    if (otro) throw new Error(`Ya hay un cliente con ese documento: ${otro.nombre}.`)
  }
  if ((d.condicion_iva === 'RI' || d.condicion_iva === 'MT') && d.tipo_doc !== 'CUIT' && documento)
    throw new Error('Para responsable inscripto o monotributo, el documento tiene que ser el CUIT.')
  if (d.saldo_inicial_fecha) validarFecha(d.saldo_inicial_fecha)
  return enTransaccion(db, () => {
    const vals = [
      nombre,
      documento ? d.tipo_doc : null,
      documento,
      d.condicion_iva || 'CF',
      texto(d.domicilio),
      texto(d.localidad),
      texto(d.telefono),
      texto(d.email),
      texto(d.nota),
      r2(d.saldo_inicial || 0),
      d.saldo_inicial ? d.saldo_inicial_fecha || hoy() : null
    ]
    let id = d.id
    if (id) {
      db.prepare(
        `UPDATE clientes SET nombre = ?, tipo_doc = ?, documento = ?, condicion_iva = ?, domicilio = ?, localidad = ?, telefono = ?, email = ?,
         nota = ?, saldo_inicial = ?, saldo_inicial_fecha = ? WHERE id = ?`
      ).run(...vals, id)
    } else {
      id = Number(
        db
          .prepare(
            `INSERT INTO clientes (nombre, tipo_doc, documento, condicion_iva, domicilio, localidad, telefono, email, nota, saldo_inicial, saldo_inicial_fecha)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(...vals).lastInsertRowid
      )
    }
    // Vehículos: se reemplazan por los de la ficha (los que no vienen se borran).
    const quedan = d.vehiculos.filter((v) => v.modelo?.trim())
    const ids = quedan.filter((v) => v.id).map((v) => v.id)
    db.prepare(`DELETE FROM vehiculos WHERE cliente_id = ? AND id NOT IN (${ids.map(() => '?').join(',') || 'NULL'})`).run(id, ...(ids as number[]))
    const upd = db.prepare('UPDATE vehiculos SET modelo = ?, anio = ?, patente = ?, color = ?, nota = ? WHERE id = ? AND cliente_id = ?')
    const ins = db.prepare('INSERT INTO vehiculos (cliente_id, modelo, anio, patente, color, nota) VALUES (?, ?, ?, ?, ?, ?)')
    for (const v of quedan) {
      const vals2 = [v.modelo.trim(), texto(v.anio), texto(v.patente)?.toUpperCase() ?? null, texto(v.color), texto(v.nota)]
      if (v.id) upd.run(...vals2, v.id, id)
      else ins.run(id, ...vals2)
    }
    return id
  })
}

export function bajaCliente(db: DatabaseSync, id: number, baja: boolean): void {
  if (baja && Math.abs(saldoCliente(db, id)) >= 0.5) throw new Error('No se puede dar de baja con saldo pendiente. Primero cobrá o ajustá la cuenta.')
  db.prepare('UPDATE clientes SET activo = ? WHERE id = ?').run(baja ? 0 : 1, id)
}

// ---------- Proveedores ----------

export interface DatosProveedor {
  id?: number
  nombre: string
  fantasia: string | null
  cuit: string | null
  domicilio: string | null
  localidad: string | null
  telefono: string | null
  nota: string | null
  saldo_inicial: number
  saldo_inicial_fecha: string | null
  bonificacion: number
  lista_con_iva: boolean
  activo: boolean
}

export interface ProveedorListado {
  id: number
  nombre: string
  fantasia: string | null
  telefono: string | null
  cuit: string | null
  productos: number
  saldo: number
  ultima: string | null
  activo: boolean
}

export function listarProveedores(db: DatabaseSync, f: FiltroCuentas = {}): ProveedorListado[] {
  const filas = db
    .prepare(
      `SELECT p.id, p.nombre, p.fantasia, p.telefono, p.cuit, p.localidad, p.activo,
              (SELECT count(*) FROM productos x WHERE x.proveedor_id = p.id AND x.activo = 1) AS productos,
              (SELECT MAX(fecha) FROM operaciones o WHERE o.proveedor_id = p.id AND o.tipo = 'compra' AND o.anulada = 0) AS ultima
       FROM proveedores p WHERE p.activo = ? ORDER BY p.nombre COLLATE NOCASE`
    )
    .all(f.bajas ? 0 : 1) as unknown as (Omit<ProveedorListado, 'saldo' | 'activo'> & { activo: number; localidad: string | null })[]
  const res: ProveedorListado[] = []
  for (const p of filas) {
    if (f.texto && !coincide([p.nombre, p.fantasia, p.telefono, p.cuit, p.localidad].join(' '), f.texto)) continue
    const saldo = saldoProveedor(db, p.id)
    if (f.conSaldo && Math.abs(saldo) < 0.5) continue
    res.push({ id: p.id, nombre: p.nombre, fantasia: p.fantasia, telefono: p.telefono, cuit: p.cuit, productos: p.productos, saldo, ultima: p.ultima, activo: !!p.activo })
  }
  return res
}

export function obtenerProveedor(db: DatabaseSync, id: number): DatosProveedor {
  const p = db.prepare('SELECT * FROM proveedores WHERE id = ?').get(id) as (Omit<DatosProveedor, 'activo' | 'lista_con_iva'> & { activo: number; lista_con_iva: number }) | undefined
  if (!p) throw new Error('No existe ese proveedor.')
  return { ...p, activo: !!p.activo, lista_con_iva: !!p.lista_con_iva }
}

export function guardarProveedor(db: DatabaseSync, d: DatosProveedor): number {
  const nombre = d.nombre?.trim()
  if (!nombre) throw new Error('El proveedor necesita un nombre.')
  const cuit = normalizarDocumento('CUIT', d.cuit)
  const otro = db.prepare('SELECT 1 FROM proveedores WHERE lower(nombre) = lower(?) AND activo = 1 AND id <> ?').get(nombre, d.id ?? 0)
  if (otro) throw new Error(`Ya hay un proveedor llamado ${nombre}.`)
  if (d.saldo_inicial_fecha) validarFecha(d.saldo_inicial_fecha)
  if (d.bonificacion < 0 || d.bonificacion >= 100) throw new Error('La bonificación tiene que estar entre 0 y 99 %.')
  const vals = [
    nombre,
    texto(d.fantasia),
    cuit,
    texto(d.domicilio),
    texto(d.localidad),
    texto(d.telefono),
    texto(d.nota),
    r2(d.saldo_inicial || 0),
    d.saldo_inicial ? d.saldo_inicial_fecha || hoy() : null,
    d.bonificacion || 0,
    d.lista_con_iva ? 1 : 0
  ]
  if (d.id) {
    db.prepare(
      `UPDATE proveedores SET nombre = ?, fantasia = ?, cuit = ?, domicilio = ?, localidad = ?, telefono = ?, nota = ?,
       saldo_inicial = ?, saldo_inicial_fecha = ?, bonificacion = ?, lista_con_iva = ? WHERE id = ?`
    ).run(...vals, d.id)
    return d.id
  }
  return Number(
    db
      .prepare(
        `INSERT INTO proveedores (nombre, fantasia, cuit, domicilio, localidad, telefono, nota, saldo_inicial, saldo_inicial_fecha, bonificacion, lista_con_iva)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(...vals).lastInsertRowid
  )
}

export function bajaProveedor(db: DatabaseSync, id: number, baja: boolean): void {
  if (baja && Math.abs(saldoProveedor(db, id)) >= 0.5) throw new Error('No se puede dar de baja con saldo pendiente. Primero pagá o ajustá la cuenta.')
  db.prepare('UPDATE proveedores SET activo = ? WHERE id = ?').run(baja ? 0 : 1, id)
}

// ---------- Cuenta corriente ----------

export type Lado = 'cliente' | 'proveedor'

export interface MovimientoCuenta {
  id: number | null // operación (null = saldo inicial)
  tipo: string
  numero: number | null
  fecha: string
  detalle: string
  cargo: number // aumenta la deuda
  pago: number // la baja
  saldo: number
  anulada: boolean
}

const NOMBRE_TIPO: Record<string, string> = {
  venta: 'Venta',
  compra: 'Compra',
  cobro: 'Cobro',
  pago: 'Pago',
  ajuste_cliente: 'Ajuste',
  ajuste_proveedor: 'Ajuste',
  gasto: 'Gasto',
  ingreso: 'Ingreso',
  pase: 'Pase',
  ajuste_caja: 'Arqueo'
}

export function cuentaCorriente(db: DatabaseSync, lado: Lado, id: number): { nombre: string; telefono: string | null; saldo: number; movimientos: MovimientoCuenta[] } {
  const ent = db.prepare(`SELECT nombre, telefono, saldo_inicial, saldo_inicial_fecha FROM ${lado === 'cliente' ? 'clientes' : 'proveedores'} WHERE id = ?`).get(id) as
    | { nombre: string; telefono: string | null; saldo_inicial: number; saldo_inicial_fecha: string | null }
    | undefined
  if (!ent) throw new Error(`No existe ese ${lado}.`)
  const tipos = lado === 'cliente' ? ['venta', 'cobro', 'ajuste_cliente'] : ['compra', 'pago', 'ajuste_proveedor']
  const ops = db
    .prepare(
      `SELECT o.id, o.tipo, o.numero, o.fecha, o.total, o.nota, o.vehiculo, o.comprobante_proveedor, o.anulada,
              COALESCE((SELECT SUM(importe) FROM operacion_pagos p WHERE p.operacion_id = o.id), 0) AS pagado,
              (SELECT group_concat(m.nombre, ', ') FROM operacion_pagos p LEFT JOIN medios_pago m ON m.id = p.medio_id WHERE p.operacion_id = o.id) AS medios,
              (SELECT group_concat(CASE WHEN cantidad <> 1 THEN printf('%g', cantidad) || ' × ' ELSE '' END || descripcion, ' · ') FROM operacion_items i WHERE i.operacion_id = o.id) AS items
       FROM operaciones o WHERE o.${lado}_id = ? AND o.tipo IN (?, ?, ?) ORDER BY o.fecha, o.id`
    )
    .all(id, ...tipos) as {
    id: number
    tipo: string
    numero: number
    fecha: string
    total: number
    nota: string | null
    vehiculo: string | null
    comprobante_proveedor: string | null
    anulada: number
    pagado: number
    medios: string | null
    items: string | null
  }[]
  let saldo = ent.saldo_inicial
  const movimientos: MovimientoCuenta[] = []
  if (ent.saldo_inicial) {
    movimientos.push({
      id: null,
      tipo: 'Saldo inicial',
      numero: null,
      fecha: ent.saldo_inicial_fecha ?? '',
      detalle: '',
      cargo: Math.max(0, ent.saldo_inicial),
      pago: Math.max(0, -ent.saldo_inicial),
      saldo,
      anulada: false
    })
  }
  for (const o of ops) {
    let cargo = 0
    let pago = 0
    let detalle = ''
    if (o.tipo === 'venta' || o.tipo === 'compra') {
      cargo = o.total
      pago = o.pagado
      detalle = [o.items, o.comprobante_proveedor ? `Comp. ${o.comprobante_proveedor}` : null, o.pagado ? `pagó ${p$(o.pagado)} (${o.medios})` : null].filter(Boolean).join(' · ')
    } else if (o.tipo === 'cobro' || o.tipo === 'pago') {
      pago = o.total
      detalle = [o.medios, o.nota].filter(Boolean).join(' · ')
    } else {
      if (o.total >= 0) cargo = o.total
      else pago = -o.total
      detalle = o.nota ?? ''
    }
    if (!o.anulada) saldo = r2(saldo + cargo - pago)
    movimientos.push({ id: o.id, tipo: NOMBRE_TIPO[o.tipo] ?? o.tipo, numero: o.numero, fecha: o.fecha, detalle, cargo: r2(cargo), pago: r2(pago), saldo, anulada: !!o.anulada })
  }
  return { nombre: ent.nombre, telefono: ent.telefono, saldo: r2(saldo), movimientos }
}

export interface DatosMovimiento {
  lado: Lado
  id: number // cliente o proveedor
  fecha: string
  pagos: { medio_id: number; importe: number }[]
  nota: string | null
}

/** Cobro a un cliente o pago a un proveedor. Entra (o sale) de la caja según el medio. */
export function registrarMovimiento(db: DatabaseSync, d: DatosMovimiento): { id: number; numero: number } {
  validarFecha(d.fecha)
  const pagos = d.pagos.filter((p) => p.importe > 0)
  if (!pagos.length) throw new Error('Poné el importe.')
  const tabla = d.lado === 'cliente' ? 'clientes' : 'proveedores'
  const ent = db.prepare(`SELECT nombre FROM ${tabla} WHERE id = ?`).get(d.id) as { nombre: string } | undefined
  if (!ent) throw new Error(`Elegí el ${d.lado}.`)
  const medio = db.prepare('SELECT cuenta, recargo FROM medios_pago WHERE id = ?')
  const tipo = d.lado === 'cliente' ? 'cobro' : 'pago'
  const total = r2(pagos.reduce((s, p) => s + p.importe, 0))
  return enTransaccion(db, () => {
    const numero = siguienteNumero(db, tipo)
    const id = Number(
      db
        .prepare(`INSERT INTO operaciones (tipo, numero, fecha, ${d.lado}_id, nombre, total, nota) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(tipo, numero, d.fecha, d.id, ent.nombre, total, texto(d.nota)).lastInsertRowid
    )
    const ins = db.prepare('INSERT INTO operacion_pagos (operacion_id, medio_id, cuenta, importe, neto) VALUES (?, ?, ?, ?, ?)')
    for (const p of pagos) {
      const m = medio.get(p.medio_id) as { cuenta: string; recargo: number } | undefined
      if (!m) throw new Error('Medio de pago desconocido.')
      // Lo que se cobra con tarjeta llega con la comisión descontada; lo que se paga sale entero.
      ins.run(id, p.medio_id, m.cuenta, r2(p.importe), tipo === 'cobro' ? r2(p.importe / (1 + m.recargo / 100)) : r2(p.importe))
    }
    return { id, numero }
  })
}

/** Ajuste o nota de crédito en la cuenta: positivo sube lo que debe, negativo lo baja. No toca caja ni stock. */
export function registrarAjusteCuenta(db: DatabaseSync, d: { lado: Lado; id: number; fecha: string; importe: number; nota: string }): { id: number; numero: number } {
  validarFecha(d.fecha)
  if (!d.importe) throw new Error('Poné el importe del ajuste.')
  if (!d.nota?.trim()) throw new Error('Escribí el motivo del ajuste.')
  const tabla = d.lado === 'cliente' ? 'clientes' : 'proveedores'
  const ent = db.prepare(`SELECT nombre FROM ${tabla} WHERE id = ?`).get(d.id) as { nombre: string } | undefined
  if (!ent) throw new Error(`Elegí el ${d.lado}.`)
  const tipo = d.lado === 'cliente' ? 'ajuste_cliente' : 'ajuste_proveedor'
  return enTransaccion(db, () => {
    const numero = siguienteNumero(db, tipo)
    const id = Number(
      db
        .prepare(`INSERT INTO operaciones (tipo, numero, fecha, ${d.lado}_id, nombre, total, nota) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(tipo, numero, d.fecha, d.id, ent.nombre, r2(d.importe), d.nota.trim()).lastInsertRowid
    )
    return { id, numero }
  })
}

const fechaCorta = (f: string): string => (f ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(2, 4)}` : '')

/** Resumen de cuenta para mandar por WhatsApp: últimos 20 movimientos y saldo. */
export function resumenCuentaWhatsApp(db: DatabaseSync, lado: Lado, id: number): string {
  const cc = cuentaCorriente(db, lado, id)
  const neg = (db.prepare("SELECT valor FROM config WHERE clave = 'negocio'").get() as { valor: string } | undefined)?.valor
  const nombreNegocio = neg ? (JSON.parse(neg) as { nombre?: string }).nombre ?? 'Alemar Accesorios' : 'Alemar Accesorios'
  const lineas = cc.movimientos
    .filter((m) => !m.anulada)
    .slice(-20)
    .map((m) => {
      const imp = m.cargo && m.pago ? `${p$(m.cargo)} (pagó ${p$(m.pago)})` : m.cargo ? p$(m.cargo) : `− ${p$(m.pago)}`
      return `${fechaCorta(m.fecha)} ${m.tipo}${m.numero ? ' N° ' + m.numero : ''}: ${imp}`
    })
  const s = cc.saldo
  const cierre =
    Math.abs(s) < 0.5 ? 'Saldo: *al día* ✅' : lado === 'cliente' ? (s > 0 ? `Saldo a pagar: *${p$(s)}*` : `Saldo a tu favor: *${p$(-s)}*`) : s > 0 ? `Saldo a pagarte: *${p$(s)}*` : `Saldo a nuestro favor: *${p$(-s)}*`
  return [`*${nombreNegocio}* · Resumen de cuenta`, cc.nombre, '', ...lineas, '', cierre].join('\n')
}

// ---------- Caja ----------

/** Signo con que cada tipo de operación mueve la caja (pase y arqueo guardan el neto con signo). */
const SIGNO_CAJA = `CASE WHEN o.tipo IN ('compra', 'pago', 'gasto') THEN -p.neto ELSE p.neto END`

export function cuentasCaja(db: DatabaseSync): { cuenta: string; saldo: number }[] {
  const cuentas = db
    .prepare(
      `SELECT cuenta FROM (SELECT cuenta, MIN(orden) AS o FROM medios_pago WHERE activo = 1 GROUP BY cuenta
        UNION ALL SELECT DISTINCT cuenta, 999 FROM operacion_pagos) GROUP BY cuenta ORDER BY MIN(o), cuenta`
    )
    .all() as { cuenta: string }[]
  const saldo = db.prepare(`SELECT COALESCE(SUM(${SIGNO_CAJA}), 0) AS s FROM operacion_pagos p JOIN operaciones o ON o.id = p.operacion_id WHERE o.anulada = 0 AND p.cuenta = ?`)
  return cuentas.map((c) => ({ cuenta: c.cuenta, saldo: r2((saldo.get(c.cuenta) as { s: number }).s) }))
}

export interface MovimientoCaja {
  operacion_id: number
  tipo: string
  tipo_codigo: string
  numero: number | null
  fecha: string
  detalle: string
  cuenta: string
  medio: string | null
  entrada: number
  salida: number
  comision: number
  anulada: boolean
}

export function movimientosCaja(db: DatabaseSync, f: { desde: string; hasta: string; cuenta?: string | null }): { movimientos: MovimientoCaja[]; entradas: number; salidas: number } {
  const filas = db
    .prepare(
      `SELECT o.id, o.tipo, o.numero, o.fecha, o.nombre, o.rubro, o.nota, o.anulada, p.cuenta, p.importe, ${SIGNO_CAJA} AS mov, m.nombre AS medio
       FROM operacion_pagos p JOIN operaciones o ON o.id = p.operacion_id LEFT JOIN medios_pago m ON m.id = p.medio_id
       WHERE o.fecha BETWEEN ? AND ? AND (? IS NULL OR p.cuenta = ?) AND o.tipo <> 'presupuesto'
       ORDER BY o.fecha DESC, o.id DESC, p.id`
    )
    .all(f.desde, f.hasta, f.cuenta ?? null, f.cuenta ?? null) as {
    id: number
    tipo: string
    numero: number | null
    fecha: string
    nombre: string | null
    rubro: string | null
    nota: string | null
    anulada: number
    cuenta: string
    importe: number
    mov: number
    medio: string | null
  }[]
  let entradas = 0
  let salidas = 0
  const movimientos = filas.map((r) => {
    if (!r.anulada) {
      if (r.mov > 0) entradas += r.mov
      else salidas -= r.mov
    }
    const detalle =
      r.tipo === 'gasto' || r.tipo === 'ingreso'
        ? [r.rubro, r.nota].filter(Boolean).join(' · ')
        : r.tipo === 'pase' || r.tipo === 'ajuste_caja'
          ? (r.nota ?? '')
          : [r.nombre, r.nota].filter(Boolean).join(' · ')
    return {
      operacion_id: r.id,
      tipo: NOMBRE_TIPO[r.tipo] ?? r.tipo,
      tipo_codigo: r.tipo,
      numero: r.numero,
      fecha: r.fecha,
      detalle,
      cuenta: r.cuenta,
      medio: r.medio,
      entrada: r.mov > 0 ? r2(r.mov) : 0,
      salida: r.mov < 0 ? r2(-r.mov) : 0,
      comision: r.mov > 0 && Math.abs(r.importe) > r.mov ? r2(Math.abs(r.importe) - r.mov) : 0,
      anulada: !!r.anulada
    }
  })
  return { movimientos, entradas: r2(entradas), salidas: r2(salidas) }
}

export const RUBROS_BASE = ['Alquiler', 'Sueldos', 'Servicios (luz, agua, internet)', 'Impuestos', 'Fletes y envíos', 'Publicidad', 'Insumos', 'Mantenimiento', 'Retiro de socios', 'Otros']

export function rubros(db: DatabaseSync, tipo: 'gasto' | 'ingreso'): string[] {
  const usados = (db.prepare('SELECT DISTINCT rubro FROM operaciones WHERE tipo = ? AND rubro IS NOT NULL').all(tipo) as { rubro: string }[]).map((r) => r.rubro)
  const base = tipo === 'gasto' ? RUBROS_BASE : ['Aporte de socios', 'Otros']
  return [...new Set([...base, ...usados])]
}

/** Gasto (sale plata) o ingreso que no es venta (entra plata), en una cuenta. */
export function registrarGastoIngreso(
  db: DatabaseSync,
  d: { tipo: 'gasto' | 'ingreso'; fecha: string; rubro: string; cuenta: string; importe: number; nota: string | null }
): { id: number; numero: number } {
  validarFecha(d.fecha)
  if (!(d.importe > 0)) throw new Error('Poné el importe.')
  if (!d.rubro?.trim()) throw new Error(`Elegí el rubro del ${d.tipo}.`)
  if (!d.cuenta?.trim()) throw new Error('Elegí de qué cuenta sale.')
  return enTransaccion(db, () => {
    const numero = siguienteNumero(db, d.tipo)
    const id = Number(
      db
        .prepare('INSERT INTO operaciones (tipo, numero, fecha, nombre, total, rubro, nota) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(d.tipo, numero, d.fecha, d.rubro.trim(), r2(d.importe), d.rubro.trim(), texto(d.nota)).lastInsertRowid
    )
    db.prepare('INSERT INTO operacion_pagos (operacion_id, medio_id, cuenta, importe, neto) VALUES (?, NULL, ?, ?, ?)').run(id, d.cuenta.trim(), r2(d.importe), r2(d.importe))
    return { id, numero }
  })
}

/** Pase entre cuentas (ej: depositar efectivo en el banco). */
export function registrarPase(db: DatabaseSync, d: { fecha: string; desde: string; hacia: string; importe: number; nota: string | null }): { id: number; numero: number } {
  validarFecha(d.fecha)
  if (!(d.importe > 0)) throw new Error('Poné el importe.')
  if (!d.desde || !d.hacia || d.desde === d.hacia) throw new Error('Elegí dos cuentas distintas.')
  return enTransaccion(db, () => {
    const numero = siguienteNumero(db, 'pase')
    const nota = `${d.desde} → ${d.hacia}${d.nota?.trim() ? ' · ' + d.nota.trim() : ''}`
    const id = Number(
      db.prepare('INSERT INTO operaciones (tipo, numero, fecha, total, nota) VALUES (?, ?, ?, ?, ?)').run('pase', numero, d.fecha, r2(d.importe), nota).lastInsertRowid
    )
    const ins = db.prepare('INSERT INTO operacion_pagos (operacion_id, medio_id, cuenta, importe, neto) VALUES (?, NULL, ?, ?, ?)')
    ins.run(id, d.desde, -r2(d.importe), -r2(d.importe))
    ins.run(id, d.hacia, r2(d.importe), r2(d.importe))
    return { id, numero }
  })
}

/** Arqueo: se carga lo que hay contado y la diferencia queda como ajuste de caja. */
export function registrarArqueo(db: DatabaseSync, d: { fecha: string; cuenta: string; contado: number; nota: string | null }): { id: number; numero: number; diferencia: number } | { diferencia: 0 } {
  validarFecha(d.fecha)
  if (!(d.contado >= 0)) throw new Error('Poné cuánto contaste.')
  const actual = cuentasCaja(db).find((c) => c.cuenta === d.cuenta)?.saldo ?? 0
  const diferencia = r2(d.contado - actual)
  if (Math.abs(diferencia) < 0.005) return { diferencia: 0 }
  return enTransaccion(db, () => {
    const numero = siguienteNumero(db, 'ajuste_caja')
    const nota = `Arqueo de ${d.cuenta}: había ${p$(actual)}, se contó ${p$(d.contado)}${d.nota?.trim() ? ' · ' + d.nota.trim() : ''}`
    const id = Number(
      db.prepare('INSERT INTO operaciones (tipo, numero, fecha, total, nota) VALUES (?, ?, ?, ?, ?)').run('ajuste_caja', numero, d.fecha, diferencia, nota).lastInsertRowid
    )
    db.prepare('INSERT INTO operacion_pagos (operacion_id, medio_id, cuenta, importe, neto) VALUES (?, NULL, ?, ?, ?)').run(id, d.cuenta, diferencia, diferencia)
    return { id, numero, diferencia }
  })
}

/** Anula o recupera un movimiento de caja o de cuenta (cobro, pago, gasto, ingreso, pase, arqueo, ajuste). */
export function anularMovimiento(db: DatabaseSync, id: number, anular: boolean): void {
  const o = db.prepare('SELECT tipo FROM operaciones WHERE id = ?').get(id) as { tipo: string } | undefined
  if (!o || !['cobro', 'pago', 'gasto', 'ingreso', 'pase', 'ajuste_caja', 'ajuste_cliente', 'ajuste_proveedor'].includes(o.tipo)) throw new Error('No existe ese movimiento.')
  db.prepare('UPDATE operaciones SET anulada = ? WHERE id = ?').run(anular ? 1 : 0, id)
}

// ---------- Informes ----------

export interface Informe {
  mes: string
  ventas: number // cantidad
  vendido: number // con IVA
  iva: number
  neto: number
  costo: number
  comisiones: number
  gastos: number
  otrosIngresos: number
  ganancia: number
  margen: number | null // % de ganancia sobre lo neto
  sinCosto: { cantidad: number; importe: number; productos: string[] }
  compras: number
  cobrado: number // lo que entró por ventas y cobros (con comisión ya descontada)
  gastosPorRubro: { rubro: string; total: number }[]
  porCategoria: { categoria: string; vendido: number; ganancia: number }[]
  ranking: { descripcion: string; cantidad: number; vendido: number; ganancia: number | null }[]
  porMedio: { medio: string; importe: number }[]
  meses: { mes: string; vendido: number; ganancia: number }[]
}

interface Linea {
  operacion_id: number
  total: number
  descripcion: string
  categoria: string | null
  cantidad: number
  bruto: number // precio_unitario × cantidad
  costo: number | null
  iva: number
}

function resultadoMes(db: DatabaseSync, mes: string): Omit<Informe, 'meses' | 'porMedio' | 'cobrado' | 'compras'> {
  const lineas = db
    .prepare(
      `SELECT o.id AS operacion_id, o.total, i.descripcion, c.nombre AS categoria, i.cantidad, i.precio_unitario * i.cantidad AS bruto, i.costo, i.iva
       FROM operacion_items i JOIN operaciones o ON o.id = i.operacion_id
       LEFT JOIN productos p ON p.id = i.producto_id LEFT JOIN categorias c ON c.id = p.categoria_id
       WHERE o.tipo = 'venta' AND o.anulada = 0 AND substr(o.fecha, 1, 7) = ?`
    )
    .all(mes) as unknown as Linea[]
  // El total de cada venta ya tiene el descuento: se reparte en proporción entre sus renglones.
  const brutoPorOp = new Map<number, number>()
  for (const l of lineas) brutoPorOp.set(l.operacion_id, (brutoPorOp.get(l.operacion_id) ?? 0) + l.bruto)
  const ops = db.prepare("SELECT count(*) AS n, COALESCE(SUM(total), 0) AS t FROM operaciones WHERE tipo = 'venta' AND anulada = 0 AND substr(fecha, 1, 7) = ?").get(mes) as {
    n: number
    t: number
  }
  let iva = 0
  let costo = 0
  const sinCosto = { cantidad: 0, importe: 0, productos: new Set<string>() }
  const rank = new Map<string, { descripcion: string; cantidad: number; vendido: number; ganancia: number | null }>()
  const cats = new Map<string, { categoria: string; vendido: number; ganancia: number }>()
  for (const l of lineas) {
    const b = brutoPorOp.get(l.operacion_id) || 1
    const importe = (l.bruto * l.total) / b
    const neto = importe / (1 + l.iva / 100)
    iva += importe - neto
    const c = l.costo == null ? null : l.costo * l.cantidad
    if (c == null) {
      sinCosto.cantidad++
      sinCosto.importe += importe
      sinCosto.productos.add(l.descripcion)
    } else costo += c
    const g = c == null ? null : neto - c
    const r = rank.get(l.descripcion) ?? { descripcion: l.descripcion, cantidad: 0, vendido: 0, ganancia: 0 }
    r.cantidad += l.cantidad
    r.vendido += importe
    r.ganancia = r.ganancia == null || g == null ? null : r.ganancia + g
    rank.set(l.descripcion, r)
    const cat = l.categoria ?? 'Sin categoría'
    const k = cats.get(cat) ?? { categoria: cat, vendido: 0, ganancia: 0 }
    k.vendido += importe
    k.ganancia += g ?? 0
    cats.set(cat, k)
  }
  const comisiones = (
    db
      .prepare(
        `SELECT COALESCE(SUM(p.importe - p.neto), 0) AS c FROM operacion_pagos p JOIN operaciones o ON o.id = p.operacion_id
         WHERE o.tipo IN ('venta', 'cobro') AND o.anulada = 0 AND substr(o.fecha, 1, 7) = ?`
      )
      .get(mes) as { c: number }
  ).c
  const gastosPorRubro = db
    .prepare(
      `SELECT COALESCE(rubro, 'Otros') AS rubro, SUM(total) AS total FROM operaciones
       WHERE tipo = 'gasto' AND anulada = 0 AND substr(fecha, 1, 7) = ? GROUP BY 1 ORDER BY 2 DESC`
    )
    .all(mes) as { rubro: string; total: number }[]
  // Los retiros de los socios no son un gasto del negocio: se muestran pero no restan a la ganancia.
  const gastos = gastosPorRubro.filter((g) => g.rubro !== 'Retiro de socios').reduce((s, g) => s + g.total, 0)
  const otrosIngresos = (
    db
      .prepare("SELECT COALESCE(SUM(total), 0) AS t FROM operaciones WHERE tipo = 'ingreso' AND anulada = 0 AND rubro <> 'Aporte de socios' AND substr(fecha, 1, 7) = ?")
      .get(mes) as { t: number }
  ).t
  const neto = ops.t - iva
  const ganancia = neto - costo - comisiones - gastos + otrosIngresos
  const ordenar = <T extends { vendido: number }>(xs: Iterable<T>): T[] => [...xs].sort((a, b) => b.vendido - a.vendido)
  return {
    mes,
    ventas: ops.n,
    vendido: r2(ops.t),
    iva: r2(iva),
    neto: r2(neto),
    costo: r2(costo),
    comisiones: r2(comisiones),
    gastos: r2(gastos),
    otrosIngresos: r2(otrosIngresos),
    ganancia: r2(ganancia),
    margen: neto > 0 ? Math.round((ganancia / neto) * 1000) / 10 : null,
    sinCosto: { cantidad: sinCosto.cantidad, importe: r2(sinCosto.importe), productos: [...sinCosto.productos].slice(0, 12) },
    gastosPorRubro: gastosPorRubro.map((g) => ({ rubro: g.rubro, total: r2(g.total) })),
    porCategoria: ordenar(cats.values()).map((c) => ({ ...c, vendido: r2(c.vendido), ganancia: r2(c.ganancia) })),
    ranking: ordenar(rank.values())
      .slice(0, 12)
      .map((r) => ({ ...r, vendido: r2(r.vendido), ganancia: r.ganancia == null ? null : r2(r.ganancia) }))
  }
}

const mesAnterior = (mes: string, n: number): string => {
  const [a, m] = mes.split('-').map(Number)
  const d = new Date(a, m - 1 - n, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function informeMes(db: DatabaseSync, mes: string): Informe {
  if (!/^\d{4}-\d{2}$/.test(mes)) throw new Error('Mes no válido.')
  const r = resultadoMes(db, mes)
  const compras = (db.prepare("SELECT COALESCE(SUM(total), 0) AS t FROM operaciones WHERE tipo = 'compra' AND anulada = 0 AND substr(fecha, 1, 7) = ?").get(mes) as { t: number }).t
  const porMedio = db
    .prepare(
      `SELECT COALESCE(m.nombre, p.cuenta) AS medio, SUM(p.importe) AS importe, SUM(p.neto) AS neto FROM operacion_pagos p
       JOIN operaciones o ON o.id = p.operacion_id LEFT JOIN medios_pago m ON m.id = p.medio_id
       WHERE o.tipo IN ('venta', 'cobro') AND o.anulada = 0 AND substr(o.fecha, 1, 7) = ? GROUP BY 1 ORDER BY 2 DESC`
    )
    .all(mes) as { medio: string; importe: number; neto: number }[]
  const meses = [5, 4, 3, 2, 1, 0].map((n) => {
    const m = mesAnterior(mes, n)
    const x = n === 0 ? r : resultadoMes(db, m)
    return { mes: m, vendido: x.vendido, ganancia: x.ganancia }
  })
  return {
    ...r,
    compras: r2(compras),
    cobrado: r2(porMedio.reduce((s, p) => s + p.neto, 0)),
    porMedio: porMedio.map((p) => ({ medio: p.medio, importe: r2(p.importe) })),
    meses
  }
}
