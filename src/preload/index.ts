import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { EventoAsistente } from '../main/asistente'
import type { ListaAbierta } from '../main/index'
import type { OpcionesAumento, OpcionesImportacion, Plan } from '../main/negocio/listas'
import type { Catalogos, DatosProducto, FiltroProductos, ProductoListado } from '../main/negocio/productos'

export type { Catalogos, DatosProducto, FiltroProductos, ListaAbierta, OpcionesAumento, OpcionesImportacion, Plan, ProductoListado }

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

  productos: {
    listar: (f: FiltroProductos): Promise<ProductoListado[]> => ipcRenderer.invoke('productos:listar', f),
    obtener: (id: number): Promise<DatosProducto & { stock_inicial: number | null; es_combo: boolean }> =>
      ipcRenderer.invoke('productos:obtener', id),
    guardar: (d: DatosProducto): Promise<number> => ipcRenderer.invoke('productos:guardar', d),
    historial: (
      id: number
    ): Promise<{ fecha: string; origen: string; costo_antes: number | null; costo_despues: number | null; contado_antes: number | null; contado_despues: number | null }[]> =>
      ipcRenderer.invoke('productos:historial', id),
    catalogos: (): Promise<Catalogos> => ipcRenderer.invoke('productos:catalogos'),
    margenCategoria: (id: number, margen: number | null): Promise<void> => ipcRenderer.invoke('categorias:margen', id, margen),
    crearProveedor: (nombre: string): Promise<number> => ipcRenderer.invoke('proveedores:crear', nombre)
  },

  listas: {
    abrir: (): Promise<ListaAbierta | null> => ipcRenderer.invoke('listas:abrir'),
    pegar: (texto: string): Promise<ListaAbierta> => ipcRenderer.invoke('listas:pegar', texto),
    plan: (id: string, hoja: number, op: OpcionesImportacion): Promise<Plan> => ipcRenderer.invoke('listas:plan', id, hoja, op),
    aplicar: (id: string, hoja: number, op: OpcionesImportacion, filas: number[] | null): Promise<{ creados: number; actualizados: number }> =>
      ipcRenderer.invoke('listas:aplicar', id, hoja, op, filas),
    cerrar: (id: string): Promise<void> => ipcRenderer.invoke('listas:cerrar', id),
    planAumento: (op: OpcionesAumento): Promise<Plan> => ipcRenderer.invoke('precios:planAumento', op),
    aplicarAumento: (op: OpcionesAumento, ids: number[] | null): Promise<{ actualizados: number }> =>
      ipcRenderer.invoke('precios:aplicarAumento', op, ids)
  },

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
