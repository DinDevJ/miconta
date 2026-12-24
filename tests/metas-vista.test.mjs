import assert from 'node:assert/strict'
import test from 'node:test'
import { metaError } from '../src/metas.ts'
import {
  campoDelError,
  chipDeAvance,
  conMeta,
  datosDeFormulario,
  dependeDeDatos,
  estadosDeCarga,
  describirMeta,
  etiquetaPara,
  filtrar,
  formularioDeMeta,
  formularioVacio,
  gruposDeMetas,
  hoyEnMexico,
  metasDeInicio,
  necesitaDatos,
  sinMeta,
  ultimosRegistros,
  valorDeMedida,
  ambitoInicial,
  comprasConPrecio,
  cuentaPorAmbito,
  etiquetaCasilla,
  llevaCasilla,
  palomitaFija,
  sinMetasTexto,
  tachada,
  textoDeAvance,
} from '../src/metasVista.ts'

const HOY = '2026-12-15'
const cuentas = [
  { id: 'cta1', nombre: 'Cuenta Demo', institucion: 'Banco Demo', tipo: 'cuenta', saldos: [] },
  { id: 'ap1', nombre: 'Ahorro Demo', institucion: 'Banco Demo', tipo: 'apartado', madre: 'cta1', saldos: [] },
  { id: 'tj1', nombre: 'Tarjeta Demo', institucion: 'Banco Demo', tipo: 'tarjeta', saldos: [] },
]
let n = 0
const meta = (o = {}) => ({
  id: o.id ?? 'm' + n++,
  nombre: 'Meta demo ' + n,
  tipo: 'compra',
  ambito: 'personal',
  creada: '2026-12-01T12:00:00.000Z',
  ...o,
})

// ---------------------------------------------------------------- formulario

test('formulario: una compra nueva de este mes da los datos de la meta', () => {
  const f = { ...formularioVacio(HOY), nombre: ' Laptop demo ', monto: '$15,000.50', apartadoId: 'ap1' }
  assert.deepEqual(datosDeFormulario(f, HOY), {
    nombre: 'Laptop demo',
    tipo: 'compra',
    ambito: 'personal',
    para: '2026-12',
    monto: '15000.50',
    apartadoId: 'ap1',
  })
})

test('formulario: el periodo sale de «cuándo»', () => {
  const base = { ...formularioVacio(HOY), nombre: 'X' }
  assert.equal(datosDeFormulario({ ...base, cuando: 'este-ano' }, HOY).para, '2026')
  assert.equal(datosDeFormulario({ ...base, cuando: 'mes', mes: '2027-05' }, HOY).para, '2027-05')
  assert.equal(datosDeFormulario({ ...base, cuando: 'ano', ano: '2028' }, HOY).para, '2028')
  assert.equal('para' in datosDeFormulario({ ...base, cuando: 'algun-dia' }, HOY), false)
  // Un mes sin elegir no se vuelve «algún día»: metaError lo rechaza.
  const sin = datosDeFormulario({ ...base, cuando: 'mes', mes: '' }, HOY)
  assert.equal(sin.para, '')
  assert.match(metaError(sin, [], cuentas), /periodo/)
})

test('formulario: una ganancia siempre es del negocio y lleva su medida', () => {
  const f = { ...formularioVacio(HOY), tipo: 'ganancia', nombre: 'Ganar demo', ambito: 'personal', monto: '20000', medida: 'cobrado' }
  assert.deepEqual(datosDeFormulario(f, HOY), {
    nombre: 'Ganar demo',
    tipo: 'ganancia',
    ambito: 'negocio',
    para: '2026-12',
    monto: '20000',
    medida: 'cobrado',
  })
  // Sin objetivo, metaError lo pide.
  assert.equal(metaError(datosDeFormulario({ ...f, monto: '' }, HOY), [], cuentas), 'Escribe cuánto quieres ganar.')
})

test('formulario: hábito una vez o con veces', () => {
  const f = { ...formularioVacio(HOY), tipo: 'habito', nombre: 'Correr demo' }
  const una = datosDeFormulario(f, HOY)
  assert.equal(una.veces, undefined)
  assert.equal(una.monto, undefined)
  const varias = datosDeFormulario({ ...f, vecesModo: 'varias', veces: '12', hechas: '7' }, HOY)
  assert.equal(varias.veces, 12)
  assert.equal(varias.hechas, 7)
  // Veces vacías con «varias» quedan como NaN: metaError las rechaza.
  assert.match(metaError(datosDeFormulario({ ...f, vecesModo: 'varias', veces: '' }, HOY), [], cuentas), /veces/)
})

