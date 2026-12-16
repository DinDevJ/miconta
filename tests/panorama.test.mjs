import test from 'node:test'
import assert from 'node:assert/strict'
import { panorama } from '../server/panorama.ts'
import { cargarDatos, guardarPrefs } from '../server/appwrite.ts'
import { movimientosDe, resumenMovimientos } from '../src/movimientos.ts'
import { flujoLibre } from '../src/flujo.ts'
import { proximosPagos } from '../src/tarjetas.ts'
import { pagoDelMes } from '../src/saldo.ts'
import { dueMonth } from '../src/inicio.ts'
import { readSettings } from '../src/settings.ts'
import { money as dinero } from '../src/model.ts'

const money = (v) => dinero(v, 'MXN').replace(/ MXN$/, '')

const NU = 'com.nu.production'
const BBVA = 'com.bancomer.mbanking'

let n = 0
function aviso(fuente, texto, fecha, titulo = 'Aviso') {
  n++
  return {
    id: 'a' + n,
    month: fecha.slice(0, 7),
    fecha,
    fuente,
    estado: 'nuevo',
    payload: { eventId: 'e' + n, tipoMensaje: 'notification', recibido: fecha + 'T12:00:00Z', fuente, titulo, texto },
  }
}
const factura = (o = {}) => {
  const { direction = 'venta', issued = '2026-12-05', total = '11600', vat = '1600' } = o
  n++
  return {
    id: 'f' + n,
    issued,
    direction,
    payment: 'cobrada',
    details: {
      uuid: 'U' + n,
      issued,
      total,
      currency: 'MXN',
      cfdiType: 'I',
      issuer: { name: '', rfc: '' },
      receiver: { name: '', rfc: '' },
      lines: [],
      platform: '',
      category: '',
      general: false,
      attachments: [],
      vat,
      vatWithheld: '0',
      isr: '0',
      paymentMethod: 'PUE',
      paidOn: issued,
    },
  }
}
const prefs = (extra = {}) => ({
  rfc: 'XAXX010101000',
  regimen: '626',
  fechaAlta: '2026-01-01',
  saldoInicial: { mes: '2026-10', monto: '0' },
  finanzas: {
    cuentas: [
      { id: 'op', nombre: 'Operación', institucion: 'BBVA', tipo: 'cuenta', operacion: true, saldos: [] },
      { id: 'ah', nombre: 'Ahorro', institucion: 'Nu', tipo: 'cuenta', saldos: [] },
      { id: 'tc', nombre: 'Nu crédito', institucion: 'Nu', tipo: 'tarjeta', terminacion: '1234', corte: 13, limite: 3, saldos: [] },
    ],
    reparto: [
      { cuentaId: 'op', porcentaje: 60 },
      { cuentaId: 'ah', porcentaje: 40 },
    ],
  },
  ...extra,
})
const avisos = [
  aviso(NU, 'Compraste en OXXO con tu tarjeta con terminación 1234 por $120.50', '2026-12-03'),
  aviso(NU, 'Compraste en OXXO con tu tarjeta con terminación 1234 por $80.00', '2026-12-04'),
  aviso(NU, 'Compraste en Uber con tu tarjeta con terminación 1234 por $200.00', '2026-12-10'),
  aviso(NU, 'Recibiste $5,000.00 en tu Cuenta Nu', '2026-12-08'),
  aviso(BBVA, 'texto que no entiendo $99.00', '2026-12-09'),
]
const datos = (o = {}) => ({
  settings: readSettings(prefs()),
  facturas: [factura()],
  acuses: [],
  avisos,
  hoy: '2026-12-16',
  ...o,
})

test('las cifras del panorama salen de resumenMovimientos, flujoLibre y proximosPagos', () => {
  const d = datos()
  const p = panorama(d, '2026-12')
  const movs = movimientosDe(d.avisos, d.settings.reglas, d.acuses)
  const r = resumenMovimientos(movs, '2026-12')
  assert.equal(p.mes, '2026-12')
  assert.equal(p.ingresos, money(r.ingresos))
  assert.equal(p.ingresos, '$5,000.00')
  assert.equal(p.gastos, money(r.gastos))
  assert.deepEqual(
    p.porCategoria,
    r.porCategoria.map((c) => ({ categoria: c.categoria, monto: money(c.monto) })),
  )
  assert.equal(p.flujoLibre, money(flujoLibre(d.facturas, d.acuses, '2026-12').libre))
  const tarjetas = proximosPagos(d.settings.finanzas.cuentas, movs, d.hoy)
  assert.deepEqual(
    p.tarjetas,
    tarjetas.map((t) => ({ nombre: t.tarjeta.nombre, monto: money(t.monto), fechaLimite: t.fechaLimite, dias: t.dias })),
  )
  assert.equal(p.revisar, r.revisar)
  assert.equal(p.revisar, 1)
  assert.ok(p.avisos.includes('1 movimiento por revisar.'))
})

