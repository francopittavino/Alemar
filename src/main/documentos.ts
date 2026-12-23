// Documento para el cliente (presupuesto o comprobante de venta) con la marca Alemar, en PDF o imagen.
// Se arma un HTML de 1080 px de ancho y se renderiza en una ventana oculta.
import { BrowserWindow, clipboard, ClipboardItem } from 'electron'
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import logoRuta from '../../resources/logo-alemar.png?asset'
import { fotoComoDataUrl, fotosDe } from './fotos'
import { leerConfig, type ConfigPrecios } from './negocio/precios'
import { obtenerOperacion, type OperacionCompleta } from './negocio/operaciones'

const requerir = createRequire(import.meta.url)
const fuente = (peso: number, estilo: 'normal' | 'italic'): string => {
  const archivo = requerir.resolve(`@fontsource/archivo/files/archivo-latin-${peso}-${estilo}.woff2`)
  return `@font-face{font-family:Archivo;font-weight:${peso};font-style:${estilo};src:url(data:font/woff2;base64,${readFileSync(archivo).toString('base64')}) format('woff2')}`
}
let fuentes: string | null = null
const css = (): string => (fuentes ??= [fuente(400, 'normal'), fuente(600, 'normal'), fuente(800, 'normal'), fuente(800, 'italic')].join('\n'))

const esc = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const p$ = (n: number): string => '$ ' + Math.round(n).toLocaleString('es-AR')
const fechaLarga = (f: string): string => {
  const [a, m, d] = f.split('-').map(Number)
  return new Date(a, m - 1, d).toLocaleDateString('es-AR', { day: 'numeric', month: 'long', year: 'numeric' })
}

interface Negocio {
  nombre: string
  direccion: string
  whatsapp: string
}

