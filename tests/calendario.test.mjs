import test from 'node:test'
import assert from 'node:assert/strict'
import {
  calendario,
  etiquetaDia,
  gastosPorDia,
  lineasDia,
  marcasSat,
  marcasTarjetas,
  mesInicialAvisos,
  nivelesPorCuartil,
  notaAvisos,
  rejilla,
  SEMANAS_FUTURAS,
  SEMANAS_PASADAS,
} from '../src/calendario.ts'
import { fechasLimiteEntre } from '../src/tarjetas.ts'

const M = 1000000n
let n = 0
const mov = (o) => ({
  id: 'm' + ++n, fecha: '2026-12-10', banco: 'Nu', tipo: 'gasto', monto: 100n * M,
  comercio: 'Tienda Demo', terminacion: '', categoria: 'Otros', origen: 'lector', texto: '', nota: '',
  medio: 'tarjeta', clase: 'compra', ...o,
})
const tarjeta = (id, o = {}) => ({ id, nombre: 'Tarjeta ' + id, institucion: 'Banco Demo', tipo: 'tarjeta', saldos: [], ...o })
const diaSemana = (f) => new Date(f + 'T12:00:00Z').getUTCDay()
const sumaDias = (f, k) => new Date(Date.parse(f + 'T00:00:00Z') + k * 86400000).toISOString().slice(0, 10)
const dia = (cal, fecha) => cal.semanas.flat().find((d) => d.fecha === fecha)
const base = (o = {}) => ({ hoy: '2026-12-18', movs: [], cargadoDesde: '2025-12-01', cuentas: [], sat: null, ...o })

