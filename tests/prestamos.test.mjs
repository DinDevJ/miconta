import assert from 'node:assert/strict'
import test from 'node:test'
import {
  conPagoMarcado,
  desligarAviso,
  diferenciaPago,
  direccionAviso,
  estadoPrestamo,
  fechaDelPago,
  ligarEntrega,
  ligarPago,
  payloadPrestamo,
  prestamoDelAviso,
  prestamoError,
  primerPagoSinMarcar,
  readPrestamo,
  sinPagoMarcado,
  tablaPagos,
} from '../src/prestamos.ts'
import { units } from '../src/model.ts'

const demo = { monto: '10000', tasa: '12', meses: 6, dia: 'ultimo', primerPago: '2027-01' }

test('tablaPagos reproduce la tabla de $10,000 al 12% a 6 meses', () => {
  const t = tablaPagos(demo)
  assert.deepEqual(t.map((f) => f.no), [1, 2, 3, 4, 5, 6])
  assert.deepEqual(t.map((f) => f.pago), ['1725.48', '1725.48', '1725.48', '1725.48', '1725.48', '1725.51'].map(units))
  assert.deepEqual(t.map((f) => f.interes), ['100', '83.75', '67.33', '50.75', '34', '17.08'].map(units))
  assert.deepEqual(t.map((f) => f.saldo), ['8374.52', '6732.79', '5074.64', '3399.91', '1708.43', '0'].map(units))
  assert.deepEqual(t.map((f) => f.fecha), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31', '2027-06-30'])
  const e = estadoPrestamo({ ...demo, id: 'p', persona: 'Préstamo demo', entregado: '2026-12-31', pagos: [], creada: '' }, '2026-12-31')
  assert.equal(e.total, units('10352.91'))
  assert.equal(e.intereses, units('352.91'))
  assert.equal(e.teDeben, units('10352.91'))
  assert.equal(e.porcentaje, 0)
  assert.deepEqual(e.atrasados, [])
  assert.equal(e.proximo.no, 1)
})

test('tablaPagos con tasa de 2 decimales y monto con centavos cierra en $0', () => {
  const t = tablaPagos({ monto: '25000.50', tasa: '7.25', meses: 9, dia: 'ultimo', primerPago: '2027-01' })
  assert.equal(t.length, 9)
  assert.equal(t.at(-1).saldo, 0n)
  // Cada saldo = saldo anterior + interés − pago, al centavo.
  let saldo = units('25000.50')
  for (const f of t) {
    saldo = saldo + f.interes - f.pago
    assert.equal(f.saldo, saldo)
    assert.equal(f.pago % 10000n, 0n)
  }
  assert.ok(t.slice(0, -1).every((f) => f.pago === t[0].pago))
})

test('tasa 0: pagos iguales hacia abajo y el último absorbe el resto', () => {
  const t = tablaPagos({ monto: '1000', tasa: '0', meses: 3, dia: 5, primerPago: '2027-01' })
  assert.deepEqual(t.map((f) => f.pago), ['333.33', '333.33', '333.34'].map(units))
  assert.ok(t.every((f) => f.interes === 0n))
  assert.equal(t[2].fecha, '2027-03-05')
  assert.equal(t[2].saldo, 0n)
})

test('un solo mes: el pago es el monto más un mes de interés', () => {
  const t = tablaPagos({ monto: '1000', tasa: '12', meses: 1, dia: 'ultimo', primerPago: '2027-01' })
  assert.deepEqual(t.map((f) => [f.pago, f.interes, f.saldo]), [[units('1010'), units('10'), 0n]])
})

test('fechaDelPago: último día en febrero bisiesto y día fijo', () => {
  assert.equal(fechaDelPago('2028-01', 'ultimo', 2), '2028-02-29')
  assert.equal(fechaDelPago('2027-01', 'ultimo', 2), '2027-02-28')
  assert.equal(fechaDelPago('2027-11', 'ultimo', 3), '2028-01-31')
  assert.equal(fechaDelPago('2027-01', 28, 2), '2027-02-28')
  assert.equal(fechaDelPago('2027-01', 1, 1), '2027-01-01')
  assert.equal(fechaDelPago('2027-01', 'ultimo', 13), '2028-01-31')
})

test('estadoPrestamo: atrasados, próximo, pagado y porcentaje', () => {
  const p = { ...demo, id: 'p', persona: 'Préstamo demo', entregado: '2026-12-15', creada: '',
    pagos: [{ no: 1, fecha: '2027-01-31', monto: '1725.48' }] }
  const e = estadoPrestamo(p, '2027-04-02')
  assert.deepEqual(e.atrasados.map((f) => f.no), [2, 3])
  assert.equal(e.proximo.no, 2)
  assert.equal(e.pagado, units('1725.48'))
  assert.equal(e.teDeben, units('8627.43'))
  assert.equal(e.porcentaje, 16)
  assert.equal(e.liquidado, false)
})

test('estadoPrestamo: un pago del día de hoy aún no está atrasado', () => {
  const p = { ...demo, id: 'p', persona: 'x', entregado: '2026-12-15', creada: '', pagos: [] }
  assert.deepEqual(estadoPrestamo(p, '2027-01-31').atrasados, [])
  assert.deepEqual(estadoPrestamo(p, '2027-02-01').atrasados.map((f) => f.no), [1])
})

test('estadoPrestamo: capturado tarde con varios vencidos sin marcar', () => {
  const p = { ...demo, id: 'p', persona: 'x', entregado: '2026-12-15', creada: '',
    pagos: [{ no: 2, fecha: '2027-03-01', monto: '1725.48' }] }
  const e = estadoPrestamo(p, '2027-05-10')
  assert.deepEqual(e.atrasados.map((f) => f.no), [1, 3, 4])
  assert.equal(e.proximo.no, 1)
})

test('estadoPrestamo: pagos menores o mayores al del mes', () => {
  const base = { ...demo, id: 'p', persona: 'x', entregado: '2026-12-15', creada: '' }
  const menos = estadoPrestamo({ ...base, pagos: [{ no: 1, fecha: '2027-01-31', monto: '1000' }] }, '2027-02-01')
  assert.equal(menos.teDeben, units('9352.91'))
  assert.equal(menos.liquidado, false)
  const mas = estadoPrestamo({ ...base, pagos: [{ no: 1, fecha: '2027-01-31', monto: '20000' }] }, '2027-02-01')
  assert.equal(mas.teDeben, 0n)
  assert.equal(mas.liquidado, true)
  assert.equal(mas.porcentaje, 100)
  assert.deepEqual(mas.atrasados, [])
  assert.equal(mas.proximo, null)
})

test('estadoPrestamo: suma marcada ≥ total → liquidado y teDeben 0', () => {
  const pagos = [1, 2, 3, 4, 5, 6].map((no) => ({ no, fecha: '2027-07-01', monto: '2000' }))
  const e = estadoPrestamo({ ...demo, id: 'p', persona: 'x', entregado: '2026-12-15', creada: '', pagos }, '2027-07-02')
  assert.equal(e.teDeben, 0n)
  assert.equal(e.liquidado, true)
  assert.equal(e.proximo, null)
  assert.equal(e.porcentaje, 100)
})

test('interesesPorAno cuenta el interés de los pagos marcados por año de su fecha marcada', () => {
  const p = { ...demo, primerPago: '2026-11', id: 'p', persona: 'x', entregado: '2026-10-15', creada: '',
    pagos: [{ no: 1, fecha: '2026-11-30', monto: '1725.48' }, { no: 2, fecha: '2027-01-03', monto: '1725.48' }] }
  assert.deepEqual(estadoPrestamo(p, '2027-01-05').interesesPorAno, [
    { ano: '2026', monto: units('100') },
    { ano: '2027', monto: units('83.75') },
  ])
})

test('diferenciaPago dice lo que falta o sobra', () => {
  const [f] = tablaPagos(demo)
  assert.equal(diferenciaPago(f, { no: 1, fecha: '2027-01-31', monto: '1725.48' }), null)
  assert.equal(diferenciaPago(f, { no: 1, fecha: '2027-01-31', monto: '1000' }), 'Pagaron $1,000.00 MXN; faltan $725.48 MXN')
  assert.equal(diferenciaPago(f, { no: 1, fecha: '2027-01-31', monto: '2000' }), 'Pagaron $2,000.00 MXN; $274.52 MXN de más')
})

test('conPagoMarcado reemplaza el mismo no y ordena; sinPagoMarcado lo quita', () => {
  let p = { ...demo, id: 'p', persona: 'x', entregado: '2026-12-15', creada: '', pagos: [] }
  p = conPagoMarcado(p, { no: 2, fecha: '2027-02-28', monto: '1725.48' })
  p = conPagoMarcado(p, { no: 1, fecha: '2027-01-31', monto: '1725.48' })
  p = conPagoMarcado(p, { no: 2, fecha: '2027-03-01', monto: '1700' })
  assert.deepEqual(p.pagos.map((x) => [x.no, x.monto]), [[1, '1725.48'], [2, '1700']])
  assert.deepEqual(sinPagoMarcado(p, 1).pagos.map((x) => x.no), [2])
  assert.deepEqual(p.pagos.map((x) => x.no), [1, 2])
})

test('prestamoError valida cada campo', () => {
  const ok = { persona: 'Préstamo demo', monto: '10000', entregado: '2026-12-31', tasa: '12', meses: 6, dia: 'ultimo', primerPago: '2027-01' }
  const cuentas = [
    { id: 'c1', nombre: 'Cuenta demo', institucion: 'Banco demo', tipo: 'cuenta', saldos: [] },
    { id: 't1', nombre: 'Tarjeta demo', institucion: 'Banco demo', tipo: 'tarjeta', saldos: [] },
  ]
  assert.equal(prestamoError(ok, []), null)
  assert.equal(prestamoError({ ...ok, monto: '$10,000.50' }, []), null)
  assert.equal(prestamoError({ ...ok, tasa: '6.75', dia: 28, primerPago: '2026-12' }, []), null)
  assert.equal(prestamoError({ ...ok, cuentaId: 'c1' }, cuentas), null)
  assert.equal(prestamoError({ ...ok, persona: ' ' }, []), 'Escribe a quién le prestaste.')
  assert.equal(prestamoError({ ...ok, persona: 'x'.repeat(81) }, []), 'El nombre puede tener hasta 80 caracteres.')
  assert.equal(prestamoError({ ...ok, monto: '0' }, []), 'El monto debe ser mayor que $0.')
  assert.equal(prestamoError({ ...ok, entregado: '2026-02-30' }, []), 'La fecha en que prestaste debe ser AAAA-MM-DD.')
  assert.equal(prestamoError({ ...ok, tasa: '100.5' }, []), 'La tasa debe ser de 0% a 100%, con hasta 2 decimales.')
  assert.equal(prestamoError({ ...ok, tasa: '6,75' }, []), 'La tasa debe ser de 0% a 100%, con hasta 2 decimales.')
  assert.equal(prestamoError({ ...ok, tasa: '6.755' }, []), 'La tasa debe ser de 0% a 100%, con hasta 2 decimales.')
  assert.equal(prestamoError({ ...ok, tasa: '100' }, []), null)
  assert.equal(prestamoError({ ...ok, meses: 121 }, []), 'El plazo debe ser de 1 a 120 meses.')
  assert.equal(prestamoError({ ...ok, meses: 0 }, []), 'El plazo debe ser de 1 a 120 meses.')
  assert.equal(prestamoError({ ...ok, dia: 30 }, []), 'El día de pago debe ser del 1 al 28 o el último del mes.')
  assert.equal(prestamoError({ ...ok, primerPago: '2027-13' }, []), 'El primer pago debe ser un mes AAAA-MM.')
  assert.equal(prestamoError({ ...ok, primerPago: '2026-11' }, []), 'El primer pago no puede ser antes del mes en que prestaste.')
  assert.equal(prestamoError({ ...ok, cuentaId: 'no-existe' }, []), 'Esa cuenta ya no existe; elige otra.')
  assert.equal(prestamoError({ ...ok, cuentaId: 't1' }, cuentas), 'El dinero sale de una cuenta, no de una tarjeta.')
  assert.equal(prestamoError({ ...ok, nota: 'x'.repeat(501) }, []), 'La nota puede tener hasta 500 caracteres.')
  assert.equal(prestamoError({ ...ok, meses: 2, pagos: [{ no: 3, fecha: '2027-03-31', monto: '1' }] }, []),
    'Ya marcaste el pago 3; el plazo no puede ser menor.')
  assert.equal(prestamoError({ ...ok, pagos: [{ no: 1, fecha: '2027-01-31', monto: '0' }] }, []),
    'El monto del pago 1 debe ser mayor que $0, con hasta 2 decimales.')
  assert.equal(prestamoError({ ...ok, pagos: [{ no: 1, fecha: 'ayer', monto: '10' }] }, []),
    'La fecha del pago 1 debe ser AAAA-MM-DD.')
})

test('readPrestamo tolera basura y payloadPrestamo no guarda id ni creada', () => {
  assert.equal(readPrestamo({ $id: 'x', creada: '2026', payload: '{roto' }), null)
  assert.equal(readPrestamo({ $id: 'x', payload: JSON.stringify({ persona: 'Préstamo demo' }) }), null)
  const p = readPrestamo({ $id: 'x', creada: '2026-12-31T00:00:00Z', payload: JSON.stringify({ persona: 'Préstamo demo', monto: '10000',
    entregado: '2026-12-31', tasa: '12', meses: 6, dia: 'ultimo', primerPago: '2027-01',
    pagos: [{ no: 9, fecha: 'x', monto: '1' }, { no: 1, fecha: '2027-01-31', monto: '1725.48' }] }) })
  assert.equal(p.id, 'x')
  assert.equal(p.creada, '2026-12-31T00:00:00Z')
  assert.deepEqual(p.pagos.map((x) => x.no), [1])
  assert.equal('id' in JSON.parse(payloadPrestamo(p)), false)
  assert.equal('creada' in JSON.parse(payloadPrestamo(p)), false)
  assert.deepEqual(readPrestamo({ $id: 'x', creada: p.creada, payload: payloadPrestamo(p) }), p)
})

test('readPrestamo recorta, conserva el último de un no repetido y la cuenta borrada', () => {
  const p = readPrestamo({ $id: 'x', payload: { persona: '  ' + 'a'.repeat(90), monto: '500', entregado: '2026-12-01',
    tasa: '0', meses: 3, dia: 15, primerPago: '2027-01', cuentaId: 'borrada', salidaId: 'mov1', nota: 'n'.repeat(600),
    pagos: [{ no: 2, fecha: '2027-02-15', monto: '100' }, { no: 2, fecha: '2027-02-16', monto: '166.66', movimientoId: 'm2' }] } })
  assert.equal(p.persona.length, 80)
  assert.equal(p.nota.length, 500)
  assert.equal(p.cuentaId, 'borrada')
  assert.equal(p.salidaId, 'mov1')
  assert.equal(p.creada, '')
  assert.deepEqual(p.pagos, [{ no: 2, fecha: '2027-02-16', monto: '166.66', movimientoId: 'm2' }])
})

test('readPrestamo descarta un día o tasa inválidos', () => {
  const base = { persona: 'Préstamo demo', monto: '500', entregado: '2026-12-01', tasa: '1', meses: 3, dia: 15, primerPago: '2027-01' }
  assert.equal(readPrestamo({ $id: 'x', payload: { ...base, dia: 31 } }), null)
  assert.equal(readPrestamo({ $id: 'x', payload: { ...base, tasa: '200' } }), null)
  assert.equal(readPrestamo({ $id: 'x', payload: { ...base, meses: 1.5 } }), null)
  assert.ok(readPrestamo({ $id: 'x', payload: base }))
})

test('tablaPagos con datos sin normalizar o fuera de rango da [] sin tronar', () => {
  assert.deepEqual(tablaPagos({ ...demo, monto: '$10,000' }), [])
  assert.deepEqual(tablaPagos({ ...demo, monto: '10,000' }), [])
  assert.deepEqual(tablaPagos({ ...demo, monto: '0' }), [])
  assert.deepEqual(tablaPagos({ ...demo, tasa: '6.755' }), [])
  assert.deepEqual(tablaPagos({ ...demo, tasa: '' }), [])
  assert.deepEqual(tablaPagos({ ...demo, dia: 30 }), [])
  assert.deepEqual(tablaPagos({ ...demo, primerPago: '2027-13' }), [])
  const p = { ...demo, monto: '$10,000', id: 'p', persona: 'x', entregado: '2026-12-15', creada: '', pagos: [] }
  assert.equal(estadoPrestamo(p, '2027-01-01').total, 0n)
})

test('prestamoError: cuentaId vacía es sin cuenta y un pago repetido se rechaza', () => {
  const ok = { persona: 'Préstamo demo', monto: '10000', entregado: '2026-12-31', tasa: '12', meses: 6, dia: 'ultimo', primerPago: '2027-01' }
  assert.equal(prestamoError({ ...ok, cuentaId: '' }, []), null)
  assert.equal(prestamoError({ ...ok, pagos: [
    { no: 1, fecha: '2027-01-31', monto: '100' }, { no: 1, fecha: '2027-02-01', monto: '200' },
  ] }, []), 'El pago 1 está marcado dos veces.')
})

test('payloadPrestamo guarda el monto normalizado y la fila se vuelve a leer', () => {
  const d = { persona: 'Préstamo demo', monto: '$10,000.50', entregado: '2026-12-31', tasa: '12', meses: 6, dia: 'ultimo',
    primerPago: '2027-01', cuentaId: '' }
  assert.equal(prestamoError(d, []), null)
  const json = JSON.parse(payloadPrestamo(d))
  assert.equal(json.monto, '10000.50')
  assert.equal('cuentaId' in json, false)
  assert.equal(readPrestamo({ $id: 'x', payload: payloadPrestamo(d) }).monto, '10000.50')
})

// ---------------------------------------------------------------- avisos ligados

const base = { ...demo, id: 'p', persona: 'Préstamo demo', entregado: '2026-12-15', creada: '', pagos: [] }
const mov = (extra) => ({
  id: 'a1', fecha: '2027-01-30', banco: 'BBVA', tipo: 'ingreso', monto: units('1725.48'), comercio: '', terminacion: '',
  categoria: '', origen: 'lector', texto: '', nota: '', ...extra,
})

test('direccionAviso: sentido del lector, si no por tipo; manual y cajita no', () => {
  assert.equal(direccionAviso(mov({ tipo: 'traspaso', sentido: 'sale' })), 'sale')
  assert.equal(direccionAviso(mov({ tipo: 'gasto', sentido: 'entra' })), 'entra')
  assert.equal(direccionAviso(mov({ tipo: 'gasto' })), 'sale')
  assert.equal(direccionAviso(mov({ tipo: 'ingreso' })), 'entra')
  assert.equal(direccionAviso(mov({ tipo: 'traspaso' })), null)
  assert.equal(direccionAviso(mov({ tipo: 'revisar' })), null)
  assert.equal(direccionAviso(mov({ tipo: 'ingreso', monto: null })), null)
  assert.equal(direccionAviso(mov({ tipo: 'ingreso', monto: 0n })), null)
  assert.equal(direccionAviso(mov({ tipo: 'gasto', manual: true, cuentaId: 'c' })), null)
  assert.equal(direccionAviso(mov({ tipo: 'cajita', clase: 'cajita', direccion: 'entrada' })), null)
  assert.equal(direccionAviso(mov({ tipo: 'ignorado', clase: 'cajita', sentido: 'sale' })), null)
})

test('direccionAviso: una compra con tarjeta de crédito no se liga; con débito sí', () => {
  assert.equal(direccionAviso(mov({ tipo: 'gasto', medio: 'tarjeta', clase: 'compra' })), null)
  assert.equal(direccionAviso(mov({ tipo: 'gasto', medio: 'tarjeta', clase: 'compra', terminacion: '1234' })), null)
  assert.equal(direccionAviso(mov({ tipo: 'gasto', medio: 'tarjeta', clase: 'compra', debito: true, sentido: 'sale' })), 'sale')
  assert.equal(direccionAviso(mov({ tipo: 'gasto', medio: 'cuenta', clase: 'transferencia', sentido: 'sale' })), 'sale')
})

test('ligarEntrega pone el aviso como la salida del préstamo', () => {
  const p = ligarEntrega(base, 'a9')
  assert.equal(p.salidaId, 'a9')
  assert.deepEqual(p.pagos, [])
  assert.equal(base.salidaId, undefined)
})

test('ligarPago marca el pago con la fecha y el monto del aviso', () => {
  const p = ligarPago(base, 1, mov({}), 'a1')
  assert.deepEqual(p.pagos, [{ no: 1, fecha: '2027-01-30', monto: '1725.48', movimientoId: 'a1' }])
  // Un monto distinto queda tal cual (la fila dice lo que falta) y con centavos exactos.
  const q = ligarPago(p, 2, mov({ id: 'a2', fecha: '2027-03-02', monto: units('1000.5') }), 'a2')
  assert.deepEqual(q.pagos.map((x) => [x.no, x.monto, x.movimientoId]), [[1, '1725.48', 'a1'], [2, '1000.50', 'a2']])
  assert.equal(diferenciaPago(tablaPagos(q)[1], q.pagos[1]), 'Pagaron $1,000.50 MXN; faltan $724.98 MXN')
  // El mismo aviso no queda en dos pagos: ligarlo a otro mueve la marca.
  const r = ligarPago(q, 3, mov({ id: 'a2', fecha: '2027-03-02', monto: units('1000.5') }), 'a2')
  assert.deepEqual(r.pagos.map((x) => [x.no, x.movimientoId]), [[1, 'a1'], [3, 'a2']])
  // Sin monto o con un número fuera del plazo no cambia nada.
  assert.equal(ligarPago(base, 1, mov({ monto: null }), 'a1'), base)
  assert.equal(ligarPago(base, 7, mov({}), 'a1'), base)
})

test('desligarAviso quita la entrega o el pago ligado y nada más', () => {
  let p = ligarEntrega(base, 's1')
  p = conPagoMarcado(p, { no: 1, fecha: '2027-01-31', monto: '1725.48' })
  p = ligarPago(p, 2, mov({ id: 'a2' }), 'a2')
  const sinPago = desligarAviso(p, 'a2')
  assert.equal(sinPago.salidaId, 's1')
  assert.deepEqual(sinPago.pagos.map((x) => x.no), [1])
  const sinSalida = desligarAviso(p, 's1')
  assert.equal('salidaId' in sinSalida, false)
  assert.deepEqual(sinSalida.pagos.map((x) => x.no), [1, 2])
  assert.deepEqual(desligarAviso(p, 'otro'), p)
})

test('primerPagoSinMarcar salta los marcados y da null si están todos', () => {
  assert.equal(primerPagoSinMarcar(base), 1)
  let p = conPagoMarcado(base, { no: 1, fecha: '2027-01-31', monto: '1725.48' })
  p = conPagoMarcado(p, { no: 3, fecha: '2027-03-31', monto: '1725.48' })
  assert.equal(primerPagoSinMarcar(p), 2)
  const todos = [1, 2, 3, 4, 5, 6].reduce((q, no) => conPagoMarcado(q, { no, fecha: '2027-07-01', monto: '1' }), base)
  assert.equal(primerPagoSinMarcar(todos), null)
})

test('prestamoDelAviso encuentra el préstamo que ya tiene el aviso', () => {
  const otro = { ...base, id: 'q', persona: 'Otro demo' }
  const p = ligarPago(ligarEntrega(base, 's1'), 2, mov({ id: 'a2' }), 'a2')
  assert.deepEqual(prestamoDelAviso([otro, p], 's1'), { prestamo: p, tipo: 'entrega' })
  assert.deepEqual(prestamoDelAviso([otro, p], 'a2'), { prestamo: p, tipo: 'pago', no: 2 })
  assert.equal(prestamoDelAviso([otro, p], 'a9'), null)
})
