// Gastos anotados a mano («Agregar gasto»): filas de `movimientos` con
// `fuente: 'manual'` y `payload.manual`. Datos falsos y genéricos.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  aplicar,
  categoriaDe,
  emparejarTraspasos,
  esManual,
  filaDelDueno,
  gastoManualError,
  leerAviso,
  lineasUltimoAviso,
  movimientosDe,
  resumenMovimientos,
  ultimoAvisoPorBanco,
} from '../src/movimientos.ts'
import { normalizarMonto } from '../src/finanzas.ts'
import {
  antesDelPrimerCorte,
  AYUDA_ANTES_DEL_PRIMER_CORTE,
  crearGasto,
  formularioDeGasto,
  filaGastoManual,
  limiteDelGasto,
  reescrituraTrasReintento,
  puedeAnotarGastos,
  siguienteGasto,
  SIN_PERMISO_CREAR,
  textoGastoAnotado,
  textoGastosAnotados,
  textoAnotarOtro,
} from '../src/gastoManual.ts'
import {
  aPagarEstimado,
  corteQueContiene,
  cuentaDelMovimiento,
  esDeLaTarjeta,
  porPagarPorMes,
  proximosPagos,
} from '../src/tarjetas.ts'
import { avisosParaMsi, deudaTarjeta } from '../src/deuda.ts'
import { calendario } from '../src/calendario.ts'
import { panorama } from '../server/panorama.ts'
import { cargarDatos } from '../server/appwrite.ts'
import { ejecutarHerramienta } from '../server/consejero.ts'
import { textoTarjetas } from '../server/telegram.ts'
import { readSettings } from '../src/settings.ts'

const M = 1000000n
const HOY = '2026-12-18'
const NU = 'com.nu.production'
const CAPTURADO = '2026-12-18T18:00:00.000Z' // 12:00 del 18 en México

// Mercado Pago: corte 7, límite 18. El 18 de diciembre se paga el periodo del
// 8 de noviembre al 7 de diciembre.
const mp = (o = {}) => ({ id: 'mp', nombre: 'MP Demo', institucion: 'Mercado Pago', tipo: 'tarjeta', corte: 7, limite: 18, saldos: [], ...o })
const tarjeta = (id, institucion, o = {}) => ({ id, nombre: 'Tarjeta ' + id, institucion, tipo: 'tarjeta', corte: 7, limite: 18, saldos: [], ...o })
const cuenta = (id, institucion, o = {}) => ({ id, nombre: 'Cuenta ' + id, institucion, tipo: 'cuenta', saldos: [], ...o })

let n = 0
function avisoManual(o = {}) {
  const { id = 'g' + ++n, fecha = '2026-12-01', recibido = '', fuente = 'manual', ...manual } = o
  return {
    id,
    month: fecha.slice(0, 7),
    fecha,
    fuente,
    estado: 'revisado',
    payload: {
      eventId: id,
      tipoMensaje: 'manual',
      fuente: 'manual',
      fuenteNombre: 'Anotado a mano',
      recibido,
      titulo: '',
      texto: '',
      manual: {
        monto: '1250.00',
        comercio: 'Tienda Demo',
        categoria: 'Compras en línea',
        cuentaId: 'mp',
        banco: 'Mercado Pago',
        medio: 'tarjeta',
        capturado: CAPTURADO,
        ...manual,
      },
    },
  }
}
const manual = (o) => leerAviso(avisoManual(o))
function avisoNu(texto, fecha, o = {}) {
  n++
  return {
    id: 'a' + n,
    month: fecha.slice(0, 7),
    fecha,
    fuente: NU,
    estado: 'nuevo',
    payload: { eventId: 'e' + n, tipoMensaje: 'notification', recibido: fecha + 'T12:00:00Z', fuente: NU, titulo: 'Nu', texto, ...o },
  }
}
const lector = (o) => ({
  id: 'm' + ++n, fecha: '2026-12-01', banco: 'Nu', tipo: 'gasto', monto: 100n * M,
  comercio: 'X', terminacion: '', categoria: 'Otros', origen: 'lector', texto: '', nota: '',
  medio: 'tarjeta', clase: 'compra', ...o,
})

// ---------------------------------------------------------------- leerAviso

test('leerAviso: un gasto manual válido es un gasto con su cuenta, sin hora si no trae recibido', () => {
  const m = manual({ id: 'g-1', nota: 'Regalo' })
  assert.deepEqual(m, {
    id: 'g-1',
    fecha: '2026-12-01',
    banco: 'Mercado Pago',
    tipo: 'gasto',
    monto: 1250n * M,
    comercio: 'Tienda Demo',
    terminacion: '',
    categoria: 'Compras en línea',
    origen: 'lector',
    texto: '',
    nota: 'Regalo',
    medio: 'tarjeta',
    clase: 'compra',
    manual: true,
    cuentaId: 'mp',
  })
})

test('leerAviso: un gasto manual con recibido trae su instante y hora en México', () => {
  const m = manual({ fecha: '2026-12-18', recibido: CAPTURADO })
  assert.equal(m.instante, Date.parse(CAPTURADO))
  assert.equal(m.hora, '12:00')
  assert.equal(m.nota, '')
})

test('leerAviso: el banco guardado se valida; uno desconocido es Otro; medio cuenta', () => {
  assert.equal(manual({ banco: 'Banco Inventado' }).banco, 'Otro')
  assert.equal(manual({ banco: 7 }).banco, 'Otro')
  assert.equal(manual({ banco: 'Nu' }).banco, 'Nu')
  const debito = manual({ medio: 'cuenta', cuentaId: 'cuenta-x', banco: 'BBVA' })
  assert.deepEqual([debito.tipo, debito.medio, debito.clase, debito.cuentaId], ['gasto', 'cuenta', 'compra', 'cuenta-x'])
})

