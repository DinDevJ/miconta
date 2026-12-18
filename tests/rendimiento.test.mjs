import test from 'node:test'
import assert from 'node:assert/strict'
import { estimados, factor } from '../src/rendimiento.ts'
import { units } from '../src/model.ts'

// Datos falsos: una cuenta Nu con su cajita "turbo", una cuenta BBVA con su
// tarjeta, y una cuenta y un apartado de Mercado Pago.
const saldo = (fecha, monto) => ({ mes: fecha.slice(0, 7), fecha, monto })
const finanzas = ({ turbo = {}, nu = {}, mp = {}, bbva = {} } = {}) => ({
  cuentas: [
    { id: 'nu', nombre: 'Nu Débito', institucion: 'Nu', tipo: 'cuenta', saldos: [saldo('2026-12-01', '5000.00')], ...nu },
    {
      id: 'turbo',
      nombre: 'Cajita Turbo',
      institucion: 'Nu',
      tipo: 'apartado',
      madre: 'nu',
      rendimiento: 13,
      saldos: [saldo('2026-12-01', '10000.00')],
      ...turbo,
    },
    { id: 'bbva', nombre: 'BBVA Nómina', institucion: 'BBVA', tipo: 'cuenta', saldos: [saldo('2026-12-01', '3000.00')], ...bbva },
    { id: 'oro', nombre: 'Tarjeta Oro', institucion: 'BBVA', tipo: 'tarjeta', saldos: [saldo('2026-12-01', '800.00')] },
    { id: 'mp', nombre: 'Mercado Pago', institucion: 'Mercado Pago', tipo: 'cuenta', saldos: [saldo('2026-12-01', '2000.00')] },
    {
      id: 'mpa',
      nombre: 'Reserva',
      institucion: 'Mercado Pago',
      tipo: 'apartado',
      madre: 'mp',
      rendimiento: 10,
      saldos: [saldo('2026-12-01', '1000.00')],
      ...mp,
    },
  ],
})
const base = {
  banco: 'Nu', comercio: '', terminacion: '', categoria: '', origen: 'lector', texto: '', nota: '',
}
// Un aviso de cajita de Nu; con `monto` (pesos) ya está contestado a `cajita`.
const cajita = (fecha, direccion, monto, o = {}) => ({
  ...base,
  id: 'c' + fecha + direccion,
  fecha,
  tipo: 'cajita',
  clase: 'cajita',
  direccion,
  monto: monto === null ? null : units(monto),
  ...(monto === null ? {} : { cajita: 'turbo' }),
  ...o,
})
const HOY = '2026-12-18'
// Redondea millonésimas a centavos.
const aCentavos = (v) => ((v + 5_000n) / 10_000n) * 10_000n

test('13% compuesto diario por 365 días da la GAT de 13.88%', () => {
  // cajita de $10,000 capturada el 2025-12-18 con rendimiento 13, hoy 2026-12-18
  const f = finanzas({ turbo: { saldos: [saldo('2025-12-18', '10000.00')] } })
  const e = estimados(f, [], '2026-12-18').get('turbo')
  assert.equal(aCentavos(e.monto), units('11388.02'))
  assert.equal(e.base, '2025-12-18')
  assert.equal(e.estado, 'estimado')
  // Del 1 al 18 de diciembre: 17 días sobre lo acumulado al 1 de diciembre.
  const alInicio = 10000 * factor(13, 348)
  assert.equal(aCentavos(e.rendimientoMes), units((alInicio * (factor(13, 17) - 1)).toFixed(2)))
  // 30 días más sobre el estimado de hoy: $122.31.
  assert.equal(aCentavos(e.rendimiento30d), units('122.31'))
})

test('un depósito a mitad del tramo suma a la cajita, resta a la madre y sigue rindiendo', () => {
  // Captura el 2026-12-01; depósito de $1,000 el 2026-12-10; hoy 2026-12-18.
  const m = estimados(finanzas(), [cajita('2026-12-10', 'entrada', '1000.00')], HOY)
  const turbo = m.get('turbo')
  // (10,000 × factor(9) + 1,000) × factor(8)
  assert.equal(aCentavos(turbo.monto), units('11063.57'))
  assert.equal(aCentavos(turbo.rendimientoMes), units('63.57'))
  assert.equal(turbo.estado, 'estimado')
  const nu = m.get('nu')
  assert.equal(nu.monto, units('4000.00'))
  assert.equal(nu.rendimientoMes, 0n)
  assert.equal(nu.estado, 'estimado')
  assert.equal(nu.enCero, false)
})

