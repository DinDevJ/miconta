// Comportamiento de public/sw.js con un `self` falso (node:vm): qué notificación
// muestra una push y qué abre el toque. Datos falsos y genéricos.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const codigo = readFileSync(resolve(fileURLToPath(import.meta.url), '../../public/sw.js'), 'utf8')
const ORIGEN = 'https://miconta.example.test'

// `ventanas`: lo que devuelve clients.matchAll. Cada una anota lo que le piden.
function cargar(ventanas = []) {
  const oyentes = {}
  const hechos = { mostradas: [], abiertas: [], saltos: 0, reclamos: 0, consulta: null }
  const self = {
    location: { origin: ORIGEN },
    addEventListener: (tipo, fn) => { oyentes[tipo] = fn },
    skipWaiting: () => { hechos.saltos++ },
    registration: {
      // structuredClone: los objetos del service worker nacen en otro contexto de vm.
      showNotification: async (titulo, opciones) => { hechos.mostradas.push(structuredClone({ titulo, ...opciones })) },
    },
    clients: {
      claim: async () => { hechos.reclamos++ },
      matchAll: async (o) => { hechos.consulta = { ...o }; return ventanas },
      openWindow: async (url) => { hechos.abiertas.push(url) },
    },
  }
  vm.runInNewContext(codigo, { self, URL }, { filename: 'sw.js' })
  // Dispara un evento y espera lo que el service worker dejó en waitUntil.
  const disparar = async (tipo, evento = {}) => {
    const esperas = []
    oyentes[tipo]({ ...evento, waitUntil: (p) => esperas.push(p) })
    await Promise.all(esperas)
  }
  return { oyentes, hechos, disparar }
}

const datos = (valor) => ({ json: () => (typeof valor === 'string' ? JSON.parse(valor) : valor) })
const ventana = (url, { fallaNavegar = false } = {}) => {
  const v = {
    url,
    pasos: [],
    focus: async () => { v.pasos.push('focus') },
    navigate: async (u) => {
      if (fallaNavegar) throw new TypeError('no controlada')
      v.pasos.push('navigate ' + u)
    },
  }
  return v
}
const toque = (url) => {
  const n = { cerrada: false, data: url === undefined ? undefined : { url }, close: () => { n.cerrada = true } }
  return n
}

const PENDIENTE = {
  titulo: 'Movimiento en una cajita de Nu',
  cuerpo: '¿Cuánto y en cuál? Toca para registrarlo.',
  url: '/?pendiente=abc123',
  etiqueta: 'cajita-abc123',
}
const RESPALDO = { titulo: 'miconta', body: 'Tienes un aviso nuevo.', icon: '/icons/icon-192.png', tag: undefined, data: { url: '/' } }

// Rutas que no son de miconta: otro sitio, con diagonal invertida, con esquema o relativas.
const AJENAS = [
  '//otro.example.test/x',
  '/\\otro.example.test/x',
  '/\\/otro.example.test/x',
  '\\\\otro.example.test/x',
  'https://otro.example.test/x',
  'javascript:alert(1)',
  'pendiente',
  '',
  5,
  null,
]

test('sw.js solo escucha install, activate, push y notificationclick', () => {
  const { oyentes } = cargar()
  assert.deepEqual(Object.keys(oyentes).sort(), ['activate', 'install', 'notificationclick', 'push'])
})

test('install y activate toman el control sin esperar', async () => {
  const { hechos, disparar } = cargar()
  await disparar('install')
  await disparar('activate')
  assert.equal(hechos.saltos, 1)
  assert.equal(hechos.reclamos, 1)
})

test('una push con el contenido del pendiente muestra esa notificación', async () => {
  const { hechos, disparar } = cargar()
  await disparar('push', { data: datos(PENDIENTE) })
  assert.deepEqual(hechos.mostradas, [
    {
      titulo: PENDIENTE.titulo,
      body: PENDIENTE.cuerpo,
      icon: '/icons/icon-192.png',
      tag: 'cajita-abc123',
      data: { url: '/?pendiente=abc123' },
    },
  ])
})

test('una push sin etiqueta se muestra sin tag', async () => {
  const { hechos, disparar } = cargar()
  const { etiqueta: _, ...sinEtiqueta } = PENDIENTE
  await disparar('push', { data: datos(sinEtiqueta) })
  assert.equal(hechos.mostradas[0].titulo, PENDIENTE.titulo)
  assert.equal(hechos.mostradas[0].tag, undefined)
})

test('una push vacía, que no es JSON o incompleta muestra el aviso genérico', async () => {
  const casos = [
    undefined,
    null,
    { json: () => { throw new SyntaxError('no es JSON') } },
    datos(null),
    datos({ ...PENDIENTE, titulo: '' }),
    datos({ ...PENDIENTE, cuerpo: 7 }),
  ]
  for (const data of casos) {
    const { hechos, disparar } = cargar()
    await disparar('push', { data })
    assert.deepEqual(hechos.mostradas, [RESPALDO])
  }
})

test('una push cuya url no es una ruta de miconta muestra el aviso genérico', async () => {
  for (const url of AJENAS) {
    const { hechos, disparar } = cargar()
    await disparar('push', { data: datos({ ...PENDIENTE, url }) })
    assert.deepEqual(hechos.mostradas, [RESPALDO], String(url))
  }
})

test('el toque cierra la notificación, enfoca la ventana de miconta y la lleva al pendiente', async () => {
  const ajena = ventana('https://otro.example.test/')
  const propia = ventana(ORIGEN + '/finanzas')
  const { hechos, disparar } = cargar([ajena, propia])
  const n = toque('/?pendiente=abc123')
  await disparar('notificationclick', { notification: n })
  assert.equal(n.cerrada, true)
  assert.deepEqual(hechos.consulta, { type: 'window', includeUncontrolled: true })
  assert.deepEqual(propia.pasos, ['focus', 'navigate /?pendiente=abc123'])
  assert.deepEqual(ajena.pasos, [])
  assert.deepEqual(hechos.abiertas, [])
})

test('sin ventana de miconta abierta, el toque abre una nueva en el pendiente', async () => {
  const { hechos, disparar } = cargar([ventana('https://otro.example.test/')])
  await disparar('notificationclick', { notification: toque('/?pendiente=abc123') })
  assert.deepEqual(hechos.abiertas, ['/?pendiente=abc123'])
})

test('si la ventana no se deja navegar, el toque abre otra', async () => {
  const propia = ventana(ORIGEN + '/', { fallaNavegar: true })
  const { hechos, disparar } = cargar([propia])
  await disparar('notificationclick', { notification: toque('/?pendiente=abc123') })
  assert.deepEqual(propia.pasos, ['focus'])
  assert.deepEqual(hechos.abiertas, ['/?pendiente=abc123'])
})

test('el toque nunca abre otro sitio: una url ajena o ausente lleva al inicio', async () => {
  for (const url of [...AJENAS, undefined]) {
    const sinVentana = cargar()
    await sinVentana.disparar('notificationclick', { notification: toque(url) })
    assert.deepEqual(sinVentana.hechos.abiertas, ['/'], String(url))

    const propia = ventana(ORIGEN + '/')
    const conVentana = cargar([propia])
    await conVentana.disparar('notificationclick', { notification: toque(url) })
    assert.deepEqual(propia.pasos, ['focus', 'navigate /'], String(url))
  }
})