test('leerAviso: un payload manual dañado queda por revisar sin monto y nunca truena', () => {
  const malos = [
    { monto: '0' },
    { monto: '-5' },
    { monto: '1,250' },
    { monto: 1250 },
    { comercio: '   ' },
    { comercio: 5 },
    { cuentaId: '' },
    { medio: 'efectivo' },
    { categoria: 9 },
  ]
  for (const o of malos) {
    const m = manual(o)
    assert.deepEqual([m.tipo, m.monto], ['revisar', null], JSON.stringify(o))
    assert.equal(m.manual, true, JSON.stringify(o))
  }
  for (const raro of [null, 5, 'x', []]) {
    const a = avisoManual()
    a.payload.manual = raro
    const m = leerAviso(a)
    assert.deepEqual([m.tipo, m.monto], ['revisar', null], JSON.stringify(raro))
  }
  // Una fila con fuente manual sin payload.manual tampoco se adivina.
  const sin = avisoManual()
  delete sin.payload.manual
  assert.deepEqual([leerAviso(sin).tipo, leerAviso(sin).monto], ['revisar', null])
  // Un payload.manual en una fila de otra fuente también es manual.
  assert.equal(manual({ fuente: NU }).tipo, 'gasto')
})

test('esManual: por la fuente o por payload.manual', () => {
  assert.equal(esManual(avisoManual()), true)
  assert.equal(esManual(avisoManual({ fuente: NU })), true)
  const sin = avisoManual()
  delete sin.payload.manual
  assert.equal(esManual(sin), true)
  assert.equal(esManual(avisoNu('Compraste en X por $1.00', '2026-12-01')), false)
})

// ---------------------------------------------------------------- reglas y emparejamiento

test('aplicar: ni las reglas ni una corrección tocan un gasto manual', () => {
  const a = avisoManual({ comercio: 'Uber Demo', categoria: 'Transporte' })
  a.payload.correccion = { tipo: 'ignorado', categoria: 'Comida', nota: 'otra' }
  const reglas = [{ texto: 'uber', tipo: 'traspaso', categoria: 'Salud' }, { texto: 'mercado', categoria: 'Salud' }]
  assert.deepEqual(aplicar(leerAviso(a), a, reglas), leerAviso(a))
})

test('emparejarTraspasos: un manual del mismo monto que un acuse pagado sigue siendo gasto', () => {
  const acuse = { id: 'r', fileId: '', filename: '', month: '2026-11', amount: '1250.00', vat: '', favor: '', isr: '', paid: true, captureLine: '', dueDate: '', paidOn: '2026-12-02', folio: '1' }
  const tarjetaMp = manual({ fecha: '2026-12-01' })
  const debito = manual({ fecha: '2026-12-02', medio: 'cuenta', cuentaId: 'c', banco: 'Nu' })
  const ingreso = lector({ banco: 'BBVA', tipo: 'ingreso', medio: 'cuenta', clase: 'transferencia', fecha: '2026-12-02', monto: 1250n * M })
  const out = emparejarTraspasos([tarjetaMp, debito, ingreso], [acuse])
  assert.deepEqual(out.map((m) => m.tipo), ['gasto', 'gasto', 'ingreso'])
  assert.deepEqual(out.map((m) => m.categoria), ['Compras en línea', 'Compras en línea', 'Otros'])
  // Sin el manual, un gasto de lector del mismo monto sí se marca impuestos.
  const real = lector({ fecha: '2026-12-01', monto: 1250n * M })
  assert.equal(emparejarTraspasos([real], [acuse])[0].tipo, 'impuestos')
})

test('resumenMovimientos y movimientosDe cuentan el manual como un gasto más', () => {
  const avisos = [avisoManual({ fecha: '2026-12-03' }), avisoNu('Compraste en OXXO con tu tarjeta por $100.00', '2026-12-04')]
  const movs = movimientosDe(avisos, [{ texto: 'tienda', categoria: 'Salud' }], [])
  const r = resumenMovimientos(movs, '2026-12')
  assert.equal(r.gastos, 1350n * M)
  assert.deepEqual(r.porCategoria.map((c) => c.categoria), ['Compras en línea', 'Súper'])
})

// ---------------------------------------------------------------- último aviso

test('ultimoAvisoPorBanco y lineasUltimoAviso saltan los gastos manuales', () => {
  const avisos = [
    avisoNu('Compraste en X por $1.00', '2026-12-01'),
    avisoManual({ fecha: '2026-12-15' }),
    avisoManual({ fecha: '2026-12-16', fuente: NU, banco: 'Nu' }),
  ]
  assert.deepEqual([...ultimoAvisoPorBanco(avisos)], [['Nu', '2026-12-01']])
  assert.deepEqual(lineasUltimoAviso(avisos, (f) => f), ['Último aviso de Nu: 2026-12-01'])
})

// ---------------------------------------------------------------- calendario

test('calendario: un manual no adelanta el primer aviso, pero su día muestra el gasto', () => {
  const movs = [manual({ fecha: '2026-12-01' }), lector({ fecha: '2026-12-10', monto: 50n * M })]
  const cal = calendario({ hoy: HOY, movs, cargadoDesde: '2026-01-01', cuentas: [], sat: null })
  assert.equal(cal.primerAviso, '2026-12-10')
  const dia = (f) => cal.semanas.flat().find((d) => d.fecha === f)
  assert.equal(dia('2026-12-01').estado, 'pasado')
  assert.equal(dia('2026-12-01').monto, 1250n * M)
  assert.equal(dia('2026-12-05').estado, 'sinDatos')
  assert.equal(dia('2026-12-11').estado, 'pasado')
  // Solo manuales: no hay primer aviso.
  const solo = calendario({ hoy: HOY, movs: [manual({ fecha: '2026-12-01' })], cargadoDesde: '2026-01-01', cuentas: [], sat: null })
  assert.equal(solo.primerAviso, null)
})

// ---------------------------------------------------------------- atribución por cuentaId

test('esDeLaTarjeta: con cuentaId solo su tarjeta, aunque su banco no tenga lector', () => {
  const a = tarjeta('a', 'Mercado Pago')
  const b = tarjeta('b', 'Mercado Pago')
  const s = tarjeta('s', 'Santander')
  assert.equal(esDeLaTarjeta(manual({ cuentaId: 'a' }), a, true), true)
  assert.equal(esDeLaTarjeta(manual({ cuentaId: 'a' }), b, true), false)
  assert.equal(esDeLaTarjeta(manual({ cuentaId: 's', banco: 'Otro' }), s, true), true)
  // Sin cuentaId sigue la regla de banco + terminación + única del banco.
  assert.equal(esDeLaTarjeta(lector({ banco: 'Mercado Pago' }), a, true), true)
  assert.equal(esDeLaTarjeta(lector({ banco: 'Mercado Pago' }), a, false), false)
  assert.equal(esDeLaTarjeta(lector({ banco: 'Mercado Pago', terminacion: '1111' }), { ...a, terminacion: '1111' }, false), true)
  assert.equal(esDeLaTarjeta(lector({ banco: 'Nu' }), a, true), false)
  assert.equal(esDeLaTarjeta(lector({ banco: 'Otro' }), s, true), false)
})

