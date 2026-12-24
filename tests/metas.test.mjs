import assert from 'node:assert/strict'
import test from 'node:test'
import {
  MAX_METAS,
  claveMeta,
  conRegistro,
  duplicada,
  metaError,
  payloadMeta,
  readMeta,
  resolverApartado,
  sumarVeces,
} from '../src/metas.ts'
import { alMesParaLlegar, avanceMeta, grupoMeta, puedeSumar, totalesPorAmbito } from '../src/metasAvance.ts'
import { notaExcluidas } from '../src/tendencia.ts'

const M = 1000000n
const HOY = '2026-12-15'

// ---------------------------------------------------------------- datos falsos

const cuentas = [
  { id: 'cta1', nombre: 'Cuenta Demo', institucion: 'Banco Demo', tipo: 'cuenta', saldos: [] },
  { id: 'ap1', nombre: 'Ahorro Demo', institucion: 'Banco Demo', tipo: 'apartado', madre: 'cta1', saldos: [] },
  { id: 'ap2', nombre: 'Viaje Demo', institucion: 'Banco Demo', tipo: 'apartado', madre: 'cta1', saldos: [] },
  { id: 'tj1', nombre: 'Tarjeta Demo', institucion: 'Banco Demo', tipo: 'tarjeta', saldos: [] },
]
const finanzas = { cuentas }

const est = (pesos, estado = 'estimado') => ({
  monto: BigInt(pesos) * M,
  base: '2026-12-01',
  estado,
  rendimientoMes: 0n,
  rendimiento30d: 0n,
  enCero: false,
  sinAjustesAnteriores: false,
})

let n = 0
const meta = (o = {}) => ({
  id: o.id ?? 'm' + n++,
  nombre: 'Meta demo ' + n,
  tipo: 'compra',
  ambito: 'personal',
  creada: '2026-12-01T12:00:00.000Z',
  ...o,
})
const datos = (o = {}) => {
  const { id, creada, origen, ...d } = meta(o)
  return d
}

let e = 0
const entry = ({ direction = 'venta', paidOn, total = '0', currency = 'MXN', exchangeRate } = {}) => ({
  id: 'e' + e++,
  issued: paidOn,
  direction,
  payment: 'cobrada',
  details: {
    uuid: '',
    issued: paidOn,
    total,
    currency,
    cfdiType: 'I',
    issuer: { name: '', rfc: '' },
    receiver: { name: '', rfc: '' },
    lines: [],
    platform: '',
    category: '',
    general: false,
    attachments: [],
    vat: '0',
    vatWithheld: '0',
    isr: '0',
    paymentMethod: 'PUE',
    paidOn,
    ...(exchangeRate === undefined ? {} : { exchangeRate }),
  },
})

const ctx = (o = {}) => ({
  hoy: HOY,
  finanzas,
  estimados: new Map(),
  rows: [],
  receipts: [],
  metas: [],
  ...o,
})

// ---------------------------------------------------------------- readMeta

test('readMeta: un payload ilegible o sin lo básico da null', () => {
  assert.equal(readMeta({ $id: 'a', payload: '{no es json', creada: '2026-12-01T00:00:00Z' }), null)
  assert.equal(readMeta({ $id: 'a', payload: '"texto"' }), null)
  assert.equal(readMeta({ $id: 'a' }), null)
  assert.equal(readMeta({ $id: 'a', payload: JSON.stringify({ nombre: 'X', tipo: 'otro', ambito: 'personal' }) }), null)
  assert.equal(readMeta({ $id: 'a', payload: JSON.stringify({ nombre: '   ', tipo: 'compra', ambito: 'personal' }) }), null)
})

test('readMeta: toma el id de la fila y la creación de su columna', () => {
  const m = readMeta({
    $id: 'fila1',
    creada: '2026-12-01T12:00:00.000Z',
    payload: JSON.stringify({ nombre: ' Laptop demo ', tipo: 'compra', ambito: 'negocio', monto: '15000', para: '2027-05' }),
  })
  assert.deepEqual(m, {
    id: 'fila1',
    nombre: 'Laptop demo',
    tipo: 'compra',
    ambito: 'negocio',
    para: '2027-05',
    monto: '15000',
    creada: '2026-12-01T12:00:00.000Z',
  })
})

test('readMeta: ignora los campos que no son de su tipo y los inválidos', () => {
  const m = readMeta({
    $id: 'h',
    creada: '2026-12-01T12:00:00.000Z',
    payload: JSON.stringify({
      nombre: 'Ejercicio demo',
      tipo: 'habito',
      ambito: 'personal',
      para: '2026-12',
      veces: 12,
      hechas: 7,
      monto: '500',
      apartadoId: 'ap1',
      inicial: 30,
      unidad: 'min',
      medida: 'cobrado',
      logrado: { fecha: '2026-12-02' },
      enlace: 'javascript:alert(1)',
      origen: 'muse',
      extra: 'nada',
    }),
  })
  assert.deepEqual(m, {
    id: 'h',
    nombre: 'Ejercicio demo',
    tipo: 'habito',
    ambito: 'personal',
    para: '2026-12',
    veces: 12,
    hechas: 7,
    creada: '2026-12-01T12:00:00.000Z',
    origen: 'muse',
  })
})

