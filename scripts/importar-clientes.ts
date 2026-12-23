// Importa clientes y vehículos de la planilla "Base comercial" (hojas Clientes, Vehiculos, Equipamiento y Ventas).
// Usa guardarCliente, así valida igual que la ficha. No importa ventas viejas como operaciones
// (romperían stock, caja e informes): deja un resumen en la nota del cliente.
// Saltea los que ya están (mismo documento o mismo nombre).
//
// Uso: npx rolldown scripts/importar-clientes.ts --format esm --platform node -d .tmp --external "node:*" --external xlsx
//      node .tmp/importar-clientes.js <planilla.xlsx> <carpeta de datos>
// Para probar, correrlo antes sobre una copia de la carpeta de datos.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as XLSX from 'xlsx'
import { abrirBase } from '../src/main/db'
import { guardarCliente, type CondicionIva, type DatosCliente } from '../src/main/negocio/cuentas'

const [archivo, carpeta] = process.argv.slice(2)
if (!archivo || !carpeta) throw new Error('Uso: importar-clientes <planilla.xlsx> <carpeta de datos>')

const wb = XLSX.read(readFileSync(archivo), { cellDates: true })
const hoja = (n: string): Record<string, unknown>[] => XLSX.utils.sheet_to_json(wb.Sheets[n], { defval: null })
const txt = (v: unknown): string | null => (v == null ? null : String(v).trim() || null)
const fechaCorta = (v: unknown): string | null => (v instanceof Date ? v.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' }) : null)
const pesos = (n: number): string => '$ ' + Math.round(n).toLocaleString('es-AR')

const IVA: [RegExp, CondicionIva][] = [
  [/responsable/i, 'RI'],
  [/monotrib/i, 'MT'],
  [/exento/i, 'EX'],
  [/consumidor/i, 'CF']
]

// Faltantes por vehículo (hoja Equipamiento).
const faltan = new Map<string, string>()
for (const e of hoja('Equipamiento')) if (e['Vehiculo_ID'] && txt(e['Accesorios faltantes'])) faltan.set(String(e['Vehiculo_ID']), String(e['Accesorios faltantes']))

const vehiculos = new Map<string, DatosCliente['vehiculos']>()
for (const v of hoja('Vehiculos')) {
  const modelo = txt(v['Vehículo/modelo'])
  if (!v['Cliente_ID'] || !modelo || /sin identificar/i.test(modelo)) continue
  const nota = [
    /inferido/i.test(String(v['Calidad del dato'] ?? '')) ? 'Modelo deducido de lo que compró: confirmar' : null,
    faltan.get(String(v['Vehiculo_ID'])) ? `Le falta: ${faltan.get(String(v['Vehiculo_ID']))}` : null
  ]
    .filter(Boolean)
    .join('. ')
  const lista = vehiculos.get(String(v['Cliente_ID'])) ?? []
  lista.push({ modelo, anio: txt(v['Año']), patente: txt(v['Patente']), color: null, nota: nota || null })
  vehiculos.set(String(v['Cliente_ID']), lista)
}

const db = abrirBase(join(carpeta, 'alemar.db'))
const existentes = db.prepare('SELECT nombre, documento FROM clientes').all() as { nombre: string; documento: string | null }[]
const docs = new Set(existentes.map((c) => c.documento).filter(Boolean))
const nombres = new Set(existentes.map((c) => c.nombre.toLowerCase()))

let creados = 0
let conVehiculo = 0
const salteados: string[] = []
const errores: string[] = []
const iva: Record<string, number> = {}
for (const c of hoja('Clientes')) {
  const nombre = txt(c['Cliente'])
  if (!c['Cliente_ID'] || !nombre) continue
  const documento = txt(c['Documento'])?.replace(/\D/g, '') || null
  if ((documento && docs.has(documento)) || nombres.has(nombre.toLowerCase())) {
    salteados.push(nombre)
    continue
  }
  const ivaTxt = txt(c['Condición IVA'])
  const condicion = IVA.find(([re]) => ivaTxt && re.test(ivaTxt))?.[1] ?? 'CF'
  iva[ivaTxt ? condicion : 'sin dato → CF'] = (iva[ivaTxt ? condicion : 'sin dato → CF'] ?? 0) + 1
  // Domicilio: el de la factura o, si no hay, el del padrón ("Calle 123 Ciudad [ER]").
  const padron = txt(c['Datos del padrón'])?.replace(/\s*\[[A-Z]*\]\s*$/, '').trim() || null
  const localidad = txt(c['Localidad'])?.replace(/^\(\)$/, '') || null
  const comprobantes = Number(c['Comprobantes cargados'] ?? 0)
  const nota = [
    !ivaTxt ? 'Condición de IVA a confirmar' : null,
    comprobantes
      ? `Sistema anterior: ${comprobantes} ${comprobantes === 1 ? 'comprobante' : 'comprobantes'} por ${pesos(Number(c['Ventas cargadas'] ?? 0))}` +
        ((d1, d2) => (!d1 ? '' : d1 === d2 ? `, el ${d1}` : `, del ${d1} al ${d2}`))(fechaCorta(c['Primera compra cargada']), fechaCorta(c['Última compra cargada']))
      : null
  ]
    .filter(Boolean)
    .join('. ')
  const datos: DatosCliente = {
    nombre,
    tipo_doc: documento ? ((txt(c['Tipo documento'])?.toUpperCase() as DatosCliente['tipo_doc']) ?? null) : null,
    documento,
    condicion_iva: condicion,
    domicilio: txt(c['Dirección factura']) ?? padron,
    localidad,
    telefono: txt(c['Teléfono']),
    email: null,
    nota: nota || null,
    saldo_inicial: 0,
    saldo_inicial_fecha: null,
    activo: true,
    vehiculos: vehiculos.get(String(c['Cliente_ID'])) ?? []
  }
  try {
    guardarCliente(db, datos)
    creados++
    if (datos.vehiculos.length) conVehiculo++
    if (documento) docs.add(documento)
    nombres.add(nombre.toLowerCase())
  } catch (e) {
    // Si el documento no valida, se carga igual sin documento y se anota.
    try {
      guardarCliente(db, { ...datos, tipo_doc: null, documento: null, nota: [datos.nota, `Documento a revisar: ${documento}`].filter(Boolean).join('. ') })
      creados++
      errores.push(`${nombre}: ${(e as Error).message} (cargado sin documento)`)
    } catch (e2) {
      errores.push(`${nombre}: ${(e2 as Error).message}`)
    }
  }
}

console.log(`Clientes creados: ${creados} (${conVehiculo} con vehículo)`)
console.log('Condición IVA:', iva)
if (salteados.length) console.log(`Ya estaban (${salteados.length}): ${salteados.join(', ')}`)
if (errores.length) console.log(`Avisos (${errores.length}):\n  ` + errores.join('\n  '))
