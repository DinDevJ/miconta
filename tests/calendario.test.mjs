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
  periodosSinPago,
  rejilla,
  SEMANAS_FUTURAS,
  semanasFuturas,
  SEMANAS_PASADAS,
} from '../src/calendario.ts'
import { cortesEntre, fechasLimiteEntre, proximosPagos } from '../src/tarjetas.ts'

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

test('rejilla: 53 semanas hasta la de hoy y las futuras hasta el fin del mes siguiente, de lunes a domingo', () => {
  assert.equal(SEMANAS_PASADAS, 53)
  assert.equal(SEMANAS_FUTURAS, 5)
  const r = rejilla('2026-12-18') // viernes
  assert.equal(r.length, 59)
  for (const s of r) assert.equal(s.length, 7)
  assert.equal(r[0][0], '2025-12-15')
  assert.equal(diaSemana(r[0][0]), 1) // lunes
  assert.equal(r[52][4], '2026-12-18') // hoy en la última semana pasada
  assert.deepEqual(r[52], ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'])
  assert.equal(r[58][6], '2027-01-31') // cubre todos los pagos de enero
  assert.equal(diaSemana(r[58][6]), 0) // domingo
  // Días seguidos, sin huecos ni repetidos.
  const todos = r.flat()
  for (let i = 1; i < todos.length; i++) assert.equal(todos[i], sumaDias(todos[i - 1], 1))
})

test('semanasFuturas: al menos 5 y hasta el último día del mes siguiente', () => {
  assert.equal(semanasFuturas('2026-12-18'), 6) // hasta el domingo 31 de enero
  assert.equal(semanasFuturas('2027-01-03'), 8) // hasta la semana del 28 de febrero
  assert.equal(semanasFuturas('2027-01-31'), 5) // el mínimo
  for (const hoy of ['2026-12-18', '2027-01-03', '2027-01-31', '2027-02-27']) {
    const r = rejilla(hoy)
    const y = +hoy.slice(0, 4), m = +hoy.slice(5, 7)
    const fin = new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10)
    assert.ok(r.flat().includes(fin), hoy)
  }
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

test('cortesEntre: los días de corte de la ventana, ajustados a fin de mes y sin los anteriores al primer corte', () => {
  assert.deepEqual(cortesEntre(tarjeta('a', { corte: 13, limite: 3 }), '2026-12-18', '2027-02-28'), ['2027-01-13', '2027-02-13'])
  // El día de corte cuenta aunque sea el primer o el último día de la ventana.
  assert.deepEqual(cortesEntre(tarjeta('a', { corte: 18, limite: 8 }), '2026-12-18', '2027-01-18'), ['2026-12-18', '2027-01-18'])
  // Corte 31: en noviembre (30 días) y febrero cae en su último día.
  assert.deepEqual(cortesEntre(tarjeta('a', { corte: 31, limite: 20 }), '2026-11-01', '2027-03-31'), [
    '2026-11-30',
    '2026-12-31',
    '2027-01-31',
    '2027-02-28',
    '2027-03-31',
  ])
  // Con primer corte en febrero, nada antes.
  assert.deepEqual(
    cortesEntre(tarjeta('a', { corte: 13, limite: 3, primerCorte: '2027-02' }), '2026-12-18', '2027-03-31'),
    ['2027-02-13', '2027-03-13'],
  )
  // Cada corte es el `hasta` del periodo con su fecha límite: la misma regla.
  assert.deepEqual(
    cortesEntre(tarjeta('a', { corte: 20, limite: 22 }), '2026-12-01', '2027-01-31'),
    ['2026-12-20', '2027-01-20'],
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

test('marcasTarjetas: los cortes de cada tarjeta con corte y límite, aunque el periodo no tenga nada que pagar', () => {
  const cuentas = [
    tarjeta('a', { nombre: 'Crédito Demo', corte: 13, limite: 3 }),
    tarjeta('b', { nombre: 'Otra Demo', corte: 13, limite: 28 }),
    tarjeta('c', { nombre: 'Sin límite', corte: 20 }),
    tarjeta('d', { nombre: 'Nueva Demo', corte: 5, limite: 25, primerCorte: '2027-01' }),
  ]
  const sinPago = new Set(['b|2027-01-28'])
  const { cortes } = marcasTarjetas(cuentas, '2026-12-18', '2027-01-31', sinPago)
  assert.deepEqual(cortes.get('2027-01-13'), [
    { nombre: 'Crédito Demo', limite: '2027-02-03' },
    { nombre: 'Otra Demo', limite: '2027-01-28' },
  ])
  assert.deepEqual(cortes.get('2027-01-05'), [{ nombre: 'Nueva Demo', limite: '2027-01-25' }])
  // La tarjeta sin límite no se marca; el corte del 5 de diciembre ya pasó.
  assert.equal(cortes.size, 2)
})

test('marcasSat: fecha del acuse o el 17 del mes siguiente (aproximada)', () => {
  assert.deepEqual(marcasSat({ month: '2026-12', fechaAlta: '2026-05-01' }, '2026-12-18', '2027-01-24'), [
    { fecha: '2027-01-17', aproximada: true, ceros: false },
  ])
  const receipt = { dueDate: '2027-01-18', paid: false, paidOn: '', folio: '' }
  assert.deepEqual(marcasSat({ month: '2026-12', receipt, fechaAlta: '' }, '2026-12-18', '2027-01-24'), [
    { fecha: '2027-01-18', aproximada: false, ceros: false },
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
    { fecha: '2026-12-17', aproximada: true, ceros: false },
    { fecha: '2027-01-17', aproximada: true, ceros: false },
  ])
  // El acuse pagado de noviembre no quita el 17 de enero, ni el alta en diciembre quita ese.
  const pagado = { dueDate: '2026-12-17', paid: true, paidOn: '2026-12-10', folio: '1' }
  assert.deepEqual(marcasSat({ month: '2026-11', receipt: pagado, fechaAlta: '2026-12-01' }, '2026-12-14', '2027-01-24'), [
    { fecha: '2027-01-17', aproximada: true, ceros: false },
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
  assert.equal(cal.hasta, '2027-01-31')
  assert.equal(dia(cal, '2025-12-20').estado, 'sinDatos')
  assert.equal(dia(cal, '2025-12-20').monto, 0n)
  assert.deepEqual(lineasDia(dia(cal, '2025-12-20')), ['Sin datos'])
  // Cargado desde enero, pero el primer aviso es del 2 de marzo: antes, sin datos.
  assert.equal(dia(cal, '2026-01-01').estado, 'sinDatos')
  assert.deepEqual(lineasDia(dia(cal, '2026-03-01')), ['Sin datos'])
  assert.equal(dia(cal, '2026-03-03').estado, 'pasado')
  assert.deepEqual(lineasDia(dia(cal, '2026-03-03')), ['Sin gastos'])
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
  // El primer aviso cargado: el de 2025 quedó fuera de lo cargado.
  assert.equal(cal.primerAviso, '2026-03-02')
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

test('calendario: el mes en curso en $0 dice «Declaración al SAT (por ahora $0)»; con monto, «Pago al SAT»', () => {
  const ceros = calendario(base({ sat: { month: '2026-12', total: 0n, fechaAlta: '' } }))
  assert.deepEqual(lineasDia(dia(ceros, '2027-01-17')), [
    'Declaración al SAT (por ahora $0) (si es inhábil, el siguiente día hábil)',
  ])
  const conMonto = calendario(base({ sat: { month: '2026-12', total: 5n * M, fechaAlta: '' } }))
  assert.deepEqual(lineasDia(dia(conMonto, '2027-01-17')), ['Pago al SAT (si es inhábil, el siguiente día hábil)'])
  // Dos pagos el mismo día: «A y B».
  const dos = calendario(
    base({
      cuentas: [
        tarjeta('a', { nombre: 'Una Demo', corte: 13, limite: 3 }),
        tarjeta('b', { nombre: 'Otra Demo', corte: 13, limite: 3 }),
      ],
    }),
  )
  assert.equal(lineasDia(dia(dos, '2027-01-03'))[0], 'Toca pagar: Una Demo y Otra Demo')
})

test('calendario: el día de corte se marca y lo dice; con pago el mismo día salen los dos', () => {
  const cal = calendario(
    base({
      cuentas: [
        tarjeta('a', { nombre: 'Crédito BBVA', corte: 13, limite: 3 }),
        tarjeta('b', { nombre: 'Otra Demo', corte: 13, limite: 28 }),
        tarjeta('c', { nombre: 'Tercera Demo', corte: 3, limite: 13 }),
        tarjeta('d', { nombre: 'Sin días' }),
        tarjeta('e', { nombre: 'Nueva Demo', corte: 31, limite: 20, primerCorte: '2027-01' }),
      ],
    }),
  )
  const trece = dia(cal, '2027-01-13')
  assert.deepEqual(trece.cortes.map((c) => c.nombre), ['Crédito BBVA', 'Otra Demo'])
  assert.deepEqual(trece.pagos, ['Tercera Demo'])
  // Cada corte dice su fecha límite, aunque caiga fuera de la rejilla.
  assert.deepEqual(lineasDia(trece), [
    'Toca pagar: Tercera Demo',
    'Corte: Crédito BBVA (pago límite 3 feb); Otra Demo (pago límite 28 ene)',
  ])
  assert.deepEqual(lineasDia(dia(cal, '2027-01-03')), [
    'Toca pagar: Crédito BBVA',
    'Corte: Tercera Demo (pago límite 13 ene)',
  ])
  // Corte 31 en enero; ninguno en diciembre, antes del primer corte.
  assert.deepEqual(dia(cal, '2027-01-31').cortes, [{ nombre: 'Nueva Demo', limite: '2027-02-20' }])
  assert.deepEqual(dia(cal, '2026-12-31').cortes, [])
  // Las marcas son de hoy en adelante.
  assert.deepEqual(dia(cal, '2026-12-13').cortes, [])
  assert.deepEqual(dia(cal, '2026-12-20').cortes, [])
  assert.deepEqual(lineasDia(dia(cal, '2026-12-20')), [])
})

test('lineasDia: tres cortes el mismo día', () => {
  const cal = calendario(
    base({
      cuentas: ['A', 'B', 'C'].map((x) => tarjeta(x, { nombre: 'Tarjeta ' + x, corte: 13, limite: 3 })),
    }),
  )
  assert.deepEqual(lineasDia(dia(cal, '2027-01-13')), ['Corte: Tarjeta A, Tarjeta B y Tarjeta C (pago límite 3 feb)'])
})

test('calendario: etiquetas de mes por columna', () => {
  const cal = calendario(base())
  assert.deepEqual(cal.meses[0], { mes: '2025-12', etiqueta: 'dic', columna: 0, semanas: 3 })
  assert.deepEqual(cal.meses[1], { mes: '2026-01', etiqueta: 'ene', columna: 3, semanas: 4 })
  assert.equal(cal.meses.reduce((s, m) => s + m.semanas, 0), 59)
})

test('notaAvisos: desde el primer aviso', () => {
  assert.equal(
    notaAvisos('2026-03-02'),
    'Cuenta los gastos que llegan por avisos del celular desde el 2 de marzo de 2026. Lo que no avisa tu banco no aparece, salvo lo que anotes con «Agregar gasto».',
  )
  assert.equal(notaAvisos(null), 'Cuenta los gastos que llegan por avisos del celular. Lo que no avisa tu banco no aparece, salvo lo que anotes con «Agregar gasto».')
})

test('calendario: sin avisos, todo lo anterior a hoy es sin datos', () => {
  const cal = calendario(base({ movs: [mov({ fecha: '2026-12-20' })] }))
  assert.deepEqual(lineasDia(dia(cal, '2026-12-17')), ['Sin datos'])
  assert.deepEqual(lineasDia(dia(cal, '2026-12-18')), ['Sin gastos'])
  assert.equal(cal.primerAviso, null)
  // Cualquier aviso (no solo gastos) marca el inicio de los datos.
  const otro = calendario(base({ movs: [mov({ fecha: '2026-06-01', tipo: 'traspaso', clase: 'pagoTarjeta' })] }))
  assert.equal(dia(otro, '2026-05-31').estado, 'sinDatos')
  assert.deepEqual(lineasDia(dia(otro, '2026-06-01')), ['Sin gastos'])
})

test('marcasTarjetas: un periodo sin nada que pagar no se marca; el siguiente sí', () => {
  // Corte 3 y límite 18, de un banco con avisos de compras y sin compras: el
  // periodo que vence hoy da 0.
  const cuentas = [tarjeta('a', { nombre: 'Crédito Demo', institucion: 'Nu', corte: 3, limite: 18 })]
  const pagos = proximosPagos(cuentas, [], '2026-12-18')
  assert.equal(pagos[0].fechaLimite, '2026-12-18')
  assert.equal(pagos[0].monto, 0n)
  const sinPago = periodosSinPago(pagos)
  assert.deepEqual([...sinPago], ['a|2026-12-18'])
  const { marcas } = marcasTarjetas(cuentas, '2026-12-18', '2027-01-24', sinPago)
  assert.equal(marcas.get('2026-12-18'), undefined)
  assert.deepEqual(marcas.get('2027-01-18'), ['Crédito Demo'])
  const cal = calendario(base({ cuentas, sinPago }))
  assert.deepEqual(lineasDia(dia(cal, '2026-12-18')), ['Sin gastos'])
  assert.deepEqual(dia(cal, '2026-12-18').pagos, [])
  assert.deepEqual(dia(cal, '2027-01-18').pagos, ['Crédito Demo'])
})

test('periodosSinPago: una tarjeta sin datos (banco sin avisos de compras, nada anotado) no cuenta como pagada', () => {
  const cuentas = [tarjeta('a', { nombre: 'Crédito Demo', institucion: 'Mercado Pago', corte: 3, limite: 18 })]
  const pagos = proximosPagos(cuentas, [], '2026-12-18')
  assert.equal(pagos[0].monto, 0n)
  assert.equal(pagos[0].sinDatos, true)
  const sinPago = periodosSinPago(pagos)
  assert.deepEqual([...sinPago], [])
  assert.deepEqual(marcasTarjetas(cuentas, '2026-12-18', '2027-01-24', sinPago).marcas.get('2026-12-18'), ['Crédito Demo'])
})

test('marcasTarjetas: un periodo cubierto por lo anotado del estado de cuenta ya pagado no se marca', () => {
  const t = tarjeta('a', {
    nombre: 'Crédito Demo',
    institucion: 'BBVA',
    corte: 3,
    limite: 18,
    pagosCapturados: [{ corte: '2026-12', fecha: '2026-12-05', monto: '500' }],
  })
  // El pago de $500 llegó antes de la fecha límite.
  const pagoAviso = mov({
    fecha: '2026-12-10', banco: 'BBVA', tipo: 'traspaso', monto: 500n * M, comercio: '',
    medio: 'cuenta', clase: 'pagoTarjeta',
  })
  const pagos = proximosPagos([t], [pagoAviso], '2026-12-18')
  assert.equal(pagos[0].fechaLimite, '2026-12-18')
  assert.equal(pagos[0].monto, 0n)
  const { marcas } = marcasTarjetas([t], '2026-12-18', '2027-01-24', periodosSinPago(pagos))
  assert.equal(marcas.get('2026-12-18'), undefined)
  assert.deepEqual(marcas.get('2027-01-18'), ['Crédito Demo'])
  // Con algo por pagar, la fecha límite sí se marca.
  const debe = proximosPagos([t], [], '2026-12-18')
  assert.equal(debe[0].monto, 500n * M)
  assert.deepEqual(marcasTarjetas([t], '2026-12-18', '2027-01-24', periodosSinPago(debe)).marcas.get('2026-12-18'), ['Crédito Demo'])
})

test('marcasSat: sin marca del mes por pagar si no hay nada que pagar o no hay datos', () => {
  // Diciembre ya terminó (hoy 2 de enero) y da $0: no hay marca el 17 de enero.
  assert.deepEqual(marcasSat({ month: '2026-12', fechaAlta: '', total: 0n, motivo: null }, '2027-01-02', '2027-02-07', '2027-01-02'), [])
  // Con algo que pagar sí.
  assert.deepEqual(marcasSat({ month: '2026-12', fechaAlta: '', total: 10n * M, motivo: null }, '2027-01-02', '2027-02-07', '2027-01-02'), [
    { fecha: '2027-01-17', aproximada: true, ceros: false },
  ])
  // Sin datos del mes: sin marca.
  assert.deepEqual(marcasSat({ month: '2026-12', fechaAlta: '', total: null, motivo: 'No hay datos para este mes.' }, '2027-01-02', '2027-02-07', '2027-01-02'), [])
  // En el mes en curso, $0 hasta ahora todavía puede subir: se marca, como declaración en ceros.
  assert.deepEqual(marcasSat({ month: '2026-12', fechaAlta: '', total: 0n, motivo: null }, '2026-12-18', '2027-01-24', '2026-12-18'), [
    { fecha: '2027-01-17', aproximada: true, ceros: true },
  ])
  // El mes siguiente (aproximado) se queda aunque el actual no tenga nada.
  assert.deepEqual(marcasSat({ month: '2026-11', fechaAlta: '', total: 0n, motivo: null }, '2026-12-14', '2027-01-24', '2026-12-14'), [
    { fecha: '2027-01-17', aproximada: true, ceros: false },
  ])
})

const prestamo = (o = {}) => ({
  id: 'p1', persona: 'Préstamo demo', monto: '10000', entregado: '2026-12-15', tasa: '12', meses: 6,
  dia: 'ultimo', primerPago: '2027-01', pagos: [], creada: '2026-12-15T12:00:00.000Z', ...o,
})

test('calendario: marca los pagos pendientes de un préstamo de hoy en adelante', () => {
  const cal = calendario(base({ hoy: '2027-02-10', prestamos: [prestamo()] }))
  const feb = dia(cal, '2027-02-28')
  assert.deepEqual(feb.prestamos, [{ persona: 'Préstamo demo', monto: 1725480000n }])
  assert.deepEqual(dia(cal, '2027-03-31').prestamos, [{ persona: 'Préstamo demo', monto: 1725480000n }])
  // El pago 1, ya vencido y sin marcar, no se marca: las marcas son de hoy en adelante.
  assert.deepEqual(dia(cal, '2027-01-31').prestamos, [])
  assert.deepEqual(lineasDia(feb), ['Préstamo: Préstamo demo $1,725.48'])
  // Sin préstamos, ningún día lleva marca.
  assert.ok(calendario(base()).semanas.flat().every((d) => d.prestamos.length === 0))
})

test('calendario: el pago de hoy se marca y la línea va después de «Toca pagar»', () => {
  const cal = calendario(
    base({
      hoy: '2027-02-28',
      cuentas: [tarjeta('a', { nombre: 'Crédito Demo', corte: 18, limite: 28 })],
      sat: null,
      prestamos: [prestamo(), prestamo({ id: 'p2', persona: 'Otro demo', monto: '1200', tasa: '0', meses: 12 })],
    }),
  )
  const hoy = dia(cal, '2027-02-28')
  assert.deepEqual(lineasDia(hoy), [
    'Sin gastos',
    'Toca pagar: Crédito Demo',
    'Préstamo: Préstamo demo $1,725.48',
    'Préstamo: Otro demo $100',
  ])
})

test('calendario: un pago ya marcado o un préstamo liquidado no se marca', () => {
  const marcado = calendario(
    base({
      hoy: '2027-02-10',
      prestamos: [prestamo({ pagos: [{ no: 2, fecha: '2027-02-05', monto: '1725.48' }] })],
    }),
  )
  assert.deepEqual(dia(marcado, '2027-02-28').prestamos, [])
  assert.equal(dia(marcado, '2027-03-31').prestamos.length, 1)
  // Lo marcado cubre el total (un solo pago grande): liquidado, sin marcas.
  const liquidado = calendario(
    base({
      hoy: '2027-02-10',
      prestamos: [prestamo({ pagos: [{ no: 1, fecha: '2027-01-31', monto: '10352.91' }] })],
    }),
  )
  assert.ok(liquidado.semanas.flat().every((d) => d.prestamos.length === 0))
  // Un préstamo con datos inválidos (tabla vacía) no truena ni marca.
  const malo = calendario(base({ hoy: '2027-02-10', prestamos: [prestamo({ monto: '$10,000' })] }))
  assert.ok(malo.semanas.flat().every((d) => d.prestamos.length === 0))
})
