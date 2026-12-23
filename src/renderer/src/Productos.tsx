import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Catalogos, DatosProducto, FiltroProductos, ProductoListado } from '../../preload'
import { AumentoMasivo } from './AumentoMasivo'
import { Aviso, fecha, mensajeError, Modal, numeroDe, pesos, porcentaje } from './comun'
import { ImportarLista } from './ImportarLista'

const ESTADOS: [NonNullable<FiltroProductos['estado']>, string][] = [
  ['todos', 'Todos'],
  ['con_stock', 'Con stock'],
  ['sin_stock', 'Sin stock'],
  ['bajo_minimo', 'Bajo el mínimo'],
  ['sin_contar', 'Stock sin contar'],
  ['sin_costo', 'Sin costo'],
  ['precio_fijo', 'Con precio fijo'],
  ['combos', 'Combos'],
  ['deshabilitados', 'Deshabilitados']
]

export function Productos(): React.JSX.Element {
  const [filtro, setFiltro] = useState<FiltroProductos>({ texto: '', estado: 'todos' })
  const [productos, setProductos] = useState<ProductoListado[] | null>(null)
  const [cat, setCat] = useState<Catalogos | null>(null)
  const [abierto, setAbierto] = useState<'importar' | 'aumento' | number | 'nuevo' | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const cargar = useCallback(() => {
    window.api.productos.listar(filtro).then(setProductos)
    window.api.productos.catalogos().then(setCat)
  }, [filtro])
  useEffect(() => {
    const t = setTimeout(cargar, 150)
    return () => clearTimeout(t)
  }, [cargar])

  const cerrar = (msg?: string): void => {
    setAbierto(null)
    if (msg) setAviso(msg)
    cargar()
  }

  return (
    <>
      <div className="arriba">
        <h1>Productos y stock</h1>
        <button className="btn" onClick={() => setAbierto('aumento')}>
          Aumento en masa
        </button>
        <button className="btn" onClick={() => setAbierto('importar')}>
          Actualizar con lista de precios
        </button>
        <button className="btn principal" onClick={() => setAbierto('nuevo')}>
          Nuevo producto
        </button>
      </div>
      {aviso && (
        <Aviso tipo="ok">
          {aviso}{' '}
          <button className="btn chico" onClick={() => setAviso(null)}>
            Listo
          </button>
        </Aviso>
      )}
      <div className="filtros">
        <input
          type="search"
          placeholder="Buscar por nombre, código, marca o vehículo…"
          aria-label="Buscar productos"
          value={filtro.texto}
          onChange={(e) => setFiltro({ ...filtro, texto: e.target.value })}
        />
        <select aria-label="Categoría" value={filtro.categoriaId ?? ''} onChange={(e) => setFiltro({ ...filtro, categoriaId: Number(e.target.value) || null })}>
          <option value="">Todas las categorías</option>
          {cat?.categorias.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre} ({c.productos})
            </option>
          ))}
        </select>
        <select aria-label="Marca" value={filtro.marca ?? ''} onChange={(e) => setFiltro({ ...filtro, marca: e.target.value || null })}>
          <option value="">Todas las marcas</option>
          {cat?.marcas.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <select aria-label="Estado" value={filtro.estado} onChange={(e) => setFiltro({ ...filtro, estado: e.target.value as FiltroProductos['estado'] })}>
          {ESTADOS.map(([k, t]) => (
            <option key={k} value={k}>
              {t}
            </option>
          ))}
        </select>
      </div>

      {productos == null ? (
        <div className="vacio">Cargando…</div>
      ) : productos.length === 0 ? (
        <div className="vacio">
          {filtro.texto || filtro.categoriaId || filtro.marca || filtro.estado !== 'todos'
            ? 'No hay productos con esos filtros.'
            : 'Todavía no hay productos. Cargá el catálogo con “Actualizar con lista de precios” (acepta Excel, CSV o PDF) o creá uno nuevo.'}
        </div>
      ) : (
        <>
          <p className="m">{productos.length} productos</p>
          <table className="tabla">
            <thead>
              <tr>
                <th>Producto</th>
                <th>Categoría</th>
                <th className="num">Costo s/IVA</th>
                <th className="num">Contado</th>
                <th className="num">Lista</th>
                <th className="num">Ganancia</th>
                <th className="num">Stock</th>
                <th>Precio al</th>
              </tr>
            </thead>
            <tbody>
              {productos.map((p) => (
                <tr key={p.id} onClick={() => setAbierto(p.id)} className="clic">
                  <td>
                    <div className="con-foto">
                      <Miniatura archivo={p.foto} />
                      <div>
                        <button className="enlace" onClick={() => setAbierto(p.id)}>
                          {p.nombre}
                        </button>
                        <div className="m">
                          {[p.codigo, p.marca, p.es_combo ? 'Combo' : null, p.precio_fijo != null ? 'Precio fijo' : null].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td>{p.categoria ?? '—'}</td>
                  <td className="num">{pesos(p.costo)}</td>
                  <td className="num fuerte">{pesos(p.contado)}</td>
                  <td className="num">{pesos(p.lista)}</td>
                  <td className={`num ${p.margen_efectivo != null && p.margen_efectivo < 0 ? 'mal' : ''}`}>{porcentaje(p.margen_efectivo)}</td>
                  <td className={`num ${stockClase(p)}`}>{p.stock == null ? 'sin contar' : p.stock}</td>
                  <td className="m">{fecha(p.precio_actualizado)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {abierto === 'importar' && cat && <ImportarLista catalogos={cat} onCerrar={cerrar} />}
      {abierto === 'aumento' && cat && <AumentoMasivo catalogos={cat} onCerrar={cerrar} />}
      {(typeof abierto === 'number' || abierto === 'nuevo') && cat && (
        <EditorProducto id={abierto === 'nuevo' ? null : abierto} catalogos={cat} onCerrar={cerrar} />
      )}
    </>
  )
}

const stockClase = (p: ProductoListado): string =>
  p.stock == null ? 'm' : p.stock < 0 ? 'mal' : p.stock_minimo != null && p.stock < p.stock_minimo ? 'alerta' : p.stock > 0 ? 'bien' : ''

function EditorProducto({ id, catalogos, onCerrar }: { id: number | null; catalogos: Catalogos; onCerrar: (msg?: string) => void }): React.JSX.Element {
  const [d, setD] = useState<DatosProducto | null>(
    id == null
      ? { codigo: '', nombre: '', categoria_id: null, marca: '', proveedor_id: null, costo: null, iva: 21, margen: null, precio_fijo: null, stock_minimo: null, activo: true }
      : null
  )
  const [txt, setTxt] = useState<Record<string, string>>({})
  const [historial, setHistorial] = useState<Awaited<ReturnType<Window['api']['productos']['historial']>>>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (id == null) return
    window.api.productos.obtener(id).then((p) => {
      setD(p)
      setTxt({ costo: num(p.costo), margen: num(p.margen), precio_fijo: num(p.precio_fijo), stock_minimo: num(p.stock_minimo) })
    })
    window.api.productos.historial(id).then(setHistorial)
  }, [id])

  const margenCat = useMemo(() => catalogos.categorias.find((c) => c.id === d?.categoria_id)?.margen ?? null, [catalogos, d?.categoria_id])
  if (!d) return <Modal titulo="Producto" onCerrar={() => onCerrar()}>Cargando…</Modal>

  const campo = (k: 'costo' | 'margen' | 'precio_fijo' | 'stock_minimo'): { value: string; onChange: (e: React.ChangeEvent<HTMLInputElement>) => void } => ({
    value: txt[k] ?? '',
    onChange: (e) => {
      setTxt({ ...txt, [k]: e.target.value })
      setD({ ...d, [k]: numeroDe(e.target.value) })
    }
  })
  const margen = d.margen ?? margenCat
  const calculado = d.costo != null && margen != null ? Math.ceil((d.costo * (1 + d.iva / 100) * (1 + margen / 100)) / 1000 - 1e-9) * 1000 : null

  const guardar = async (): Promise<void> => {
    try {
      await window.api.productos.guardar(d)
      onCerrar(id ? 'Producto guardado.' : 'Producto creado.')
    } catch (e) {
      setError(mensajeError(e))
    }
  }

  return (
    <Modal
      titulo={id ? 'Editar producto' : 'Nuevo producto'}
      onCerrar={() => onCerrar()}
      pie={
        <>
          {error && <span className="mal">{error}</span>}
          <button className="btn" onClick={() => onCerrar()}>
            Cancelar
          </button>
          <button className="btn principal" onClick={guardar}>
            Guardar
          </button>
        </>
      }
    >
      <div className="formulario">
        <label className="ancho">
          Nombre
          <input value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} autoFocus />
        </label>
        <label>
          Código
          <input value={d.codigo ?? ''} onChange={(e) => setD({ ...d, codigo: e.target.value })} />
        </label>
        <label>
          Marca
          <input list="marcas" value={d.marca ?? ''} onChange={(e) => setD({ ...d, marca: e.target.value })} />
          <datalist id="marcas">
            {catalogos.marcas.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </label>
        <label>
          Categoría
          <select value={d.categoria_id ?? ''} onChange={(e) => setD({ ...d, categoria_id: Number(e.target.value) || null })}>
            <option value="">Sin categoría</option>
            {catalogos.categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
        </label>
        <label>
          Proveedor
          <select value={d.proveedor_id ?? ''} onChange={(e) => setD({ ...d, proveedor_id: Number(e.target.value) || null })}>
            <option value="">—</option>
            {catalogos.proveedores.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </select>
        </label>
        <label>
          Costo sin IVA
          <input inputMode="decimal" {...campo('costo')} />
        </label>
        <label>
          Margen %
          <input inputMode="decimal" placeholder={margenCat != null ? `${margenCat} (de la categoría)` : ''} {...campo('margen')} />
        </label>
        <label>
          Precio contado fijo
          <input inputMode="decimal" placeholder={calculado != null ? `Calculado: ${pesos(calculado)}` : 'Con IVA'} {...campo('precio_fijo')} />
        </label>
        <label>
          Stock mínimo
          <input inputMode="decimal" {...campo('stock_minimo')} />
        </label>
        <label className="check ancho">
          <input type="checkbox" checked={d.activo} onChange={(e) => setD({ ...d, activo: e.target.checked })} /> Habilitado (se puede vender y presupuestar)
        </label>
      </div>
      <p className="m">
        El precio contado es el fijo si lo cargás; si no, sale del costo + IVA + margen, redondeado a $1.000. El de lista es el contado + 25 %.
      </p>
      {id != null && <FotosProducto productoId={id} />}
      {historial.length > 0 && (
        <>
          <h3>Cambios de precio</h3>
          <table className="tabla compacta">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Origen</th>
                <th className="num">Costo</th>
                <th className="num">Contado</th>
              </tr>
            </thead>
            <tbody>
              {historial.map((h, i) => (
                <tr key={i}>
                  <td>{fecha(h.fecha)}</td>
                  <td>{h.origen}</td>
                  <td className="num">
                    {pesos(h.costo_antes)} → {pesos(h.costo_despues)}
                  </td>
                  <td className="num">
                    {pesos(h.contado_antes)} → {pesos(h.contado_despues)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </Modal>
  )
}

const num = (n: number | null): string => (n == null ? '' : String(n).replace('.', ','))

export function Miniatura({ archivo, tamanio = 44 }: { archivo: string | null; tamanio?: number }): React.JSX.Element {
  return archivo ? (
    <img className="miniatura" src={window.api.fotos.url(archivo)} alt="" width={tamanio} height={tamanio} loading="lazy" />
  ) : (
    <span className="miniatura vacia" style={{ width: tamanio, height: tamanio }} aria-hidden="true" />
  )
}

function FotosProducto({ productoId }: { productoId: number }): React.JSX.Element {
  const [fotos, setFotos] = useState<{ id: number; archivo: string }[]>([])
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    window.api.fotos.listar(productoId).then(setFotos)
  }, [productoId])
  return (
    <>
      <h3>Fotos</h3>
      <div className="fotos-producto">
        {fotos.map((f) => (
          <figure key={f.id}>
            <img src={window.api.fotos.url(f.archivo)} alt="" />
            <button
              className="btn chico"
              aria-label="Quitar foto"
              onClick={async () => {
                await window.api.fotos.quitar(f.id)
                setFotos(await window.api.fotos.listar(productoId))
              }}
            >
              Quitar
            </button>
          </figure>
        ))}
        {fotos.length < 3 && (
          <button
            className="agregar-foto"
            onClick={async () => {
              setError(null)
              try {
                setFotos(await window.api.fotos.agregar(productoId))
              } catch (e) {
                setError(mensajeError(e))
              }
            }}
          >
            + Agregar foto
          </button>
        )}
      </div>
      {error && <p className="mal">{error}</p>}
      <p className="m">Hasta 3 fotos. Salen en el presupuesto para el cliente.</p>
    </>
  )
}
