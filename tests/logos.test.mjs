import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { LOGOS_BANCO, logoBanco, logoSinNombre } from '../src/logos.ts'
import { BANCOS } from '../src/tarjetas.ts'

// Logotipos reales de Nu, BBVA y Mercado Pago en public/bancos (fuentes en
// src/InsigniaBanco.tsx); los demás bancos, Banco del Bienestar incluido,
// siguen con su insignia de texto.

const publico = (ruta) => new URL('../public' + ruta, import.meta.url)

test('logoBanco: solo Nu, BBVA y Mercado Pago tienen logotipo', () => {
  assert.equal(logoBanco('nu'), '/bancos/nu.svg')
  assert.equal(logoBanco('bbva'), '/bancos/bbva.svg')
  assert.equal(logoBanco('mp'), '/bancos/mercadopago.svg')
  for (const clave of Object.keys(BANCOS))
    if (!['nu', 'bbva', 'mp'].includes(clave)) assert.equal(logoBanco(clave), null, clave)
  assert.equal(logoBanco(null), null)
})

test('logoSinNombre: el ícono de Mercado Pago lleva además su texto visible; Nu y BBVA ya traen el nombre', () => {
  assert.equal(logoSinNombre('mp'), true)
  assert.equal(BANCOS.mp.insignia, 'MP')
  assert.equal(logoSinNombre('nu'), false)
  assert.equal(logoSinNombre('bbva'), false)
  // Sin logotipo no aplica: esos bancos ya llevan su insignia de texto.
  assert.equal(logoSinNombre('bienestar'), false)
  assert.equal(logoSinNombre(null), false)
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
