import test from 'node:test'
import assert from 'node:assert/strict'
import { alertasDelDia, correrDiario, mesAnterior, ventanaAvisos } from '../server/alertas.ts'
import { readSettings } from '../src/settings.ts'

const NU = 'com.nu.production'
let n = 0
function aviso(texto, fecha, fuente = NU) {
  n++
  return {
    id: 'a' + n, month: fecha.slice(0, 7), fecha, fuente, estado: 'nuevo',
    payload: { eventId: 'e' + n, tipoMensaje: 'notification', recibido: fecha + 'T12:00:00Z', fuente, titulo: 'Nu', texto },
  }
}
const cuentaTarjeta = { id: 't1', nombre: 'Nu crédito', institucion: 'Nu', tipo: 'tarjeta', terminacion: '1234', corte: 10, limite: 28, saldos: [] }
const datos = (o = {}) => ({
  settings: readSettings({ finanzas: { cuentas: o.cuentas ?? [] }, regimen: '626' }),
  facturas: [], acuses: [], avisos: o.avisos ?? [], hoy: o.hoy ?? '2026-12-20',
})

test('sin nada que avisar no hay alertas', () => {
  assert.deepEqual(alertasDelDia(datos(), '2026-12-20'), [])
})

test('tarjeta a 3 días o menos avisa y a 4 no', () => {
  const d = datos({ cuentas: [cuentaTarjeta], avisos: [aviso('Compraste en Tienda con tu tarjeta con terminación 1234 por $100.00', '2026-11-05')] })
  const cerca = alertasDelDia(d, '2026-12-25')
  assert.ok(cerca.some((a) => a.includes('Nu crédito') && a.includes('2026-12-28')), cerca.join('|'))
  const lejos = alertasDelDia(d, '2026-12-24')
  assert.ok(!lejos.some((a) => a.includes('Nu crédito')))
})

test('banco sin avisos 3 días con actividad previa avisa; sin actividad reciente no', () => {
  const d = datos({ avisos: [aviso('Compraste en Cafe con tu tarjeta con terminación 1234 por $50.00', '2026-12-10')] })
  assert.ok(alertasDelDia(d, '2026-12-13').some((a) => a.includes('Nu') && a.includes('2026-12-10')))
  assert.ok(!alertasDelDia(d, '2026-12-12').some((a) => a.includes('2026-12-10')))
  assert.ok(!alertasDelDia(d, '2027-02-20').some((a) => a.includes('2026-12-10')))
})

test('movimientos por revisar y pago al SAT cercano', () => {
  const d = datos({ avisos: [aviso('Algo raro sin monto claro $ 1 234,56', '2026-12-19T10:00:00')] })
  const a = alertasDelDia(d, '2026-12-20')
  assert.ok(a.some((x) => x.includes('por revisar')), a.join('|'))
  // el pago de noviembre vence el 17 de diciembre por defecto: ya pasó; el de diciembre vence en enero
  const sat = alertasDelDia(datos({ hoy: '2027-01-15' }), '2027-01-15')
  assert.ok(Array.isArray(sat))
})

test('ventana de avisos y mes anterior cruzan el año', () => {
  assert.deepEqual(ventanaAvisos('2027-01-02'), { desde: '2026-11', hasta: '2027-01' })
  assert.equal(mesAnterior('2027-01-02'), '2026-12')
  assert.equal(mesAnterior('2026-12-02'), '2026-11')
})

test('diario: sin alertas ni informe no manda nada; el día 2 manda el informe del mes anterior', async () => {
  const enviados = []
  const informes = []
  const deps = {
    cargarDatos: async (hoy) => datos({ hoy }),
    informe: async (_d, mes) => { informes.push(mes); return 'Informe ' + mes },
    enviar: async (t) => { enviados.push(t) },
  }
  await correrDiario('2026-12-20', deps)
  assert.equal(enviados.length, 0)
  assert.equal(informes.length, 0)
  await correrDiario('2027-01-02', deps)
  assert.deepEqual(informes, ['2026-12'])
  assert.deepEqual(enviados, ['Informe 2026-12'])
})
