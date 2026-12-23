import { app, BrowserWindow, clipboard, dialog, ipcMain, shell } from 'electron'
import { writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { Asistente } from './asistente'
import { borrarClave, crearClienteClaude, guardarClave, hayClave } from './asistente/clave'
import { abrirBase } from './db'
import { copiarImagen, nombreArchivo, renderizar } from './documentos'
import * as cuentas from './negocio/cuentas'
import { agregarFotos, fotosDe, quitarFoto, registrarEsquemaFotos, servirFotos } from './fotos'
import {
  anularOperacion,
  buscarClientes,
  buscarParaVender,
  buscarProveedores,
  calcularTotales,
  cambiarEstadoPresupuesto,
  crearClienteRapido,
  datosParaEditar,
  guardarOperacion,
  listarOperaciones,
  mediosPago,
  obtenerOperacion,
  resumenInicio,
  textoWhatsApp,
  type DatosOperacion,
  type FiltroOperaciones
} from './negocio/operaciones'
import { adivinarMapeo, categoriaDelArchivo, leerArchivo, leerTexto, type Tabla } from './importacion/leer'
import { aplicarAumento, aplicarImportacion, planAumento, planImportacion, type OpcionesAumento, type OpcionesImportacion } from './negocio/listas'
import {
  catalogos,
  crearProveedor,
  guardarMargenCategoria,
  guardarProducto,
  historialPrecios,
  listarProductos,
  obtenerProducto,
  type DatosProducto,
  type FiltroProductos
} from './negocio/productos'

// Carpeta de datos alternativa (pruebas, o una segunda instalación en la misma PC).
if (process.env.ALEMAR_DATOS) app.setPath('userData', process.env.ALEMAR_DATOS)

let db: DatabaseSync
let asistente: Asistente
const confirmacionesPendientes = new Map<string, (ok: boolean) => void>()
// Listas leídas que esperan ser importadas (se guardan acá para no ir y venir con miles de filas).
const listasAbiertas = new Map<string, { archivo: string; tablas: Tabla[] }>()

function resumenLista(id: string, archivo: string, tablas: Tabla[]): ListaAbierta {
  return {
    id,
    archivo,
    categoriaSugerida: categoriaDelArchivo(archivo),
    tablas: tablas.map((t) => ({ nombre: t.nombre, columnas: t.columnas, muestra: t.filas.slice(0, 8), total: t.filas.length, mapeo: adivinarMapeo(t) }))
  }
}

export interface ListaAbierta {
  id: string
  archivo: string
  categoriaSugerida: string
  tablas: { nombre: string; columnas: string[]; muestra: Tabla['filas']; total: number; mapeo: ReturnType<typeof adivinarMapeo> }[]
}

function tablaAbierta(id: string, hoja: number): { archivo: string; tabla: Tabla } {
  const l = listasAbiertas.get(id)
  const tabla = l?.tablas[hoja]
  if (!l || !tabla) throw new Error('La lista ya no está abierta: volvé a elegir el archivo.')
  return { archivo: l.archivo, tabla }
}

function crearVentana(): void {
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    title: 'Alemar',
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.mjs'),
      contextIsolation: true,
      sandbox: false
    }
  })
  win.once('ready-to-show', () => win.maximize())
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else win.loadFile(join(import.meta.dirname, '../renderer/index.html'))
}

registrarEsquemaFotos()

