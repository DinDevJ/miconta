import test from 'node:test'
import assert from 'node:assert/strict'
import { enviarTelegram, trozos, manejarUpdate, recortarHistorial, secretoIgual, hoyMexico } from '../server/telegram.ts'
import { readSettings } from '../src/settings.ts'
import { POST } from '../api-src/consejero/telegram.ts'
import { GET } from '../api-src/consejero/diario.ts'

const NU = 'com.nu.production'
const datos = {
  settings: readSettings({ finanzas: { cuentas: [{ id: 't1', nombre: 'Nu crédito', institucion: 'Nu', tipo: 'tarjeta', terminacion: '1234', corte: 10, limite: 28, saldos: [] }] }, regimen: '626' }),
  facturas: [], acuses: [],
  avisos: [{ id: 'a1', month: '2026-11', fecha: '2026-11-05', fuente: NU, estado: 'nuevo',
    payload: { eventId: 'e1', tipoMensaje: 'notification', recibido: '2026-12-05T12:00:00Z', fuente: NU, titulo: 'Nu', texto: 'Compraste en Tienda con tu tarjeta con terminación 1234 por $100.00' } }],
  hoy: '2026-12-20',
}
datos.avisos.push({ ...datos.avisos[0], id: 'a2', month: '2026-12', fecha: '2026-12-06', payload: { ...datos.avisos[0].payload, eventId: 'e2', texto: 'Compraste en Cafe con tu tarjeta con terminación 1234 por $40.00' } })
const msg = (texto, chat = 42) => ({ message: { chat: { id: chat }, text: texto } })
function armar(extra = {}) {
  const enviados = []
  const guardados = []
  const llamadas = []
  const deps = {
    hoy: '2026-12-20',
    cargarDatos: async () => datos,
    responder: async (p, h) => { llamadas.push([p, h]); return { texto: 'Respuesta IA' } },
    leerHistorial: async () => extra.historial ?? [],
    guardarHistorial: async (h) => { guardados.push(h) },
    enviar: async (t) => { enviados.push(t) },
    registrarError: () => {},
    ...extra.deps,
  }
  return { deps, enviados, guardados, llamadas }
}

test('chat distinto no responde ni procesa', async () => {
  const t = armar()
  assert.deepEqual(await manejarUpdate(msg('/resumen', 7), { chatId: '42' }, t.deps), {})
  assert.equal(t.enviados.length, 0)
})

test('/resumen usa el panorama sin IA', async () => {
  const t = armar()
  const r = await manejarUpdate(msg('/resumen'), { chatId: '42' }, t.deps)
  assert.match(r.responder, /Resumen de 2026-12/)
  assert.match(r.responder, /Gastos: \$40\.00/)
  assert.equal(t.llamadas.length, 0)
  assert.equal(t.enviados[0], r.responder)
})

test('/tarjetas lista los próximos pagos', async () => {
  const t = armar()
  const r = await manejarUpdate(msg('/tarjetas'), { chatId: '42' }, t.deps)
  assert.match(r.responder, /Nu crédito: \$100\.00, vence 2026-12-28/)
})

test('texto libre llama a responder y guarda historial acotado', async () => {
  const viejo = Array.from({ length: 10 }, (_, i) => ({ rol: i % 2 ? 'consejero' : 'usuario', texto: 'x' + i }))
  const t = armar({ historial: viejo })
  const r = await manejarUpdate(msg('¿cómo voy?'), { chatId: '42' }, t.deps)
  assert.equal(r.responder, 'Respuesta IA')
  assert.equal(t.llamadas[0][0], '¿cómo voy?')
  const g = t.guardados[0]
  assert.equal(g.length, 6)
  assert.deepEqual(g.slice(-2), [{ rol: 'usuario', texto: '¿cómo voy?' }, { rol: 'consejero', texto: 'Respuesta IA' }])
})

test('el historial se recorta a 8 KB', () => {
  const grande = Array.from({ length: 6 }, (_, i) => ({ rol: i % 2 ? 'consejero' : 'usuario', texto: 'a'.repeat(3000) }))
  const r = recortarHistorial(grande)
  assert.ok(Buffer.byteLength(JSON.stringify(r)) <= 8 * 1024)
  assert.ok(r.length >= 1 && r.length < 6)
})