test('un retiro de la cajita suma a la madre', () => {
  const m = estimados(finanzas({ turbo: { rendimiento: undefined } }), [cajita('2026-12-10', 'salida', '2500.00')], HOY)
  assert.equal(m.get('turbo').monto, units('7500.00'))
  assert.equal(m.get('nu').monto, units('7500.00'))
})

test('un retiro mayor que el saldo deja la cajita en 0 y desactualizada', () => {
  const e = estimados(finanzas(), [cajita('2026-12-10', 'salida', '900000')], HOY).get('turbo')
  assert.equal(e.monto, 0n)
  assert.equal(e.estado, 'desactualizado')
  assert.equal(e.enCero, true)
  assert.equal(e.rendimiento30d, 0n)
})

test('un depósito mayor que el saldo de la madre la deja en 0 y desactualizada', () => {
  const nu = estimados(finanzas(), [cajita('2026-12-10', 'entrada', '6000.00')], HOY).get('nu')
  assert.equal(nu.monto, 0n)
  assert.equal(nu.enCero, true)
  assert.equal(nu.estado, 'desactualizado')
})

test('sin rendimiento ni eventos el estado es capturado', () => {
  const m = estimados(finanzas({ turbo: { rendimiento: undefined } }), [], HOY)
  for (const id of ['nu', 'turbo', 'bbva', 'mp']) {
    const e = m.get(id)
    assert.equal(e.estado, 'capturado', id)
    assert.equal(e.rendimientoMes, 0n)
    assert.equal(e.rendimiento30d, 0n)
    assert.equal(e.enCero, false)
  }
  assert.equal(m.get('turbo').monto, units('10000.00'))
  // Las tarjetas no tienen estimado.
  assert.equal(m.has('oro'), false)
})

test('con rendimiento pero capturado hoy no hay interés: capturado', () => {
  const e = estimados(finanzas({ turbo: { saldos: [saldo(HOY, '10000.00')] } }), [], HOY).get('turbo')
  assert.equal(e.monto, units('10000.00'))
  assert.equal(e.estado, 'capturado')
  assert.ok(e.rendimiento30d > 0n)
})

test('una cuenta sin saldo capturado no tiene estimado', () => {
  const m = estimados(finanzas({ bbva: { saldos: [] } }), [], HOY)
  assert.equal(m.has('bbva'), false)
})

test('un pendiente de cajita de Nu marca desactualizadas las cajitas de Nu y su madre, no las de Mercado Pago', () => {
  const m = estimados(finanzas(), [cajita('2026-12-12', 'entrada', null)], HOY)
  assert.equal(m.get('turbo').estado, 'desactualizado')
  assert.equal(m.get('nu').estado, 'desactualizado')
  // El pendiente no cambia montos: no tiene monto.
  assert.equal(m.get('nu').monto, units('5000.00'))
  assert.equal(m.get('mpa').estado, 'estimado')
  assert.equal(m.get('mp').estado, 'capturado')
  assert.equal(m.get('bbva').estado, 'capturado')
})

test('un pendiente anterior a la captura de una cuenta no la marca desactualizada', () => {
  // La madre se capturó el 2026-12-15, después del aviso del 2026-12-12.
  const f = finanzas({ nu: { saldos: [saldo('2026-12-15', '5000.00')] } })
  const m = estimados(f, [cajita('2026-12-12', 'entrada', null)], HOY)
  assert.equal(m.get('nu').estado, 'capturado')
  assert.equal(m.get('turbo').estado, 'desactualizado')
})

