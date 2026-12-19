import test from 'node:test'
import assert from 'node:assert/strict'
import { FUENTES, SOLO_MES_EN_CURSO, panorama } from '../server/panorama.ts'
import { cargarDatos, guardarPrefs } from '../server/appwrite.ts'
import { movimientosDe, resumenMovimientos } from '../src/movimientos.ts'
import { flujoLibre } from '../src/flujo.ts'
import { proximosPagos } from '../src/tarjetas.ts'
import { encabezado } from '../src/deuda.ts'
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
    tarjetas.map((t) => ({
      nombre: t.tarjeta.nombre,
      monto: money(t.monto),
      fechaLimite: t.fechaLimite,
      dias: t.dias,
      estado: t.estado,
      sinDatos: false,
      soloManual: false,
    })),
  )
  assert.equal(p.tarjetas[0].estado, 'estimado')
  assert.equal(p.revisar, r.revisar)
  assert.equal(p.revisar, 1)
  assert.ok(p.avisos.includes('1 movimiento por revisar.'))
})

test('una tarjeta con su pago anotado del estado de cuenta sale como capturado', () => {
  const base = prefs()
  const cuentas = base.finanzas.cuentas.map((c) =>
    c.id === 'tc' ? { ...c, pagosCapturados: [{ corte: '2026-12', fecha: '2026-12-15', monto: '450.75' }] } : c,
  )
  const p = panorama(datos({ settings: readSettings({ ...base, finanzas: { ...base.finanzas, cuentas } }) }), '2026-12')
  assert.deepEqual(p.tarjetas, [
    { nombre: 'Nu crédito', monto: '$450.75', fechaLimite: '2027-01-03', dias: 18, estado: 'capturado', sinDatos: false, soloManual: false },
  ])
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
  assert.equal(p.pagoSat.mes, '2026-11')
  assert.equal(p.pagoSat.pagado, false)
  assert.equal(p.pagoSat.pagadoEl, null)
})

test('F14: pagoSat dice si ya está pagado (pago, fecha y folio) y si es provisional o incompleto', () => {
  const acuse = { month: '2026-11', dueDate: '2026-12-17', amount: '1500', vat: '1500', paid: true, paidOn: '2026-12-10', folio: 'ABC' }
  const pagado = panorama(datos({ acuses: [acuse] }), '2026-12').pagoSat
  assert.equal(pagado.pagado, true)
  assert.equal(pagado.pagadoEl, '2026-12-10')
  assert.equal(pagado.provisional, false)
  assert.equal(pagado.incompleto, false)
  assert.equal(panorama(datos({ acuses: [{ ...acuse, folio: '' }] }), '2026-12').pagoSat.pagado, false)
  // Después del 17 se paga el mes en curso: provisional.
  const enCurso = panorama(datos({ hoy: '2026-12-20' }), '2026-12').pagoSat
  assert.equal(enCurso.mes, '2026-12')
  assert.equal(enCurso.provisional, true)
  // IVA pendiente en noviembre: faltan datos.
  const pendiente = panorama(datos({ facturas: [factura({ issued: '2026-11-05', vat: '' })] }), '2026-12').pagoSat
  assert.equal(pendiente.incompleto, true)
  assert.ok(pendiente.notas.includes('faltan datos'))
})