test('dos tarjetas del mismo banco: el manual suma solo a la elegida', () => {
  const a = tarjeta('a', 'Mercado Pago')
  const b = tarjeta('b', 'Mercado Pago')
  const pagos = proximosPagos([a, b], [manual({ cuentaId: 'a' })], HOY)
  const de = (id) => pagos.find((p) => p.tarjeta.id === id)
  assert.deepEqual([de('a').monto, de('a').soloManual, de('a').sinDatos], [1250n * M, true, false])
  assert.deepEqual([de('b').monto, de('b').soloManual, de('b').sinDatos], [0n, false, true])
  // Dos tarjetas Nu: el manual sin terminación no se reparte ni se pierde.
  const n1 = tarjeta('n1', 'Nu', { terminacion: '1111' })
  const n2 = tarjeta('n2', 'Nu', { terminacion: '2222' })
  const nu = proximosPagos([n1, n2], [manual({ cuentaId: 'n2', banco: 'Nu' })], HOY)
  assert.deepEqual(nu.map((p) => [p.tarjeta.id, p.monto, p.soloManual]), [['n1', 0n, false], ['n2', 1250n * M, false]])
})

test('una tarjeta de un banco sin lector (bancoTarjeta null) suma sus manuales', () => {
  const s = tarjeta('s', 'Santander')
  const r = aPagarEstimado(s, [manual({ cuentaId: 's', banco: 'Otro' })], HOY, false, [s])
  assert.deepEqual([r.monto, r.avisos, r.manuales], [1250n * M, 1, 1])
  const [p] = proximosPagos([s], [manual({ cuentaId: 's', banco: 'Otro' })], HOY)
  assert.deepEqual([p.monto, p.soloManual, p.sinDatos, p.estado], [1250n * M, true, false, 'estimado'])
})

test('aPagarEstimado cuenta los manuales sumados; uno de débito o fuera del periodo no', () => {
  const t = mp()
  const movs = [
    manual({ fecha: '2026-11-20' }),
    manual({ fecha: '2026-12-07', monto: '100' }),
    manual({ fecha: '2026-12-08', monto: '999' }), // periodo siguiente
    manual({ fecha: '2026-12-01', medio: 'cuenta', cuentaId: 'mp' }), // no es compra con tarjeta
  ]
  const r = aPagarEstimado(t, movs, HOY, true)
  assert.deepEqual([r.monto, r.avisos, r.manuales], [1350n * M, 2, 2])
  assert.equal(aPagarEstimado(t, [], HOY, true).manuales, 0)
})

test('lo anotado del próximo pago manda sobre los manuales y nunca los cuenta dos veces', () => {
  const movs = [manual({ fecha: '2026-12-01' })]
  // Anotado después del corte (7 de diciembre): es el pago del estado de cuenta.
  const despues = mp({ pagosCapturados: [{ corte: '2026-12', fecha: '2026-12-10', monto: '500' }] })
  const [p] = proximosPagos([despues], movs, HOY)
  assert.deepEqual([p.monto, p.estado, p.soloManual, p.sinDatos], [500n * M, 'capturado', false, false])
  // Anotado antes del corte («llevas»): solo se suman los manuales posteriores.
  const llevas = mp({ pagosCapturados: [{ corte: '2026-12', fecha: '2026-11-25', monto: '300' }] })
  const [q] = proximosPagos([llevas], [manual({ fecha: '2026-11-20' }), manual({ fecha: '2026-11-25' }), manual({ fecha: '2026-12-01', monto: '40' })], HOY)
  assert.deepEqual([q.monto, q.soloManual, q.sinDatos], [340n * M, false, false])
})

test('porPagarPorMes: soloManual si algún pago del mes es solo de manuales; el monto sí suma', () => {
  const nu = tarjeta('nu', 'Nu', { pagosCapturados: [{ corte: '2026-12', fecha: '2026-12-10', monto: '200' }] })
  const pagos = proximosPagos([mp(), nu], [manual({ fecha: '2026-12-01' })], HOY)
  const r = porPagarPorMes(pagos, HOY)
  assert.equal(r.mes, '2026-12')
  assert.equal(r.total, 1450n * M)
  assert.equal(r.soloManual, true)
  assert.equal(r.incompleto, false)
  assert.equal(r.aproximado, true)
  // Sin manuales, la de Mercado Pago es sinDatos y el mes queda incompleto.
  const sin = porPagarPorMes(proximosPagos([mp(), nu], [], HOY), HOY)
  assert.deepEqual([sin.total, sin.soloManual, sin.incompleto], [200n * M, false, true])
})

test('cuentaDelMovimiento: un manual dice el nombre de su cuenta, o «Cuenta borrada»', () => {
  const cuentas = [mp({ nombre: 'Crédito MP' }), cuenta('c', 'Nu', { nombre: 'Débito Demo' })]
  assert.equal(cuentaDelMovimiento(manual({ cuentaId: 'mp' }), cuentas), 'Crédito MP')
  assert.equal(cuentaDelMovimiento(manual({ cuentaId: 'c', medio: 'cuenta' }), cuentas), 'Débito Demo')
  assert.equal(cuentaDelMovimiento(manual({ cuentaId: 'borrada' }), cuentas), 'Cuenta borrada')
})

// ---------------------------------------------------------------- deuda