test('el aviso del mismo día de la captura no se aplica', () => {
  const f = finanzas({ turbo: { rendimiento: undefined } })
  const m = estimados(f, [cajita('2026-12-01', 'entrada', '1000.00')], HOY)
  assert.equal(m.get('turbo').monto, units('10000.00'))
  assert.equal(m.get('turbo').estado, 'capturado')
  assert.equal(m.get('nu').monto, units('5000.00'))
  assert.equal(m.get('nu').estado, 'capturado')
})

test('una captura atrasada de un mes pasado cuenta desde el último día de su mes', () => {
  // Saldo de noviembre capturado el 2026-12-05: la base es el 2026-11-30, así
  // que el depósito del 2026-12-03 sí se aplica.
  const f = finanzas({ turbo: { rendimiento: undefined, saldos: [{ mes: '2026-11', fecha: '2026-12-05', monto: '10000.00' }] } })
  const e = estimados(f, [cajita('2026-12-03', 'entrada', '500.00')], HOY).get('turbo')
  assert.equal(e.base, '2026-11-30')
  assert.equal(e.monto, units('10500.00'))
})

test('un pago a tarjeta de origen conocido resta a la cuenta que pagó', () => {
  const pago = {
    ...base, id: 'p', fecha: '2026-12-05', banco: 'BBVA', tipo: 'traspaso', clase: 'pagoTarjeta', medio: 'cuenta',
    monto: units('700.00'),
  }
  const m = estimados(finanzas(), [pago, { ...pago, id: 'q', fecha: '2026-11-20' }], HOY)
  assert.equal(m.get('bbva').monto, units('2300.00'))
  assert.equal(m.get('bbva').estado, 'estimado')
})

test('un pago visto solo del lado de la tarjeta resta a la única cuenta de su banco', () => {
  const pago = {
    ...base, id: 'r', fecha: '2026-12-17', banco: 'Nu', tipo: 'traspaso', clase: 'pagoTarjeta', medio: 'tarjeta',
    monto: units('1500.00'),
  }
  const conTarjetaNu = (f) => ({
    cuentas: [...f.cuentas, { id: 'cnu', nombre: 'Crédito Nu', institucion: 'Nu', tipo: 'tarjeta', saldos: [] }],
  })
  const m = estimados(conTarjetaNu(finanzas()), [pago], HOY)
  assert.equal(m.get('nu').monto, units('3500.00'))
  assert.equal(m.get('nu').estado, 'estimado')
  // Del día de la captura o antes ya está en el saldo.
  assert.equal(estimados(conTarjetaNu(finanzas()), [{ ...pago, fecha: '2026-12-01' }], HOY).get('nu').monto, units('5000.00'))
  // Visto también del lado de la cuenta (mismo monto, ≤ 2 días): se resta una vez, de la cuenta que pagó.
  const cargo = { ...pago, id: 'k', fecha: '2026-12-16', banco: 'BBVA', medio: 'cuenta' }
  const ambos = estimados(conTarjetaNu(finanzas()), [pago, cargo], HOY)
  assert.equal(ambos.get('bbva').monto, units('1500.00'))
  assert.equal(ambos.get('nu').monto, units('5000.00'))
  // Sin la tarjeta en Finanzas también: la cuenta sale del banco del aviso.
  assert.equal(estimados(finanzas(), [pago], HOY).get('nu').monto, units('3500.00'))
})

