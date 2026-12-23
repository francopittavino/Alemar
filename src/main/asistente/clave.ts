import Anthropic from '@anthropic-ai/sdk'
import { app, safeStorage } from 'electron'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// La clave de la API se guarda cifrada con el almacén seguro de Windows (DPAPI), nunca en la base ni en el repo.
const archivo = (): string => join(app.getPath('userData'), 'claude.key')

export function guardarClave(clave: string): void {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('El cifrado del sistema no está disponible')
  writeFileSync(archivo(), safeStorage.encryptString(clave.trim()))
}

export function borrarClave(): void {
  rmSync(archivo(), { force: true })
}

export function hayClave(): boolean {
  return existsSync(archivo()) || !!process.env.ANTHROPIC_API_KEY
}

export function crearClienteClaude(): Anthropic {
  if (existsSync(archivo())) return new Anthropic({ apiKey: safeStorage.decryptString(readFileSync(archivo())) })
  // Sin clave guardada: credenciales del entorno (ANTHROPIC_API_KEY o `ant auth login`), útil en desarrollo.
  return new Anthropic()
}