test('formulario: medida con decimales con coma o punto', () => {
  const f = { ...formularioVacio(HOY), tipo: 'medida', nombre: 'Distancia demo', inicial: '3,5', objetivo: '5', unidad: ' km ', cuando: 'algun-dia' }
  const d = datosDeFormulario(f, HOY)
  assert.equal(d.inicial, 3.5)
  assert.equal(d.objetivo, 5)
  assert.equal(d.unidad, 'km')
  assert.equal(metaError(d, [], cuentas), null)
  assert.equal(datosDeFormulario({ ...f, inicial: '1,000.25' }, HOY).inicial, 1000.25)
  assert.equal(datosDeFormulario({ ...f, inicial: '' }, HOY).inicial, undefined)
})

test('formulario: nota y enlace vacíos no se guardan', () => {
  const d = datosDeFormulario({ ...formularioVacio(HOY), nombre: 'X', nota: '  ', enlace: ' ' }, HOY)
  assert.equal('nota' in d, false)
  assert.equal('enlace' in d, false)
  const con = datosDeFormulario({ ...formularioVacio(HOY), nombre: 'X', nota: 'Ver modelo', enlace: ' https://ejemplo.test/equipo ' }, HOY)
  assert.equal(con.nota, 'Ver modelo')
  assert.equal(con.enlace, 'https://ejemplo.test/equipo')
})

test('formulario: editar conserva los registros de una medida y lo logrado', () => {
  const m = meta({ tipo: 'medida', inicial: 3, objetivo: 5, unidad: 'km', para: '2027', registros: [{ fecha: '2026-12-01', valor: 4 }] })
  const f = formularioDeMeta(m, HOY)
  assert.equal(f.cuando, 'ano')
  assert.equal(f.ano, '2027')
  assert.equal(f.inicial, '3')
  assert.deepEqual(datosDeFormulario(f, HOY, m).registros, m.registros)

  const c = meta({ monto: '9000', para: '2026-12', logrado: { fecha: '2026-12-10', monto: '8500' } })
  const fc = formularioDeMeta(c, HOY)
  assert.equal(fc.cuando, 'este-mes')
  assert.equal(fc.logradoFecha, '2026-12-10')
  assert.equal(fc.logradoMonto, '8500')
  assert.deepEqual(datosDeFormulario({ ...fc, logradoMonto: '' }, HOY, c).logrado, { fecha: '2026-12-10' })
  // Sin logrado en la meta, el formulario no lo agrega.
  const sin = meta({ monto: '9000' })
  assert.equal('logrado' in datosDeFormulario(formularioDeMeta(sin, HOY), HOY, sin), false)

  const h = meta({ tipo: 'habito', veces: 12, hechas: 3, para: '2026' })
  const fh = formularioDeMeta(h, HOY)
  assert.equal(fh.cuando, 'este-ano')
  assert.equal(fh.vecesModo, 'varias')
  assert.equal(fh.hechas, '3')
  assert.equal(datosDeFormulario(fh, HOY, h).hechas, 3)
})