test('saldo anterior a los avisos cargados: estimado sin ajustes anteriores', () => {
  // Avisos cargados desde 2025-12 (13 meses hasta 2026-12). Sin rendimiento ni
  // avisos, un saldo de noviembre de 2025 sería "capturado".
  const vieja = finanzas({ turbo: { rendimiento: undefined, saldos: [saldo('2025-11-15', '10000.00')] } })
  const sinVentana = estimados(vieja, [], HOY).get('turbo')
  assert.equal(sinVentana.estado, 'capturado')
  assert.equal(sinVentana.sinAjustesAnteriores, false)
  const e = estimados(vieja, [], HOY, '2025-12').get('turbo')
  assert.equal(e.estado, 'estimado')
  assert.equal(e.sinAjustesAnteriores, true)
  assert.equal(e.monto, units('10000.00'))
  // Las demás cuentas tienen su saldo dentro de la ventana.
  assert.equal(estimados(vieja, [], HOY, '2025-12').get('nu').sinAjustesAnteriores, false)

  // Base el último día del mes anterior a la ventana: todo lo posterior está
  // cargado. También si se capturó después del fin de su mes (base = fin de mes).
  for (const s of [saldo('2025-11-30', '10000.00'), { mes: '2025-11', fecha: '2025-12-05', monto: '10000.00' }]) {
    const justa = estimados(finanzas({ turbo: { rendimiento: undefined, saldos: [s] } }), [], HOY, '2025-12').get('turbo')
    assert.equal(justa.sinAjustesAnteriores, false)
    assert.equal(justa.estado, 'capturado')
  }

  // Un retiro mayor que el saldo sigue dejándola desactualizada, con la nota.
  const enCero = estimados(vieja, [cajita('2026-12-10', 'salida', '20000.00')], HOY, '2025-12').get('turbo')
  assert.equal(enCero.estado, 'desactualizado')
  assert.equal(enCero.sinAjustesAnteriores, true)
})

test('retiro de una cajita y depósito a otra el mismo día: el piso se revisa con el neto del día, en cualquier orden', () => {
  // Madre casi vacía ($100), cajita A con $1,000 y cajita B con $0.
  const f = finanzas({
    nu: { saldos: [saldo('2026-12-01', '100.00')] },
    turbo: { rendimiento: undefined, saldos: [saldo('2026-12-01', '1000.00')] },
  })
  f.cuentas.push({ id: 'b', nombre: 'Cajita B', institucion: 'Nu', tipo: 'apartado', madre: 'nu', saldos: [saldo('2026-12-01', '0.00')] })
  const retiro = cajita('2026-12-10', 'salida', '1000.00')
  const deposito = cajita('2026-12-10', 'entrada', '1000.00', { cajita: 'b' })
  for (const movs of [[retiro, deposito], [deposito, retiro]]) {
    const e = estimados(f, movs, HOY)
    assert.equal(e.get('nu').monto, units('100.00'))
    assert.equal(e.get('nu').enCero, false)
    assert.equal(e.get('nu').estado, 'estimado')
    assert.equal(e.get('turbo').monto, 0n)
    assert.equal(e.get('turbo').enCero, false)
    assert.equal(e.get('b').monto, units('1000.00'))
  }
  // Si el neto del día sí deja el saldo debajo de 0, sigue quedando en 0 y desactualizado.
  const grande = cajita('2026-12-10', 'entrada', '1500.00', { cajita: 'b' })
  for (const movs of [[retiro, grande], [grande, retiro]]) {
    const nu = estimados(f, movs, HOY).get('nu')
    assert.equal(nu.monto, 0n)
    assert.equal(nu.enCero, true)
    assert.equal(nu.estado, 'desactualizado')
  }
})

// ---- Tope de rendimiento (Cajita Turbo de Nu: solo $25,000 rinden)

// Lo mismo que `conFactor` del módulo: el factor redondeado a 9 decimales.
const porFactor = (monto, f) => (monto * BigInt(Math.round(f * 1e9))) / 1_000_000_000n
const TOPE = units('25000.00')
// Lo que rinde un día el tope de $25,000 al 13%.
const DIARIO = porFactor(TOPE, factor(13, 1)) - TOPE

test('tope: con saldo arriba del tope el rendimiento diario es el del tope, fijo', () => {
  // $26,563.39 capturados el 2026-12-01 con tope de $25,000 al 13%; hoy 2026-12-18 (17 días).
  const f = finanzas({ turbo: { tope: '25000.00', saldos: [saldo('2026-12-01', '26563.39')] } })
  const e = estimados(f, [], HOY).get('turbo')
  assert.equal(e.monto, units('26563.39') + 17n * DIARIO)
  assert.equal(e.rendimientoMes, 17n * DIARIO)
  assert.equal(e.rendimiento30d, 30n * DIARIO)
  assert.equal(e.estado, 'estimado')
  // Unos $8.90 al día: lo que rinden $25,000, no $26,563.39.
  assert.equal(aCentavos(DIARIO), units('8.90'))
})

