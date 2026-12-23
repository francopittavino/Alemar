import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { abrirBase } from './db'

let db: DatabaseSync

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

  crearVentana()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) crearVentana()
  })
})

app.on('window-all-closed', () => {
  db?.close()
  if (process.platform !== 'darwin') app.quit()
})