test('top de comercios agrupa por comercio, suma y cuenta las veces', () => {
  const p = panorama(datos(), '2026-12')
  assert.deepEqual(p.topComercios[0], { comercio: 'OXXO', monto: '$200.50', veces: 2 })
  assert.deepEqual(p.topComercios[1], { comercio: 'Uber', monto: '$200.00', veces: 1 })
})

test('pago al SAT: mismo total que pagoDelMes y vence el 17 del mes siguiente', () => {
  const d = datos()
  const mes = dueMonth(d.hoy)
  const esperado = pagoDelMes(d.facturas, d.acuses, d.settings, mes).total
  const p = panorama(d, '2026-12')
  assert.equal(p.pagoSat.total, esperado === null ? null : money(esperado))
  assert.notEqual(p.pagoSat.total, null)
  assert.equal(p.pagoSat.vence, '2026-12-17')
})

test('sin régimen 626 el pago al SAT no tiene total', () => {
  const d = datos({ settings: readSettings(prefs({ regimen: '' })) })
  assert.equal(panorama(d, '2026-12').pagoSat.total, null)
})

test('sobres y liquidez salen de sobresDelMes y son null sin reparto', () => {
  const p = panorama(datos(), '2026-12')
  assert.ok(Array.isArray(p.sobres))
  assert.deepEqual(p.sobres.map((s) => s.cuenta).slice(0, 2), ['Operación', 'Ahorro'])
  assert.ok(p.liquidez && typeof p.liquidez.monto === 'string')
  const sin = panorama(datos({ settings: readSettings({ ...prefs(), finanzas: { cuentas: prefs().finanzas.cuentas } }) }), '2026-12')
  assert.equal(sin.sobres, null)
  assert.equal(sin.liquidez, null)
})

test('mes sin avisos ni facturas: ceros y aviso de que no hay datos', () => {
  const p = panorama(datos({ avisos: [], facturas: [] }), '2026-11')
  assert.equal(p.ingresos, '$0.00')
  assert.equal(p.gastos, '$0.00')
  assert.deepEqual(p.porCategoria, [])
  assert.deepEqual(p.topComercios, [])
  assert.equal(p.flujoLibre, null)
  assert.equal(p.revisar, 0)
  assert.ok(p.avisos.includes('No hay movimientos registrados en el mes.'))
})

test('sinAvisos: banco con avisos en los últimos 30 días y ninguno en 3 o más días', () => {
  const d = datos({
    avisos: [
      aviso(NU, 'Recibiste $10.00 en tu Cuenta Nu', '2026-12-15'),
      aviso(BBVA, 'COMPRA TDC EN TIENDA $50.00', '2026-12-10'),
      aviso('com.mercadopago.wallet', 'algo', '2026-10-01'),
    ],
  })
  assert.deepEqual(panorama(d, '2026-12').sinAvisos, [{ banco: 'BBVA', desde: '2026-12-10' }])
})

// ------------------------------------------------------------ cliente REST

const env = { endpoint: 'https://x.test/v1', project: 'p1', key: 'k1', userId: 'u1' }
const decode = (url) => {
  const u = new URL(url)
  return { path: u.pathname, queries: u.searchParams.getAll('queries[]').map((q) => JSON.parse(q)) }
}