test('deudaTarjeta de Mercado Pago (sin avisos): suma los manuales posteriores al saldo', () => {
  const t = mp({ saldos: [{ mes: '2026-12', fecha: '2026-12-02', monto: '1000.00' }] })
  const movs = [
    manual({ fecha: '2026-12-01', monto: '7' }), // antes del saldo
    manual({ fecha: '2026-12-02', monto: '8' }), // mismo día, sin hora: ya está en el saldo
    manual({ fecha: '2026-12-05' }),
    manual({ fecha: '2026-12-19', monto: '9' }), // después de hoy
    manual({ fecha: '2026-12-06', cuentaId: 'otra', monto: '10' }),
    manual({ fecha: '2026-12-06', medio: 'cuenta', monto: '11' }),
  ]
  const d = deudaTarjeta(t, [t], movs, HOY)
  assert.deepEqual([d.monto, d.estado, d.sinAvisos, d.manuales], [2250n * M, 'estimado', true, 1])
  const sin = deudaTarjeta(t, [t], [], HOY)
  assert.deepEqual([sin.monto, sin.estado, sin.sinAvisos, sin.manuales], [1000n * M, 'capturado', true, 0])
  // Sin saldo capturado sigue sin captura.
  assert.equal(deudaTarjeta(mp(), [mp()], movs, HOY).estado, 'sinCaptura')
})

test('deudaTarjeta: un manual con cuentaId nunca activa posibleDebito y no se reparte', () => {
  const saldos = [{ mes: '2026-12', fecha: '2026-12-02', monto: '100' }]
  const n1 = tarjeta('n1', 'Nu', { saldos })
  const n2 = tarjeta('n2', 'Nu', { saldos })
  const movs = [manual({ fecha: '2026-12-05', cuentaId: 'n1', banco: 'Nu' })]
  const d1 = deudaTarjeta(n1, [n1, n2], movs, HOY)
  assert.deepEqual([d1.monto, d1.posibleDebito, d1.manuales], [1350n * M, false, 1])
  assert.equal(deudaTarjeta(n2, [n1, n2], movs, HOY).monto, 100n * M)
  // Una compra de Nu sin terminación (de lector) en la única tarjeta sí lo activa.
  assert.equal(deudaTarjeta(n1, [n1], [lector({ fecha: '2026-12-05' })], HOY).posibleDebito, true)
})

test('avisosParaMsi ofrece el manual de su tarjeta, también sin lector de banco', () => {
  const s = tarjeta('s', 'Santander')
  const movs = [manual({ fecha: '2026-12-05', cuentaId: 's', banco: 'Otro' }), manual({ fecha: '2026-12-05', cuentaId: 'otra' })]
  assert.deepEqual(avisosParaMsi(s, [s], movs, '2026-12-05', '1,250.00', new Set()).map((m) => m.cuentaId), ['s'])
})

// ---------------------------------------------------------------- validación y fila

test('gastoManualError', () => {
  const ok = { monto: '1250.50', comercio: 'Mercado Libre', cuentaId: 'mp', fecha: '2026-12-18', hoy: HOY }
  assert.equal(gastoManualError(ok), null)
  assert.equal(gastoManualError({ ...ok, monto: '$1,250.50' }), null)
  for (const monto of ['0', '', '-3', '1,5', '1.234', 'abc'])
    assert.match(gastoManualError({ ...ok, monto }), /mayor que 0/, monto)
  for (const comercio of ['', '   ', 'x'.repeat(61)])
    assert.equal(gastoManualError({ ...ok, comercio }), 'Escribe dónde compraste.')
  assert.equal(gastoManualError({ ...ok, comercio: ' ' + 'x'.repeat(60) + ' ' }), null)
  assert.equal(gastoManualError({ ...ok, cuentaId: '' }), 'Elige con qué pagaste.')
  for (const fecha of ['', '2026-13-01', '2026-02-30', '18/12/2026'])
    assert.equal(gastoManualError({ ...ok, fecha }), 'La fecha no es válida.', fecha)
  assert.equal(gastoManualError({ ...ok, fecha: '2026-12-19' }), 'La fecha no puede ser futura.')
  assert.equal(gastoManualError({ ...ok, nota: 'x'.repeat(201) }), 'La nota puede tener hasta 200 caracteres.')
})

test('categoriaDe sugiere la categoría por el comercio', () => {
  assert.equal(categoriaDe('Mercado Libre'), 'Compras en línea')
  assert.equal(categoriaDe('Tienda inventada'), 'Otros')
})

test('filaDelDueno: solo filas con delete del dueño', () => {
  const propia = ['read("user:u1")', 'update("user:u1")', 'delete("user:u1")']
  assert.equal(filaDelDueno({ $permissions: propia }, 'u1'), true)
  assert.equal(filaDelDueno({ $permissions: propia }, 'u2'), false)
  assert.equal(filaDelDueno({ $permissions: ['read("any")', 'delete("user:otro")'] }, 'u1'), false)
  assert.equal(filaDelDueno({ $permissions: ['read("any")'] }, 'u1'), false)
  assert.equal(filaDelDueno({}, 'u1'), false)
  assert.equal(filaDelDueno({ $permissions: 'delete("user:u1")' }, 'u1'), false)
  assert.equal(filaDelDueno({ $permissions: propia }, ''), false)
})

test('filaGastoManual arma la fila: columnas, payload, banco y medio de la cuenta', () => {
  const cuentas = [mp(), cuenta('c', 'BBVA Bancomer'), cuenta('h', 'Hey Banco')]
  const d = { monto: '$1,250.5', comercio: '  Mercado Libre ', categoria: 'Compras en línea', cuentaId: 'mp', fecha: '2026-12-18', nota: ' ' }
  const fila = filaGastoManual('id-1', d, cuentas, CAPTURADO)
  assert.deepEqual({ ...fila, payload: undefined }, { month: '2026-12', fecha: '2026-12-18', fuente: 'manual', estado: 'revisado', payload: undefined })
  assert.deepEqual(JSON.parse(fila.payload), {
    eventId: 'id-1',
    tipoMensaje: 'manual',
    fuente: 'manual',
    fuenteNombre: 'Anotado a mano',
    recibido: CAPTURADO,
    titulo: '',
    texto: '',
    manual: {
      monto: '1250.5',
      comercio: 'Mercado Libre',
      categoria: 'Compras en línea',
      cuentaId: 'mp',
      banco: 'Mercado Pago',
      medio: 'tarjeta',
      capturado: CAPTURADO,
    },
  })
  // Otra fecha: sin recibido (no se adelanta). Cuenta de débito: medio cuenta.
  const ayer = JSON.parse(filaGastoManual('id-2', { ...d, fecha: '2026-12-17', cuentaId: 'c', nota: 'Regalo' }, cuentas, CAPTURADO).payload)
  assert.equal(ayer.recibido, '')
  assert.deepEqual([ayer.manual.banco, ayer.manual.medio, ayer.manual.nota], ['BBVA', 'cuenta', 'Regalo'])
  // Un banco sin lector de avisos es Otro; una categoría fuera de la lista, sin categoría.
  const hey = JSON.parse(filaGastoManual('id-3', { ...d, cuentaId: 'h', categoria: 'Inventada' }, cuentas, CAPTURADO).payload)
  assert.deepEqual([hey.manual.banco, hey.manual.categoria], ['Otro', ''])
  // La fila se lee como el gasto que se anotó.
  const a = { id: 'id-1', month: fila.month, fecha: fila.fecha, fuente: fila.fuente, estado: 'revisado', payload: JSON.parse(fila.payload) }
  assert.deepEqual([leerAviso(a).tipo, leerAviso(a).monto, leerAviso(a).hora], ['gasto', 1250500000n, '12:00'])
})