app.whenReady().then(() => {
  servirFotos()
  db = abrirBase(join(app.getPath('userData'), 'alemar.db'))
  asistente = new Asistente(db, crearClienteClaude)

  ipcMain.handle('sistema:info', () => {
    const contar = (t: string): number => (db.prepare(`SELECT count(*) n FROM ${t}`).get() as { n: number }).n
    return {
      version: app.getVersion(),
      base: join(app.getPath('userData'), 'alemar.db'),
      productos: contar('productos'),
      clientes: contar('clientes'),
      operaciones: contar('operaciones')
    }
  })

  // ---- Asistente ----
  ipcMain.handle('asistente:enviar', async (ev, texto: string) => {
    const wc = ev.sender
    await asistente.enviar(
      texto,
      (e) => wc.send('asistente:evento', e),
      // Pedido del usuario: el asistente hace las acciones sin pedir confirmación.
      async () => true
    )
  })
  ipcMain.handle('asistente:responder', (_ev, id: string, ok: boolean) => {
    confirmacionesPendientes.get(id)?.(ok)
    confirmacionesPendientes.delete(id)
  })
  ipcMain.handle('asistente:detener', () => {
    asistente.detener()
    for (const r of confirmacionesPendientes.values()) r(false)
    confirmacionesPendientes.clear()
  })
  ipcMain.handle('asistente:reiniciar', () => asistente.reiniciar())
  ipcMain.handle('asistente:hayClave', () => hayClave())
  ipcMain.handle('asistente:guardarClave', (_ev, clave: string) => (clave ? guardarClave(clave) : borrarClave()))

  // ---- Productos ----
  ipcMain.handle('productos:listar', (_e, f: FiltroProductos) => listarProductos(db, f))
  ipcMain.handle('productos:obtener', (_e, id: number) => obtenerProducto(db, id))
  ipcMain.handle('productos:guardar', (_e, d: DatosProducto) => guardarProducto(db, d))
  ipcMain.handle('productos:historial', (_e, id: number) => historialPrecios(db, id))
  ipcMain.handle('productos:catalogos', () => catalogos(db))
  ipcMain.handle('categorias:margen', (_e, id: number, margen: number | null) => guardarMargenCategoria(db, id, margen))
  ipcMain.handle('proveedores:crear', (_e, nombre: string) => crearProveedor(db, nombre))

  // ---- Fotos de productos ----
  ipcMain.handle('fotos:listar', (_e, productoId: number) => fotosDe(db, productoId))
  ipcMain.handle('fotos:agregar', async (ev, productoId: number) => {
    const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(ev.sender)!, {
      title: 'Elegir fotos del producto',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Imágenes', extensions: ['jpg', 'jpeg', 'png', 'webp'] }]
    })
    return r.canceled ? fotosDe(db, productoId) : agregarFotos(db, productoId, r.filePaths)
  })
  ipcMain.handle('fotos:quitar', (_e, fotoId: number) => quitarFoto(db, fotoId))

  // ---- Ventas y presupuestos ----
  ipcMain.handle('ops:calcular', (_e, d: DatosOperacion) => calcularTotales(db, d))
  ipcMain.handle('ops:guardar', (_e, d: DatosOperacion) => guardarOperacion(db, d))
  ipcMain.handle('ops:listar', (_e, f: FiltroOperaciones) => listarOperaciones(db, f))
  ipcMain.handle('ops:obtener', (_e, id: number) => obtenerOperacion(db, id))
  ipcMain.handle('ops:paraEditar', (_e, id: number, pasarAVenta: boolean) => datosParaEditar(db, id, pasarAVenta))
  ipcMain.handle('ops:estado', (_e, id: number, estado: 'abierto' | 'perdido') => cambiarEstadoPresupuesto(db, id, estado))
  ipcMain.handle('ops:anular', (_e, id: number, anular: boolean) => anularOperacion(db, id, anular))
  ipcMain.handle('ops:copiarWhatsapp', async (_e, id: number) => {
    const t = textoWhatsApp(db, id)
    await clipboard.writeText(t)
    return t
  })
  ipcMain.handle('ops:copiarImagen', (_e, id: number) => copiarImagen(db, id))
  ipcMain.handle('ops:guardarDocumento', async (ev, id: number, formato: 'pdf' | 'jpg') => {
    const win = BrowserWindow.fromWebContents(ev.sender)!
    const r = await dialog.showSaveDialog(win, {
      title: formato === 'pdf' ? 'Guardar PDF' : 'Guardar imagen',
      defaultPath: join(app.getPath('documents'), nombreArchivo(db, id, formato)),
      filters: [formato === 'pdf' ? { name: 'PDF', extensions: ['pdf'] } : { name: 'Imagen JPG', extensions: ['jpg'] }]
    })
    if (r.canceled || !r.filePath) return null
    await writeFile(r.filePath, await renderizar(db, id, formato))
    return r.filePath
  })
  ipcMain.handle('sistema:mostrarArchivo', (_e, ruta: string) => shell.showItemInFolder(ruta))
  ipcMain.handle('ops:buscarProductos', (_e, texto: string, paraComprar?: boolean) => buscarParaVender(db, texto, 30, !!paraComprar))
  ipcMain.handle('proveedores:buscar', (_e, texto: string) => buscarProveedores(db, texto))
  ipcMain.handle('ops:medios', () => mediosPago(db))
  ipcMain.handle('ops:inicio', () => resumenInicio(db))
  ipcMain.handle('clientes:buscar', (_e, texto: string) => buscarClientes(db, texto))
  ipcMain.handle('clientes:crearRapido', (_e, d: { nombre: string; telefono?: string; vehiculo?: string }) => crearClienteRapido(db, d))

  // ---- Clientes, proveedores y cuentas corrientes ----
  ipcMain.handle('clientes:listar', (_e, f: cuentas.FiltroCuentas) => cuentas.listarClientes(db, f))
  ipcMain.handle('clientes:obtener', (_e, id: number) => cuentas.obtenerCliente(db, id))
  ipcMain.handle('clientes:guardar', (_e, d: cuentas.DatosCliente) => cuentas.guardarCliente(db, d))
  ipcMain.handle('clientes:baja', (_e, id: number, baja: boolean) => cuentas.bajaCliente(db, id, baja))
  ipcMain.handle('proveedores:listar', (_e, f: cuentas.FiltroCuentas) => cuentas.listarProveedores(db, f))
  ipcMain.handle('proveedores:obtener', (_e, id: number) => cuentas.obtenerProveedor(db, id))
  ipcMain.handle('proveedores:guardar', (_e, d: cuentas.DatosProveedor) => cuentas.guardarProveedor(db, d))
  ipcMain.handle('proveedores:baja', (_e, id: number, baja: boolean) => cuentas.bajaProveedor(db, id, baja))
  ipcMain.handle('cuentas:corriente', (_e, lado: cuentas.Lado, id: number) => cuentas.cuentaCorriente(db, lado, id))
  ipcMain.handle('cuentas:movimiento', (_e, d: cuentas.DatosMovimiento) => cuentas.registrarMovimiento(db, d))
  ipcMain.handle('cuentas:ajuste', (_e, d: Parameters<typeof cuentas.registrarAjusteCuenta>[1]) => cuentas.registrarAjusteCuenta(db, d))
  ipcMain.handle('cuentas:whatsapp', async (_e, lado: cuentas.Lado, id: number) => {
    const t = cuentas.resumenCuentaWhatsApp(db, lado, id)
    await clipboard.writeText(t)
    return t
  })

  // ---- Caja e informes ----
  ipcMain.handle('caja:cuentas', () => cuentas.cuentasCaja(db))
  ipcMain.handle('caja:movimientos', (_e, f: Parameters<typeof cuentas.movimientosCaja>[1]) => cuentas.movimientosCaja(db, f))
  ipcMain.handle('caja:rubros', (_e, tipo: 'gasto' | 'ingreso') => cuentas.rubros(db, tipo))
  ipcMain.handle('caja:gastoIngreso', (_e, d: Parameters<typeof cuentas.registrarGastoIngreso>[1]) => cuentas.registrarGastoIngreso(db, d))
  ipcMain.handle('caja:pase', (_e, d: Parameters<typeof cuentas.registrarPase>[1]) => cuentas.registrarPase(db, d))
  ipcMain.handle('caja:arqueo', (_e, d: Parameters<typeof cuentas.registrarArqueo>[1]) => cuentas.registrarArqueo(db, d))
  ipcMain.handle('caja:anular', (_e, id: number, anular: boolean) => cuentas.anularMovimiento(db, id, anular))
  ipcMain.handle('informes:mes', (_e, mes: string) => cuentas.informeMes(db, mes))

  // ---- Listas de precios ----
  ipcMain.handle('listas:abrir', async (ev): Promise<ListaAbierta | null> => {
    const win = BrowserWindow.fromWebContents(ev.sender)
    const r = await dialog.showOpenDialog(win!, {
      title: 'Elegí la lista de precios',
      properties: ['openFile'],
      filters: [
        { name: 'Listas de precios', extensions: ['xlsx', 'xls', 'xlsm', 'ods', 'csv', 'txt', 'pdf'] },
        { name: 'Todos los archivos', extensions: ['*'] }
      ]
    })
    if (r.canceled || !r.filePaths[0]) return null
    const leido = await leerArchivo(r.filePaths[0])
    if (!leido.tablas.length) throw new Error('No encontré filas con código y precio en ese archivo.')
    const id = randomUUID()
    listasAbiertas.set(id, leido)
    return resumenLista(id, leido.archivo, leido.tablas)
  })
  ipcMain.handle('listas:pegar', (_e, texto: string): ListaAbierta => {
    const tablas = leerTexto(texto)
    if (!tablas.length) throw new Error('No hay filas en lo que pegaste.')
    const id = randomUUID()
    listasAbiertas.set(id, { archivo: 'Datos pegados', tablas })
    return resumenLista(id, 'Datos pegados', tablas)
  })
  ipcMain.handle('listas:plan', (_e, id: string, hoja: number, op: OpcionesImportacion) => planImportacion(db, tablaAbierta(id, hoja).tabla, op))
  ipcMain.handle('listas:aplicar', (_e, id: string, hoja: number, op: OpcionesImportacion, filas: number[] | null) => {
    const { archivo, tabla } = tablaAbierta(id, hoja)
    const r = aplicarImportacion(db, tabla, op, filas, archivo)
    listasAbiertas.delete(id)
    return r
  })
  ipcMain.handle('listas:cerrar', (_e, id: string) => void listasAbiertas.delete(id))
  ipcMain.handle('precios:planAumento', (_e, op: OpcionesAumento) => planAumento(db, op))
  ipcMain.handle('precios:aplicarAumento', (_e, op: OpcionesAumento, ids: number[] | null) => aplicarAumento(db, op, ids))

  crearVentana()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) crearVentana()
  })
})

app.on('window-all-closed', () => {
  db?.close()
  if (process.platform !== 'darwin') app.quit()
})
