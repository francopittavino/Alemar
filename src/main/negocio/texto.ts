/** Minúsculas y sin acentos, para comparar textos escritos de distintas formas. */
export const norm = (s: unknown): string =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()

/** true si todas las palabras de la consulta aparecen en el texto. */
export const coincide = (texto: string, consulta: string): boolean => {
  const t = norm(texto)
  return norm(consulta)
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => t.includes(w))
}

/** Código de producto comparable: mayúsculas, sin espacios. */
export const normCodigo = (s: unknown): string =>
  String(s ?? '')
    .toUpperCase()
    .replace(/\s+/g, '')
    .trim()

/**
 * Lee un importe escrito como en Argentina o como en una planilla:
 * "$ 1.494.000" → 1494000 · "$439.704,71" → 439704.71 · "1,494,000.5" → 1494000.5 · 1200 → 1200.
 */
export function leerNumero(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (v == null) return null
  let s = String(v).replace(/[$\s\u00a0]|ARS|USD|U\$S/gi, '')
  if (!s || !/\d/.test(s)) return null
  const neg = /^-|^\(.*\)$/.test(s)
  s = s.replace(/[()\-+]/g, '')
  if (!/^[\d.,]+$/.test(s)) return null
  const ultPunto = s.lastIndexOf('.')
  const ultComa = s.lastIndexOf(',')
  if (ultPunto >= 0 && ultComa >= 0) {
    // El último separador es el decimal.
    const dec = ultPunto > ultComa ? '.' : ','
    const mil = dec === '.' ? ',' : '.'
    s = s.split(mil).join('').replace(dec, '.')
  } else if (ultComa >= 0) {
    const partes = s.split(',')
    // "1,5" o "12,34" → decimal; "1,494,000" → miles
    s = partes.length === 2 && partes[1].length <= 2 ? partes.join('.') : partes.join('')
  } else if (ultPunto >= 0) {
    const partes = s.split('.')
    // "1.494.000" o "494.000" → miles; "12.5" → decimal
    s = partes.length > 2 || partes[1].length === 3 ? partes.join('') : s
  }
  const n = Number(s)
  return Number.isFinite(n) ? (neg ? -n : n) : null
}