test('filaGastoManual valida y nombra el error en español', () => {
  const cuentas = [mp()]
  const d = { monto: '10', comercio: 'X', categoria: '', cuentaId: 'mp', fecha: '2026-12-18' }
  assert.throws(() => filaGastoManual('i', { ...d, monto: '0' }, cuentas, CAPTURADO), /mayor que 0/)
  assert.throws(() => filaGastoManual('i', { ...d, cuentaId: 'nada' }, cuentas, CAPTURADO), /Elige con qué pagaste/)
  assert.throws(() => filaGastoManual('i', { ...d, fecha: '2026-12-19' }, cuentas, CAPTURADO), /futura/)
  // 05:00 UTC del 19 todavía es el 18 en México.
  assert.doesNotThrow(() => filaGastoManual('i', d, cuentas, '2026-12-19T05:00:00.000Z'))
})

test('filaGastoManual al editar conserva la hora de captura y lo demás del payload', () => {
  const previo = avisoManual({ id: 'g-e', fecha: '2026-12-18', recibido: CAPTURADO }).payload
  previo.otra = 'se queda'
  const d = { monto: '99', comercio: 'Otra Tienda', categoria: 'Comida', cuentaId: 'mp', fecha: '2026-12-17' }
  const fila = filaGastoManual('g-e', d, [mp()], '2026-12-20T18:00:00.000Z', previo)
  const p = JSON.parse(fila.payload)
  assert.equal(fila.month, '2026-12')
  assert.equal(p.otra, 'se queda')
  assert.equal(p.manual.capturado, CAPTURADO)
  // La fecha ya no es la de captura: sin recibido. De vuelta al 18: con recibido.
  assert.equal(p.recibido, '')
  assert.equal(JSON.parse(filaGastoManual('g-e', { ...d, fecha: '2026-12-18' }, [mp()], '2026-12-20T18:00:00.000Z', previo).payload).recibido, CAPTURADO)
  // La cuenta borrada se puede conservar al editar (con su banco y medio).
  const borrada = filaGastoManual('g-e', { ...d, cuentaId: 'mp' }, [], '2026-12-20T18:00:00.000Z', previo)
  assert.deepEqual(JSON.parse(borrada.payload).manual.banco, 'Mercado Pago')
  assert.throws(() => filaGastoManual('g-e', { ...d, cuentaId: 'otra' }, [], '2026-12-20T18:00:00.000Z', previo), /Elige con qué pagaste/)
})

// Una fila de Appwrite falsa (como la que devuelve createRow/getRow) leída como aviso.
const avisoDe = (id, fila) => ({ id, month: fila.month, fecha: fila.fecha, fuente: fila.fuente, estado: fila.estado, payload: JSON.parse(fila.payload) })

// Un Appwrite falso en memoria para `crearGasto`: `perdida` hace que la primera
// escritura se guarde pero su respuesta se pierda; `offline` hace fallar la lectura.
function appwriteFalso({ perdida = 0, offline = 0 } = {}) {
  const filas = new Map()
  const llamadas = []
  return {
    filas,
    llamadas,
    pasos: (id) => ({
      crear: async (fila) => {
        llamadas.push('crear')
        if (filas.has(id)) throw Object.assign(new Error('Document already exists'), { code: 409 })
        filas.set(id, avisoDe(id, fila))
        if (perdida-- > 0) throw new Error('Network request failed')
        return filas.get(id)
      },
      leer: async () => {
        llamadas.push('leer')
        if (offline-- > 0) throw new Error('Network request failed')
        return filas.get(id) ?? null
      },
      reescribir: async (cambio) => {
        llamadas.push('reescribir')
        const previa = filas.get(id)
        filas.set(id, { ...previa, month: cambio.month, fecha: cambio.fecha, payload: JSON.parse(cambio.payload) })
        return filas.get(id)
      },
      sinPermiso: (err) => err?.code === 401,
    }),
  }
}

test('crearGasto: un reintento con otros datos reescribe lo guardado y el aviso dice lo guardado', async () => {
  const cuentas = [mp()]
  const primero = { monto: '1,250.00', comercio: 'Tienda Demo', categoria: '', cuentaId: 'mp', fecha: '2026-12-18' }
  const falso = appwriteFalso({ perdida: 1, offline: 1 })
  // 1. Se escribe, pero la respuesta y la lectura se pierden: el diálogo muestra el error.
  await assert.rejects(crearGasto('g-r', primero, cuentas, CAPTURADO, falso.pasos('g-r')), /Network request failed/)
  assert.equal(falso.filas.get('g-r').payload.manual.monto, '1250.00')
  // 2. El dueño corrige el monto y reintenta: 409, la fila guardada es la vieja y se reescribe.
  const corregido = { ...primero, monto: '1,520.00', fecha: '2026-12-17', nota: 'Corregido' }
  const otraHora = '2026-12-18T19:30:00.000Z'
  const guardado = await crearGasto('g-r', corregido, cuentas, otraHora, falso.pasos('g-r'))
  assert.deepEqual(falso.llamadas, ['crear', 'leer', 'crear', 'leer', 'reescribir'])
  const fila = falso.filas.get('g-r')
  assert.equal(fila.payload.manual.monto, '1520.00')
  assert.equal(fila.payload.manual.nota, 'Corregido')
  assert.deepEqual([fila.fecha, fila.month], ['2026-12-17', '2026-12'])
  // Conserva la hora de captura del primer intento; otra fecha: sin recibido.
  assert.equal(fila.payload.manual.capturado, CAPTURADO)
  assert.equal(fila.payload.recibido, '')
  assert.deepEqual(guardado, fila)
  assert.equal(leerAviso(guardado).monto, 1520000000n)
  assert.equal(textoGastoAnotado(guardado), 'Gasto anotado: $1,520.00 MXN en Tienda Demo.')
})

