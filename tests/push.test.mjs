import test from 'node:test'
import assert from 'node:assert/strict'
import {
  readSuscripciones, conSuscripcion, sinSuscripciones, prefsConPush, nombreDispositivo, contenidoPush,
  claveAplicacion, PUSH_TTL, estadoPush, mensajeEstado, contenidoRendimiento, leerPush, TTL_RENDIMIENTO,
} from '../src/push.ts'
import { units } from '../src/model.ts'

const ok = (n, creada, nombre = 'Android · Chrome') =>
  ({ endpoint: `https://push.example/${n}`, keys: { p256dh: 'p', auth: 'a' }, creada, nombre })
const dia = (d) => `2026-12-0${d}T10:00:00.000Z`
const s1 = ok(1, dia(1))

test('readSuscripciones descarta lo malo y deja máximo 5', () => {
  const l = readSuscripciones([ok(1, '2026-12-01T10:00:00.000Z'), { endpoint: 'http://x', keys: { p256dh: 'p', auth: 'a' }, creada: '2026-12-01T10:00:00.000Z' },
    { ...ok(2, 'mal') }, 'basura', ok(1, '2026-12-02T10:00:00.000Z')])
  assert.deepEqual(l.map((s) => [s.endpoint, s.creada]), [['https://push.example/1', '2026-12-02T10:00:00.000Z']])
  assert.deepEqual(readSuscripciones(undefined), [])
})

test('readSuscripciones tolera basura, llaves vacías y fechas sin hora', () => {
  for (const v of [undefined, null, 'x', 5, {}, [null, 3, 'a', []]]) assert.deepEqual(readSuscripciones(v), [])
  const malas = [
    { ...ok(1, dia(1)), keys: { p256dh: '', auth: 'a' } },
    { ...ok(2, dia(1)), keys: { p256dh: 'p', auth: 7 } },
    { ...ok(3, dia(1)), keys: undefined },
    { ...ok(4, dia(1)), endpoint: 5 },
    ok(5, '2026-12-01'),
    ok(6, '2026-13-45T10:00:00.000Z'),
  ]
  assert.deepEqual(readSuscripciones(malas), [])
})