test('campoDelError: cada mensaje de metaError va junto a su campo', () => {
  const casos = [
    [{ ...formularioVacio(HOY), nombre: '' }, 'nombre'],
    [{ ...formularioVacio(HOY), nombre: 'X', monto: 'abc' }, 'monto'],
    [{ ...formularioVacio(HOY), nombre: 'X', apartadoId: 'tj1' }, 'apartadoId'],
    [{ ...formularioVacio(HOY), nombre: 'X', cuando: 'mes', mes: '' }, 'para'],
    [{ ...formularioVacio(HOY), nombre: 'X', enlace: 'javascript:alert(1)' }, 'enlace'],
    [{ ...formularioVacio(HOY), tipo: 'ganancia', nombre: 'X' }, 'monto'],
    [{ ...formularioVacio(HOY), tipo: 'habito', nombre: 'X', vecesModo: 'varias', veces: '0' }, 'veces'],
    [{ ...formularioVacio(HOY), tipo: 'habito', nombre: 'X', vecesModo: 'varias', veces: '3', cuando: 'algun-dia' }, 'para'],
    [{ ...formularioVacio(HOY), tipo: 'medida', nombre: 'X' }, 'inicial'],
    [{ ...formularioVacio(HOY), tipo: 'medida', nombre: 'X', inicial: '3' }, 'objetivo'],
    [{ ...formularioVacio(HOY), tipo: 'medida', nombre: 'X', inicial: '3', objetivo: '3', unidad: 'km' }, 'objetivo'],
    [{ ...formularioVacio(HOY), tipo: 'medida', nombre: 'X', inicial: '3', objetivo: '5' }, 'unidad'],
  ]
  for (const [f, campo] of casos) {
    const msg = metaError(datosDeFormulario(f, HOY), [], cuentas)
    assert.ok(msg, campo)
    assert.equal(campoDelError(msg), campo, msg)
  }
  const dup = meta({ nombre: 'Equipo demo', para: '2026-12' })
  const msg = metaError(datosDeFormulario({ ...formularioVacio(HOY), nombre: 'equipo  DEMO' }, HOY), [dup], cuentas)
  assert.equal(campoDelError(msg), 'nombre')
  assert.equal(campoDelError('Ya tienes 200 metas; borra alguna antes de agregar otra.'), null)
  assert.equal(campoDelError('Error de red'), null)
  // Lo que costó va junto a «Costó», no junto a «Precio».
  const comprada = meta({ monto: '9000', para: '2026-12', logrado: { fecha: '2026-12-10' } })
  const fl = { ...formularioDeMeta(comprada, HOY), logradoMonto: 'abc' }
  const costo = metaError(datosDeFormulario(fl, HOY, comprada), [], cuentas)
  assert.equal(costo, 'Lo que costó debe ser una cifra mayor que 0, con hasta 2 decimales.')
  assert.equal(campoDelError(costo), 'logradoMonto')
  assert.equal(campoDelError(metaError(datosDeFormulario({ ...fl, logradoMonto: '', monto: 'abc' }, HOY, comprada), [], cuentas)), 'monto')
})

// ---------------------------------------------------------------- lista

test('conMeta y sinMeta: reemplazan, agregan en orden de creación y quitan', () => {
  const a = meta({ id: 'a', creada: '2026-12-01T00:00:00.000Z' })
  const b = meta({ id: 'b', creada: '2026-12-03T00:00:00.000Z' })
  const c = meta({ id: 'c', creada: '2026-12-02T00:00:00.000Z' })
  assert.deepEqual(conMeta([a, b], c).map((m) => m.id), ['a', 'c', 'b'])
  const b2 = { ...b, nombre: 'Otro' }
  assert.equal(conMeta([a, b], b2)[1].nombre, 'Otro')
  assert.equal(conMeta([a, b], b2).length, 2)
  assert.deepEqual(sinMeta([a, b], 'a').map((m) => m.id), ['b'])
})

test('filtrar: Negocio oculta las personales', () => {
  const p = meta({ ambito: 'personal' })
  const g = meta({ ambito: 'negocio' })
  assert.deepEqual(filtrar([p, g], 'negocio'), [g])
  assert.deepEqual(filtrar([p, g], 'personal'), [p])
  assert.deepEqual(filtrar([p, g], 'todas'), [p, g])
})

test('gruposDeMetas: en orden y sin los vacíos', () => {
  const mes = meta({ tipo: 'habito', veces: 4, hechas: 1, para: '2026-12' })
  const dia = meta({ para: undefined })
  const pasada = meta({ tipo: 'habito', veces: 4, hechas: 1, para: '2026-11' })
  const avance = (m) =>
    m === pasada
      ? { estado: 'no-cumplida', texto: '', porcentaje: 25 }
      : { estado: m.para ? 'en-curso' : 'sin-avance', texto: '', porcentaje: null }
  const grupos = gruposDeMetas([pasada, dia, mes], avance, HOY)
  assert.deepEqual(grupos.map((g) => [g.grupo, g.titulo, g.items.map((i) => i.meta)]), [
    ['este-mes', 'Este mes', [mes]],
    ['algun-dia', 'Algún día', [dia]],
    ['pasadas', 'Pasadas', [pasada]],
  ])
})

