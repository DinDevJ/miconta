// Montos que aparecen en un texto, para comparar una respuesta del consejero
// contra lo que devolvieron las herramientas (scripts/probar-consejero.mjs).
// Un cero ($0, $0.00, $ 0, 0 pesos) no es una cifra: decir «no quiere decir que
// gastaste $0» nunca inventa un monto. Todo monto distinto de cero cuenta.
const CON_SIGNO = /\$\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?/g
const CON_PALABRA = /(?<![\d,.])(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*(?:pesos|MXN)\b/gi

const normal = (entero, decimales = '') => `${BigInt(entero.replace(/,/g, ''))}.${decimales.padEnd(2, '0')}`
const esCero = (entero, decimales = '') => /^[0,]+$/.test(entero) && /^0*$/.test(decimales)

/** Montos distintos de cero del texto, normalizados como '1234.50'. */
export function montos(texto) {
  const out = new Set()
  for (const re of [CON_SIGNO, CON_PALABRA])
    for (const m of texto.matchAll(re)) if (!esCero(m[1], m[2])) out.add(normal(m[1], m[2]))
  return out
}

/** Montos del texto que no aparecen en ninguna de las salidas. */
export function montosAjenos(texto, salidas) {
  const permitidos = new Set(salidas.flatMap((s) => [...montos(s)]))
  return [...montos(texto)].filter((m) => !permitidos.has(m))
}