test('readSuscripciones recorta el nombre a 60 y conserva solo los campos conocidos', () => {
  const [s] = readSuscripciones([{ ...ok(1, dia(1), 'x'.repeat(80)), extra: 'no', keys: { p256dh: 'p', auth: 'a', otra: 'z' } }])
  assert.deepEqual(s, { endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' }, creada: dia(1), nombre: 'x'.repeat(60) })
  const [sinNombre] = readSuscripciones([{ endpoint: 'https://push.example/2', keys: { p256dh: 'p', auth: 'a' }, creada: dia(1) }])
  assert.equal(sinNombre.nombre, 'Otro dispositivo')
})

test('readSuscripciones con más de 5 deja las 5 más nuevas', () => {
  const l = readSuscripciones([ok(1, dia(1)), ok(2, dia(2)), ok(3, dia(3)), ok(4, dia(4)), ok(5, dia(5)), ok(6, dia(6))])
  assert.deepEqual(l.map((s) => s.endpoint.slice(-1)), ['2', '3', '4', '5', '6'])
})

test('conSuscripcion reemplaza el mismo endpoint y al pasar de 5 quita la más vieja', () => {
  const cinco = [ok(3, dia(3)), ok(1, dia(1)), ok(5, dia(5)), ok(2, dia(2)), ok(4, dia(4))]
  const otra = conSuscripcion(cinco, ok(2, dia(7), 'iPhone · Safari'))
  assert.equal(otra.length, 5)
  assert.deepEqual(otra.find((s) => s.endpoint.endsWith('/2')), ok(2, dia(7), 'iPhone · Safari'))
  const seis = conSuscripcion(cinco, ok(6, dia(6)))
  assert.deepEqual(seis.map((s) => s.endpoint.slice(-1)).sort(), ['2', '3', '4', '5', '6'])
  assert.equal(cinco.length, 5, 'no cambia la lista original')
  assert.deepEqual(conSuscripcion([], s1), [s1])
})

test('sinSuscripciones quita solo los endpoints indicados', () => {
  const l = [ok(1, dia(1)), ok(2, dia(2)), ok(3, dia(3))]
  assert.deepEqual(sinSuscripciones(l, ['https://push.example/2', 'https://push.example/9']).map((s) => s.endpoint),
    ['https://push.example/1', 'https://push.example/3'])
  assert.deepEqual(sinSuscripciones(l, []), l)
})

test('prefsConPush conserva las demás llaves de prefs y de push', () => {
  const p = prefsConPush({ rfc: 'XAXX010101000', push: { otra: 1, suscripciones: [] } }, (l) => conSuscripcion(l, s1))
  assert.equal(p.rfc, 'XAXX010101000'); assert.equal(p.push.otra, 1); assert.equal(p.push.suscripciones.length, 1)
})

test('prefsConPush lee lo guardado con tolerancia y aguanta prefs vacías', () => {
  const p = prefsConPush({ push: { suscripciones: [s1, 'basura'] } }, (l) => sinSuscripciones(l, [s1.endpoint]))
  assert.deepEqual(p, { push: { suscripciones: [] } })
  assert.deepEqual(prefsConPush(null, (l) => conSuscripcion(l, s1)), { push: { suscripciones: [s1] } })
  assert.deepEqual(prefsConPush({ push: 'x' }, (l) => l), { push: { suscripciones: [] } })
})

test('contenidoPush no lleva montos y apunta al pendiente', () => {
  const c = contenidoPush('abc123')
  assert.deepEqual(c, { titulo: 'Movimiento en una cajita de Nu', cuerpo: '¿Cuánto y en cuál? Toca para registrarlo.', url: '/?pendiente=abc123', etiqueta: 'cajita-abc123' })
  assert.doesNotMatch(JSON.stringify(c), /\$|\d+\.\d{2}/)
  assert.equal(PUSH_TTL, 86400)
})

test('nombreDispositivo reconoce Android con Chrome y Samsung Internet', () => {
  const chrome = 'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
  const samsung = 'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36'
  assert.equal(nombreDispositivo(chrome), 'Android · Chrome')
  assert.equal(nombreDispositivo(samsung), 'Android · Samsung Internet')
})

test('nombreDispositivo reconoce otros sistemas y navegadores', () => {
  const casos = [
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1', 'iPhone · Safari'],
    ['Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1', 'iPad · Chrome'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0', 'Windows · Edge'],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15', 'Mac · Safari'],
    ['Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0', 'Linux · Firefox'],
    ['', 'Otro dispositivo'],
    ['curl/8.0', 'Otro dispositivo'],
  ]
  for (const [ua, nombre] of casos) assert.equal(nombreDispositivo(ua), nombre, ua)
})

test('claveAplicacion decodifica base64url', () => {
  assert.deepEqual([...claveAplicacion('AQID_-8')], [1, 2, 3, 255, 239])
  assert.deepEqual([...claveAplicacion('AQID_-8=')], [1, 2, 3, 255, 239])
  assert.equal(claveAplicacion('').length, 0)
})

test('estadoPush: activas solo si el endpoint de este navegador está guardado', () => {
  const guardadas = [ok(1, dia(1)), ok(2, dia(2))]
  const e = (cambios) => estadoPush({ soporte: true, permiso: 'granted', endpointLocal: 'https://push.example/2', guardadas, ...cambios })
  assert.equal(e({ soporte: false, permiso: 'n/a', endpointLocal: null }), 'sinSoporte')
  assert.equal(e({ permiso: 'denied', endpointLocal: null }), 'bloqueadas')
  assert.equal(e({}), 'activas')
  // Lo borró un 410 o se guardó en otra sesión: este navegador sigue suscrito pero no está en la lista.
  assert.equal(e({ endpointLocal: 'https://push.example/9' }), 'inactivas')
  assert.equal(e({ endpointLocal: 'https://push.example/2', guardadas: [] }), 'inactivas')
  assert.equal(e({ endpointLocal: null }), 'inactivas')
  assert.equal(e({ permiso: 'default', endpointLocal: null }), 'inactivas')
})

test('mensajeEstado da el texto de cada estado', () => {
  assert.equal(mensajeEstado('sinSoporte'), 'Este navegador no puede recibir notificaciones.')
  assert.equal(mensajeEstado('bloqueadas'),
    'Bloqueaste las notificaciones de miconta en este navegador. Permítelas en los permisos del sitio y vuelve a intentar.')
  assert.equal(mensajeEstado('activas'), 'Activadas en este dispositivo.')
  assert.equal(mensajeEstado('inactivas'), 'Desactivadas en este dispositivo.')
})

// ------------------------------------------------------------ rendimiento diario

test('leerPush: el aviso de rendimiento está activo salvo que se haya guardado false', () => {
  for (const v of [undefined, null, 'x', {}, { push: 'x' }, { push: {} }, { push: { rendimiento: true } }, { push: { rendimiento: 'false' } }])
    assert.equal(leerPush(v).rendimiento, true, JSON.stringify(v))
  assert.equal(leerPush({ push: { rendimiento: false } }).rendimiento, false)
  assert.deepEqual(leerPush({ push: { suscripciones: [s1, 'basura'], rendimiento: false } }), { suscripciones: [s1], rendimiento: false })
})

test('prefsConPush conserva rendimiento al agregar o quitar suscripciones', () => {
  const guardado = { rfc: 'XAXX010101000', push: { suscripciones: [s1], rendimiento: false } }
  const otra = ok(2, dia(2))
  const agregada = prefsConPush(guardado, (l) => conSuscripcion(l, otra))
  assert.deepEqual(agregada.push, { suscripciones: [s1, otra], rendimiento: false })
  const quitada = prefsConPush(agregada, (l) => sinSuscripciones(l, [s1.endpoint, otra.endpoint]))
  assert.deepEqual(quitada.push, { suscripciones: [], rendimiento: false })
  assert.equal(quitada.rfc, 'XAXX010101000')
})

test('prefsConPush cambia rendimiento solo cuando se le pasa, sin tocar las suscripciones', () => {
  const guardado = { rfc: 'XAXX010101000', push: { suscripciones: [s1], otra: 1 } }
  assert.deepEqual(prefsConPush(guardado, (l) => l, false).push, { suscripciones: [s1], otra: 1, rendimiento: false })
  assert.deepEqual(prefsConPush({ push: { rendimiento: false } }, (l) => l, true).push, { suscripciones: [], rendimiento: true })
  assert.equal(prefsConPush(guardado, (l) => l, false).rfc, 'XAXX010101000')
})

const rinde = (...cuentas) => ({
  total: cuentas.reduce((t, [, m]) => t + units(m), 0n),
  cuentas: cuentas.map(([nombre, m], i) => ({ id: 'c' + i, nombre, monto: units(m) })),
})

test('contenidoRendimiento: una cuenta da solo el total, en pesos con centavos', () => {
  assert.deepEqual(contenidoRendimiento(rinde(['Cajita Turbo', '3.561643'])), {
    titulo: 'Rendimiento de ayer',
    cuerpo: 'Tus apartados generaron aprox. $3.56 ayer.',
    url: '/',
    etiqueta: 'rendimiento',
  })
  assert.equal(contenidoRendimiento(rinde(['Reserva', '1234.5'])).cuerpo, 'Tus apartados generaron aprox. $1,234.50 ayer.')
  assert.equal(TTL_RENDIMIENTO, 43200)
})

test('contenidoRendimiento: con varias cuentas nombra las 3 mayores', () => {
  const r = rinde(['Reserva', '13.70'], ['Cajita Turbo', '8.904110'], ['Fondo', '1.20'], ['Ahorro', '0.50'])
  assert.equal(
    contenidoRendimiento(r).cuerpo,
    'Tus apartados generaron aprox. $24.30 ayer. Reserva $13.70, Cajita Turbo $8.90, Fondo $1.20',
  )
  // Las ordena aunque lleguen en otro orden.
  assert.equal(
    contenidoRendimiento(rinde(['Cajita Turbo', '1.00'], ['Reserva', '2.00'])).cuerpo,
    'Tus apartados generaron aprox. $3.00 ayer. Reserva $2.00, Cajita Turbo $1.00',
  )
})

test('contenidoRendimiento: sin un centavo de rendimiento no hay notificación', () => {
  assert.equal(contenidoRendimiento({ total: 0n, cuentas: [] }), null)
  assert.equal(contenidoRendimiento({ total: 9_999n, cuentas: [{ id: 'a', nombre: 'A', monto: 9_999n }] }), null)
  assert.notEqual(contenidoRendimiento({ total: 10_000n, cuentas: [{ id: 'a', nombre: 'A', monto: 10_000n }] }), null)
})

test('contenidoRendimiento recorta el cuerpo a 180 caracteres', () => {
  const largo = (n) => n.repeat(60)
  const c = contenidoRendimiento(rinde([largo('a'), '30.00'], [largo('b'), '20.00'], [largo('c'), '10.00']))
  assert.equal(c.cuerpo.length, 180)
  assert.ok(c.cuerpo.startsWith('Tus apartados generaron aprox. $60.00 ayer. ' + largo('a') + ' $30.00, '))
  assert.ok(c.cuerpo.endsWith('…'))
})