test('gruposDeMetas: una ganancia terminada sin cifras va en «Por calcular»', () => {
  const gan = meta({ tipo: 'ganancia', ambito: 'negocio', para: '2026-11', monto: '1000' })
  const logrado = meta({ logrado: { fecha: '2026-12-01' } })
  for (const texto of ['Calculando…', 'No pude calcular el avance.']) {
    const avance = (m) => (m === gan ? { estado: 'sin-avance', texto, porcentaje: null } : { estado: 'logrado', texto: '', porcentaje: null })
    const grupos = gruposDeMetas([gan, logrado], avance, HOY)
    assert.deepEqual(grupos.map((g) => [g.grupo, g.titulo]), [
      ['por-calcular', 'Por calcular'],
      ['logradas', 'Logradas'],
    ])
  }
})

test('metasDeInicio: hasta 3 del mes en curso', () => {
  const delMes = [1, 2, 3, 4].map(() => meta({ tipo: 'habito', veces: 4, para: '2026-12' }))
  const otra = meta({ para: '2027' })
  const avance = () => ({ estado: 'en-curso', texto: '', porcentaje: 0 })
  const r = metasDeInicio([otra, ...delMes], avance, HOY)
  assert.equal(r.items.length, 3)
  assert.equal(r.total, 4)
  assert.deepEqual(r.items.map((i) => i.meta), delMes.slice(0, 3))
})

// ---------------------------------------------------------------- datos

test('necesitaDatos y dependeDeDatos: solo lo que hace falta', () => {
  const compra = meta({ monto: '1000', apartadoId: 'ap1' })
  const sinApartado = meta({ monto: '1000' })
  const borrado = meta({ monto: '1000', apartadoId: 'no-existe' })
  const lograda = meta({ monto: '1000', apartadoId: 'ap1', logrado: { fecha: '2026-12-01' } })
  const ganancia = meta({ tipo: 'ganancia', ambito: 'negocio', monto: '5000', para: '2026-12' })
  const futura = meta({ tipo: 'ganancia', ambito: 'negocio', monto: '5000', para: '2027' })
  assert.deepEqual(necesitaDatos([sinApartado, borrado, lograda, futura], cuentas, HOY), { flujo: false, avisos: false })
  assert.deepEqual(necesitaDatos([compra], cuentas, HOY), { flujo: false, avisos: true })
  assert.deepEqual(necesitaDatos([ganancia], cuentas, HOY), { flujo: true, avisos: false })
  assert.equal(dependeDeDatos(compra, cuentas, HOY), true)
  assert.equal(dependeDeDatos(borrado, cuentas, HOY), false)
  assert.equal(dependeDeDatos(futura, cuentas, HOY), false)
})

// ---------------------------------------------------------------- textos

test('etiquetaPara y describirMeta', () => {
  assert.equal(etiquetaPara(undefined), 'Algún día')
  assert.equal(etiquetaPara('2027'), 'En 2027')
  assert.match(etiquetaPara('2027-05'), /mayo de 2027/)
  assert.equal(describirMeta(meta({ monto: '15000' })), '$15,000.00 MXN')
  assert.equal(describirMeta(meta({})), 'Precio por definir')
  assert.equal(describirMeta(meta({ tipo: 'ganancia', ambito: 'negocio', monto: '5000', para: '2026' })), 'Objetivo $5,000.00 MXN · flujo libre')
  assert.equal(describirMeta(meta({ tipo: 'ganancia', ambito: 'negocio', monto: '5000', medida: 'cobrado', para: '2026' })), 'Objetivo $5,000.00 MXN · lo cobrado')
  assert.equal(describirMeta(meta({ tipo: 'habito' })), 'Una vez')
  assert.equal(describirMeta(meta({ tipo: 'habito', veces: 12, para: '2026' })), '12 veces')
  assert.equal(describirMeta(meta({ tipo: 'habito', veces: 1, para: '2026' })), '1 vez')
  assert.equal(describirMeta(meta({ tipo: 'medida', inicial: 3.5, objetivo: 5, unidad: 'km' })), 'De 3.5 a 5 km')
})

test('ultimosRegistros: los más recientes primero; el mismo día, el último agregado', () => {
  const m = meta({
    tipo: 'medida',
    registros: [
      { fecha: '2026-12-10', valor: 1 },
      { fecha: '2026-12-01', valor: 2 },
      { fecha: '2026-12-10', valor: 3 },
      { fecha: '2026-12-05', valor: 4 },
    ],
  })
  assert.deepEqual(ultimosRegistros(m, 3).map((r) => r.valor), [3, 1, 4])
  assert.deepEqual(ultimosRegistros(meta({ tipo: 'medida' })), [])
})

