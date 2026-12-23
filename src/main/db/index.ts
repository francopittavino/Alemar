import { DatabaseSync } from 'node:sqlite'
import { MIGRACIONES } from './schema'

const MEDIOS_INICIALES: [string, string, number][] = [
  ['Efectivo', 'Caja', 0],
  ['Transferencia', 'Banco', 0],
  ['Mercado Pago 3 cuotas', 'Mercado Pago', 23],
  ['Mercado Pago 6 cuotas', 'Mercado Pago', 39],
  ['ViüMi Macro 3 cuotas', 'ViüMi', 13],
  ['ViüMi Macro 6 cuotas', 'ViüMi', 20],
  ['+Pagos Nación 6 cuotas', '+Pagos Nación', 23]
]

export const CONFIG_INICIAL = {
  negocio: { nombre: 'Alemar Accesorios', direccion: '', whatsapp: '' },
  precios: { recargoLista: 25, redondeo: 1000, cuotas: 6, validezPresupuesto: 7 },
  arca: { cuit: '', puntoVenta: null as number | null, produccion: false }
}

export function abrirBase(archivo: string): DatabaseSync {
  const db = new DatabaseSync(archivo)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;')

  const { user_version: version } = db.prepare('PRAGMA user_version').get() as { user_version: number }
  for (let i = version; i < MIGRACIONES.length; i++) {
    db.exec('BEGIN')
    try {
      db.exec(MIGRACIONES[i])
      if (i === 0) sembrar(db)
      db.exec(`PRAGMA user_version = ${i + 1}`)
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  return db
}

function sembrar(db: DatabaseSync): void {
  const medio = db.prepare('INSERT INTO medios_pago (nombre, cuenta, recargo, orden) VALUES (?, ?, ?, ?)')
  MEDIOS_INICIALES.forEach(([n, c, r], i) => medio.run(n, c, r, i))
  const cfg = db.prepare('INSERT INTO config (clave, valor) VALUES (?, ?)')
  for (const [k, v] of Object.entries(CONFIG_INICIAL)) cfg.run(k, JSON.stringify(v))
}