test('readMeta: recorta un nombre de 120 caracteres a 80', () => {
  const m = readMeta({ $id: 'x', payload: JSON.stringify({ nombre: 'a'.repeat(120), tipo: 'compra', ambito: 'personal' }) })
  assert.equal(m.nombre.length, 80)
})

test('readMeta: una ganancia siempre es del negocio', () => {
  const m = readMeta({
    $id: 'g',
    payload: JSON.stringify({ nombre: 'Ganar demo', tipo: 'ganancia', ambito: 'personal', para: '2026-12', monto: '10000' }),
  })
  assert.equal(m.ambito, 'negocio')
})

test('payloadMeta: sin id ni creada, y readMeta lo lee igual', () => {
  const m = meta({ tipo: 'medida', inicial: 30, objetivo: 23, unidad: 'min', registros: [{ fecha: '2026-12-01', valor: 28 }], monto: '1' })
  const p = JSON.parse(payloadMeta(m))
  assert.equal(p.id, undefined)
  assert.equal(p.creada, undefined)
  assert.equal(p.monto, undefined)
  const { monto, ...sinMonto } = m
  assert.deepEqual(readMeta({ $id: m.id, creada: m.creada, payload: payloadMeta(m) }), sinMonto)
})

// ---------------------------------------------------------------- metaError

test('metaError: una meta válida de cada tipo pasa', () => {
  assert.equal(metaError(datos({ monto: '15000', para: '2027-05', apartadoId: 'ap1' }), [], cuentas), null)
  assert.equal(metaError(datos({ tipo: 'ganancia', ambito: 'negocio', para: '2026', monto: '100000' }), [], cuentas), null)
  assert.equal(metaError(datos({ tipo: 'habito', veces: 12, hechas: 0, para: '2026-12' }), [], cuentas), null)
  assert.equal(metaError(datos({ tipo: 'habito' }), [], cuentas), null)
  assert.equal(metaError(datos({ tipo: 'medida', inicial: 30, objetivo: 23, unidad: 'min' }), [], cuentas), null)
})

test('metaError: nombre', () => {
  assert.equal(metaError(datos({ nombre: '  ' }), [], cuentas), 'Escribe el nombre de la meta.')
  assert.equal(metaError(datos({ nombre: 'a'.repeat(81) }), [], cuentas), 'El nombre puede tener hasta 80 caracteres.')
})

test('metaError: ganancia sin periodo o sin monto', () => {
  assert.equal(
    metaError(datos({ tipo: 'ganancia', ambito: 'negocio', monto: '1000' }), [], cuentas),
    'Una meta de ganancia necesita el mes o el año.',
  )
  assert.equal(
    metaError(datos({ tipo: 'ganancia', ambito: 'negocio', para: '2026-12' }), [], cuentas),
    'Escribe cuánto quieres ganar.',
  )
  assert.equal(
    metaError(datos({ tipo: 'ganancia', ambito: 'personal', para: '2026-12', monto: '1000' }), [], cuentas),
    'Una meta de ganancia siempre es del negocio.',
  )
})

test('metaError: montos y periodos mal escritos', () => {
  const msg = 'El monto debe ser una cifra mayor que 0, con hasta 2 decimales.'
  assert.equal(metaError(datos({ monto: '0' }), [], cuentas), msg)
  assert.equal(metaError(datos({ monto: '1.234' }), [], cuentas), msg)
  assert.equal(metaError(datos({ monto: '$1,000' }), [], cuentas), msg)
  assert.equal(metaError(datos({ para: '2026-13' }), [], cuentas), 'El periodo debe ser AAAA-MM (un mes) o AAAA (un año).')
  // Lo que costó una compra lograda tiene su propio mensaje.
  assert.equal(
    metaError(datos({ monto: '9000', logrado: { fecha: '2026-12-10', monto: '0' } }), [], cuentas),
    'Lo que costó debe ser una cifra mayor que 0, con hasta 2 decimales.',
  )
})

test('metaError: hábito con veces sin periodo y veces fuera de rango', () => {
  assert.equal(
    metaError(datos({ tipo: 'habito', veces: 12 }), [], cuentas),
    'Un hábito con veces necesita el mes o el año.',
  )
  const veces = 'Las veces deben ser un número entero de 1 a 1000.'
  assert.equal(metaError(datos({ tipo: 'habito', veces: 0, para: '2026-12' }), [], cuentas), veces)
  assert.equal(metaError(datos({ tipo: 'habito', veces: 1001, para: '2026-12' }), [], cuentas), veces)
  assert.equal(metaError(datos({ tipo: 'habito', veces: 2.5, para: '2026-12' }), [], cuentas), veces)
  assert.equal(
    metaError(datos({ tipo: 'habito', veces: 3, hechas: 10001, para: '2026-12' }), [], cuentas),
    'Las veces hechas deben ser un número entero de 0 a 10000.',
  )
})