test('F13: un mes que no es el actual no trae tarjetas, pago al SAT, sobres ni liquidez de hoy', () => {
  for (const mes of ['2020-03', '2026-11']) {
    const p = panorama(datos(), mes)
    assert.equal(p.deudaTotal, null, mes)
    assert.equal(p.tarjetas, null, mes)
    assert.equal(p.pagoSat, null, mes)
    assert.equal(p.sobres, null, mes)
    assert.equal(p.liquidez, null, mes)
    assert.ok(p.avisos.includes(SOLO_MES_EN_CURSO), mes)
    assert.equal(SOLO_MES_EN_CURSO, 'Las tarjetas, la deuda total, el pago al SAT y los sobres solo se calculan para el mes en curso.')
  }
  // El mes en curso sí los trae y no lleva la nota.
  const hoy = panorama(datos(), '2026-12')
  assert.ok(Array.isArray(hoy.tarjetas) && hoy.tarjetas.length === 1)
  assert.notEqual(hoy.pagoSat, null)
  assert.ok(Array.isArray(hoy.sobres))
  assert.notEqual(hoy.liquidez, null)
  assert.ok(!hoy.avisos.includes(SOLO_MES_EN_CURSO))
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

// Simula la seguridad por fila de Appwrite: con la llave se ven las filas de
// todos; con el JWT del dueño, solo las suyas.
const JWT = 'jwt-del-duenio'
// Los permisos con que la función Go y el navegador crean las filas del dueño u1.
const DEL_DUENO = ['read("user:u1")', 'update("user:u1")', 'delete("user:u1")']
function appwriteFalso({ filas = {}, ajenas = {}, prefsDe = prefs(), fallar } = {}) {
  const llamadas = []
  const fetchImpl = async (url, init = {}) => {
    llamadas.push({ url: String(url), init })
    const { path, queries } = decode(String(url))
    const h = init.headers ?? {}
    if (fallar && String(url).includes(fallar)) return new Response('boom', { status: 500 })
    if (path.endsWith('/users/u1/jwts')) {
      assert.equal(init.method, 'POST')
      assert.equal(h['X-Appwrite-Key'], 'k1')
      return Response.json({ jwt: JWT })
    }
    if (path.endsWith('/prefs')) return Response.json(prefsDe)
    const m = path.match(/\/tables\/(\w+)\/rows$/)
    if (!m) throw new Error('ruta inesperada ' + path)
    const propias = filas[m[1]] ?? []
    const todas = [...propias, ...(ajenas[m[1]] ?? [])]
    const visibles = h['X-Appwrite-Key'] ? todas : h['X-Appwrite-JWT'] === JWT ? propias : []
    const cursor = queries.find((q) => q.method === 'cursorAfter')
    const desde = cursor ? visibles.findIndex((r) => r.$id === cursor.values[0]) + 1 : 0
    return Response.json({ rows: visibles.slice(desde, desde + 100) })
  }
  return { fetchImpl, llamadas }
}
const filaFactura = (i, o = {}) => ({
  $id: 'r' + String(i).padStart(3, '0'),
  month: '2026-12',
  issued: '2026-12-05',
  direction: 'venta',
  payment: 'cobrada',
  payload: JSON.stringify(factura().details),
  ...o,
})
const filaAcuse = (o = {}) => ({ $id: 'c1', fileId: 'f', filename: 'a.pdf', month: '2026-11', amount: '100', vat: '', favor: '', isr: '', paid: false, captureLine: '', dueDate: '', paidOn: '', folio: '', ...o })

test('cargarDatos pagina con el JWT del dueño y arma los Datos', async () => {
  const { fetchImpl, llamadas } = appwriteFalso({
    filas: {
      facturas: Array.from({ length: 101 }, (_, i) => filaFactura(i)),
      acuses: [filaAcuse()],
      movimientos: [
        { $id: 'm1', $permissions: DEL_DUENO, month: '2026-12', fecha: '2026-12-03', fuente: NU, estado: 'nuevo', payload: JSON.stringify(avisos[0].payload) },
        { $id: 'm2', $permissions: DEL_DUENO, month: '2026-12', fecha: '2026-12-04', fuente: NU, estado: 'nuevo', payload: 'dañado' },
      ],
    },
  })
  const d = await cargarDatos(env, '2026-10', '2026-12', '2026-12-16', fetchImpl)
  assert.equal(d.facturas.length, 101)
  assert.equal(d.acuses.length, 1)
  assert.equal(d.acuses[0].month, '2026-11')
  assert.equal(d.avisos.length, 1)
  assert.equal(d.hoy, '2026-12-16')
  assert.deepEqual(d.ventana, { desde: '2026-10', hasta: '2026-12' })
  assert.equal(d.settings.regimen, '626')
  for (const l of llamadas) assert.equal(l.init.headers['X-Appwrite-Project'], 'p1')
  const mov = decode(llamadas.find((l) => l.url.includes('/movimientos/rows')).url)
  assert.deepEqual(mov.queries.find((q) => q.method === 'between'), {
    method: 'between',
    attribute: 'month',
    values: ['2026-10', '2026-12'],
  })
  // La llave solo pide el JWT (una vez) y las preferencias.
  assert.equal(llamadas.filter((l) => l.url.endsWith('/users/u1/jwts')).length, 1)
  assert.deepEqual(JSON.parse(llamadas.find((l) => l.url.endsWith('/jwts')).init.body), { duration: 900 })
  assert.equal(llamadas.find((l) => l.url.endsWith('/prefs')).init.headers['X-Appwrite-Key'], 'k1')
})

test('F2: las filas se leen con el JWT del dueño y nunca con la llave', async () => {
  const { fetchImpl, llamadas } = appwriteFalso({
    filas: { facturas: [filaFactura(1)], acuses: [filaAcuse()] },
  })
  await cargarDatos(env, '2026-10', '2026-12', '2026-12-16', fetchImpl)
  const filas = llamadas.filter((l) => l.url.includes('/tablesdb/'))
  assert.equal(filas.length, 3)
  for (const l of filas) {
    assert.equal(l.init.headers['X-Appwrite-JWT'], JWT, l.url)
    assert.ok(!('X-Appwrite-Key' in l.init.headers), l.url)
  }
})

test('F2: las facturas, acuses y avisos de otro usuario no entran en los Datos', async () => {
  const { fetchImpl } = appwriteFalso({
    filas: {
      facturas: [filaFactura(1)],
      acuses: [filaAcuse()],
      movimientos: [{ $id: 'm1', $permissions: DEL_DUENO, month: '2026-12', fecha: '2026-12-03', fuente: NU, estado: 'nuevo', payload: JSON.stringify(avisos[0].payload) }],
    },
    ajenas: {
      facturas: [filaFactura(2, { $id: 'ajena', payload: JSON.stringify({ ...factura().details, total: '999999' }) })],
      acuses: [filaAcuse({ $id: 'c-ajeno', amount: '777' })],
      movimientos: [{ $id: 'm-ajeno', $permissions: ['read("user:otro")', 'delete("user:otro")'], month: '2026-12', fecha: '2026-12-03', fuente: NU, estado: 'nuevo', payload: JSON.stringify(avisos[1].payload) }],
    },
  })
  const d = await cargarDatos(env, '2026-10', '2026-12', '2026-12-16', fetchImpl)
  assert.deepEqual(d.facturas.map((f) => f.id), ['r001'])
  assert.deepEqual(d.acuses.map((a) => a.id), ['c1'])
  assert.deepEqual(d.avisos.map((a) => a.id), ['m1'])
})

test('F2: un aviso que otro usuario creó legible por todos (read("any")) tampoco entra', async () => {
  const { fetchImpl } = appwriteFalso({
    filas: {
      movimientos: [
        { $id: 'm1', $permissions: DEL_DUENO, month: '2026-12', fecha: '2026-12-03', fuente: NU, estado: 'nuevo', payload: JSON.stringify(avisos[0].payload) },
        // Appwrite se la deja leer al JWT del dueño, pero no es suya.
        { $id: 'm-any', $permissions: ['read("any")', 'update("user:otro")', 'delete("user:otro")'], month: '2026-12', fecha: '2026-12-03', fuente: NU, estado: 'nuevo', payload: JSON.stringify(avisos[1].payload) },
      ],
    },
  })
  const d = await cargarDatos(env, '2026-10', '2026-12', '2026-12-16', fetchImpl)
  assert.deepEqual(d.avisos.map((a) => a.id), ['m1'])
})

test('cargarDatos: si Appwrite no da el JWT falla en español sin leer filas', async () => {
  const llamadas = []
  const fetchImpl = async (url) => {
    llamadas.push(String(url))
    if (String(url).endsWith('/jwts')) return new Response('no', { status: 401 })
    if (String(url).endsWith('/prefs')) return Response.json(prefs())
    return Response.json({ rows: [] })
  }
  await assert.rejects(cargarDatos(env, '2026-10', '2026-12', '2026-12-16', fetchImpl), /acceso del usuario.*401/)
  assert.ok(!llamadas.some((u) => u.includes('/tablesdb/')))
})

test('cargarDatos: error 500 nombra el recurso en español', async () => {
  const { fetchImpl } = appwriteFalso({ fallar: '/tables/acuses/' })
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

test('E2E: el panorama dice de dónde sale cada cifra (avisos contra facturas)', () => {
  for (const mes of ['2026-12', '2026-11', '2020-03']) {
    const p = panorama(datos(), mes)
    assert.equal(p.fuentes, FUENTES)
  }
  assert.match(FUENTES, /avisos bancarios/)
  assert.match(FUENTES, /flujoLibre sale de las facturas/)
  assert.match(FUENTES, /no es un error/)
  // Es una nota para Claude, no un aviso del mes: no sale en /resumen ni en las alertas.
  assert.ok(!panorama(datos(), '2026-12').avisos.includes(FUENTES))
})

// ---------------------------------------------------------------- deuda y cajitas (paso 6)

const conTarjeta = (saldos, extra = []) => {
  const p = prefs()
  return readSettings({
    ...p,
    finanzas: {
      ...p.finanzas,
      cuentas: [...p.finanzas.cuentas.map((c) => (c.id === 'tc' ? { ...c, saldos } : c)), ...extra],
    },
  })
}

test('deudaTotal: en el mes en curso es el Debo del encabezado; en otro mes es null', () => {
  // Deuda capturada de $3,000.00 el 2026-12-01 + compras con la tarjeta posteriores ($400.50).
  const settings = conTarjeta([{ mes: '2026-12', fecha: '2026-12-01', monto: '3000.00' }])
  const d = datos({ settings })
  const p = panorama(d, '2026-12')
  const movs = movimientosDe(d.avisos, d.settings.reglas, d.acuses)
  assert.equal(p.deudaTotal, money(encabezado(d.settings.finanzas, movs, d.hoy).debo))
  assert.equal(p.deudaTotal, '$3,400.50')
  assert.ok(!p.avisos.some((a) => a.startsWith('La deuda de')))
  for (const mes of ['2026-11', '2020-03']) assert.equal(panorama(d, mes).deudaTotal, null, mes)
})

test('deudaTotal: un saldo anterior a los avisos cargados deja la nota de deuda incompleta', () => {
  const settings = conTarjeta([{ mes: '2026-10', fecha: '2026-10-15', monto: '1000.00' }])
  const p = panorama(datos({ settings, ventana: { desde: '2026-12', hasta: '2026-12' } }), '2026-12')
  assert.equal(p.deudaTotal, '$1,400.50')
  assert.ok(
    p.avisos.includes('La deuda de Nu crédito está incompleta: su saldo es anterior a los avisos cargados.'),
    p.avisos.join('|'),
  )
  // Sin ventana se supone que están todos los avisos: no hay nota.
  assert.ok(!panorama(datos({ settings }), '2026-12').avisos.some((a) => a.startsWith('La deuda de')))
})

test('cajitas sin registrar: dos avisos de cajita pendientes dan la nota en plural y no son por revisar', () => {
  // Una cajita de Nu (apartado de la cuenta Ahorro) capturada el 2026-12-01.
  const cajita = { id: 'cj', nombre: 'Cajita', institucion: 'Nu', tipo: 'apartado', madre: 'ah', saldos: [{ mes: '2026-12', fecha: '2026-12-01', monto: '2000.00' }] }
  const p0 = prefs()
  const settings = readSettings({
    ...p0,
    finanzas: {
      ...p0.finanzas,
      cuentas: p0.finanzas.cuentas.map((c) => (c.id === 'ah' ? { ...c, saldos: [{ mes: '2026-12', fecha: '2026-12-01', monto: '500.00' }] } : c)).concat(cajita),
    },
  })
  const cajitas = [
    aviso(NU, 'Lo haremos crecer.', '2026-12-11', 'Agregaste dinero a tu Cajita 💰'),
    aviso(NU, 'Tus ahorros ya están disponibles.', '2026-12-12', 'Retiraste dinero de tu Cajita 🤑'),
  ]
  const p = panorama(datos({ settings, avisos: [...avisos, ...cajitas] }), '2026-12')
  assert.equal(p.cajitasSinRegistrar, 2)
  assert.ok(p.avisos.includes('2 movimientos de cajita sin registrar.'), p.avisos.join('|'))
  // Los de cajita no inflan "por revisar": sigue siendo el único aviso que no se entiende.
  assert.equal(p.revisar, 1)
  // Uno solo, en singular.
  const uno = panorama(datos({ settings, avisos: [...avisos, cajitas[0]] }), '2026-12')
  assert.equal(uno.cajitasSinRegistrar, 1)
  assert.ok(uno.avisos.includes('1 movimiento de cajita sin registrar.'), uno.avisos.join('|'))
  // Sin cajitas de Nu registradas no hay pendientes ni nota.
  const sin = panorama(datos({ avisos: [...avisos, ...cajitas] }), '2026-12')
  assert.equal(sin.cajitasSinRegistrar, 0)
  assert.ok(!sin.avisos.some((a) => a.includes('cajita')))
})

test('deudaTotal: sin ninguna tarjeta con deuda capturada no hay cifra, y se dice', () => {
  // La tarjeta de los datos no tiene saldos: "$0.00" diría que no debe nada.
  const p = panorama(datos(), '2026-12')
  assert.equal(p.deudaTotal, null)
  assert.ok(p.avisos.includes('1 tarjeta sin deuda capturada: no entra en la deuda total.'), p.avisos.join('|'))
  // Sin tarjetas tampoco hay cifra, ni nota.
  const q = prefs()
  const sin = readSettings({ ...q, finanzas: { ...q.finanzas, cuentas: q.finanzas.cuentas.filter((c) => c.tipo !== 'tarjeta') } })
  const r = panorama(datos({ settings: sin }), '2026-12')
  assert.equal(r.deudaTotal, null)
  assert.ok(!r.avisos.some((a) => a.includes('sin deuda capturada')))
})

test('deudaTotal: las tarjetas sin deuda capturada se cuentan en una nota', () => {
  const otra = (id) => ({ id, nombre: 'Tarjeta ' + id, institucion: 'BBVA', tipo: 'tarjeta', terminacion: '9' + id.padStart(3, '0'), saldos: [] })
  const captura = [{ mes: '2026-12', fecha: '2026-12-01', monto: '3000.00' }]
  const una = panorama(datos({ settings: conTarjeta(captura, [otra('1')]) }), '2026-12')
  assert.equal(una.deudaTotal, '$3,400.50')
  assert.ok(una.avisos.includes('1 tarjeta sin deuda capturada: no entra en la deuda total.'), una.avisos.join('|'))
  const dos = panorama(datos({ settings: conTarjeta(captura, [otra('1'), otra('2')]) }), '2026-12')
  assert.ok(dos.avisos.includes('2 tarjetas sin deuda capturada: no entran en la deuda total.'), dos.avisos.join('|'))
  // Con todas capturadas no hay nota.
  const todas = panorama(datos({ settings: conTarjeta(captura) }), '2026-12')
  assert.ok(!todas.avisos.some((a) => a.includes('sin deuda capturada')))
})

test('deudaTotal: el pago visto solo del lado de la tarjeta (caso del dueño) se resta y no sale desactualizado', () => {
  const settings = conTarjeta([{ mes: '2026-12', fecha: '2026-12-01', monto: '3000.00' }])
  // Como llega de Nu: la frase y el monto en el título, un agradecimiento en el cuerpo.
  const pago = aviso(NU, '¡Muchas gracias! Con tu pago puntual cuidas tu historial…', '2026-12-12', 'Recibimos tu pago por $3,000.00')
  const d = datos({ settings, avisos: [...avisos, pago] })
  const movs = movimientosDe(d.avisos, d.settings.reglas, d.acuses)
  assert.equal(encabezado(d.settings.finanzas, movs, d.hoy).tarjetas[0].estado, 'estimado')
  const p = panorama(d, '2026-12')
  assert.equal(p.deudaTotal, '$400.50')
  assert.equal(p.revisar, 1) // solo el aviso de BBVA que no se entiende
  assert.ok(!p.avisos.some((a) => a.includes('actualiza') || a.includes('desactualiz')), p.avisos.join('|'))
})

test('deudaTotal: un pago que no se puede ligar a una tarjeta deja la nota en las que pudo pagar', () => {
  const otra = { id: 't2', nombre: 'Nu oro', institucion: 'Nu', tipo: 'tarjeta', terminacion: '9999', saldos: [{ mes: '2026-12', fecha: '2026-12-01', monto: '500.00' }] }
  const settings = conTarjeta([{ mes: '2026-12', fecha: '2026-12-01', monto: '3000.00' }], [otra])
  const pago = aviso(NU, 'Recibimos tu pago por $3,000.00', '2026-12-12')
  const d = datos({ settings, avisos: [...avisos, pago] })
  const movs = movimientosDe(d.avisos, d.settings.reglas, d.acuses)
  assert.deepEqual(encabezado(d.settings.finanzas, movs, d.hoy).tarjetas.map((t) => t.estado), ['desactualizado', 'desactualizado'])
  const p = panorama(d, '2026-12')
  assert.equal(p.deudaTotal, '$3,900.50')
  for (const nombre of ['Nu crédito', 'Nu oro'])
    assert.ok(
      p.avisos.includes(`No sé a qué tarjeta fue un pago reciente: actualiza el saldo de ${nombre}; su deuda puede estar de más.`),
      p.avisos.join('|'),
    )
  assert.ok(!panorama(datos({ settings }), '2026-12').avisos.some((a) => a.startsWith('No sé a qué tarjeta')))
})
