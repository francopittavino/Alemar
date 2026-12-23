import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { EventoAsistente } from '../main/asistente'
import type { ListaAbierta } from '../main/index'
import type { OpcionesAumento, OpcionesImportacion, Plan } from '../main/negocio/listas'
import type { Catalogos, DatosProducto, FiltroProductos, ProductoListado } from '../main/negocio/productos'
import type {
  ClienteBuscado,
  DatosOperacion,
  FiltroOperaciones,
  MedioPago,
  OperacionCompleta,
  OperacionListada,
  ProductoBuscado,
  ProveedorBuscado,
  ResumenInicio,
  Totales
} from '../main/negocio/operaciones'

export type { ClienteBuscado, DatosOperacion, FiltroOperaciones, MedioPago, OperacionCompleta, OperacionListada, ProductoBuscado, ProveedorBuscado, ResumenInicio, Totales }

export type { Catalogos, DatosProducto, FiltroProductos, ListaAbierta, OpcionesAumento, OpcionesImportacion, Plan, ProductoListado }

import type * as C from '../main/negocio/cuentas'
export type { C as Cuentas }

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

  clientes: {
    listar: (f: C.FiltroCuentas): Promise<C.ClienteListado[]> => ipcRenderer.invoke('clientes:listar', f),
    obtener: (id: number): Promise<C.DatosCliente> => ipcRenderer.invoke('clientes:obtener', id),
    guardar: (d: C.DatosCliente): Promise<number> => ipcRenderer.invoke('clientes:guardar', d),
    baja: (id: number, baja: boolean): Promise<void> => ipcRenderer.invoke('clientes:baja', id, baja)
  },

  proveedores: {
    listar: (f: C.FiltroCuentas): Promise<C.ProveedorListado[]> => ipcRenderer.invoke('proveedores:listar', f),
    obtener: (id: number): Promise<C.DatosProveedor> => ipcRenderer.invoke('proveedores:obtener', id),
    guardar: (d: C.DatosProveedor): Promise<number> => ipcRenderer.invoke('proveedores:guardar', d),
    baja: (id: number, baja: boolean): Promise<void> => ipcRenderer.invoke('proveedores:baja', id, baja)
  },

  cuentas: {
    corriente: (lado: C.Lado, id: number): Promise<ReturnType<typeof C.cuentaCorriente>> => ipcRenderer.invoke('cuentas:corriente', lado, id),
    movimiento: (d: C.DatosMovimiento): Promise<{ id: number; numero: number }> => ipcRenderer.invoke('cuentas:movimiento', d),
    ajuste: (d: { lado: C.Lado; id: number; fecha: string; importe: number; nota: string }): Promise<{ id: number; numero: number }> =>
      ipcRenderer.invoke('cuentas:ajuste', d),
    whatsapp: (lado: C.Lado, id: number): Promise<string> => ipcRenderer.invoke('cuentas:whatsapp', lado, id)
  },

  caja: {
    cuentas: (): Promise<{ cuenta: string; saldo: number }[]> => ipcRenderer.invoke('caja:cuentas'),
    movimientos: (f: { desde: string; hasta: string; cuenta?: string | null }): Promise<ReturnType<typeof C.movimientosCaja>> =>
      ipcRenderer.invoke('caja:movimientos', f),
    rubros: (tipo: 'gasto' | 'ingreso'): Promise<string[]> => ipcRenderer.invoke('caja:rubros', tipo),
    gastoIngreso: (d: Parameters<typeof C.registrarGastoIngreso>[1]): Promise<{ id: number; numero: number }> => ipcRenderer.invoke('caja:gastoIngreso', d),
    pase: (d: Parameters<typeof C.registrarPase>[1]): Promise<{ id: number; numero: number }> => ipcRenderer.invoke('caja:pase', d),
    arqueo: (d: Parameters<typeof C.registrarArqueo>[1]): Promise<{ diferencia: number }> => ipcRenderer.invoke('caja:arqueo', d),
    anular: (id: number, anular: boolean): Promise<void> => ipcRenderer.invoke('caja:anular', id, anular)
  },

  informes: {
    mes: (mes: string): Promise<C.Informe> => ipcRenderer.invoke('informes:mes', mes)
  },

  fotos: {
    listar: (productoId: number): Promise<{ id: number; archivo: string }[]> => ipcRenderer.invoke('fotos:listar', productoId),
    agregar: (productoId: number): Promise<{ id: number; archivo: string }[]> => ipcRenderer.invoke('fotos:agregar', productoId),
    quitar: (fotoId: number): Promise<void> => ipcRenderer.invoke('fotos:quitar', fotoId),
    url: (archivo: string): string => `foto://f/${encodeURIComponent(archivo)}`
  },

  ops: {
    calcular: (d: DatosOperacion): Promise<Totales> => ipcRenderer.invoke('ops:calcular', d),
    guardar: (d: DatosOperacion): Promise<{ id: number; numero: number }> => ipcRenderer.invoke('ops:guardar', d),
    listar: (f: FiltroOperaciones): Promise<OperacionListada[]> => ipcRenderer.invoke('ops:listar', f),
    obtener: (id: number): Promise<OperacionCompleta> => ipcRenderer.invoke('ops:obtener', id),
    paraEditar: (id: number, pasarAVenta: boolean): Promise<DatosOperacion> => ipcRenderer.invoke('ops:paraEditar', id, pasarAVenta),
    estado: (id: number, estado: 'abierto' | 'perdido'): Promise<void> => ipcRenderer.invoke('ops:estado', id, estado),
    anular: (id: number, anular: boolean): Promise<void> => ipcRenderer.invoke('ops:anular', id, anular),
    copiarWhatsapp: (id: number): Promise<string> => ipcRenderer.invoke('ops:copiarWhatsapp', id),
    copiarImagen: (id: number): Promise<void> => ipcRenderer.invoke('ops:copiarImagen', id),
    guardarDocumento: (id: number, formato: 'pdf' | 'jpg'): Promise<string | null> => ipcRenderer.invoke('ops:guardarDocumento', id, formato),
    mostrarArchivo: (ruta: string): Promise<void> => ipcRenderer.invoke('sistema:mostrarArchivo', ruta),
    buscarProductos: (texto: string, paraComprar = false): Promise<ProductoBuscado[]> => ipcRenderer.invoke('ops:buscarProductos', texto, paraComprar),
    buscarProveedores: (texto: string): Promise<ProveedorBuscado[]> => ipcRenderer.invoke('proveedores:buscar', texto),
    medios: (): Promise<MedioPago[]> => ipcRenderer.invoke('ops:medios'),
    inicio: (): Promise<ResumenInicio> => ipcRenderer.invoke('ops:inicio'),
    buscarClientes: (texto: string): Promise<ClienteBuscado[]> => ipcRenderer.invoke('clientes:buscar', texto),
    crearCliente: (d: { nombre: string; telefono?: string; vehiculo?: string }): Promise<number> => ipcRenderer.invoke('clientes:crearRapido', d)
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
