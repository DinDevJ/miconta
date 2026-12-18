import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { LOGOS_BANCO, logoBanco } from '../src/logos.ts'
import { BANCOS } from '../src/tarjetas.ts'

// Logotipos reales de Nu, BBVA, Mercado Pago y Banco del Bienestar en
// public/bancos (fuentes en src/InsigniaBanco.tsx); los demás bancos siguen
// con su insignia de texto.

const publico = (ruta) => new URL('../public' + ruta, import.meta.url)

test('logoBanco: solo Nu, BBVA, Mercado Pago y Bienestar tienen logotipo', () => {
  assert.equal(logoBanco('nu'), '/bancos/nu.svg')
  assert.equal(logoBanco('bbva'), '/bancos/bbva.svg')
  assert.equal(logoBanco('mp'), '/bancos/mercadopago.svg')
  assert.equal(logoBanco('bienestar'), '/bancos/bienestar.png')
  for (const clave of Object.keys(BANCOS))
    if (!['nu', 'bbva', 'mp', 'bienestar'].includes(clave)) assert.equal(logoBanco(clave), null, clave)
  assert.equal(logoBanco(null), null)
})

test('los logotipos existen en public/ y se sirven desde el propio sitio', () => {
  for (const ruta of Object.values(LOGOS_BANCO)) {
    assert.match(ruta, /^\/bancos\/[a-z]+\.(svg|png)$/)
    const datos = readFileSync(publico(ruta))
    if (ruta.endsWith('.png')) assert.deepEqual([...datos.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], ruta)
    else assert.match(datos.toString('utf8'), /<svg[\s>]/, ruta)
  }
})

test('los SVG no traen scripts, manejadores de eventos ni recursos externos', () => {
  for (const ruta of Object.values(LOGOS_BANCO)) {
    if (!ruta.endsWith('.svg')) continue
    const svg = readFileSync(publico(ruta), 'utf8')
    assert.doesNotMatch(svg, /<script/i, ruta)
    assert.doesNotMatch(svg, /\son[a-z]+\s*=/i, ruta)
    assert.doesNotMatch(svg, /<foreignObject/i, ruta)
    assert.doesNotMatch(svg, /(?:xlink:)?href\s*=\s*["'](?!#)/i, ruta)
    assert.doesNotMatch(svg, /url\(\s*["']?(?!#)/i, ruta)
  }
})

test('la CSP permite imágenes del propio sitio', () => {
  const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))
  const csp = vercel.headers
    .find((h) => h.source === '/(.*)')
    .headers.find((h) => h.key === 'Content-Security-Policy').value
  assert.match(csp, /img-src 'self'/)
})
