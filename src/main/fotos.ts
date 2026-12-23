// Fotos de productos: archivos en <datos>/fotos, registrados en producto_fotos.
// La interfaz las pide con el protocolo foto://f/<archivo>.
import { app, net, protocol } from 'electron'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { DatabaseSync } from 'node:sqlite'

export const MAX_FOTOS = 3
const TIPOS: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }

export function carpetaFotos(): string {
  const dir = join(app.getPath('userData'), 'fotos')
  mkdirSync(dir, { recursive: true })
  return dir
}

/** Antes de app.ready. */
export function registrarEsquemaFotos(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: 'foto', privileges: { standard: true, secure: true, supportFetchAPI: true } }])
}

/** Después de app.ready. Solo sirve archivos de la carpeta de fotos (basename evita salir de ella). */
export function servirFotos(): void {
  protocol.handle('foto', (req) => {
    const nombre = basename(decodeURIComponent(new URL(req.url).pathname))
    const ruta = join(carpetaFotos(), nombre)
    if (!TIPOS[extname(nombre).toLowerCase()] || !existsSync(ruta)) return new Response('No existe', { status: 404 })
    return net.fetch(pathToFileURL(ruta).toString())
  })
}

export interface Foto {
  id: number
  archivo: string
}

export function fotosDe(db: DatabaseSync, productoId: number): Foto[] {
  return db.prepare('SELECT id, archivo FROM producto_fotos WHERE producto_id = ? ORDER BY orden, id').all(productoId) as unknown as Foto[]
}

export function agregarFotos(db: DatabaseSync, productoId: number, rutas: string[]): Foto[] {
  const hay = fotosDe(db, productoId).length
  if (hay + rutas.length > MAX_FOTOS) throw new Error(`Hasta ${MAX_FOTOS} fotos por producto.`)
  const ins = db.prepare('INSERT INTO producto_fotos (producto_id, archivo, orden) VALUES (?, ?, ?)')
  rutas.forEach((r, i) => {
    const ext = extname(r).toLowerCase()
    if (!TIPOS[ext]) throw new Error('Formato de imagen no admitido (usá JPG, PNG o WEBP).')
    const archivo = `p${productoId}-${Date.now()}-${i}${ext}`
    copyFileSync(r, join(carpetaFotos(), archivo))
    ins.run(productoId, archivo, hay + i)
  })
  return fotosDe(db, productoId)
}

export function quitarFoto(db: DatabaseSync, fotoId: number): void {
  const f = db.prepare('SELECT archivo FROM producto_fotos WHERE id = ?').get(fotoId) as { archivo: string } | undefined
  if (!f) return
  db.prepare('DELETE FROM producto_fotos WHERE id = ?').run(fotoId)
  // Si otro producto usa el mismo archivo, se deja.
  if (!db.prepare('SELECT 1 FROM producto_fotos WHERE archivo = ?').get(f.archivo)) rmSync(join(carpetaFotos(), basename(f.archivo)), { force: true })
}

/** Para incrustar en el documento (PDF / imagen). */
export function fotoComoDataUrl(archivo: string): string | null {
  const ruta = join(carpetaFotos(), basename(archivo))
  const tipo = TIPOS[extname(archivo).toLowerCase()]
  if (!tipo || !existsSync(ruta)) return null
  return `data:${tipo};base64,${readFileSync(ruta).toString('base64')}`
}