test('cargarDatos pagina, manda las cabeceras y arma los Datos', async () => {
  const llamadas = []
  const fila = (i) => ({
    $id: 'r' + String(i).padStart(3, '0'),
    month: '2026-12',
    issued: '2026-12-05',
    direction: 'venta',
    payment: 'cobrada',
    payload: JSON.stringify(factura().details),
  })
  const fetchImpl = async (url, init = {}) => {
    llamadas.push({ url: String(url), init })
    const { path, queries } = decode(String(url))
    if (path.endsWith('/prefs')) return Response.json(prefs())
    if (path.endsWith('/tables/facturas/rows')) {
      const cursor = queries.find((q) => q.method === 'cursorAfter')
      const rows = cursor ? [fila(100)] : Array.from({ length: 100 }, (_, i) => fila(i))
      return Response.json({ rows })
    }
    if (path.endsWith('/tables/acuses/rows'))
      return Response.json({ rows: [{ $id: 'c1', fileId: 'f', filename: 'a.pdf', month: '2026-11', amount: '100', vat: '', favor: '', isr: '', paid: false, captureLine: '', dueDate: '', paidOn: '', folio: '' }] })
    if (path.endsWith('/tables/movimientos/rows'))
      return Response.json({ rows: [{ $id: 'm1', month: '2026-12', fecha: '2026-12-03', fuente: NU, estado: 'nuevo', payload: JSON.stringify(avisos[0].payload) }, { $id: 'm2', month: '2026-12', fecha: '2026-12-04', fuente: NU, estado: 'nuevo', payload: 'dañado' }] })
    throw new Error('ruta inesperada ' + path)
  }
  const d = await cargarDatos(env, '2026-10', '2026-12', '2026-12-16', fetchImpl)
  assert.equal(d.facturas.length, 101)
  assert.equal(d.acuses.length, 1)
  assert.equal(d.acuses[0].month, '2026-11')
  assert.equal(d.avisos.length, 1)
  assert.equal(d.hoy, '2026-12-16')
  assert.equal(d.settings.regimen, '626')
  for (const l of llamadas) {
    assert.equal(l.init.headers['X-Appwrite-Project'], 'p1')
    assert.equal(l.init.headers['X-Appwrite-Key'], 'k1')
  }
  const mov = decode(llamadas.find((l) => l.url.includes('/movimientos/rows')).url)
  assert.deepEqual(mov.queries.find((q) => q.method === 'between'), {
    method: 'between',
    attribute: 'month',
    values: ['2026-10', '2026-12'],
  })
})

test('cargarDatos: error 500 nombra el recurso en español', async () => {
  const fetchImpl = async (url) =>
    String(url).includes('/tables/acuses/')
      ? new Response('boom', { status: 500 })
      : String(url).endsWith('/prefs')
        ? Response.json(prefs())
        : Response.json({ rows: [] })
  await assert.rejects(
    cargarDatos(env, '2026-10', '2026-12', '2026-12-16', fetchImpl),
    (e) => /acuses/.test(e.message) && /500/.test(e.message),
  )
})

test('guardarPrefs lee, aplica el cambio y manda las prefs completas', async () => {
  const llamadas = []
  const fetchImpl = async (url, init = {}) => {
    llamadas.push({ url: String(url), init })
    if ((init.method ?? 'GET') === 'GET') return Response.json({ rfc: 'X', otra: 1 })
    return Response.json({})
  }
  await guardarPrefs(env, (p) => ({ ...p, consejero: { historial: [] } }), fetchImpl)
  assert.equal(llamadas.length, 2)
  assert.equal(llamadas[1].init.method, 'PATCH')
  assert.ok(llamadas[1].url.endsWith('/users/u1/prefs'))
  assert.deepEqual(JSON.parse(llamadas[1].init.body), { prefs: { rfc: 'X', otra: 1, consejero: { historial: [] } } })
})

test('guardarPrefs: un fallo del PATCH lanza error en español', async () => {
  const fetchImpl = async (_u, init = {}) =>
    (init.method ?? 'GET') === 'GET' ? Response.json({}) : new Response('no', { status: 401 })
  await assert.rejects(guardarPrefs(env, (p) => p, fetchImpl), /preferencias/)
})

test('pagoDelMes coincide con la composición de useCierre + saldoSummary', async () => {
  const { carryChain, isrClose, latestByMonth } = await import('../src/cierre.ts')
  const { saldoSummary } = await import('../src/saldo.ts')
  const d = datos({ facturas: [factura({ issued: '2026-10-20' }), factura({ issued: '2026-11-05' }), factura({ issued: '2026-12-02' })] })
  const mes = '2026-11'
  const op = d.settings.saldoInicial
  const latest = latestByMonth([])
  const rows = d.facturas.filter((e) => e.issued.slice(0, 7) <= mes)
  const chain = carryChain(rows, latest, op, mes)
  const esperado = saldoSummary({
    month: mes,
    step: chain.steps.find((s) => s.month === mes) ?? null,
    isr: isrClose(rows, mes),
    receipt: undefined,
    resico: true,
    noOpening: false,
    receipts: latest,
  })
  assert.deepEqual(pagoDelMes(d.facturas, [], d.settings, mes), esperado)
  assert.notEqual(esperado.total, null)
})

test('los hooks de la app usan pagoDelMes (una sola regla del pago al SAT)', async () => {
  const { readFile } = await import('node:fs/promises')
  const cierre = await readFile(new URL('../src/Cierre.tsx', import.meta.url), 'utf8')
  const proximo = await readFile(new URL('../src/useProximoPago.ts', import.meta.url), 'utf8')
  assert.match(cierre, /pagoDelMes\(\[\.\.\.slot\.entries\]/)
  assert.match(proximo, /summary\b.*useCierre|useCierre\(month, settings\)/s)
  assert.doesNotMatch(proximo, /saldoSummary\(/)
})
