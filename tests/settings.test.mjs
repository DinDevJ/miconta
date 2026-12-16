import test from 'node:test'
import assert from 'node:assert/strict'
import {
  readSettings, defaultPlatforms, platformError, rfcError, createToken, sha256Hex, platformOptions,
  lineasError,
} from '../src/settings.ts'
import { lineaLabel } from '../src/model.ts'

const initial = { rfc: '', regimen: '', plataformas: defaultPlatforms, apiToken: null, saldoInicial: null,
  fechaAlta: '', ingresosAdicionales: [], lineas: [], finanzas: { cuentas: [] },
  notifToken: null, mcpToken: null, reglas: [] }

test('readSettings usa valores iniciales con entradas inválidas', () => {
  assert.deepEqual(readSettings({}), initial)
  assert.deepEqual(readSettings(null), initial)
  assert.deepEqual(readSettings({ plataformas: 'x', regimen: 'otro', rfc: 5 }), initial)
})

test('readSettings normaliza el RFC', () => {
  assert.equal(readSettings({ rfc: ' xaxx010101000 ' }).rfc, 'XAXX010101000')
})

test('readSettings conserva listas parciales', () => {
  const s = readSettings({ plataformas: { venta: ['A'] } })
  assert.deepEqual(s.plataformas.venta, ['A'])
  assert.deepEqual(s.plataformas.compra, defaultPlatforms.compra)
})

test('platformError', () => {
  assert.equal(typeof platformError([]), 'string')
  assert.equal(typeof platformError(['A', 'a']), 'string')
  assert.equal(typeof platformError(['']), 'string')
  assert.equal(typeof platformError(['x'.repeat(61)]), 'string')
  assert.equal(platformError(['Janua']), null)
})

test('rfcError', () => {
  assert.equal(rfcError('XAXX010101000'), null)
  assert.equal(rfcError('ABC010101AB1'), null)
  assert.equal(typeof rfcError('123'), 'string')
})

test('createToken', async () => {
  const { token, hash } = await createToken('u1')
  assert.ok(token.startsWith('mc_u1_'))
  const secret = token.slice('mc_u1_'.length)
  assert.match(secret, /^[A-Za-z0-9_-]{43}$/)
  assert.equal(hash, await sha256Hex(secret))
})

test('platformOptions', () => {
  assert.deepEqual(platformOptions(['A'], 'B'), ['A', 'B'])
  assert.deepEqual(platformOptions(['A'], 'A'), ['A'])
  assert.deepEqual(platformOptions(['A'], ''), ['A'])
})

test('readSettings valida el saldo inicial', () => {
  const ok = { mes: '2026-10', monto: '404.00' }
  assert.deepEqual(readSettings({ saldoInicial: ok }).saldoInicial, ok)
  assert.equal(readSettings({ saldoInicial: { mes: '2026-13', monto: '1' } }).saldoInicial, null)
  assert.equal(readSettings({ saldoInicial: { mes: '2026-10', monto: '-1' } }).saldoInicial, null)
  assert.equal(readSettings({ saldoInicial: 'x' }).saldoInicial, null)
})

test('readSettings valida la fecha de alta', () => {
  assert.equal(readSettings({ fechaAlta: '2026-05-01' }).fechaAlta, '2026-05-01')
  assert.equal(readSettings({ fechaAlta: 'mayo' }).fechaAlta, '')
  assert.equal(readSettings({ fechaAlta: '2026-13-01' }).fechaAlta, '')
  assert.equal(readSettings({ fechaAlta: 5 }).fechaAlta, '')
})