test('metaError: medida sin unidad o con objetivo igual al inicial', () => {
  assert.equal(
    metaError(datos({ tipo: 'medida', inicial: 30, objetivo: 23 }), [], cuentas),
    'Escribe la unidad (por ejemplo, kg o km).',
  )
  assert.equal(
    metaError(datos({ tipo: 'medida', inicial: 30, objetivo: 23, unidad: 'minutos de demo' }), [], cuentas),
    'La unidad puede tener hasta 12 caracteres.',
  )
  assert.equal(
    metaError(datos({ tipo: 'medida', inicial: 30, objetivo: 30, unidad: 'min' }), [], cuentas),
    'El objetivo debe ser distinto de donde partes.',
  )
  assert.equal(metaError(datos({ tipo: 'medida', objetivo: 23, unidad: 'min' }), [], cuentas), 'Escribe de dónde partes.')
  assert.equal(
    metaError(datos({ tipo: 'medida', inicial: 30, unidad: 'min' }), [], cuentas),
    'Escribe a dónde quieres llegar.',
  )
  const rango = 'Los números de una medida van de 0 a 1,000,000, con hasta 2 decimales.'
  assert.equal(metaError(datos({ tipo: 'medida', inicial: 30.123, objetivo: 23, unidad: 'min' }), [], cuentas), rango)
  assert.equal(metaError(datos({ tipo: 'medida', inicial: 1000001, objetivo: 23, unidad: 'min' }), [], cuentas), rango)
  assert.equal(
    metaError(datos({ tipo: 'medida', inicial: 30, objetivo: 23, unidad: 'min', registros: [{ fecha: '2026-12-01', valor: -1 }] }), [], cuentas),
    rango,
  )
})

test('metaError: nota y enlace', () => {
  assert.equal(metaError(datos({ nota: 'a'.repeat(501) }), [], cuentas), 'La nota puede tener hasta 500 caracteres.')
  const enlace = 'El enlace debe empezar con http:// o https://.'
  assert.equal(metaError(datos({ enlace: 'javascript:alert(1)' }), [], cuentas), enlace)
  assert.equal(metaError(datos({ enlace: 'ftp://ejemplo.test/x' }), [], cuentas), enlace)
  assert.equal(metaError(datos({ enlace: 'https://ejemplo.test/' + 'a'.repeat(300) }), [], cuentas), 'El enlace puede tener hasta 300 caracteres.')
  assert.equal(metaError(datos({ enlace: 'https://ejemplo.test/producto' }), [], cuentas), null)
})

test('metaError: el apartado no puede ser una tarjeta ni uno que no existe', () => {
  assert.equal(
    metaError(datos({ apartadoId: 'tj1', monto: '1000' }), [], cuentas),
    'Liga la meta a una cuenta o un apartado, no a una tarjeta.',
  )
  assert.equal(
    metaError(datos({ apartadoId: 'nadie', monto: '1000' }), [], cuentas),
    'Ese apartado ya no existe en Finanzas.',
  )
})

test('metaError: un apartado que se borró después no impide editar lo demás', () => {
  const guardada = meta({ id: 'g1', apartadoId: 'borrado', monto: '1000' })
  const { id, creada, origen, ...d } = guardada
  assert.equal(metaError({ ...d, nombre: 'Otro nombre demo' }, [guardada], cuentas, 'g1'), null)
  assert.equal(metaError({ ...d, apartadoId: 'otro-borrado' }, [guardada], cuentas, 'g1'), 'Ese apartado ya no existe en Finanzas.')
})

test('metaError: la meta 201 no se puede agregar; editar sí', () => {
  const otras = Array.from({ length: MAX_METAS }, (_, i) => meta({ id: 'x' + i, nombre: 'Meta demo ' + i }))
  assert.equal(MAX_METAS, 200)
  assert.equal(metaError(datos({ nombre: 'Una más' }), otras, cuentas), 'Ya tienes 200 metas; borra alguna antes de agregar otra.')
  assert.equal(metaError(datos({ nombre: 'Meta demo 3 editada' }), otras, cuentas, 'x3'), null)
})