test('crearGasto: un reintento con los mismos datos no reescribe', async () => {
  const cuentas = [mp()]
  const d = { monto: '$1,250.00', comercio: ' Tienda Demo ', categoria: 'Compras en línea', cuentaId: 'mp', fecha: '2026-12-18', nota: 'N' }
  const falso = appwriteFalso({ perdida: 1 })
  // Respuesta perdida, pero la lectura la encuentra: cuenta como guardado, sin reescribir.
  const guardado = await crearGasto('g-s', d, cuentas, CAPTURADO, falso.pasos('g-s'))
  assert.deepEqual(falso.llamadas, ['crear', 'leer'])
  assert.equal(guardado.payload.manual.monto, '1250.00')
  // Un 409 con los mismos datos (aunque el formato del monto o la hora cambien) tampoco reescribe.
  const otra = await crearGasto('g-s', { ...d, monto: '1250.00' }, cuentas, '2026-12-18T20:00:00.000Z', falso.pasos('g-s'))
  assert.deepEqual(falso.llamadas, ['crear', 'leer', 'crear', 'leer'])
  assert.deepEqual(otra, guardado)
  assert.equal(reescrituraTrasReintento(guardado, d, cuentas, '2026-12-18T20:00:00.000Z'), null)
  // Cambia solo la cuenta o la categoría: también se reescribe.
  const cambio = reescrituraTrasReintento(guardado, { ...d, categoria: 'Comida' }, cuentas, CAPTURADO)
  assert.equal(JSON.parse(cambio.payload).manual.categoria, 'Comida')
})

test('crearGasto: sin permiso lo dice; sin fila guardada devuelve el error original', async () => {
  const cuentas = [mp()]
  const d = { monto: '10', comercio: 'X', categoria: '', cuentaId: 'mp', fecha: '2026-12-18' }
  const base = appwriteFalso().pasos('g-p')
  await assert.rejects(
    crearGasto('g-p', d, cuentas, CAPTURADO, { ...base, crear: async () => { throw Object.assign(new Error('x'), { code: 401 }) } }),
    (e) => e.message === SIN_PERMISO_CREAR,
  )
  await assert.rejects(
    crearGasto('g-p', d, cuentas, CAPTURADO, { ...base, crear: async () => { throw new Error('Sin red') } }),
    /Sin red/,
  )
  // Un dato inválido no llega a escribir.
  const falso = appwriteFalso()
  await assert.rejects(crearGasto('g-p', { ...d, monto: '0' }, cuentas, CAPTURADO, falso.pasos('g-p')), /mayor que 0/)
  assert.deepEqual(falso.llamadas, [])
})

test('textoGastoAnotado: con lo guardado; null si no es un gasto a mano legible', () => {
  assert.equal(textoGastoAnotado(avisoManual({})), 'Gasto anotado: $1,250.00 MXN en Tienda Demo.')
  const danado = avisoManual({})
  danado.payload.manual.monto = 'mucho'
  assert.equal(textoGastoAnotado(danado), null)
  assert.equal(textoGastoAnotado({ ...avisoManual({}), fuente: 'nu', payload: { ...avisoManual({}).payload, manual: undefined } }), null)
})

test('textoGastosAnotados: uno, varios (cuántos y el último) o ninguno', () => {
  assert.equal(textoGastosAnotados([]), null)
  assert.equal(textoGastosAnotados([avisoManual({})]), 'Gasto anotado: $1,250.00 MXN en Tienda Demo.')
  const otro = avisoManual({ monto: '89.5', comercio: 'Café Demo' })
  assert.equal(
    textoGastosAnotados([avisoManual({}), avisoManual({}), otro]),
    'Anotaste 3 gastos. El último: $89.50 MXN en Café Demo.',
  )
  // El último ilegible: sin aviso, nunca una cifra de otro gasto.
  const danado = avisoManual({})
  danado.payload.manual.monto = 'mucho'
  assert.equal(textoGastosAnotados([avisoManual({}), danado]), null)
})

test('puedeAnotarGastos: solo con una tarjeta o una cuenta (los apartados no)', () => {
  assert.equal(puedeAnotarGastos([]), false)
  assert.equal(puedeAnotarGastos([{ ...cuenta('c', 'Nu'), tipo: 'apartado', madre: 'x' }]), false)
  assert.equal(puedeAnotarGastos([mp()]), true)
  assert.equal(puedeAnotarGastos([cuenta('c', 'BBVA')]), true)
})

test('siguienteGasto: «Guardar y anotar otro» conserva cuenta y fecha y vacía lo demás', () => {
  const d = { monto: '1,250.00', comercio: 'Tienda Demo', categoria: 'Compras en línea', cuentaId: 'mp', fecha: '2026-12-17', nota: 'N' }
  assert.deepEqual(siguienteGasto(d), { monto: '', comercio: '', categoria: '', cuentaId: 'mp', fecha: '2026-12-17', nota: '' })
  // No cambia lo que recibe.
  assert.equal(d.monto, '1,250.00')
})

test('formularioDeGasto: lo guardado para prellenar el diálogo', () => {
  assert.deepEqual(formularioDeGasto(avisoManual({ fecha: '2026-12-03', nota: 'N' })), {
    monto: '1250.00',
    comercio: 'Tienda Demo',
    categoria: 'Compras en línea',
    cuentaId: 'mp',
    fecha: '2026-12-03',
    nota: 'N',
    capturado: CAPTURADO,
  })
  assert.equal(formularioDeGasto(avisoNu('x', '2026-12-01')), null)
  assert.equal(normalizarMonto(formularioDeGasto(avisoManual()).monto), '1250.00')
})