test('readSettings descarta ingresos adicionales mal formados', () => {
  const ok = {
    id: 'a1', anio: '2026', tipo: 'Intereses', emisor: 'Nu México', rfc: 'NUM190101AB1',
    monto: '1234.56', isrRetenido: '',
  }
  const sueldo = { ...ok, id: 'a2', tipo: 'Sueldos y salarios', isrRetenido: '100' }
  assert.deepEqual(
    readSettings({ ingresosAdicionales: [ok, { monto: 'x' }, sueldo] }).ingresosAdicionales,
    [ok, sueldo],
  )
  assert.deepEqual(readSettings({ ingresosAdicionales: [ok, { ...ok, monto: 'x' }] }).ingresosAdicionales, [ok])
  assert.deepEqual(readSettings({ ingresosAdicionales: [{ ...ok, tipo: 'Otro' }] }).ingresosAdicionales, [])
  assert.deepEqual(readSettings({ ingresosAdicionales: [{ ...ok, anio: '26' }] }).ingresosAdicionales, [])
  assert.deepEqual(readSettings({ ingresosAdicionales: [{ ...ok, isrRetenido: '-1' }] }).ingresosAdicionales, [])
  assert.deepEqual(readSettings({ ingresosAdicionales: 'x' }).ingresosAdicionales, [])
})

test('readSettings lee las líneas de negocio sin valores por defecto', () => {
  assert.deepEqual(readSettings({}).lineas, [])
  assert.deepEqual(readSettings({ lineas: ['A', 'B'] }).lineas, ['A', 'B'])
  assert.deepEqual(readSettings({ lineas: [' A ', 'B'] }).lineas, ['A', 'B'])
  assert.deepEqual(readSettings({ lineas: ['A', 'a'] }).lineas, [])
  assert.deepEqual(readSettings({ lineas: 'x' }).lineas, [])
  assert.deepEqual(readSettings({ lineas: ['A', 5] }).lineas, [])
})

test('lineasError', () => {
  assert.equal(lineasError([]), null)
  assert.equal(lineasError(['TornoFit SaaS', 'Infraestructura Cloud']), null)
  assert.notEqual(lineasError(['x'.repeat(61)]), null)
  assert.notEqual(lineasError([' ']), null)
  assert.notEqual(lineasError(['A', ' a ']), null)
})

test('lineasError rechaza el nombre reservado «Sin línea»', () => {
  const reservado = '«Sin línea» es el nombre de las facturas sin línea; elige otro nombre.'
  for (const name of ['Sin línea', ' sin línea ', 'SIN  LÍNEA', 'Sin linea', 'sinlínea'])
    assert.equal(lineasError(['TornoFit SaaS', name]), reservado, name)
  assert.equal(lineasError(['Sin líneas', 'Línea sin nombre']), null)
})

test('readSettings descarta solo la línea reservada guardada antes', () => {
  assert.deepEqual(readSettings({ lineas: ['TornoFit', 'Sin línea'] }).lineas, ['TornoFit'])
})

test('lineaLabel', () => {
  const entry = (linea) => ({
    id: '1', issued: '2026-12-01', direction: 'venta', payment: 'cobrada',
    details: linea === undefined ? {} : { linea },
  })
  assert.equal(lineaLabel(entry('TornoFit SaaS')), 'TornoFit SaaS')
  assert.equal(lineaLabel(entry(undefined)), 'Sin línea')
  assert.equal(lineaLabel(entry('')), 'Sin línea')
})

test('readSettings lee notifToken, mcpToken y las reglas de movimientos', () => {
  const s = readSettings({
    notifToken: { hash: 'h1', creado: '2026-12-01' },
    mcpToken: { hash: 'h2', creado: '2026-12-02' },
    movimientos: { reglas: [{ texto: 'oxxo', categoria: 'Comida' }, { texto: 'x' }] },
  })
  assert.deepEqual(s.notifToken, { hash: 'h1', creado: '2026-12-01' })
  assert.deepEqual(s.mcpToken, { hash: 'h2', creado: '2026-12-02' })
  assert.deepEqual(s.reglas, [{ texto: 'oxxo', categoria: 'Comida' }])
  const vacio = readSettings({})
  assert.equal(vacio.notifToken, null)
  assert.equal(vacio.mcpToken, null)
  assert.deepEqual(vacio.reglas, [])
})