test('metaError y duplicada: mismo nombre sin mayúsculas, acentos ni espacios y mismo periodo', () => {
  const guardada = meta({ id: 'eq', nombre: 'Equipo Demo ', para: '2027' })
  assert.equal(claveMeta('Equipo Demo ', '2027'), claveMeta('equipo   demo', '2027'))
  assert.equal(claveMeta('Cámara', undefined), 'camara|algun-dia')
  assert.equal(duplicada(datos({ nombre: 'equipo demo', para: '2027' }), [guardada]), guardada)
  assert.equal(
    metaError(datos({ nombre: 'equipo demo', para: '2027' }), [guardada], cuentas),
    'Ya tienes la meta «Equipo Demo» para el mismo periodo.',
  )
  // En otro periodo no es duplicado.
  assert.equal(duplicada(datos({ nombre: 'equipo demo', para: '2027-03' }), [guardada]), null)
  assert.equal(metaError(datos({ nombre: 'equipo demo' }), [guardada], cuentas), null)
  // Editarse a sí misma no es duplicado.
  assert.equal(duplicada(datos({ nombre: 'EQUIPO DEMO', para: '2027' }), [guardada], 'eq'), null)
  // Una lograda también cuenta.
  const lograda = meta({ id: 'l', nombre: 'Curso demo', logrado: { fecha: '2026-11-02' } })
  assert.equal(duplicada(datos({ nombre: 'curso demo' }), [lograda]), lograda)
})

// ---------------------------------------------------------------- sumarVeces, conRegistro

test('sumarVeces: suma y resta sin bajar de 0', () => {
  const h = meta({ tipo: 'habito', veces: 12, hechas: 0, para: '2026-12' })
  assert.equal(sumarVeces(h, 1).hechas, 1)
  assert.equal(sumarVeces(h, -1).hechas, 0)
  assert.equal(sumarVeces(meta({ tipo: 'habito', veces: 12, para: '2026-12' }), 1).hechas, 1)
  assert.throws(() => sumarVeces(meta({ tipo: 'habito' }), 1))
  assert.throws(() => sumarVeces(meta({ tipo: 'compra' }), 1))
})

test('conRegistro: máximo 100, se va el más viejo', () => {
  let m = meta({ tipo: 'medida', inicial: 30, objetivo: 23, unidad: 'min' })
  m = conRegistro(m, { fecha: '2026-01-01', valor: 30 })
  for (let i = 0; i < 100; i++) m = conRegistro(m, { fecha: '2026-06-' + String((i % 28) + 1).padStart(2, '0'), valor: 28 })
  assert.equal(m.registros.length, 100)
  assert.ok(!m.registros.some((r) => r.fecha === '2026-01-01'))
  assert.throws(() => conRegistro(meta({ tipo: 'habito' }), { fecha: '2026-12-01', valor: 1 }))
})

// ---------------------------------------------------------------- resolverApartado

test('resolverApartado: sin mayúsculas, acentos ni espacios; nunca tarjetas', () => {
  assert.deepEqual(resolverApartado('ahorro  demo', cuentas), { id: 'ap1' })
  assert.deepEqual(resolverApartado('cuénta demo', cuentas), { id: 'cta1' })
  const desconocido = resolverApartado('Otro', cuentas)
  assert.equal(desconocido.error, 'No encontré el apartado «Otro». Los disponibles: Cuenta Demo, Ahorro Demo, Viaje Demo.')
  assert.ok(!('id' in desconocido))
  const tarjeta = resolverApartado('Tarjeta Demo', cuentas)
  assert.ok('error' in tarjeta)
  const dobles = [...cuentas, { id: 'ap3', nombre: 'AHORRO DEMO', institucion: 'Otro Banco', tipo: 'apartado', saldos: [] }]
  assert.equal(
    resolverApartado('Ahorro Demo', dobles).error,
    'Hay más de una cuenta llamada «Ahorro Demo». Cambia el nombre de una en Finanzas. Los disponibles: Cuenta Demo, Ahorro Demo, Viaje Demo, AHORRO DEMO.',
  )
  assert.equal(resolverApartado('x', []).error, 'No tienes cuentas ni apartados en Finanzas.')
})

// ---------------------------------------------------------------- avance: compra

test('compra con apartado: avance, lo que falta y el chip del saldo', () => {
  const m = meta({ monto: '15000', apartadoId: 'ap1' })
  const a = avanceMeta(m, ctx({ estimados: new Map([['ap1', est(6000)]]), metas: [m] }))
  assert.equal(a.estado, 'en-curso')
  assert.equal(a.porcentaje, 40)
  assert.equal(a.chip, 'estimado')
  assert.match(a.texto, /Te faltan \$9,000\.00/)
  assert.match(a.texto, /Llevas \$6,000\.00 MXN de \$15,000\.00 MXN/)
  assert.equal(a.aviso, undefined)
})

test('compra con apartado: un saldo mayor que el precio topa en 100', () => {
  const m = meta({ monto: '15000', apartadoId: 'ap1' })
  const a = avanceMeta(m, ctx({ estimados: new Map([['ap1', est(20000, 'capturado')]]), metas: [m] }))
  assert.equal(a.porcentaje, 100)
  assert.equal(a.chip, 'capturado')
  assert.doesNotMatch(a.texto, /Te faltan/)
  assert.match(a.texto, /Ya juntaste/)
})

