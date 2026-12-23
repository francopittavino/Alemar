import { useCallback, useEffect, useState } from 'react'
import type { FiltroOperaciones, OperacionCompleta, OperacionListada } from '../../preload'
import { Aviso, fecha, mensajeError, Modal, pesos } from './comun'

type Tipo = FiltroOperaciones['tipo']

const ESTADOS: Record<Tipo, [string, string][]> = {
  presupuesto: [
    ['abierto', 'Abiertos'],
    ['vendido', 'Vendidos'],
    ['perdido', 'Perdidos'],
    ['todas', 'Todos'],
    ['anuladas', 'Anulados']
  ],
  venta: [
    ['', 'Todas'],
    ['con_saldo', 'Con saldo pendiente'],
    ['anuladas', 'Anuladas']
  ],
  compra: [
    ['', 'Todas'],
    ['con_saldo', 'Con saldo a pagar'],
    ['anuladas', 'Anuladas']
  ]
}

const NOMBRES: Record<Tipo, { titulo: string; nuevo: string; singular: string; plural: string; vacio: string }> = {
  presupuesto: { titulo: 'Presupuestos', nuevo: 'Nuevo presupuesto', singular: 'presupuesto', plural: 'presupuestos', vacio: 'No hay presupuestos con estos filtros.' },
  venta: { titulo: 'Ventas', nuevo: 'Nueva venta', singular: 'venta', plural: 'ventas', vacio: 'No hay ventas con estos filtros.' },
  compra: { titulo: 'Compras', nuevo: 'Nueva compra', singular: 'compra', plural: 'compras', vacio: 'No hay compras con estos filtros.' }
}