test('rejilla: 53 semanas hasta la de hoy y 5 futuras, de lunes a domingo', () => {
  assert.equal(SEMANAS_PASADAS, 53)
  assert.equal(SEMANAS_FUTURAS, 5)
  const r = rejilla('2026-12-18') // viernes
  assert.equal(r.length, 58)
  for (const s of r) assert.equal(s.length, 7)
  assert.equal(r[0][0], '2025-12-15')
  assert.equal(diaSemana(r[0][0]), 1) // lunes
  assert.equal(r[52][4], '2026-12-18') // hoy en la última semana pasada
  assert.deepEqual(r[52], ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'])
  assert.equal(r[57][6], '2027-01-24')
  assert.equal(diaSemana(r[57][6]), 0) // domingo
  // Días seguidos, sin huecos ni repetidos.
  const todos = r.flat()
  for (let i = 1; i < todos.length; i++) assert.equal(todos[i], sumaDias(todos[i - 1], 1))
})

test('rejilla: hoy lunes o domingo queda en la semana 53', () => {
  assert.equal(rejilla('2026-12-14')[52][0], '2026-12-14')
  assert.equal(rejilla('2026-12-20')[52][6], '2026-12-20')
  // Cambio de año: no se corre un día.
  const r = rejilla('2027-01-03')
  assert.equal(r[52][6], '2027-01-03')
  assert.equal(r[0][0], '2025-12-29')
})

test('mesInicialAvisos: el mes del primer día de la rejilla', () => {
  assert.equal(mesInicialAvisos('2026-12-18'), '2025-12')
  // Puede ser 13 meses antes del mes de hoy.
  assert.equal(mesInicialAvisos('2027-01-03'), '2025-12')
})

test('gastosPorDia: solo gastos con monto; nada de ingresos, traspasos, pagos de tarjeta, cajitas, impuestos, ignorados ni por revisar', () => {
  const movs = [
    mov({ fecha: '2026-12-10', monto: 100n * M }),
    mov({ fecha: '2026-12-10', monto: 40n * M + 500000n }),
    mov({ fecha: '2026-12-11', monto: 7n * M, medio: 'cuenta', clase: 'pago' }),
    mov({ fecha: '2026-12-10', tipo: 'ingreso', monto: 999n * M }),
    mov({ fecha: '2026-12-10', tipo: 'traspaso', monto: 999n * M, clase: 'transferencia' }),
    mov({ fecha: '2026-12-10', tipo: 'traspaso', monto: 999n * M, clase: 'pagoTarjeta' }),
    mov({ fecha: '2026-12-10', tipo: 'cajita', monto: 999n * M, clase: 'cajita' }),
    mov({ fecha: '2026-12-10', tipo: 'impuestos', monto: 999n * M }),
    mov({ fecha: '2026-12-10', tipo: 'ignorado', monto: 999n * M }),
    mov({ fecha: '2026-12-10', tipo: 'revisar', monto: 999n * M }),
    mov({ fecha: '2026-12-10', monto: null }),
    // Fuera del rango pedido.
    mov({ fecha: '2026-12-19', monto: 999n * M }),
    mov({ fecha: '2025-11-30', monto: 999n * M }),
  ]
  const g = gastosPorDia(movs, '2025-12-01', '2026-12-18')
  assert.deepEqual([...g.keys()].sort(), ['2026-12-10', '2026-12-11'])
  assert.equal(g.get('2026-12-10').monto, 140n * M + 500000n)
  assert.equal(g.get('2026-12-10').gastos.length, 2)
  assert.equal(g.get('2026-12-11').monto, 7n * M)
})

test('nivelesPorCuartil: 1 a 4 por cuartiles de los días con gasto', () => {
  const montos = [1n, 2n, 3n, 4n, 5n, 6n, 7n, 8n].map((x) => x * M)
  const nivel = nivelesPorCuartil(montos)
  assert.deepEqual(montos.map(nivel), [1, 1, 2, 2, 3, 3, 4, 4])
  assert.equal(nivel(0n), 0)
  const cuatro = nivelesPorCuartil([40n, 10n, 30n, 20n])
  assert.deepEqual([10n, 20n, 30n, 40n].map(cuatro), [1, 2, 3, 4])
})

test('nivelesPorCuartil: con menos de 4 días con gasto todos son nivel 2', () => {
  const nivel = nivelesPorCuartil([5n * M, 500n * M, 50n * M])
  assert.deepEqual([5n * M, 500n * M, 50n * M].map(nivel), [2, 2, 2])
  assert.equal(nivel(0n), 0)
})

test('etiquetaDia: día de la semana sin la coma', () => {
  assert.equal(etiquetaDia('2026-12-17'), 'jueves 17 de diciembre de 2026')
  assert.equal(etiquetaDia('2027-01-01'), 'viernes 1 de enero de 2027')
})

test('fechasLimiteEntre: todas las fechas límite de la ventana, con la regla de periodoTarjeta', () => {
  // Corte 20, límite 22: se paga el mismo mes, dos veces en la ventana.
  assert.deepEqual(fechasLimiteEntre(tarjeta('a', { corte: 20, limite: 22 }), '2026-12-18', '2027-01-24'), ['2026-12-22', '2027-01-22'])
  // Corte 13, límite 3: el mes siguiente.
  assert.deepEqual(fechasLimiteEntre(tarjeta('a', { corte: 13, limite: 3 }), '2026-12-18', '2027-01-24'), ['2027-01-03'])
  // Corte 5, límite 25: el 25 de enero queda fuera.
  assert.deepEqual(fechasLimiteEntre(tarjeta('a', { corte: 5, limite: 25 }), '2026-12-18', '2027-01-24'), ['2026-12-25'])
  // Con primer corte en enero no existe el periodo que termina en diciembre.
  assert.deepEqual(
    fechasLimiteEntre(tarjeta('a', { corte: 20, limite: 22, primerCorte: '2027-01' }), '2026-12-18', '2027-01-24'),
    ['2027-01-22'],
  )
})

test('marcasTarjetas: las tarjetas sin corte o límite se cuentan aparte', () => {
  const cuentas = [
    tarjeta('a', { nombre: 'Crédito Demo', corte: 13, limite: 3 }),
    tarjeta('b', { nombre: 'Otra Demo', corte: 20, limite: 22 }),
    tarjeta('c', { nombre: 'Sin días', corte: 13 }),
    tarjeta('d', { nombre: 'Sin nada' }),
    { id: 'e', nombre: 'Cuenta Demo', institucion: 'Banco Demo', tipo: 'cuenta', saldos: [] },
  ]
  const { marcas, sinDiaDePago } = marcasTarjetas(cuentas, '2026-12-18', '2027-01-24')
  assert.equal(sinDiaDePago, 2)
  assert.deepEqual(marcas.get('2027-01-03'), ['Crédito Demo'])
  assert.deepEqual(marcas.get('2026-12-22'), ['Otra Demo'])
  assert.deepEqual(marcas.get('2027-01-22'), ['Otra Demo'])
  assert.equal(marcas.size, 3)
})

test('marcasSat: fecha del acuse o el 17 del mes siguiente (aproximada)', () => {
  assert.deepEqual(marcasSat({ month: '2026-12', fechaAlta: '2026-05-01' }, '2026-12-18', '2027-01-24'), [
    { fecha: '2027-01-17', aproximada: true },
  ])
  const receipt = { dueDate: '2027-01-18', paid: false, paidOn: '', folio: '' }
  assert.deepEqual(marcasSat({ month: '2026-12', receipt, fechaAlta: '' }, '2026-12-18', '2027-01-24'), [
    { fecha: '2027-01-18', aproximada: false },
  ])
  // Marcado como pagado pero sin fecha y folio del banco: sigue por pagar.
  assert.equal(marcasSat({ month: '2026-12', receipt: { ...receipt, paid: true }, fechaAlta: '' }, '2026-12-18', '2027-01-24').length, 1)
})

test('marcasSat: sin marca si el acuse ya está pagado o el mes es anterior a la fecha de alta', () => {
  const pagado = { dueDate: '2027-01-17', paid: true, paidOn: '2027-01-10', folio: '123' }
  assert.deepEqual(marcasSat({ month: '2026-12', receipt: pagado, fechaAlta: '' }, '2026-12-18', '2027-01-24'), [])
  assert.deepEqual(marcasSat({ month: '2026-12', fechaAlta: '2027-01-01' }, '2026-12-18', '2027-01-24'), [])
})

test('marcasSat: si caen dos días 17 en la ventana se marcan ambos', () => {
  // Hoy 14 de diciembre: se debe noviembre (17 dic) y luego diciembre (17 ene).
  assert.deepEqual(marcasSat({ month: '2026-11', fechaAlta: '' }, '2026-12-14', '2027-01-24'), [
    { fecha: '2026-12-17', aproximada: true },
    { fecha: '2027-01-17', aproximada: true },
  ])
  // El acuse pagado de noviembre no quita el 17 de enero, ni el alta en diciembre quita ese.
  const pagado = { dueDate: '2026-12-17', paid: true, paidOn: '2026-12-10', folio: '1' }
  assert.deepEqual(marcasSat({ month: '2026-11', receipt: pagado, fechaAlta: '2026-12-01' }, '2026-12-14', '2027-01-24'), [
    { fecha: '2027-01-17', aproximada: true },
  ])
})

test('calendario: gasto, niveles, hoy, futuro y sin datos', () => {
  const cal = calendario(
    base({
      cargadoDesde: '2026-01-01',
      movs: [
        mov({ fecha: '2025-12-20', monto: 999n * M }), // antes de lo cargado
        mov({ fecha: '2026-03-02', monto: 1000n * M }),
        mov({ fecha: '2026-03-02', monto: 200n * M }),
        mov({ fecha: '2026-03-02', monto: 40n * M }),
        mov({ fecha: '2026-12-18', monto: 15n * M }),
        mov({ fecha: '2026-12-20', monto: 15n * M }), // futuro: no se muestra
      ],
    }),
  )
  assert.equal(cal.desde, '2025-12-15')
  assert.equal(cal.hasta, '2027-01-24')
  assert.equal(dia(cal, '2025-12-20').estado, 'sinDatos')
  assert.equal(dia(cal, '2025-12-20').monto, 0n)
  assert.deepEqual(lineasDia(dia(cal, '2025-12-20')), ['Sin datos'])
  assert.equal(dia(cal, '2026-01-01').estado, 'pasado')
  assert.deepEqual(lineasDia(dia(cal, '2026-01-01')), ['Sin gastos'])
  const marzo = dia(cal, '2026-03-02')
  assert.equal(marzo.monto, 1240n * M)
  assert.equal(marzo.gastos.length, 3)
  // Dos días con gasto: los dos son nivel 2.
  assert.equal(marzo.nivel, 2)
  assert.deepEqual(lineasDia(marzo), ['Gastaste $1,240 · 3 gastos'])
  const hoy = dia(cal, '2026-12-18')
  assert.equal(hoy.hoy, true)
  assert.equal(hoy.estado, 'pasado')
  assert.deepEqual(lineasDia(hoy), ['Gastaste $15 · 1 gasto'])
  const futuro = dia(cal, '2026-12-20')
  assert.equal(futuro.estado, 'futuro')
  assert.equal(futuro.monto, 0n)
  assert.equal(futuro.nivel, 0)
  assert.deepEqual(lineasDia(futuro), [])
  assert.equal(cal.primerAviso, '2025-12-20')
})

test('calendario: centavos en la etiqueta y marcas de pago en los días', () => {
  const cal = calendario(
    base({
      movs: [mov({ fecha: '2026-12-01', monto: 12n * M + 500000n })],
      cuentas: [tarjeta('a', { nombre: 'Crédito BBVA', corte: 13, limite: 3 }), tarjeta('b', { nombre: 'Sin día' })],
      sat: { month: '2026-12', fechaAlta: '' },
    }),
  )
  assert.deepEqual(lineasDia(dia(cal, '2026-12-01')), ['Gastaste $12.50 · 1 gasto'])
  assert.deepEqual(dia(cal, '2027-01-03').pagos, ['Crédito BBVA'])
  assert.deepEqual(lineasDia(dia(cal, '2027-01-03')), ['Toca pagar: Crédito BBVA'])
  assert.deepEqual(lineasDia(dia(cal, '2027-01-17')), ['Pago al SAT (si es inhábil, el siguiente día hábil)'])
  assert.equal(cal.sinDiaDePago, 1)
  // Un pago ya vencido no se marca: las marcas son de hoy en adelante.
  assert.deepEqual(dia(cal, '2026-12-03').pagos, [])
})

test('calendario: hoy con gasto y pago a la vez', () => {
  const cal = calendario(
    base({
      hoy: '2027-01-03',
      cargadoDesde: '2025-12-01',
      movs: [mov({ fecha: '2027-01-03', monto: 80n * M })],
      cuentas: [tarjeta('a', { nombre: 'Crédito BBVA', corte: 13, limite: 3 })],
      sat: { month: '2026-12', receipt: { dueDate: '2027-01-18', paid: false, paidOn: '', folio: '' }, fechaAlta: '' },
    }),
  )
  assert.deepEqual(lineasDia(dia(cal, '2027-01-03')), ['Gastaste $80 · 1 gasto', 'Toca pagar: Crédito BBVA'])
  assert.deepEqual(lineasDia(dia(cal, '2027-01-18')), ['Pago al SAT'])
})

test('calendario: etiquetas de mes por columna', () => {
  const cal = calendario(base())
  assert.deepEqual(cal.meses[0], { mes: '2025-12', etiqueta: 'dic', columna: 0, semanas: 3 })
  assert.deepEqual(cal.meses[1], { mes: '2026-01', etiqueta: 'ene', columna: 3, semanas: 4 })
  assert.equal(cal.meses.reduce((s, m) => s + m.semanas, 0), 58)
})

test('notaAvisos: desde el primer aviso', () => {
  assert.equal(
    notaAvisos('2026-03-02'),
    'Cuenta los gastos que llegan por avisos del celular desde el 2 de marzo de 2026. Lo que no avisa tu banco no aparece.',
  )
  assert.equal(notaAvisos(null), 'Cuenta los gastos que llegan por avisos del celular. Lo que no avisa tu banco no aparece.')
})
