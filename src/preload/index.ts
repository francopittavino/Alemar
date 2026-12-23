import { contextBridge, ipcRenderer } from 'electron'

const api = {
  info: (): Promise<{ version: string; base: string; productos: number; clientes: number; operaciones: number }> =>
    ipcRenderer.invoke('sistema:info')
}

export type Api = typeof api
contextBridge.exposeInMainWorld('api', api)