test('datosDeFormulario: lo que no se tocó viene de lo guardado ahora', () => {
  const abierta = meta({ tipo: 'habito', veces: 12, hechas: 3, para: '2026' })
  const original = formularioDeMeta(abierta, HOY)
  // Mientras el diálogo estaba abierto, Inicio sumó 2.
  const guardada = { ...abierta, hechas: 5 }
  assert.equal(datosDeFormulario({ ...original, nombre: 'Otro nombre' }, HOY, guardada, original).hechas, 5)
  // Si el dueño corrigió las hechas, manda lo que escribió.
  assert.equal(datosDeFormulario({ ...original, hechas: '4' }, HOY, guardada, original).hechas, 4)
  // Lo logrado que no se tocó se conserva, aunque cambie lo guardado.
  const c = meta({ monto: '9000', logrado: { fecha: '2026-12-10', monto: '8500' } })
  const fc = formularioDeMeta(c, HOY)
  assert.deepEqual(datosDeFormulario(fc, HOY, c, fc).logrado, { fecha: '2026-12-10', monto: '8500' })
})

test('chipDeAvance: el chip lleva el estado y el texto no lo repite', () => {
  const m = meta({ tipo: 'ganancia', ambito: 'negocio', monto: '5000', para: '2026-11' })
  assert.deepEqual(chipDeAvance(m, { estado: 'cumplida', texto: 'Cumplida · $6 de $5', porcentaje: 100 }), {
    chip: { texto: 'Cumplida', tono: 'good' },
    texto: '$6 de $5',
  })
  assert.deepEqual(chipDeAvance(m, { estado: 'no-cumplida', texto: 'No se cumplió · $1 de $5', porcentaje: 20 }), {
    chip: { texto: 'No se cumplió', tono: 'warn' },
    texto: '$1 de $5',
  })
  assert.equal(chipDeAvance(m, { estado: 'no-cumplida', texto: 'Venció en noviembre de 2026 · Pendiente', porcentaje: null }).chip.texto, 'Vencida')
  assert.equal(chipDeAvance({ ...m, para: '2026-12' }, { estado: 'en-curso', texto: 'Vas en $1 de $5', porcentaje: 20 }).chip.texto, 'en curso')
  assert.equal(chipDeAvance(meta({}), { estado: 'en-curso', texto: 'Llevas', porcentaje: 20 }).chip, null)
  assert.equal(chipDeAvance(meta({}), { estado: 'sin-avance', texto: 'Precio por definir', porcentaje: null }).chip, null)
  // Una compra con apartado lleva el chip del saldo, no «en curso», aunque su
  // periodo vaya en curso o sea futuro (grupo «Más adelante»).
  for (const para of ['2026-12', '2026', '2028']) {
    const c = meta({ monto: '9000', apartadoId: 'ap1', para })
    assert.equal(chipDeAvance(c, { estado: 'en-curso', texto: 'Llevas $1 de $9', porcentaje: 0, chip: 'estimado' }).chip, null, para)
  }
  // Un hábito y una medida en curso sí lo llevan.
  assert.equal(chipDeAvance(meta({ tipo: 'habito', veces: 4, para: '2026-12' }), { estado: 'en-curso', texto: 'Vas 1 de 4', porcentaje: 25 }).chip.texto, 'en curso')
  assert.equal(
    chipDeAvance(meta({ tipo: 'medida', inicial: 3, objetivo: 5, unidad: 'km', para: '2026' }), { estado: 'en-curso', texto: 'Vas en 4 km', porcentaje: 50 }).chip.texto,
    'en curso',
  )
})

test('valorDeMedida: lee la coma igual que el formulario', () => {
  assert.equal(valorDeMedida('1,250'), 1250)
  assert.equal(valorDeMedida('1,000.5'), 1000.5)
  assert.equal(valorDeMedida(' 3,5 '), 3.5)
  assert.equal(valorDeMedida('4.25'), 4.25)
  assert.equal(valorDeMedida('1,000,000'), 1000000)
  assert.equal(valorDeMedida('0'), 0)
  // Lo que no es un número válido de medida: null.
  for (const t of ['', '  ', 'abc', '-1', '1.234', '1000001']) assert.equal(valorDeMedida(t), null, t)
  // Y es lo mismo que guarda el diálogo en «Partes de».
  const f = { ...formularioVacio(HOY), tipo: 'medida', nombre: 'X', objetivo: '5', unidad: 'km' }
  for (const t of ['1,250', '1,000.5', '3,5']) assert.equal(datosDeFormulario({ ...f, inicial: t }, HOY).inicial, valorDeMedida(t), t)
})