test('compra con fecha futura: cuánto al mes para llegar', () => {
  assert.equal(alMesParaLlegar(9000n * M, '2026-12', '2027-05'), 1500n * M)
  // Una meta de año llega a diciembre.
  assert.equal(alMesParaLlegar(1200n * M, '2026-12', '2027'), 92310000n)
  // Redondea hacia arriba al centavo.
  assert.equal(alMesParaLlegar(100n * M, '2026-12', '2027-02'), 33340000n)
  assert.equal(alMesParaLlegar(100n * M, '2026-12', '2026-11'), null)
  assert.equal(alMesParaLlegar(0n, '2026-12', '2027-05'), null)
  const m = meta({ monto: '15000', apartadoId: 'ap1', para: '2027-05' })
  const a = avanceMeta(m, ctx({ estimados: new Map([['ap1', est(6000)]]), metas: [m] }))
  assert.match(a.texto, /~\$1,500\.00 MXN al mes para llegar en mayo de 2027/)
})

test('compra: un apartado compartido avisa qué otras metas lo usan', () => {
  const a1 = meta({ nombre: 'Laptop demo', monto: '15000', apartadoId: 'ap1' })
  const a2 = meta({ nombre: 'Silla demo', monto: '3000', apartadoId: 'ap1' })
  const a3 = meta({ nombre: 'Ya comprada demo', monto: '3000', apartadoId: 'ap1', logrado: { fecha: '2026-11-01' } })
  const a = avanceMeta(a1, ctx({ estimados: new Map([['ap1', est(6000)]]), metas: [a1, a2, a3] }))
  assert.equal(a.aviso, 'Este apartado también es de: Silla demo')
  assert.equal(a.porcentaje, 40)
})

test('compra: un apartado borrado o una tarjeta no dan avance', () => {
  const borrado = meta({ monto: '15000', apartadoId: 'nadie' })
  const a = avanceMeta(borrado, ctx({ metas: [borrado] }))
  assert.equal(a.estado, 'sin-avance')
  assert.equal(a.porcentaje, null)
  assert.match(a.texto, /Apartado borrado/)
  const tarjeta = meta({ monto: '15000', apartadoId: 'tj1' })
  assert.match(avanceMeta(tarjeta, ctx({ metas: [tarjeta] })).texto, /Apartado borrado/)
})

test('compra sin apartado, sin precio y lograda', () => {
  assert.deepEqual(avanceMeta(meta({ monto: '15000' }), ctx()), {
    estado: 'sin-avance',
    texto: 'Precio: $15,000.00 MXN',
    porcentaje: null,
  })
  assert.equal(avanceMeta(meta({}), ctx()).texto, 'Precio por definir')
  const l = avanceMeta(meta({ monto: '15000', logrado: { fecha: '2026-12-03', monto: '14500' } }), ctx())
  assert.equal(l.estado, 'logrado')
  assert.match(l.texto, /Lo compraste el 3 dic/)
  assert.match(l.texto, /\$14,500\.00/)
  // Vencida sin comprar.
  const v = avanceMeta(meta({ monto: '15000', para: '2026-11' }), ctx())
  assert.equal(v.estado, 'no-cumplida')
  assert.match(v.texto, /Venció en noviembre de 2026/)
})

// ---------------------------------------------------------------- avance: ganancia

const ventas = [
  entry({ paidOn: '2026-03-10', total: '10000' }),
  entry({ paidOn: '2026-11-05', total: '10000' }),
  entry({ direction: 'compra', paidOn: '2026-11-06', total: '4000' }),
  entry({ paidOn: '2026-12-02', total: '5000' }),
  entry({ paidOn: '2025-12-20', total: '99999' }),
]

test('ganancia del mes en curso: vas en', () => {
  const m = meta({ tipo: 'ganancia', ambito: 'negocio', para: '2026-12', monto: '10000' })
  const a = avanceMeta(m, ctx({ rows: ventas }))
  assert.equal(a.estado, 'en-curso')
  assert.equal(a.texto, 'Vas en $5,000.00 MXN de $10,000.00 MXN')
  assert.equal(a.porcentaje, 50)
  assert.equal(a.aviso, undefined)
})

test('ganancia de un mes pasado: cumplida o no', () => {
  const si = avanceMeta(meta({ tipo: 'ganancia', ambito: 'negocio', para: '2026-11', monto: '6000' }), ctx({ rows: ventas }))
  assert.equal(si.estado, 'cumplida')
  assert.match(si.texto, /Cumplida · \$6,000\.00 MXN de \$6,000\.00 MXN/)
  const no = avanceMeta(meta({ tipo: 'ganancia', ambito: 'negocio', para: '2026-11', monto: '8000' }), ctx({ rows: ventas }))
  assert.equal(no.estado, 'no-cumplida')
  assert.equal(no.texto, 'No se cumplió · $6,000.00 MXN de $8,000.00 MXN')
  assert.equal(no.porcentaje, 75)
})

test('ganancia de un mes futuro: aún no empieza', () => {
  const a = avanceMeta(meta({ tipo: 'ganancia', ambito: 'negocio', para: '2027-01', monto: '6000' }), ctx({ rows: ventas }))
  assert.equal(a.estado, 'aun-no')
  assert.match(a.texto, /^Aún no empieza/)
  assert.equal(a.porcentaje, null)
})