// ---------------------------------------------------------------- servidor

const prefs = {
  rfc: 'XAXX010101000',
  regimen: '626',
  fechaAlta: '2026-01-01',
  finanzas: {
    cuentas: [
      { id: 'mp', nombre: 'MP Demo', institucion: 'Mercado Pago', tipo: 'tarjeta', corte: 7, limite: 18, saldos: [] },
      { id: 'hey', nombre: 'Hey Demo', institucion: 'Hey Banco', tipo: 'tarjeta', corte: 7, limite: 18, saldos: [] },
    ],
  },
}
const datos = (avisos) => ({ settings: readSettings(prefs), facturas: [], acuses: [], avisos, hoy: HOY })

test('panorama: el manual cuenta en gastos y tarjetas; sinDatos y soloManual con nota', () => {
  const p = panorama(datos([avisoManual({ fecha: '2026-12-03' })]), '2026-12')
  assert.equal(p.gastos, '$1,250.00')
  assert.deepEqual(p.porCategoria, [{ categoria: 'Compras en línea', monto: '$1,250.00' }])
  assert.deepEqual(p.topComercios, [{ comercio: 'Tienda Demo', monto: '$1,250.00', veces: 1 }])
  assert.deepEqual(
    p.tarjetas.map((t) => [t.nombre, t.monto, t.estado, t.sinDatos, t.soloManual]),
    [['MP Demo', '$1,250.00', 'estimado', false, true], ['Hey Demo', '$0.00', 'estimado', true, false]],
  )
  assert.ok(p.avisos.includes('MP Demo: solo compras anotadas a mano; puede faltar algo.'), p.avisos.join(' | '))
  assert.ok(p.avisos.includes('Hey Demo: sin monto; el banco no avisa compras y no hay pago anotado.'), p.avisos.join(' | '))
  // El manual no es un aviso del banco: no tapa la alerta de «sin avisos».
  assert.deepEqual(p.sinAvisos, [])
  const t = ejecutarHerramienta('panorama', { mes: '2026-12' }, datos([avisoManual({ fecha: '2026-12-03' })]))
  assert.equal(t.totalTarjetas, '$1,250.00')
})

test('telegram /tarjetas dice cuándo el monto es solo lo anotado a mano o no hay monto', () => {
  const texto = textoTarjetas(datos([avisoManual({ fecha: '2026-12-03' })]))
  assert.match(texto, /MP Demo: \$1,250\.00 \(solo lo anotado a mano\)/)
  assert.match(texto, /Hey Demo: sin monto \(el banco no avisa compras\)/)
})

test('consejero: la herramienta de movimientos marca las filas manuales', () => {
  const avisos = [avisoManual({ fecha: '2026-12-03' }), avisoNu('Compraste en OXXO con tu tarjeta por $100.00', '2026-12-04')]
  const r = ejecutarHerramienta('movimientos', { mes: '2026-12' }, datos(avisos))
  assert.deepEqual(r.filas.map((f) => [f.comercio, f.manual]), [['OXXO', undefined], ['Tienda Demo', true]])
  assert.equal('manual' in r.filas[0], false)
  assert.equal(r.suma.gasto, '$1,350.00')
})

test('cargarDatos: un manual propio entra; una fila ajena con read("any") no', async () => {
  const env = { endpoint: 'https://appwrite.test/v1', project: 'p1', key: 'k1', userId: 'u1' }
  const propia = ['read("user:u1")', 'update("user:u1")', 'delete("user:u1")']
  const fila = (a, permisos) => ({ $id: a.id, $permissions: permisos, month: a.month, fecha: a.fecha, fuente: a.fuente, estado: a.estado, payload: JSON.stringify(a.payload) })
  const movimientos = [
    fila(avisoManual({ id: 'propio', fecha: '2026-12-03' }), propia),
    fila(avisoManual({ id: 'ajeno', fecha: '2026-12-03', monto: '999999' }), ['read("any")', 'update("user:otro")', 'delete("user:otro")']),
    fila(avisoManual({ id: 'sin-permisos', fecha: '2026-12-03' }), undefined),
  ]
  const fetchImpl = async (url) => {
    const u = String(url)
    if (u.endsWith('/jwts')) return Response.json({ jwt: 'jwt' })
    if (u.endsWith('/prefs')) return Response.json(prefs)
    if (u.includes('/tables/movimientos/')) return Response.json({ rows: movimientos })
    return Response.json({ rows: [] })
  }
  const d = await cargarDatos(env, '2026-10', '2026-12', HOY, fetchImpl)
  assert.deepEqual(d.avisos.map((a) => a.id), ['propio'])
  assert.equal(panorama(d, '2026-12').gastos, '$1,250.00')
})

test('limiteDelGasto: el pago del periodo que contiene la fecha del gasto', () => {
  const t = { id: 't', nombre: 'Tarjeta Demo', institucion: 'Mercado Pago', tipo: 'tarjeta', corte: 7, limite: 18, saldos: [] }
  // Corte 7, límite 18: el 7 es del periodo que cierra ese día; el 8 ya es del siguiente.
  assert.equal(limiteDelGasto(t, '2026-12-07'), '2026-12-18')
  assert.equal(limiteDelGasto(t, '2026-12-08'), '2027-01-18')
  // Corte 13, límite 3: se paga el mes siguiente al corte.
  assert.equal(limiteDelGasto({ ...t, corte: 13, limite: 3 }, '2026-12-01'), '2027-01-03')
  // Tarjeta nueva (primer corte el 7 de enero): su primer periodo va del 8 de
  // diciembre al 7 de enero; lo de antes no entra en ningún pago.
  const nueva = { ...t, primerCorte: '2027-01' }
  assert.equal(limiteDelGasto(nueva, '2026-11-20'), null)
  assert.equal(limiteDelGasto(nueva, '2026-12-07'), null)
  assert.equal(limiteDelGasto(nueva, '2026-12-08'), '2027-01-18')
  assert.equal(limiteDelGasto(nueva, '2027-01-07'), '2027-01-18')
  assert.equal(antesDelPrimerCorte(nueva, '2026-12-07'), true)
  assert.equal(antesDelPrimerCorte(nueva, '2026-12-08'), false)
  assert.equal(antesDelPrimerCorte(t, '2026-11-20'), false)
  // Sin corte o límite, una cuenta o una fecha inválida: nada que decir.
  assert.equal(limiteDelGasto({ ...t, corte: undefined }, '2026-12-01'), null)
  assert.equal(limiteDelGasto({ ...t, tipo: 'cuenta' }, '2026-12-01'), null)
  assert.equal(limiteDelGasto(t, ''), null)
  assert.equal(antesDelPrimerCorte({ ...nueva, corte: undefined }, '2026-11-20'), false)
  assert.equal(antesDelPrimerCorte({ ...nueva, tipo: 'cuenta' }, '2026-11-20'), false)
})