test('estadosDeCarga: los totales solo esperan los avisos', () => {
  const nada = { flujo: false, avisos: false }
  assert.deepEqual(estadosDeCarga(nada, 'cargando', 'cargando'), { estado: 'listo', totales: 'listo' })
  // Solo facturas (una ganancia): los totales no las esperan ni fallan con ellas.
  const flujo = { flujo: true, avisos: false }
  assert.deepEqual(estadosDeCarga(flujo, 'cargando', 'cargando'), { estado: 'cargando', totales: 'listo' })
  assert.deepEqual(estadosDeCarga(flujo, 'error', 'listo'), { estado: 'error', totales: 'listo' })
  // Facturas y avisos: los totales siguen a los avisos.
  const ambos = { flujo: true, avisos: true }
  assert.deepEqual(estadosDeCarga(ambos, 'error', 'cargando'), { estado: 'error', totales: 'cargando' })
  assert.deepEqual(estadosDeCarga(ambos, 'error', 'listo'), { estado: 'error', totales: 'listo' })
  assert.deepEqual(estadosDeCarga(ambos, 'listo', 'error'), { estado: 'error', totales: 'error' })
  assert.deepEqual(estadosDeCarga(ambos, 'listo', 'listo'), { estado: 'listo', totales: 'listo' })
})

test('hoyEnMexico: UTC−6 fija', () => {
  assert.equal(hoyEnMexico(new Date('2026-12-24T03:00:00Z')), '2026-12-23')
  assert.equal(hoyEnMexico(new Date('2026-12-24T07:00:00Z')), '2026-12-24')
})

// ---------------------------------------------------------------- columnas y tarjetas

test('ambitoInicial: Personal, salvo que solo haya metas del negocio', () => {
  const p = meta({ ambito: 'personal' })
  const g = meta({ ambito: 'negocio' })
  assert.equal(ambitoInicial([]), 'personal')
  assert.equal(ambitoInicial([p]), 'personal')
  assert.equal(ambitoInicial([p, g]), 'personal')
  assert.equal(ambitoInicial([g]), 'negocio')
})

test('cuentaPorAmbito y sinMetasTexto', () => {
  const metas = [meta({ ambito: 'personal' }), meta({ ambito: 'negocio' }), meta({ ambito: 'personal' })]
  assert.deepEqual(cuentaPorAmbito(metas), { personal: 2, negocio: 1 })
  assert.deepEqual(cuentaPorAmbito([]), { personal: 0, negocio: 0 })
  assert.equal(sinMetasTexto('personal'), 'Sin metas personales.')
  assert.equal(sinMetasTexto('negocio'), 'Sin metas de negocio.')
})

test('formularioVacio: el ámbito de la columna desde la que se agrega', () => {
  assert.equal(formularioVacio(HOY).ambito, 'personal')
  assert.equal(formularioVacio(HOY, 'negocio').ambito, 'negocio')
})

test('llevaCasilla y etiquetaCasilla: solo compras y hábitos de una vez', () => {
  const compra = meta({ nombre: 'Laptop demo', monto: '1000' })
  const unaVez = meta({ tipo: 'habito', nombre: 'Curso demo' })
  const veces = meta({ tipo: 'habito', veces: 4 })
  const gan = meta({ tipo: 'ganancia', ambito: 'negocio', para: '2026-12', monto: '1' })
  const med = meta({ tipo: 'medida', inicial: 1, objetivo: 2, unidad: 'km' })
  assert.equal(llevaCasilla(compra), true)
  assert.equal(llevaCasilla(unaVez), true)
  for (const m of [veces, gan, med]) assert.equal(llevaCasilla(m), false, m.tipo)
  assert.equal(etiquetaCasilla(compra), 'Ya lo compré: Laptop demo')
  assert.equal(etiquetaCasilla(unaVez), 'Ya lo logré: Curso demo')
})