test('un error se responde con una disculpa y no se filtra', async () => {
  const t = armar({ deps: { responder: async () => { throw new Error('sk-secreto') } } })
  const r = await manejarUpdate(msg('hola'), { chatId: '42' }, t.deps)
  assert.match(r.responder, /Perdón/)
  assert.ok(!t.enviados.join().includes('sk-secreto'))
})

test('enviarTelegram corta en trozos de 4000 y manda texto plano', async () => {
  const cuerpos = []
  const f = async (url, init) => { cuerpos.push([url, JSON.parse(init.body)]); return { ok: true, status: 200 } }
  await enviarTelegram('TOK', '42', 'a'.repeat(8500), f)
  assert.equal(cuerpos.length, 3)
  assert.ok(cuerpos.every(([u, b]) => u.endsWith('/botTOK/sendMessage') && b.chat_id === '42' && !('parse_mode' in b)))
  assert.deepEqual(cuerpos.map(([, b]) => b.text.length), [4000, 4000, 500])
})

test('trozos no parte un emoji en la frontera de 4000', () => {
  const texto = 'a'.repeat(3999) + '😀' + 'b'.repeat(10)
  const partes = trozos(texto)
  assert.equal(partes.join(''), texto)
  for (const p of partes) {
    assert.ok(p.length <= 4000)
    assert.doesNotMatch(p, /[\ud800-\udbff]$/)
    assert.doesNotMatch(p, /^[\udc00-\udfff]/)
  }
  assert.equal(partes.length, 2)
})

test('secretoIgual compara en tiempo constante sin lanzar con longitudes distintas', () => {
  assert.equal(secretoIgual('abc', 'abc'), true)
  assert.equal(secretoIgual('abd', 'abc'), false)
  assert.equal(secretoIgual('ab', 'abc'), false)
  assert.equal(secretoIgual(null, 'abc'), false)
})

test('hoyMexico usa UTC-6', () => {
  assert.equal(hoyMexico(new Date('2026-12-02T05:30:00Z')), '2026-12-01')
  assert.equal(hoyMexico(new Date('2026-12-02T14:00:00Z')), '2026-12-02')
})

const VARS = ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_CHAT_ID', 'TELEGRAM_WEBHOOK_SECRET', 'ANTHROPIC_API_KEY', 'APPWRITE_ENDPOINT', 'APPWRITE_PROJECT_ID', 'APPWRITE_API_KEY', 'MICONTA_USER_ID', 'CRON_SECRET']
function conEntorno(valores, fn) {
  const antes = {}
  for (const v of VARS) { antes[v] = process.env[v]; delete process.env[v] }
  Object.assign(process.env, valores)
  return Promise.resolve(fn()).finally(() => {
    for (const v of VARS) antes[v] === undefined ? delete process.env[v] : (process.env[v] = antes[v])
  })
}
const completo = Object.fromEntries(VARS.map((v) => [v, 'x-' + v]))

test('webhook: variable faltante da 500, cabecera mala 401', async () => {
  await conEntorno({}, async () => {
    const r = await POST(new Request('http://x/api/consejero/telegram', { method: 'POST', body: '{}' }))
    assert.equal(r.status, 500)
    assert.match((await r.json()).error, /^Falta configurar TELEGRAM_BOT_TOKEN\.$/)
  })
  await conEntorno(completo, async () => {
    const mala = await POST(new Request('http://x/', { method: 'POST', body: '{}', headers: { 'x-telegram-bot-api-secret-token': 'otro' } }))
    assert.equal(mala.status, 401)
    const sin = await POST(new Request('http://x/', { method: 'POST', body: '{}' }))
    assert.equal(sin.status, 401)
  })
})

test('cron: sin Bearer correcto 401; variable faltante 500', async () => {
  await conEntorno({}, async () => {
    assert.equal((await GET(new Request('http://x/'))).status, 500)
  })
  await conEntorno(completo, async () => {
    assert.equal((await GET(new Request('http://x/'))).status, 401)
    assert.equal((await GET(new Request('http://x/', { headers: { authorization: 'Bearer otro' } }))).status, 401)
  })
})
