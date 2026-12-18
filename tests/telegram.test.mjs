import test from 'node:test'
import assert from 'node:assert/strict'
import { enviarTelegram, trozos, manejarUpdate, mensajeSeguro, recortarHistorial, secretoIgual, hoyMexico, textoResumen } from '../server/telegram.ts'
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
  // Corte 10, límite 28: el estado del 10 dic (11 nov a 10 dic) vence el 28 dic; solo cuenta la compra del 6 dic.
  assert.match(r.responder, /Nu crédito: \$40\.00, vence 2026-12-28/)
})

test('F19: texto libre llama a responder y guarda las últimas 6 vueltas (12 turnos)', async () => {
  const viejo = Array.from({ length: 20 }, (_, i) => ({ rol: i % 2 ? 'consejero' : 'usuario', texto: 'x' + i }))
  const t = armar({ historial: viejo })
  const r = await manejarUpdate(msg('¿cómo voy?'), { chatId: '42' }, t.deps)
  assert.equal(r.responder, 'Respuesta IA')
  assert.equal(t.llamadas[0][0], '¿cómo voy?')
  const g = t.guardados[0]
  assert.equal(g.length, 12)
  assert.equal(g.filter((x) => x.rol === 'usuario').length, 6)
  assert.deepEqual(g[0], { rol: 'usuario', texto: 'x10' })
  assert.deepEqual(g.slice(-2), [{ rol: 'usuario', texto: '¿cómo voy?' }, { rol: 'consejero', texto: 'Respuesta IA' }])
})

test('el historial se recorta a 8 KB aunque quepan 6 vueltas', () => {
  const grande = Array.from({ length: 12 }, (_, i) => ({ rol: i % 2 ? 'consejero' : 'usuario', texto: 'a'.repeat(1500) }))
  const r = recortarHistorial(grande)
  assert.ok(Buffer.byteLength(JSON.stringify(r)) <= 8 * 1024)
  assert.ok(r.length >= 1 && r.length < 12)
  // Turnos cortos: caben las 12 entradas.
  const chico = Array.from({ length: 14 }, (_, i) => ({ rol: i % 2 ? 'consejero' : 'usuario', texto: 'b'.repeat(100) }))
  assert.equal(recortarHistorial(chico).length, 12)
})

test('F17: si guardar el historial falla, la respuesta de Claude igual se manda', async () => {
  const errores = []
  const t = armar({ deps: { guardarHistorial: async () => { throw new Error('HTTP 403') }, registrarError: (e) => errores.push(e.message) } })
  const r = await manejarUpdate(msg('¿cómo voy?'), { chatId: '42' }, t.deps)
  assert.equal(r.responder, 'Respuesta IA')
  assert.deepEqual(t.enviados, ['Respuesta IA'])
  assert.deepEqual(errores, ['HTTP 403'])
})

test('F14: /resumen no da como deuda un pago al SAT ya pagado y marca el provisional', () => {
  const acuse = { month: '2026-11', dueDate: '2026-12-17', amount: '1500', vat: '1500', paid: true, paidOn: '2026-12-10', folio: 'ABC' }
  const pagado = textoResumen({ ...datos, hoy: '2026-12-15', acuses: [acuse] })
  const linea = pagado.split('\n').filter((l) => l.startsWith('Pago al SAT'))
  assert.deepEqual(linea, ['Pago al SAT de 2026-11: pagado el 2026-12-10'])
  // Después del 17 el mes que se paga es el que sigue en curso: provisional.
  assert.match(textoResumen(datos), /Pago al SAT de 2026-12: \$[\d,.]+ \(provisional\) \(vence 2027-01-17\)/)
})

test('mensajeSeguro quita los secretos del mensaje de error', () => {
  assert.equal(mensajeSeguro(new Error('fallo con TOKEN123 y llave-xyz'), ['TOKEN123', 'llave-xyz', undefined, '']), 'fallo con *** y ***')
  assert.equal(mensajeSeguro('raro'), 'error desconocido')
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

test('E2E: /resumen dice una sola vez cuántos movimientos hay por revisar', () => {
  const raro = { ...datos.avisos[1], id: 'a3', payload: { ...datos.avisos[1].payload, eventId: 'e3', texto: 'texto que no entiendo $99.00' } }
  const t = textoResumen({ ...datos, avisos: [...datos.avisos, raro] })
  assert.equal(t.split('\n').filter((l) => /por revisar/i.test(l)).length, 1, t)
  assert.ok(t.includes('1 movimiento por revisar.'))
  assert.ok(!t.includes('Por revisar:'))
})

test('/resumen dice cuánto debo en total y avisa si la deuda está incompleta', () => {
  // Deuda capturada de $3,000.00 el 2026-12-01 + la compra del 2026-12-06 ($40.00).
  const tarjeta = (saldos) => readSettings({ finanzas: { cuentas: [{ id: 't1', nombre: 'Nu crédito', institucion: 'Nu', tipo: 'tarjeta', terminacion: '1234', corte: 10, limite: 28, saldos }] }, regimen: '626' })
  const t = textoResumen({ ...datos, settings: tarjeta([{ mes: '2026-12', fecha: '2026-12-01', monto: '3000.00' }]) })
  assert.deepEqual(t.split('\n').filter((l) => l.startsWith('Debo en total')), ['Debo en total: $3,040.00'], t)
  assert.ok(!t.includes('está incompleta'), t)
  // Un saldo anterior a los avisos cargados: la cifra sale con la nota de incompleta.
  const viejo = textoResumen({ ...datos, ventana: { desde: '2026-12', hasta: '2026-12' }, settings: tarjeta([{ mes: '2026-10', fecha: '2026-10-15', monto: '1000.00' }]) })
  assert.match(viejo, /^Debo en total: \$[\d,.]+$/m)
  assert.ok(viejo.includes('La deuda de Nu crédito está incompleta: su saldo es anterior a los avisos cargados.'), viejo)
  // Sin deuda capturada no dice "$0.00": no hay renglón y la nota lo explica.
  const sin = textoResumen({ ...datos, settings: tarjeta([]) })
  assert.ok(!sin.includes('Debo en total'), sin)
  assert.ok(sin.includes('1 tarjeta sin deuda capturada: no entra en la deuda total.'), sin)
  // Una de dos capturada: la cifra sale con la nota de la otra.
  const capturada = tarjeta([{ mes: '2026-12', fecha: '2026-12-01', monto: '3000.00' }])
  const otra = { id: 't2', nombre: 'Oro', institucion: 'BBVA', tipo: 'tarjeta', saldos: [] }
  const dos = textoResumen({ ...datos, settings: { ...capturada, finanzas: { ...capturada.finanzas, cuentas: [...capturada.finanzas.cuentas, otra] } } })
  assert.ok(dos.includes('Debo en total: $3,040.00'), dos)
  assert.ok(dos.includes('1 tarjeta sin deuda capturada: no entra en la deuda total.'), dos)
  // "Recibimos tu pago" después de la captura: la única tarjeta Nu se pagó, la
  // deuda baja y no se dice que esté desactualizada.
  const pago = { ...datos.avisos[0], id: 'a3', month: '2026-12', fecha: '2026-12-08', payload: { ...datos.avisos[0].payload, eventId: 'e3', titulo: 'Recibimos tu pago por $3,000.00', texto: '¡Muchas gracias!' } }
  const pagada = textoResumen({ ...datos, avisos: [...datos.avisos, pago], settings: capturada })
  assert.ok(pagada.includes('Debo en total: $40.00'), pagada)
  assert.ok(!pagada.includes('actualiza'), pagada)
})