test('tachada y palomitaFija: la casilla marcada tacha; lo calculado lleva palomita', () => {
  const lograda = meta({ logrado: { fecha: '2026-12-01' } })
  const unaVez = meta({ tipo: 'habito', logrado: { fecha: '2026-12-01' } })
  assert.equal(tachada(lograda), true)
  assert.equal(tachada(unaVez), true)
  assert.equal(tachada(meta({})), false)
  // Un hábito con veces con `logrado` tolerado no se tacha: no lleva casilla.
  assert.equal(tachada(meta({ tipo: 'habito', veces: 4, logrado: { fecha: '2026-12-01' } })), false)
  const cumplida = { estado: 'cumplida', texto: '', porcentaje: 100 }
  const curso = { estado: 'en-curso', texto: '', porcentaje: 50 }
  assert.equal(palomitaFija(meta({ tipo: 'habito', veces: 4, para: '2026-11' }), cumplida), true)
  assert.equal(palomitaFija(meta({ tipo: 'medida', inicial: 1, objetivo: 2, unidad: 'km' }), cumplida), true)
  assert.equal(palomitaFija(meta({ tipo: 'ganancia', ambito: 'negocio', para: '2026-11', monto: '1' }), curso), false)
  // Una compra lleva la casilla, nunca la palomita.
  assert.equal(palomitaFija(meta({}), cumplida), false)
})

test('textoDeAvance: sin «Pendiente» ni el precio repetido', () => {
  const unaVez = meta({ tipo: 'habito' })
  assert.equal(textoDeAvance(unaVez, 'Pendiente'), null)
  assert.equal(textoDeAvance(unaVez, 'Venció en noviembre de 2026 · Pendiente'), 'Venció en noviembre de 2026')
  assert.equal(textoDeAvance(unaVez, 'Lo lograste el 1 dic 2026'), 'Lo lograste el 1 dic 2026')
  const compra = meta({ monto: '1000' })
  assert.equal(textoDeAvance(compra, 'Precio: $1,000.00 MXN'), null)
  assert.equal(textoDeAvance(compra, 'Precio por definir'), null)
  assert.equal(textoDeAvance(compra, 'Te faltan $500.00 MXN'), 'Te faltan $500.00 MXN')
  // «Pendiente» solo se quita en un hábito de una vez.
  assert.equal(textoDeAvance(meta({ tipo: 'habito', veces: 4 }), 'Vas 1 de 4'), 'Vas 1 de 4')
})

test('comprasConPrecio: si hay compras con precio sin lograr del año y del mes', () => {
  const mes = meta({ ambito: 'negocio', monto: '100', para: '2026-12' })
  const ano = meta({ monto: '100', para: '2026' })
  const otroAno = meta({ monto: '100', para: '2027' })
  const lograda = meta({ monto: '100', para: '2026-12', logrado: { fecha: '2026-12-01' } })
  const sinPrecio = meta({ para: '2026-12' })
  const todas = [mes, ano, otroAno, lograda, sinPrecio]
  assert.deepEqual(comprasConPrecio(todas, 'personal', HOY), { ano: true, mes: false })
  assert.deepEqual(comprasConPrecio(todas, 'negocio', HOY), { ano: true, mes: true })
  assert.deepEqual(comprasConPrecio([otroAno, lograda, sinPrecio], 'personal', HOY), { ano: false, mes: false })
})

test('metasDeInicio: una meta palomeada aquí se queda en su lugar', () => {
  const [a, b, c] = [1, 2, 3].map(() => meta({ monto: '100', para: '2026-12' }))
  const logradaB = { ...b, logrado: { fecha: '2026-12-15' } }
  const avance = (m) => (m.logrado ? { estado: 'logrado', texto: '', porcentaje: null } : { estado: 'sin-avance', texto: '', porcentaje: null })
  assert.deepEqual(metasDeInicio([a, logradaB, c], avance, HOY).items.map((i) => i.meta.id), [a.id, c.id])
  const r = metasDeInicio([a, logradaB, c], avance, HOY, new Set([b.id]))
  assert.deepEqual(r.items.map((i) => i.meta.id), [a.id, b.id, c.id])
  assert.equal(r.total, 3)
  // De otro mes no entra aunque se pida.
  const otra = meta({ monto: '100', para: '2027', logrado: { fecha: '2026-12-15' } })
  assert.equal(metasDeInicio([otra], avance, HOY, new Set([otra.id])).items.length, 0)
})