export function htmlDocumento(o: OperacionCompleta, cfg: ConfigPrecios, neg: Negocio, fotos: (productoId: number | null) => string[] = () => []): string {
  const logo = `data:image/png;base64,${readFileSync(logoRuta).toString('base64')}`
  const off = Math.round(100 - 100 / (1 + cfg.recargoLista / 100))
  const t = o.totales
  const esPres = o.tipo === 'presupuesto'
  const cliente = [o.nombre, o.vehiculo].filter(Boolean).map(esc).join(' · ')

  const items = esPres
    ? t.items
        .map(
          (i, k) => `
      <div class="item">
        ${t.sumar ? '' : `<div class="opcion">Opción ${k + 1}</div>`}
        <div class="nombre">${i.cantidad !== 1 ? `<span class="cant">${i.cantidad} ×</span> ` : ''}${esc(i.descripcion)}</div>
        ${i.codigo ? `<div class="cod">Código ${esc(i.codigo)}</div>` : ''}
        ${((f) => (f.length ? `<div class="fotos n${f.length}">${f.map((u) => `<img src="${u}" alt="">`).join('')}</div>` : ''))(fotos(i.producto_id))}
        <div class="precios">
          <div><small>Precio de lista</small><b>${p$(i.lista_total)}</b></div>
          <div><small>Hasta ${cfg.cuotas} cuotas fijas de</small><b>${p$(i.cuota)}</b></div>
          <div class="contado"><small>Precio contado (${off}% OFF)</small><b>${p$(i.contado_total)}</b></div>
        </div>
      </div>`
        )
        .join('')
    : `<table class="venta">
        <thead><tr><th>Producto</th><th class="n">Cant.</th><th class="n">Precio</th><th class="n">Importe</th></tr></thead>
        <tbody>${t.items
          .map((i) => `<tr><td>${esc(i.descripcion)}${i.codigo ? `<div class="cod">${esc(i.codigo)}</div>` : ''}</td><td class="n">${i.cantidad}</td><td class="n">${p$(i.unitario)}</td><td class="n">${p$(i.subtotal)}</td></tr>`)
          .join('')}</tbody>
      </table>`

  const totales = esPres
    ? t.sumar && t.items.length > 1
      ? `<div class="totales">
          <div><small>Total de lista</small><b>${p$(t.total_lista)}</b><small>o ${cfg.cuotas} cuotas fijas de ${p$(t.cuota)}</small></div>
          <div class="contado"><small>Total contado</small><b>${p$(t.total_contado)}</b></div>
        </div>`
      : ''
    : `<div class="resumen">
        ${o.descuento ? `<div><span>Subtotal</span><span>${p$(t.bruto)}</span></div><div><span>Descuento ${o.descuento}%</span><span>− ${p$(t.descuento_importe)}</span></div>` : ''}
        <div class="total"><span>Total${o.modo_precio === 'lista' ? ' (precio de lista)' : ''}</span><span>${p$(t.total)}</span></div>
        ${o.pagos.map((p) => `<div><span>Pagó con ${esc(p.medio)}</span><span>${p$(p.importe)}</span></div>`).join('')}
        ${o.saldo > 0.5 ? `<div class="saldo"><span>Saldo pendiente</span><span>${p$(o.saldo)}</span></div>` : ''}
      </div>`

  const incluye = esPres
    ? `<div class="incluye"><b>Incluye</b><ul>
        <li>Colocación sin cargo</li>
        <li>Precio de lista: hasta ${cfg.cuotas} cuotas fijas con tarjeta de crédito</li>
        <li>Precio contado: efectivo o transferencia (${off}% OFF)</li>
        <li>Todos los precios con IVA incluido</li>
        ${o.descuento ? `<li>Con ${o.descuento}% de descuento aplicado</li>` : ''}
      </ul></div>`
    : ''

  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>
${css()}
*{box-sizing:border-box}
html,body{margin:0;background:#fff;overflow:hidden}
body{width:1080px;font-family:Archivo,sans-serif;color:#17120f;font-size:24px;line-height:1.35}
.cab{background:#17120f;color:#fff;padding:44px 60px 36px;display:flex;align-items:center;gap:40px}
.cab img{height:120px;background:#fff;border-radius:16px;padding:10px 18px}
.cab h1{margin:0;font-weight:800;font-style:italic;font-size:54px;line-height:1}
.cab .sub{color:#f36b10;font-weight:600;margin-top:8px;font-size:22px;text-transform:uppercase;letter-spacing:.08em}
.franja{height:14px;background:#f36b10}
.datos{padding:34px 60px 10px;display:flex;justify-content:space-between;gap:30px}
.datos .quien{font-size:34px;font-weight:800}
.datos .meta{text-align:right;color:#655a53;font-size:21px}
.titulo{padding:0 60px;font-size:26px;color:#655a53}
.cuerpo{padding:20px 60px}
.item{border:3px solid #17120f;border-radius:22px;padding:26px 30px;margin-bottom:22px}
.opcion{display:inline-block;background:#17120f;color:#fff;font-weight:800;font-style:italic;padding:4px 14px;border-radius:8px;font-size:20px;margin-bottom:10px}
.nombre{font-size:30px;font-weight:800;line-height:1.2}
.cant{color:#b34600}
.cod{color:#655a53;font-size:19px;margin-top:4px}
.fotos{display:grid;gap:10px;margin-top:16px}.fotos img{width:100%;object-fit:cover;border-radius:14px;display:block}
.fotos.n1 img{height:520px}.fotos.n2{grid-template-columns:1fr 1fr}.fotos.n2 img{height:400px}
.fotos.n3{grid-template-columns:2fr 1fr;grid-template-rows:200px 200px}.fotos.n3 img{height:100%}.fotos.n3 img:first-child{grid-row:1/3}
.precios{display:grid;grid-template-columns:1fr 1fr 1.15fr;gap:14px;margin-top:20px}
.precios>div,.totales>div{background:#f6f2ef;border-radius:14px;padding:14px 18px}
.precios small,.totales small{display:block;color:#655a53;font-size:18px}
.precios b,.totales b{display:block;font-size:32px;font-weight:800}
.precios .contado,.totales .contado{background:#f36b10}
.precios .contado small,.totales .contado small{color:#17120f}
.precios .contado b{font-size:38px;font-style:italic}
.totales{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:8px 0 20px}
.totales b{font-size:40px}.totales .contado b{font-size:46px;font-style:italic}
.incluye{background:#f6f2ef;border-radius:18px;padding:22px 30px;margin-top:6px}
.incluye ul{margin:8px 0 0;padding-left:28px}
.incluye li::marker{color:#f36b10}
table.venta{width:100%;border-collapse:collapse}
table.venta th{text-align:left;font-size:18px;text-transform:uppercase;letter-spacing:.05em;color:#655a53;border-bottom:3px solid #17120f;padding:10px 8px}
table.venta td{padding:14px 8px;border-bottom:1px solid #e4ddd8;vertical-align:top}
.n{text-align:right;white-space:nowrap}
.resumen{margin:20px 0 0 auto;width:560px}
.resumen>div{display:flex;justify-content:space-between;padding:8px 0}
.resumen .total{font-size:36px;font-weight:800;font-style:italic;border-top:3px solid #17120f;margin-top:6px;padding-top:14px}
.resumen .saldo{color:#b3201a;font-weight:800}
.nota{margin-top:20px;padding:18px 24px;border-left:6px solid #f36b10;background:#fff7f0;white-space:pre-wrap}
.legal{margin-top:24px;color:#655a53;font-size:19px;text-align:center}
.pie{margin-top:30px;background:#17120f;color:#fff;padding:26px 60px;font-size:21px;text-align:center}
.pie b{color:#f36b10}
</style></head><body>
<div class="cab"><img src="${logo}" alt=""><div><h1>${esPres ? 'Presupuesto' : 'Comprobante de venta'}</h1><div class="sub">Accesorios para autos y camionetas</div></div></div>
<div class="franja"></div>
<div class="datos"><div><div class="quien">${cliente || 'Consumidor final'}</div></div>
<div class="meta">N° ${o.numero}<br>${fechaLarga(o.fecha)}${esPres ? `<br>Válido por ${o.validez_dias} días` : ''}</div></div>
${esPres && o.titulo ? `<div class="titulo">${esc(o.titulo)}</div>` : ''}
<div class="cuerpo">${items}${totales}${incluye}
${o.nota ? `<div class="nota">${esc(o.nota)}</div>` : ''}
${esPres ? '' : '<div class="legal">Documento no válido como factura.</div>'}
</div>
<div class="pie"><b>${esc(neg.nombre)}</b>${neg.direccion ? ' · ' + esc(neg.direccion) : ''}${neg.whatsapp ? ' · WhatsApp ' + esc(neg.whatsapp) : ''}</div>
</body></html>`
}

/** Renderiza el documento y devuelve el PDF o la imagen JPG. */
export async function renderizar(db: DatabaseSync, id: number, formato: 'pdf' | 'jpg' | 'png'): Promise<Buffer> {
  const o = obtenerOperacion(db, id)
  // Fotos solo en el presupuesto (el comprobante de venta va sin).
  const fotos = (productoId: number | null): string[] =>
    o.tipo === 'presupuesto' && productoId ? fotosDe(db, productoId).map((f) => fotoComoDataUrl(f.archivo)).filter((u): u is string => !!u) : []
  const html = htmlDocumento(o, leerConfig<ConfigPrecios>(db, 'precios'), leerConfig<Negocio>(db, 'negocio'), fotos)
  const dir = mkdtempSync(join(tmpdir(), 'alemar-doc-'))
  const archivo = join(dir, 'documento.html')
  writeFileSync(archivo, html)
  // Fuera de pantalla: pinta aunque no se muestre y admite un alto mayor que el monitor.
  const win = new BrowserWindow({
    show: false,
    width: 1080,
    height: 1200,
    useContentSize: true,
    webPreferences: { sandbox: true, offscreen: formato !== 'pdf' }
  })
  try {
    await win.loadFile(archivo)
    await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)')
    const alto: number = await win.webContents.executeJavaScript('Math.ceil(document.documentElement.scrollHeight)')
    if (formato === 'pdf') {
      return await win.webContents.printToPDF({
        printBackground: true,
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
        pageSize: { width: 1080 / 96, height: alto / 96 },
        preferCSSPageSize: false
      })
    }
    win.setContentSize(1080, alto)
    // Esperar a que pinte con el tamaño nuevo.
    await new Promise<void>((listo) => {
      const t = setTimeout(listo, 1500)
      win.webContents.once('paint', () => setTimeout(() => (clearTimeout(t), listo()), 150))
      win.webContents.invalidate()
    })
    const img = await win.webContents.capturePage({ x: 0, y: 0, width: 1080, height: alto })
    return formato === 'jpg' ? img.toJPEG(90) : img.toPNG()
  } finally {
    win.destroy()
    rmSync(dir, { recursive: true, force: true })
  }
}

export async function copiarImagen(db: DatabaseSync, id: number): Promise<void> {
  const png = await renderizar(db, id, 'png')
  await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' }) })])
}

export function nombreArchivo(db: DatabaseSync, id: number, ext: string): string {
  const o = obtenerOperacion(db, id)
  const quien = o.nombre && o.nombre !== 'Consumidor final' ? ` - ${o.nombre}` : ''
  return `${o.tipo === 'presupuesto' ? 'Presupuesto' : 'Venta'} ${o.numero}${quien}.${ext}`.replace(/[\\/:*?"<>|]/g, '')
}