test('ganancia del año: suma de enero al mes en curso', () => {
  const a = avanceMeta(meta({ tipo: 'ganancia', ambito: 'negocio', para: '2026', monto: '42000' }), ctx({ rows: ventas }))
  assert.equal(a.estado, 'en-curso')
  assert.equal(a.texto, 'Vas en $21,000.00 MXN de $42,000.00 MXN')
})

test('ganancia medida en cobrado usa lo cobrado', () => {
  const m = meta({ tipo: 'ganancia', ambito: 'negocio', para: '2026-11', monto: '10000', medida: 'cobrado' })
  const a = avanceMeta(m, ctx({ rows: ventas }))
  assert.equal(a.estado, 'cumplida')
  assert.match(a.texto, /\$10,000\.00 MXN de \$10,000\.00 MXN/)
})

test('ganancia: una factura sin tipo de cambio pone el aviso', () => {
  const rows = [...ventas, entry({ paidOn: '2026-12-03', total: '100', currency: 'USD' })]
  const a = avanceMeta(meta({ tipo: 'ganancia', ambito: 'negocio', para: '2026-12', monto: '10000' }), ctx({ rows }))
  // Metas no tiene gráfica: la nota habla del cálculo.
  assert.equal(a.aviso, '1 factura sin tipo de cambio fuera del cálculo')
  assert.equal(a.texto, 'Vas en $5,000.00 MXN de $10,000.00 MXN')
  assert.equal(notaExcluidas(2, 'fuera del cálculo'), '2 facturas sin tipo de cambio fuera del cálculo')
  assert.equal(notaExcluidas(1), '1 factura sin tipo de cambio fuera de la gráfica')
})

// ---------------------------------------------------------------- avance: hábito

test('hábito de una vez: sin avance o logrado', () => {
  assert.equal(avanceMeta(meta({ tipo: 'habito' }), ctx()).estado, 'sin-avance')
  const l = avanceMeta(meta({ tipo: 'habito', logrado: { fecha: '2026-12-03' } }), ctx())
  assert.equal(l.estado, 'logrado')
  assert.match(l.texto, /Lo lograste el 3 dic/)
  const v = avanceMeta(meta({ tipo: 'habito', para: '2026-11' }), ctx())
  assert.equal(v.estado, 'no-cumplida')
})

test('hábito con veces en curso: vas N de M', () => {
  const m = meta({ tipo: 'habito', veces: 12, hechas: 7, para: '2026-12' })
  const a = avanceMeta(m, ctx())
  assert.equal(a.estado, 'en-curso')
  assert.equal(a.texto, 'Vas 7 de 12')
  assert.equal(a.porcentaje, 58)
  assert.equal(puedeSumar(m, HOY), true)
})

test('hábito con veces de un mes pasado: cumplida o no, sin +1', () => {
  const si = meta({ tipo: 'habito', veces: 12, hechas: 12, para: '2026-11' })
  assert.equal(avanceMeta(si, ctx()).estado, 'cumplida')
  const no = meta({ tipo: 'habito', veces: 12, hechas: 7, para: '2026-11' })
  const a = avanceMeta(no, ctx())
  assert.equal(a.estado, 'no-cumplida')
  assert.match(a.texto, /7 de 12/)
  assert.equal(puedeSumar(no, HOY), false)
  // Diciembre visto en enero.
  const dic = meta({ tipo: 'habito', veces: 12, hechas: 7, para: '2026-12' })
  assert.equal(avanceMeta(dic, ctx({ hoy: '2027-01-02' })).estado, 'no-cumplida')
  assert.equal(puedeSumar(dic, '2027-01-02'), false)
})

test('hábito con veces de un periodo futuro: aún no empieza y sin +1', () => {
  const m = meta({ tipo: 'habito', veces: 4, para: '2027-02' })
  assert.equal(avanceMeta(m, ctx()).estado, 'aun-no')
  assert.equal(puedeSumar(m, HOY), false)
})

// ---------------------------------------------------------------- avance: medida

const tiempo = (o = {}) => meta({ tipo: 'medida', inicial: 30, objetivo: 23, unidad: 'min', ...o })

test('medida al bajar: el último registro por fecha', () => {
  const m = tiempo({
    registros: [
      { fecha: '2026-12-10', valor: 26.5 },
      { fecha: '2026-12-01', valor: 28 },
    ],
  })
  const a = avanceMeta(m, ctx())
  assert.equal(a.estado, 'en-curso')
  assert.equal(a.texto, 'Vas en 26.5 min · te faltan 3.5 min')
  assert.equal(a.porcentaje, 50)
})

test('medida sin registros parte del inicial', () => {
  const a = avanceMeta(tiempo(), ctx())
  assert.equal(a.texto, 'Vas en 30 min · te faltan 7 min')
  assert.equal(a.porcentaje, 0)
})