export function ListaOperaciones({
  tipo,
  abrir,
  onAbrir,
  onNuevo,
  onEditar,
  onPasarAVenta
}: {
  tipo: Tipo
  abrir: number | null
  onAbrir: (id: number | null) => void
  onNuevo: () => void
  onEditar: (id: number, tipo: Tipo) => void
  onPasarAVenta: (id: number) => void
}): React.JSX.Element {
  const [f, setF] = useState<FiltroOperaciones>({ tipo, texto: '', mes: null, estado: tipo === 'presupuesto' ? 'abierto' : '' })
  const [filas, setFilas] = useState<OperacionListada[] | null>(null)

  const cargar = useCallback(() => {
    window.api.ops.listar(f).then(setFilas)
  }, [f])
  useEffect(() => {
    const t = setTimeout(cargar, 120)
    return () => clearTimeout(t)
  }, [cargar])

  const esPres = tipo === 'presupuesto'
  const total = filas?.filter((o) => !o.anulada).reduce((s, o) => s + o.total, 0) ?? 0

  return (
    <>
      <div className="arriba">
        <h1>{NOMBRES[tipo].titulo}</h1>
        <button className="btn principal" onClick={onNuevo}>
          {NOMBRES[tipo].nuevo}
        </button>
      </div>
      <div className="filtros">
        <input
          type="search"
          aria-label="Buscar"
          placeholder={tipo === 'compra' ? 'Buscar por proveedor, producto, factura o número…' : 'Buscar por cliente, vehículo, producto o número…'}
          value={f.texto}
          onChange={(e) => setF({ ...f, texto: e.target.value })}
        />
        <input type="month" aria-label="Mes" value={f.mes ?? ''} onChange={(e) => setF({ ...f, mes: e.target.value || null })} />
        <select aria-label="Estado" value={f.estado ?? ''} onChange={(e) => setF({ ...f, estado: e.target.value })}>
          {ESTADOS[tipo].map(([k, t]) => (
            <option key={k} value={k}>
              {t}
            </option>
          ))}
        </select>
      </div>
      {filas == null ? (
        <div className="vacio">Cargando…</div>
      ) : filas.length === 0 ? (
        <div className="vacio">{NOMBRES[tipo].vacio}</div>
      ) : (
        <>
          <p className="m">
            {filas.length} {filas.length === 1 ? NOMBRES[tipo].singular : NOMBRES[tipo].plural}
            {!esPres && ` · ${pesos(total)}`}
          </p>
          <table className="tabla">
            <thead>
              <tr>
                <th>Fecha</th>
                <th className="num">N°</th>
                <th>{tipo === 'compra' ? 'Proveedor' : 'Cliente'}</th>
                <th>Estado</th>
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((o) => (
                <tr key={o.id} className={`clic ${o.anulada ? 'apagada' : ''}`} onClick={() => onAbrir(o.id)}>
                  <td>{fecha(o.fecha)}</td>
                  <td className="num">{o.numero}</td>
                  <td>
                    <button className="enlace" onClick={() => onAbrir(o.id)}>
                      {o.nombre}
                      {o.vehiculo ? ` · ${o.vehiculo}` : ''}
                    </button>
                    <div className="m resumen-items">
                      {o.comprobante ? `Fact. ${o.comprobante} — ` : ''}
                      {o.titulo ? `${o.titulo} — ` : ''}
                      {o.resumen}
                    </div>
                  </td>
                  <td>
                    <Estado o={o} tipo={tipo} />
                  </td>
                  <td className="num fuerte">{esPres && o.son_opciones ? <span className="m">opciones</span> : pesos(o.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {abrir != null && (
        <DetalleOperacion
          id={abrir}
          onCerrar={() => onAbrir(null)}
          onCambio={cargar}
          onEditar={(id, t) => onEditar(id, t)}
          onPasarAVenta={onPasarAVenta}
          onAbrir={onAbrir}
        />
      )}
    </>
  )
}

function Estado({ o, tipo }: { o: Pick<OperacionListada, 'anulada' | 'estado' | 'saldo'>; tipo: Tipo }): React.JSX.Element {
  if (o.anulada) return <span className="estado anulada">Anulada</span>
  if (tipo === 'presupuesto') return <span className={`estado ${o.estado}`}>{{ abierto: 'Abierto', vendido: 'Vendido', perdido: 'Perdido' }[o.estado ?? ''] ?? o.estado}</span>
  if (o.saldo > 0.5) return <span className="estado debe">{tipo === 'compra' ? 'Le debés' : 'Debe'} {pesos(o.saldo)}</span>
  return <span className="estado pagada">{o.saldo < -0.5 ? `A favor ${pesos(-o.saldo)}` : 'Pagada'}</span>
}

export function DetalleOperacion({
  id,
  onCerrar,
  onCambio,
  onEditar,
  onPasarAVenta,
  onAbrir
}: {
  id: number
  onCerrar: () => void
  onCambio: () => void
  onEditar: (id: number, tipo: Tipo) => void
  onPasarAVenta: (id: number) => void
  onAbrir: (id: number) => void
}): React.JSX.Element {
  const [o, setO] = useState<OperacionCompleta | null>(null)
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'error'; texto: string; ruta?: string } | null>(null)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [confirmarAnular, setConfirmarAnular] = useState(false)

  const cargar = useCallback(() => {
    window.api.ops.obtener(id).then(setO).catch((e) => setAviso({ tipo: 'error', texto: mensajeError(e) }))
  }, [id])
  useEffect(cargar, [cargar])

  const hacer = async (nombre: string, fn: () => Promise<void>): Promise<void> => {
    setOcupado(nombre)
    setAviso(null)
    try {
      await fn()
    } catch (e) {
      setAviso({ tipo: 'error', texto: mensajeError(e) })
    } finally {
      setOcupado(null)
    }
  }

  if (!o) return <Modal titulo="Cargando…" onCerrar={onCerrar}>{aviso && <Aviso tipo="error">{aviso.texto}</Aviso>}</Modal>
  const esPres = o.tipo === 'presupuesto'
  const compra = o.tipo === 'compra'
  const t = o.totales

  return (
    <Modal
      titulo={`${{ presupuesto: 'Presupuesto', venta: 'Venta', compra: 'Compra' }[o.tipo]} N° ${o.numero}`}
      onCerrar={onCerrar}
      ancho={960}
      pie={
        <div className="acciones-detalle">
          <div className="grupo" style={compra ? { display: 'none' } : undefined}>
            <button className="btn" disabled={!!ocupado} onClick={() => hacer('wa', async () => (await window.api.ops.copiarWhatsapp(o.id), setAviso({ tipo: 'ok', texto: 'Texto copiado: pegalo en WhatsApp.' })))}>
              Copiar texto para WhatsApp
            </button>
            <button className="btn" disabled={!!ocupado} onClick={() => hacer('img', async () => (await window.api.ops.copiarImagen(o.id), setAviso({ tipo: 'ok', texto: 'Imagen copiada: pegala en WhatsApp con Ctrl+V.' })))}>
              {ocupado === 'img' ? 'Armando imagen…' : 'Copiar imagen'}
            </button>
            {(['pdf', 'jpg'] as const).map((fm) => (
              <button
                key={fm}
                className="btn"
                disabled={!!ocupado}
                onClick={() =>
                  hacer(fm, async () => {
                    const ruta = await window.api.ops.guardarDocumento(o.id, fm)
                    if (ruta) setAviso({ tipo: 'ok', texto: `Guardado: ${ruta}`, ruta })
                  })
                }
              >
                {ocupado === fm ? 'Guardando…' : `Bajar ${fm.toUpperCase()}`}
              </button>
            ))}
          </div>
          <div className="grupo">
            {!o.anulada && (
              <button className="btn" onClick={() => onEditar(o.id, o.tipo)}>
                Editar
              </button>
            )}
            {confirmarAnular ? (
              <>
                <span className="mal">{o.anulada ? '¿Recuperarla?' : esPres ? '¿Anular el presupuesto?' : compra ? '¿Anular la compra? Se descuenta el stock (los costos actualizados quedan).' : '¿Anular la venta? Vuelve el stock y se borra de la caja.'}</span>
                <button
                  className="btn"
                  onClick={() =>
                    hacer('anular', async () => {
                      await window.api.ops.anular(o.id, !o.anulada)
                      setConfirmarAnular(false)
                      cargar()
                      onCambio()
                    })
                  }
                >
                  Sí, {o.anulada ? 'recuperar' : 'anular'}
                </button>
                <button className="btn" onClick={() => setConfirmarAnular(false)}>
                  No
                </button>
              </>
            ) : (
              <button className="btn" onClick={() => setConfirmarAnular(true)}>
                {o.anulada ? 'Recuperar' : 'Anular'}
              </button>
            )}
            {esPres && !o.anulada && o.estado !== 'vendido' && (
              <>
                <button
                  className="btn"
                  onClick={() =>
                    hacer('estado', async () => {
                      await window.api.ops.estado(o.id, o.estado === 'perdido' ? 'abierto' : 'perdido')
                      cargar()
                      onCambio()
                    })
                  }
                >
                  {o.estado === 'perdido' ? 'Reabrir' : 'Marcar perdido'}
                </button>
                <button className="btn principal" onClick={() => onPasarAVenta(o.id)}>
                  Pasar a venta
                </button>
              </>
            )}
          </div>
        </div>
      }
    >
      {aviso && (
        <Aviso tipo={aviso.tipo}>
          {aviso.texto}
          {aviso.ruta && (
            <button className="btn chico" onClick={() => window.api.ops.mostrarArchivo(aviso.ruta!)}>
              Mostrar en la carpeta
            </button>
          )}
        </Aviso>
      )}
      {o.anulada && <Aviso tipo="error">Anulada: no cuenta para stock, caja ni cuenta corriente.</Aviso>}
      <div className="detalle-cab">
        <div>
          <b className="quien">{o.nombre}</b>
          <div className="m">{[o.vehiculo, o.telefono].filter(Boolean).join(' · ')}</div>
          {o.titulo && <div>{o.titulo}</div>}
          {compra && (
            <div className="m">
              {o.comprobante ? `Factura/remito ${o.comprobante}` : 'Sin N° de comprobante'} · {o.con_iva ? 'costos + IVA' : 'sin IVA'}
              {o.costos_actualizados > 0 && ` · actualizó el costo de ${o.costos_actualizados} producto${o.costos_actualizados === 1 ? '' : 's'}`}
            </div>
          )}
        </div>
        <div className="num">
          <div>{fecha(o.fecha)}</div>
          {esPres ? (
            <Estado o={{ anulada: o.anulada, estado: o.estado, saldo: 0 }} tipo="presupuesto" />
          ) : (
            <Estado o={{ anulada: o.anulada, estado: null, saldo: o.saldo }} tipo={o.tipo} />
          )}
          {o.venta && (
            <div>
              <button className="enlace" onClick={() => onAbrir(o.venta!.id)}>
                Venta N° {o.venta.numero} →
              </button>
            </div>
          )}
          {o.presupuesto_id && (
            <div>
              <button className="enlace" onClick={() => onAbrir(o.presupuesto_id!)}>
                ← Presupuesto N° {o.presupuesto_numero}
              </button>
            </div>
          )}
        </div>
      </div>

      <table className="tabla compacta">
        <thead>
          <tr>
            <th>{esPres && !t.sumar ? 'Opción' : 'Producto'}</th>
            {esPres ? (
              <>
                <th className="num">Lista</th>
                <th className="num">{t.cuotas} cuotas de</th>
                <th className="num">Contado</th>
              </>
            ) : (
              <>
                <th className="num">Cant.</th>
                <th className="num">{compra ? (o.con_iva ? 'Costo + IVA' : 'Costo') : 'Precio'}</th>
                <th className="num">Importe</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {t.items.map((i, k) => (
            <tr key={k}>
              <td>
                {esPres && !t.sumar ? <b>{k + 1}. </b> : null}
                {esPres && i.cantidad !== 1 ? `${i.cantidad} × ` : ''}
                {i.descripcion}
                {i.codigo && <div className="m">{i.codigo}</div>}
              </td>
              {esPres ? (
                <>
                  <td className="num">{pesos(i.lista_total)}</td>
                  <td className="num">{pesos(i.cuota)}</td>
                  <td className="num fuerte">{pesos(i.contado_total)}</td>
                </>
              ) : (
                <>
                  <td className="num">{i.cantidad}</td>
                  <td className="num">{pesos(i.unitario)}</td>
                  <td className="num fuerte">{pesos(i.subtotal)}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>

      <div className="detalle-totales">
        {esPres ? (
          t.sumar ? (
            <>
              <div>
                Total de lista <b>{pesos(t.total_lista)}</b> ({t.cuotas} × {pesos(t.cuota)})
              </div>
              <div className="grande">
                Total contado <b>{pesos(t.total_contado)}</b>
              </div>
            </>
          ) : (
            <div className="m">Son opciones para elegir: no se suman.</div>
          )
        ) : (
          <>
            {o.descuento > 0 && (
              <div>
                Subtotal {pesos(t.bruto)} · descuento {o.descuento}% −{pesos(t.descuento_importe)}
              </div>
            )}
            <div className="grande">
              Total {compra ? (o.con_iva ? 'con IVA' : '') : o.modo_precio === 'lista' ? '(lista)' : 'contado'} <b>{pesos(t.total)}</b>
            </div>
            {o.pagos.map((p, k) => (
              <div key={k}>
                {p.medio}: {pesos(p.importe)}
                {!compra && Math.abs(p.neto - p.importe) > 1 && <span className="m"> (te quedan {pesos(p.neto)})</span>}
              </div>
            ))}
            {o.saldo > 0.5 && <div className="mal fuerte">{compra ? 'Le debés' : 'Saldo pendiente'} {pesos(o.saldo)}</div>}
          </>
        )}
        {o.descuento > 0 && esPres && <div className="m">Incluye {o.descuento}% de descuento.</div>}
      </div>
      {o.nota && <p className="nota-op">{o.nota}</p>}
    </Modal>
  )
}
