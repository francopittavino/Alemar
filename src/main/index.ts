import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { Asistente } from './asistente'
import { borrarClave, crearClienteClaude, guardarClave, hayClave } from './asistente/clave'
import { abrirBase } from './db'

let db: DatabaseSync
let asistente: Asistente
const confirmacionesPendientes = new Map<string, (ok: boolean) => void>()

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

app.whenReady().then(() => {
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
      (accion) =>
        new Promise<boolean>((resolve) => {
          const id = randomUUID()
          confirmacionesPendientes.set(id, resolve)
          wc.send('asistente:confirmar', { id, ...accion })
        })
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

  crearVentana()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) crearVentana()
  })
})

app.on('window-all-closed', () => {
  db?.close()
  if (process.platform !== 'darwin') app.quit()
})
