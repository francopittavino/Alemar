import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { EventoAsistente } from '../main/asistente'

export interface PedidoConfirmacion {
  id: string
  titulo: string
  detalle: string[]
}

const escuchar = <T>(canal: string, fn: (dato: T) => void): (() => void) => {
  const h = (_e: IpcRendererEvent, dato: T): void => fn(dato)
  ipcRenderer.on(canal, h)
  return () => ipcRenderer.off(canal, h)
}

const api = {
  info: (): Promise<{ version: string; base: string; productos: number; clientes: number; operaciones: number }> =>
    ipcRenderer.invoke('sistema:info'),

  asistente: {
    enviar: (texto: string): Promise<void> => ipcRenderer.invoke('asistente:enviar', texto),
    responder: (id: string, ok: boolean): Promise<void> => ipcRenderer.invoke('asistente:responder', id, ok),
    detener: (): Promise<void> => ipcRenderer.invoke('asistente:detener'),
    reiniciar: (): Promise<void> => ipcRenderer.invoke('asistente:reiniciar'),
    hayClave: (): Promise<boolean> => ipcRenderer.invoke('asistente:hayClave'),
    guardarClave: (clave: string): Promise<void> => ipcRenderer.invoke('asistente:guardarClave', clave),
    alEvento: (fn: (e: EventoAsistente) => void) => escuchar('asistente:evento', fn),
    alConfirmar: (fn: (p: PedidoConfirmacion) => void) => escuchar('asistente:confirmar', fn)
  }
}

export type Api = typeof api
contextBridge.exposeInMainWorld('api', api)