test('medida: dos registros el mismo día, gana el último agregado', () => {
  const m = tiempo({
    registros: [
      { fecha: '2026-12-10', valor: 27 },
      { fecha: '2026-12-01', valor: 29 },
      { fecha: '2026-12-10', valor: 26.5 },
    ],
  })
  assert.equal(avanceMeta(m, ctx()).texto, 'Vas en 26.5 min · te faltan 3.5 min')
})

test('medida: un registro corregido el mismo día no la cumple', () => {
  // El 2.3 era un error de dedo; el 25 del mismo día lo corrige y es el que cuenta.
  const m = tiempo({
    registros: [
      { fecha: '2026-12-10', valor: 2.3 },
      { fecha: '2026-12-10', valor: 25 },
    ],
  })
  const a = avanceMeta(m, ctx())
  assert.equal(a.estado, 'en-curso')
  assert.equal(a.texto, 'Vas en 25 min · te faltan 2 min')
  assert.notEqual(grupoMeta(m, a, HOY), 'logradas')
  // Un día que sí llegó sigue contando aunque otro día posterior no llegue.
  const llego = tiempo({
    registros: [
      { fecha: '2026-12-05', valor: 22 },
      { fecha: '2026-12-10', valor: 25 },
    ],
  })
  const b = avanceMeta(llego, ctx())
  assert.equal(b.estado, 'cumplida')
  assert.equal(b.texto, 'Llegaste a 22 min el 5 dic')
})

test('medida con el inicio igual al objetivo (fila tolerada): sin porcentaje', () => {
  const sin = meta({ tipo: 'medida', inicial: 5, objetivo: 5, unidad: 'km' })
  const con = meta({ tipo: 'medida', inicial: 5, objetivo: 5, unidad: 'km', registros: [{ fecha: '2026-12-05', valor: 4 }] })
  for (const m of [sin, con]) {
    const a = avanceMeta(m, ctx())
    assert.equal(a.estado, 'sin-avance')
    assert.equal(a.porcentaje, null)
    assert.equal(a.texto, 'El objetivo es igual a donde partes; edita la meta.')
  }
})

test('medida al subir y avance acotado', () => {
  const m = meta({ tipo: 'medida', inicial: 3, objetivo: 5, unidad: 'km', registros: [{ fecha: '2026-12-05', valor: 4 }] })
  const a = avanceMeta(m, ctx())
  assert.equal(a.texto, 'Vas en 4 km · te faltan 1 km')
  assert.equal(a.porcentaje, 50)
  const atras = meta({ tipo: 'medida', inicial: 3, objetivo: 5, unidad: 'km', registros: [{ fecha: '2026-12-05', valor: 2 }] })
  assert.equal(avanceMeta(atras, ctx()).porcentaje, 0)
})

test('medida: alcanzar el objetivo es cumplida con la fecha de ese registro', () => {
  const m = tiempo({
    para: '2026-12',
    registros: [
      { fecha: '2026-12-01', valor: 28 },
      { fecha: '2026-12-12', valor: 22.8 },
    ],
  })
  const a = avanceMeta(m, ctx())
  assert.equal(a.estado, 'cumplida')
  assert.equal(a.texto, 'Llegaste a 22.8 min el 12 dic')
  assert.equal(a.porcentaje, 100)
  assert.equal(grupoMeta(m, a, HOY), 'logradas')
})

test('medida vencida sin alcanzar: no se cumplió', () => {
  const m = tiempo({ para: '2026-11', registros: [{ fecha: '2026-11-20', valor: 27 }] })
  const a = avanceMeta(m, ctx())
  assert.equal(a.estado, 'no-cumplida')
  assert.equal(a.texto, 'No se cumplió · llegaste a 27 min')
  // Un registro después del periodo no la cumple.
  const tarde = tiempo({ para: '2026-11', registros: [{ fecha: '2026-12-02', valor: 22 }] })
  assert.equal(avanceMeta(tarde, ctx()).estado, 'no-cumplida')
})

// ---------------------------------------------------------------- grupos

