// App instalable: manifiesto, íconos, service worker y encabezados de Vercel.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = resolve(fileURLToPath(import.meta.url), '../..')
const publico = join(raiz, 'public')
const leer = (ruta) => readFileSync(join(raiz, ruta), 'utf8')

// Ancho y alto de un PNG: bytes 16–23 del encabezado IHDR (big-endian).
function medidaPng(ruta) {
  const b = readFileSync(ruta)
  assert.equal(b.subarray(1, 4).toString('latin1'), 'PNG', `${ruta} no es PNG`)
  assert.equal(b.subarray(12, 16).toString('latin1'), 'IHDR', `${ruta} no empieza con IHDR`)
  return { ancho: b.readUInt32BE(16), alto: b.readUInt32BE(20) }
}

test('el manifiesto declara la app con sus valores', () => {
  const m = JSON.parse(leer('public/manifest.webmanifest'))
  assert.equal(m.name, 'miconta')
  assert.equal(m.short_name, 'miconta')
  assert.equal(m.start_url, '/')
  assert.equal(m.scope, '/')
  assert.equal(m.display, 'standalone')
  assert.equal(m.lang, 'es-MX')
  assert.equal(m.theme_color, '#f4f5f9')
  assert.equal(m.background_color, '#f4f5f9')
  const iconos = m.icons.map((i) => ({ sizes: i.sizes, purpose: i.purpose, type: i.type }))
  assert.deepEqual(iconos, [
    { sizes: '192x192', purpose: 'any', type: 'image/png' },
    { sizes: '512x512', purpose: 'any', type: 'image/png' },
    { sizes: '512x512', purpose: 'maskable', type: 'image/png' },
  ])
})

test('cada ícono del manifiesto existe con el tamaño que declara', () => {
  const m = JSON.parse(leer('public/manifest.webmanifest'))
  for (const i of m.icons) {
    assert.match(i.src, /^\/icons\/[a-z0-9-]+\.png$/)
    const archivo = join(publico, i.src)
    assert.ok(existsSync(archivo), `falta ${i.src}`)
    const [ancho, alto] = i.sizes.split('x').map(Number)
    assert.deepEqual(medidaPng(archivo), { ancho, alto }, i.src)
  }
})

test('el apple-touch-icon mide 180×180', () => {
  assert.deepEqual(medidaPng(join(publico, 'icons/apple-touch-icon.png')), { ancho: 180, alto: 180 })
})

test('index.html enlaza el manifiesto y el apple-touch-icon', () => {
  const html = leer('index.html')
  assert.ok(html.includes('<link rel="manifest" href="/manifest.webmanifest">'))
  assert.ok(html.includes('<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">'))
})

test('el service worker solo maneja push y notificationclick, sin caché', () => {
  const sw = leer('public/sw.js')
  assert.ok(!sw.includes("addEventListener('fetch'"), 'no debe interceptar fetch')
  assert.ok(!sw.includes('addEventListener("fetch"'), 'no debe interceptar fetch')
  assert.ok(!sw.includes('caches'), 'no debe usar caches')
  for (const t of ['skipWaiting', 'clients.claim', "'push'", "'notificationclick'"]) assert.ok(sw.includes(t), `falta ${t}`)
})

test('main.tsx registra /sw.js después de load y avisa los errores con console.warn', () => {
  const main = leer('src/main.tsx')
  assert.ok(main.includes("'serviceWorker' in navigator"))
  assert.ok(main.includes("register('/sw.js')"))
  assert.ok(main.includes("addEventListener('load'"))
  assert.ok(main.includes('console.warn'))
  assert.ok(!main.includes('console.error'))
})

// Copia literal de la regla global de vercel.json antes de este cambio: no debe cambiar.
const REGLA_GLOBAL = {
  source: '/(.*)',
  headers: [
    {
      key: 'Content-Security-Policy',
      value:
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' https://*.cloud.appwrite.io; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
  ],
}

test('vercel.json conserva la regla global y agrega las del service worker y el manifiesto', () => {
  const v = JSON.parse(leer('vercel.json'))
  assert.deepEqual(
    v.headers.find((h) => h.source === '/(.*)'),
    REGLA_GLOBAL,
  )
  assert.deepEqual(
    v.headers.find((h) => h.source === '/sw.js'),
    { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }] },
  )
  assert.deepEqual(
    v.headers.find((h) => h.source === '/manifest.webmanifest'),
    { source: '/manifest.webmanifest', headers: [{ key: 'Content-Type', value: 'application/manifest+json' }] },
  )
})

test('el arnés visual sirve .webmanifest y .png con su tipo', () => {
  const arnes = leer('tests/visual/capturas.mjs')
  assert.ok(arnes.includes("'.webmanifest': 'application/manifest+json'"))
  assert.ok(arnes.includes("'.png': 'image/png'"))
})