test('tope: debajo del tope rinde igual que sin tope', () => {
  const con = estimados(finanzas({ turbo: { tope: '25000.00', saldos: [saldo('2026-12-01', '20000.00')] } }), [], HOY).get('turbo')
  const sin = estimados(finanzas({ turbo: { saldos: [saldo('2026-12-01', '20000.00')] } }), [], HOY).get('turbo')
  assert.deepEqual(con, sin)
})

test('tope: compuesto hasta cruzarlo y luego fijo', () => {
  // $24,950 el 2026-12-01: cruza los $25,000 al sexto día y de ahí rinde lo del tope.
  const e = estimados(finanzas({ turbo: { tope: '25000.00', saldos: [saldo('2026-12-01', '24950.00')] } }), [], HOY).get('turbo')
  const alCruzar = porFactor(units('24950.00'), factor(13, 6))
  assert.ok(porFactor(units('24950.00'), factor(13, 5)) < TOPE)
  assert.ok(alCruzar >= TOPE)
  assert.equal(e.monto, alCruzar + 11n * DIARIO)
  assert.equal(e.rendimientoMes, e.monto - units('24950.00'))
  assert.equal(e.rendimiento30d, 30n * DIARIO)
})

test('tope: un depósito que lo rebasa deja de rendir de más; un retiro lo baja y vuelve a compuesto', () => {
  // $24,000 el 2026-12-01 con tope; depósito de $5,000 el 2026-12-10; retiro de $10,000 el 2026-12-15.
  const f = finanzas({ turbo: { tope: '25000.00', saldos: [saldo('2026-12-01', '24000.00')] } })
  const e = estimados(f, [cajita('2026-12-10', 'entrada', '5000.00'), cajita('2026-12-15', 'salida', '10000.00')], HOY).get('turbo')
  const dia10 = porFactor(units('24000.00'), factor(13, 9)) + units('5000.00')
  const dia15 = dia10 + 5n * DIARIO - units('10000.00')
  assert.equal(e.monto, porFactor(dia15, factor(13, 3)))
})

test('tope: los 30 días que vienen cruzan el tope si el saldo está cerca', () => {
  // Capturado hoy: $24,990; cruza el tope al segundo día.
  const e = estimados(finanzas({ turbo: { tope: '25000.00', saldos: [saldo(HOY, '24990.00')] } }), [], HOY).get('turbo')
  assert.equal(e.monto, units('24990.00'))
  const alCruzar = porFactor(units('24990.00'), factor(13, 2))
  assert.ok(porFactor(units('24990.00'), factor(13, 1)) < TOPE)
  assert.equal(e.rendimiento30d, alCruzar + 28n * DIARIO - units('24990.00'))
})

test('tope: sin tope los resultados no cambian (regresión)', () => {
  const movs = [cajita('2026-12-10', 'entrada', '1000.00'), cajita('2026-12-12', 'salida', '300.00')]
  const casos = [
    finanzas(),
    finanzas({ turbo: { saldos: [saldo('2025-12-18', '10000.00')] } }),
    finanzas({ turbo: { saldos: [saldo('2026-11-03', '26563.39')] } }),
  ]
  for (const f of casos) {
    const sin = estimados(f, movs, HOY)
    // Un tope enorme nunca se alcanza: lo mismo que sin tope.
    const conTopeAlto = estimados(finanzas({ ...f, turbo: { ...f.cuentas[1], tope: '999999999.00' } }), movs, HOY)
    assert.deepEqual(conTopeAlto, sin)
  }
  // Las cifras de siempre: 13% por 365 días da $11,388.02.
  const e = estimados(finanzas({ turbo: { saldos: [saldo('2025-12-18', '10000.00')] } }), [], '2026-12-18').get('turbo')
  assert.equal(aCentavos(e.monto), units('11388.02'))
})

test('tope: en una cuenta sin rendimiento no hace nada', () => {
  const e = estimados(finanzas({ turbo: { rendimiento: undefined, tope: '5000.00' } }), [], HOY).get('turbo')
  assert.equal(e.monto, units('10000.00'))
  assert.equal(e.rendimiento30d, 0n)
})