test('grupoMeta: cada meta en su grupo', () => {
  const g = (m, hoy = HOY) => grupoMeta(m, avanceMeta(m, ctx({ hoy })), hoy)
  assert.equal(g(meta({ monto: '1000', para: '2026-12' })), 'este-mes')
  assert.equal(g(meta({ monto: '1000', para: '2026' })), 'este-ano')
  assert.equal(g(meta({ monto: '1000', para: '2027-01' })), 'mas-adelante')
  assert.equal(g(meta({ monto: '1000', para: '2027' })), 'mas-adelante')
  assert.equal(g(meta({ monto: '1000' })), 'algun-dia')
  assert.equal(g(meta({ monto: '1000', logrado: { fecha: '2026-12-01' } })), 'logradas')
  // Del mes pasado sin cumplir.
  assert.equal(g(meta({ tipo: 'habito', veces: 4, hechas: 1, para: '2026-11' })), 'pasadas')
  assert.equal(g(meta({ monto: '1000', para: '2026-11' })), 'pasadas')
  // Cumplida de un periodo terminado.
  assert.equal(g(meta({ tipo: 'habito', veces: 4, hechas: 4, para: '2026-11' })), 'logradas')
  assert.equal(
    grupoMeta(
      meta({ tipo: 'ganancia', ambito: 'negocio', para: '2026-11', monto: '1000' }),
      avanceMeta(meta({ tipo: 'ganancia', ambito: 'negocio', para: '2026-11', monto: '1000' }), ctx({ rows: ventas })),
      HOY,
    ),
    'logradas',
  )
  // Una ganancia de un periodo terminado sin cifras (cargando o con error)
  // no es «Pasadas» ni «Logradas» todavía.
  const gan = meta({ tipo: 'ganancia', ambito: 'negocio', para: '2026-11', monto: '1000' })
  assert.equal(grupoMeta(gan, { estado: 'sin-avance', texto: 'Calculando…', porcentaje: null }, HOY), 'por-calcular')
  assert.equal(grupoMeta(gan, { estado: 'sin-avance', texto: 'No pude calcular el avance.', porcentaje: null }, HOY), 'por-calcular')
  // Diciembre visto en enero sale de «Este mes».
  assert.equal(g(meta({ tipo: 'habito', veces: 4, hechas: 1, para: '2026-12' }), '2027-01-03'), 'pasadas')
  // Un mes posterior del año en curso.
  assert.equal(g(meta({ monto: '1000', para: '2026-09' }), '2026-06-10'), 'este-ano')
  // El año siguiente.
  assert.equal(g(meta({ monto: '1000', para: '2027-03' }), '2026-06-10'), 'mas-adelante')
})

// ---------------------------------------------------------------- totales

test('totalesPorAmbito: un apartado se cuenta una vez y aporta como máximo sus precios', () => {
  const metas = [
    meta({ monto: '15000', para: '2026', apartadoId: 'ap1' }),
    meta({ monto: '3000', para: '2026-12', apartadoId: 'ap1' }),
    meta({ monto: '5000', para: '2026-10' }),
  ]
  const t = totalesPorAmbito(metas, ctx({ estimados: new Map([['ap1', est(20000)]]), metas }))
  // Año: 15000 + 3000 + 5000 − min(20000, 18000) = 5000.
  assert.equal(t.personal.ano, 5000n * M)
  // Mes: 3000 − min(20000, 3000) = 0.
  assert.equal(t.personal.mes, 0n)
  assert.equal(t.personal.estimadoMes, true)
  assert.equal(t.personal.estimadoAno, true)
  assert.deepEqual(t.negocio, { mes: 0n, ano: 0n, estimadoMes: false, estimadoAno: false })
})

test('totalesPorAmbito: solo compras con precio no logradas, por ámbito y periodo', () => {
  const metas = [
    meta({ monto: '15000', para: '2026', apartadoId: 'ap1' }),
    meta({ monto: '3000', para: '2026', apartadoId: 'ap1' }),
    meta({ ambito: 'negocio', monto: '1000', para: '2026-12' }),
    meta({ ambito: 'negocio', monto: '2000', para: '2026-08' }),
    meta({ ambito: 'negocio', monto: '4000', para: '2027-01' }),
    meta({ ambito: 'negocio', monto: '8000' }),
    meta({ ambito: 'negocio', monto: '700', para: '2026-12', logrado: { fecha: '2026-12-01' } }),
    meta({ ambito: 'negocio', para: '2026-12' }),
    meta({ tipo: 'ganancia', ambito: 'negocio', para: '2026-12', monto: '50000' }),
    meta({ ambito: 'negocio', monto: '900', para: '2026-12', apartadoId: 'nadie' }),
  ]
  const t = totalesPorAmbito(metas, ctx({ estimados: new Map([['ap1', est(20000, 'capturado')]]), metas }))
  assert.equal(t.personal.ano, 0n)
  assert.equal(t.personal.estimadoMes, false)
  assert.equal(t.personal.estimadoAno, false)
  assert.equal(t.negocio.mes, 1900n * M)
  assert.equal(t.negocio.ano, 3900n * M)
})

test('totalesPorAmbito: el chip «estimado» de cada cifra solo por los saldos que usa', () => {
  const metas = [
    meta({ monto: '3000', para: '2026-12', apartadoId: 'ap1' }),
    meta({ monto: '2000', para: '2026-12' }),
    meta({ monto: '4000', para: '2026-06', apartadoId: 'ap2' }),
  ]
  const estimados = new Map([
    ['ap1', est(3000, 'capturado')],
    ['ap2', est(500)],
  ])
  const t = totalesPorAmbito(metas, ctx({ estimados, metas }))
  assert.equal(t.personal.mes, 2000n * M)
  assert.equal(t.personal.ano, 5500n * M)
  // El mes solo usa ap1 (capturado); el año también ap2 (estimado).
  assert.equal(t.personal.estimadoMes, false)
  assert.equal(t.personal.estimadoAno, true)
})