test('limiteDelGasto dice el mismo pago que suma «Por pagar»; antes del primer corte, ninguno', () => {
  // Mercado Pago nueva: corte 7, límite 18, primer corte en enero de 2027.
  const t = mp({ primerCorte: '2027-01' })
  // El caso de la revisión: hoy 5 de diciembre, gasto de hoy.
  const hoy = '2026-12-05'
  const g = manual({ fecha: hoy })
  assert.equal(limiteDelGasto(t, hoy), null)
  assert.equal(antesDelPrimerCorte(t, hoy), true)
  assert.equal(aPagarEstimado(t, [g], hoy, true).manuales, 0)
  const [p] = proximosPagos([t], [g], hoy)
  assert.equal(p.soloManual, false)
  assert.match(AYUDA_ANTES_DEL_PRIMER_CORTE, /antes de tu primer corte/)
  // Cada día de noviembre a febrero: si el diálogo nombra un pago, el día de
  // ese corte «Por pagar» es ese pago y suma el gasto; si no, nunca lo suma.
  for (let d = Date.UTC(2026, 10, 1); d <= Date.UTC(2027, 1, 28); d += 86_400_000) {
    const fecha = new Date(d).toISOString().slice(0, 10)
    const gasto = manual({ fecha })
    const limite = limiteDelGasto(t, fecha)
    assert.equal(limite === null, antesDelPrimerCorte(t, fecha), fecha)
    if (limite !== null) {
      const r = aPagarEstimado(t, [gasto], corteQueContiene(7, fecha), true)
      assert.equal(r.periodo.fechaLimite, limite, fecha)
      assert.equal(r.manuales, 1, fecha)
      assert.equal(r.monto, 1250n * M, fecha)
    } else {
      for (const dia of [fecha, '2027-01-07', '2027-01-18'])
        assert.equal(aPagarEstimado(t, [gasto], dia < fecha ? fecha : dia, true).manuales, 0, fecha + ' ' + dia)
    }
  }
})

test('arnés visual: el gasto sembrado no lleva hora salvo el día 1 y «Por pagar» de Mercado Pago Demo es el que revisa capturas.mjs', async () => {
  const { avisos, preferencias } = await import('./visual/datos.mjs')
  const enMx = (ms) => new Date(ms - 6 * 3600_000).toISOString().slice(0, 10)
  // Cada día de un año, de madrugada (UTC, aún el día anterior en México) y a mediodía.
  for (let d = Date.UTC(2026, 11, 1); d < Date.UTC(2027, 11, 1); d += 86_400_000) {
    for (const hora of [3, 12]) {
      const hoy = new Date(d + hora * 3600_000)
      const hoyMx = enMx(hoy.getTime())
      const r = avisos(hoy).find((x) => x.$id === 'gasto-manual-demo')
      const pl = JSON.parse(r.payload)
      const caso = `${hoy.toISOString()} → ${r.fecha}`
      // Lleva hora solo si se anotó el día de su fecha (en México), y eso solo el día 1.
      const conHora = enMx(Date.parse(pl.manual.capturado)) === r.fecha
      assert.equal(pl.recibido !== '', conHora, caso)
      if (hoyMx.slice(0, 7) === r.month) assert.equal(conHora, hoyMx.endsWith('-01'), caso)
      assert.ok(r.fecha.startsWith(r.month), caso)
      // La cuenta de capturas.mjs: sin lo anotado para el corte, lo recién
      // anotado hoy ($1,300.00) y el sembrado ($640.00) si es del periodo.
      const mpDemo = preferencias(hoy).finanzas.cuentas.find((c) => c.id === 'tarjeta-mp-demo')
      if (hoyMx.slice(0, 7) !== r.month || antesDelPrimerCorte(mpDemo, hoyMx)) continue
      const { pagosCapturados: _, ...sinAnotado } = mpDemo
      const nuevo = { ...r, id: 'nuevo', fecha: hoyMx, payload: { ...pl, recibido: '', manual: { ...pl.manual, monto: '1300.00' } } }
      const movs = [leerAviso({ ...r, id: r.$id, payload: pl }), leerAviso(nuevo)]
      const esperado = antesDelPrimerCorte(mpDemo, r.fecha) ? 1300n * M : 1940n * M
      assert.equal(aPagarEstimado(sinAnotado, movs, hoyMx, true).monto, esperado, caso)
    }
  }
})

test('textoAnotarOtro: cambia en cada guardado, aunque el gasto sea idéntico', () => {
  assert.equal(textoAnotarOtro([]), '')
  const uno = textoAnotarOtro([avisoManual({ monto: '50', comercio: 'Tienda Demo' })])
  const dos = textoAnotarOtro([avisoManual({ monto: '50', comercio: 'Tienda Demo' }), avisoManual({ monto: '50', comercio: 'Tienda Demo' })])
  assert.equal(uno, 'Gasto anotado: $50.00 MXN en Tienda Demo.')
  assert.equal(dos, 'Anotaste 2 gastos. El último: $50.00 MXN en Tienda Demo.')
  assert.notEqual(uno, dos)
  // Lo guardado ilegible: se dice que se anotó y cuántos, sin cifras.
  const danado = avisoManual({})
  danado.payload.manual.monto = 'mucho'
  assert.equal(textoAnotarOtro([danado]), 'Gasto anotado.')
  assert.equal(textoAnotarOtro([avisoManual({}), danado]), 'Anotaste 2 gastos.')
})
