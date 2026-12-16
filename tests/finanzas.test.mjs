import test from 'node:test'
import assert from 'node:assert/strict'
import {
  readFinanzas, cuentaError, saldoError, conSaldos, sinCuenta, saldoEn, resumen, evolucion, alcance,
  ultimoSaldo, agrupar, conCuenta, desdePrimerSaldo, editarCuenta, prefsConFinanzas,
  normalizarMonto, saldoCuentaError, CuentaBorrada, repartoError,
} from '../src/finanzas.ts'
import { readSettings } from '../src/settings.ts'

const M = 1000000n
const saldo = (mes, monto, fecha = mes + '-15') => ({ mes, fecha, monto })
const cuenta = (id, opts = {}) => ({
  id, nombre: opts.nombre ?? 'Cuenta ' + id, institucion: opts.institucion ?? '', tipo: opts.tipo ?? 'cuenta',
  ...(opts.madre ? { madre: opts.madre } : {}),
  ...(opts.impuestos ? { impuestos: true } : {}),
  saldos: opts.saldos ?? [],
})

test('readFinanzas tolera valores basura sin tronar', () => {
  for (const v of [undefined, null, 'x', 5, [], {}, { cuentas: 'x' }, { cuentas: [null, 3, 'a'] }])
    assert.deepEqual(readFinanzas(v), { cuentas: [] })
})

test('readFinanzas descarta cuentas sin id o nombre válidos, tipos raros y ids repetidos', () => {
  const f = readFinanzas({
    cuentas: [
      cuenta('a', { nombre: ' Nu ', institucion: ' Nu México ' }),
      { ...cuenta('a'), nombre: 'Repetida' },
      { ...cuenta(''), nombre: 'Sin id' },
      { ...cuenta('b'), nombre: '' },
      { ...cuenta('c'), nombre: 7 },
      { ...cuenta('d'), tipo: 'otro' },
      { ...cuenta('e'), nombre: 'x'.repeat(61) },
      { ...cuenta('f'), institucion: 5 },
      { ...cuenta('g'), saldos: 'x', impuestos: 'si' },
    ],
  })
  assert.deepEqual(f.cuentas.map((c) => c.id), ['a', 'e', 'f', 'g'])
  assert.equal(f.cuentas[0].nombre, 'Nu')
  assert.equal(f.cuentas[0].institucion, 'Nu México')
  assert.equal(f.cuentas[1].nombre, 'x'.repeat(60))
  assert.equal(f.cuentas[2].institucion, '')
  assert.deepEqual(f.cuentas[3].saldos, [])
  assert.equal('impuestos' in f.cuentas[3], false)
})

test('readFinanzas recorta a 60 un nombre o una institución larga sin perder los saldos', () => {
  const largo = 'Institución con un nombre larguísimo que pasa de sesenta letras sin duda'
  const f = readFinanzas({
    cuentas: [cuenta('a', { nombre: 'N'.repeat(70), institucion: largo, saldos: [saldo('2026-11', '100')] })],
  })
  assert.equal(f.cuentas.length, 1)
  assert.equal(f.cuentas[0].nombre, 'N'.repeat(60))
  assert.equal(f.cuentas[0].institucion, largo.slice(0, 60).trim())
  assert.deepEqual(f.cuentas[0].saldos, [saldo('2026-11', '100')])
})

test('readFinanzas conserva saldos de meses futuros; la vista no los usa antes de su mes', () => {
  const f = readFinanzas({
    cuentas: [cuenta('a', { saldos: [saldo('2026-11', '100'), saldo('2027-05', '99999')] })],
  })
  assert.deepEqual(f.cuentas[0].saldos.map((s) => s.mes), ['2026-11', '2027-05'])
  assert.deepEqual(ultimoSaldo(f.cuentas[0], '2026-12'), saldo('2026-11', '100'))
  assert.equal(resumen(f, '2026-12').total, 100n * M)
  assert.deepEqual(evolucion(f, ['2026-11', '2026-12']).map((e) => e.total), [100n * M, 100n * M])
  // Solo con un saldo futuro, la gráfica no tiene meses todavía.
  const futuro = { cuentas: [cuenta('a', { saldos: [saldo('2027-05', '1')] })] }
  assert.deepEqual(desdePrimerSaldo(futuro, ['2026-11', '2026-12']), [])
  // Guardar saldos de otro mes no borra el futuro.
  const g = conSaldos(f, '2026-12', '2026-12-15', { a: '150' }, '2026-12-15')
  assert.deepEqual(g.cuentas[0].saldos.map((s) => s.mes), ['2026-11', '2026-12', '2027-05'])
})

test('readFinanzas descarta saldos inválidos, deja uno por mes (fecha mayor) y los ordena', () => {
  const f = readFinanzas({
    cuentas: [
      cuenta('a', {
        saldos: [
          saldo('2026-06', '300.50', '2026-07-02'),
          saldo('2026-05', 'abc'),
          saldo('2026-13', '1'),
          saldo('2026-04', '-5'),
          saldo('2026-04', '1.234'),
          { mes: '2026-03', fecha: '2026-02-30', monto: '1' },
          { mes: '2026-03', monto: '1' },
          null,
          saldo('2026-05', '100', '2026-05-20'),
          saldo('2026-05', '200', '2026-05-28'),
          saldo('2026-05', '150', '2026-05-10'),
          saldo('2026-01', '0'),
        ],
      }),
    ],
  })
  assert.deepEqual(f.cuentas[0].saldos, [
    saldo('2026-01', '0'),
    saldo('2026-05', '200', '2026-05-28'),
    saldo('2026-06', '300.50', '2026-07-02'),
  ])
})

test('readFinanzas quita madre inexistente, que sea apartado o puesta en una cuenta', () => {
  const f = readFinanzas({
    cuentas: [
      cuenta('nu'),
      cuenta('caja', { tipo: 'apartado', madre: 'nu', impuestos: true }),
      cuenta('huerfano', { tipo: 'apartado', madre: 'no-existe' }),
      cuenta('nieto', { tipo: 'apartado', madre: 'caja' }),
      cuenta('bbva', { madre: 'nu' }),
    ],
  })
  const by = Object.fromEntries(f.cuentas.map((c) => [c.id, c]))
  assert.equal(by.caja.madre, 'nu')
  assert.equal(by.caja.impuestos, true)
  assert.equal('madre' in by.huerfano, false)
  assert.equal('madre' in by.nieto, false)
  assert.equal('madre' in by.bbva, false)
})

test('cuentaError valida nombre, institución, nombre repetido y madre', () => {
  const otras = [cuenta('nu', { nombre: 'Nu' }), cuenta('caja', { nombre: 'Cajita', tipo: 'apartado', madre: 'nu' })]
  const base = { nombre: 'BBVA nómina', institucion: 'BBVA', tipo: 'cuenta' }
  assert.equal(cuentaError(base, otras), null)
  assert.equal(cuentaError({ ...base, nombre: ' nu ' }, otras), 'Ya tienes una cuenta con ese nombre.')
  assert.equal(cuentaError({ ...base, nombre: '  ' }, otras), 'El nombre debe tener de 1 a 60 caracteres.')
  assert.equal(cuentaError({ ...base, nombre: 'x'.repeat(61) }, otras), 'El nombre debe tener de 1 a 60 caracteres.')
  assert.equal(cuentaError({ ...base, institucion: 'x'.repeat(61) }, otras), 'La institución debe tener hasta 60 caracteres.')
  assert.equal(cuentaError({ ...base, tipo: 'otro' }, otras), 'Elige si es cuenta, apartado o tarjeta.')
  assert.equal(cuentaError({ ...base, madre: 'nu' }, otras), 'Solo un apartado puede tener cuenta madre.')
  const apartado = { ...base, tipo: 'apartado' }
  assert.equal(cuentaError({ ...apartado, madre: 'nu' }, otras), null)
  assert.equal(cuentaError({ ...apartado, madre: 'caja' }, otras), 'La cuenta madre debe ser una cuenta, no un apartado.')
  assert.equal(cuentaError({ ...apartado, madre: 'otra' }, otras), 'La cuenta madre debe ser una cuenta, no un apartado.')
})

test('saldoError acepta pesos sin signo con hasta 2 decimales', () => {
  for (const ok of ['0', '1500', '1500.5', '1500.55', '123456789012345']) assert.equal(saldoError(ok), null, ok)
  for (const bad of ['', 'abc', '-1', '1.234', '1,500', '1234567890123456', ' 1'])
    assert.equal(saldoError(bad), 'El saldo debe ser un número sin signo con hasta 2 decimales.', bad)
})

test('conSaldos rechaza meses futuros', () => {
  const f = { cuentas: [cuenta('a')] }
  assert.throws(() => conSaldos(f, '2027-01', '2026-12-15', { a: '1' }, '2026-12-15'), {
    message: 'No puedes capturar saldos de meses futuros.',
  })
  assert.doesNotThrow(() => conSaldos(f, '2026-12', '2026-12-15', { a: '1' }, '2026-12-15'))
})

test('conSaldos reemplaza el saldo del mes, deja sin cambio los vacíos y no muta', () => {
  const f = {
    cuentas: [
      cuenta('a', { saldos: [saldo('2026-10', '10'), saldo('2026-12', '50')] }),
      cuenta('b', { saldos: [saldo('2026-11', '20')] }),
      cuenta('c'),
    ],
  }
  const copia = structuredClone(f)
  const g = conSaldos(f, '2026-11', '2026-12-15', { a: '700', b: ' ', c: '0', zz: '9' }, '2026-12-15')
  assert.deepEqual(f, copia)
  assert.deepEqual(g.cuentas[0].saldos, [
    saldo('2026-10', '10'),
    { mes: '2026-11', fecha: '2026-12-15', monto: '700' },
    saldo('2026-12', '50'),
  ])
  assert.deepEqual(g.cuentas[1].saldos, [saldo('2026-11', '20')])
  assert.deepEqual(g.cuentas[2].saldos, [{ mes: '2026-11', fecha: '2026-12-15', monto: '0' }])
  const h = conSaldos(g, '2026-11', '2026-12-16', { a: '800.5' }, '2026-12-16')
  assert.deepEqual(h.cuentas[0].saldos[1], { mes: '2026-11', fecha: '2026-12-16', monto: '800.5' })
  assert.equal(h.cuentas[0].saldos.length, 3)
})

test('conSaldos rechaza montos inválidos', () => {
  const f = { cuentas: [cuenta('a')] }
  assert.throws(() => conSaldos(f, '2026-11', '2026-12-15', { a: '-3' }, '2026-12-15'), {
    message: 'El saldo de Cuenta a debe ser un número sin signo con hasta 2 decimales, como 1,000.50.',
  })
})

test('normalizarMonto quita $, comas de miles y espacios', () => {
  assert.equal(normalizarMonto('1,000'), '1000')
  assert.equal(normalizarMonto('1,000.50'), '1000.50')
  assert.equal(normalizarMonto('$1,000'), '1000')
  assert.equal(normalizarMonto(' 1000 '), '1000')
  assert.equal(normalizarMonto('$ 12,345,678.9'), '12345678.9')
  assert.equal(normalizarMonto(''), '')
  // Una coma que no separa miles se deja: saldoError la rechaza.
  assert.equal(normalizarMonto('1,5'), '1,5')
  assert.equal(normalizarMonto('10,00,000'), '10,00,000')
  assert.notEqual(saldoError(normalizarMonto('1,5')), null)
})

test('saldoCuentaError nombra la cuenta y acepta vacío o montos con formato', () => {
  assert.equal(saldoCuentaError('Nu', ''), null)
  assert.equal(saldoCuentaError('Nu', '  '), null)
  assert.equal(saldoCuentaError('Nu', '$1,000.50'), null)
  assert.equal(
    saldoCuentaError('Nu', '-3'),
    'El saldo de Nu debe ser un número sin signo con hasta 2 decimales, como 1,000.50.',
  )
})

test('conSaldos guarda los montos con formato ya normalizados', () => {
  const f = { cuentas: [cuenta('a'), cuenta('b'), cuenta('c'), cuenta('d')] }
  const g = conSaldos(f, '2026-12', '2026-12-15', { a: '1,000', b: '1,000.50', c: '$1,000', d: ' 1000 ' }, '2026-12-15')
  assert.deepEqual(g.cuentas.map((c) => c.saldos[0].monto), ['1000', '1000.50', '1000', '1000'])
})

test('sinCuenta borra la cuenta con su historial y deja huérfanos sus apartados', () => {
  const f = {
    cuentas: [
      cuenta('nu', { saldos: [saldo('2026-11', '1')] }),
      cuenta('caja', { tipo: 'apartado', madre: 'nu' }),
      cuenta('otra', { tipo: 'apartado', madre: 'bbva' }),
      cuenta('bbva'),
    ],
  }
  const g = sinCuenta(f, 'nu')
  assert.deepEqual(g.cuentas.map((c) => c.id), ['caja', 'otra', 'bbva'])
  assert.equal('madre' in g.cuentas[0], false)
  assert.equal(g.cuentas[1].madre, 'bbva')
  assert.equal(f.cuentas.length, 4)
})

test('saldoEn arrastra el último saldo y es null antes del primero', () => {
  const c = cuenta('a', { saldos: [saldo('2026-03', '100.5'), saldo('2026-06', '0')] })
  assert.equal(saldoEn(c, '2026-02'), null)
  assert.equal(saldoEn(c, '2026-03'), 100n * M + 500000n)
  assert.equal(saldoEn(c, '2026-05'), 100n * M + 500000n)
  assert.equal(saldoEn(c, '2026-06'), 0n)
  assert.equal(saldoEn(c, '2027-01'), 0n)
  assert.equal(saldoEn(cuenta('b'), '2026-06'), null)
})

test('resumen separa apartados e impuestos y cuenta las cuentas sin saldo', () => {
  const f = {
    cuentas: [
      cuenta('nu', { saldos: [saldo('2026-11', '1000')] }),
      cuenta('caja', { tipo: 'apartado', madre: 'nu', impuestos: true, saldos: [saldo('2026-11', '500')] }),
      cuenta('nueva', { saldos: [saldo('2026-12', '9')] }),
    ],
  }
  assert.deepEqual(resumen(f, '2026-11'), { total: 1500n * M, apartados: 500n * M, impuestos: 500n * M, sinSaldo: 1 })
  assert.deepEqual(resumen(f, '2026-12'), { total: 1509n * M, apartados: 500n * M, impuestos: 500n * M, sinSaldo: 0 })
  assert.deepEqual(resumen({ cuentas: [] }, '2026-12'), { total: 0n, apartados: 0n, impuestos: 0n, sinSaldo: 0 })
})

test('evolucion arrastra huecos y una cuenta no suma antes de su primer saldo', () => {
  const f = {
    cuentas: [
      cuenta('a', { saldos: [saldo('2026-01', '100'), saldo('2026-03', '300')] }),
      cuenta('b', { saldos: [saldo('2026-02', '50')] }),
    ],
  }
  assert.deepEqual(evolucion(f, ['2025-12', '2026-01', '2026-02', '2026-03', '2026-04']), [
    { mes: '2025-12', total: 0n },
    { mes: '2026-01', total: 100n * M },
    { mes: '2026-02', total: 150n * M },
    { mes: '2026-03', total: 350n * M },
    { mes: '2026-04', total: 350n * M },
  ])
})

test('alcance compara lo apartado para impuestos con el próximo pago', () => {
  assert.deepEqual(alcance(500n * M, 400n * M), { tono: 'bien', texto: 'Te alcanza' })
  assert.deepEqual(alcance(400n * M, 400n * M), { tono: 'bien', texto: 'Te alcanza' })
  assert.deepEqual(alcance(300n * M, 400n * M), { tono: 'falta', texto: 'Te faltan $100.00 MXN' })
  assert.deepEqual(alcance(300n * M, null), { tono: null, texto: '' })
})

test('readSettings lee finanzas con valor inicial vacío', () => {
  assert.deepEqual(readSettings({}).finanzas, { cuentas: [] })
  assert.deepEqual(readSettings({ finanzas: 'x' }).finanzas, { cuentas: [] })
  const f = { cuentas: [cuenta('nu', { nombre: 'Nu', saldos: [saldo('2026-11', '10')] })] }
  assert.deepEqual(readSettings({ finanzas: f }).finanzas, f)
})

test('ultimoSaldo da el saldo más reciente hasta el mes, con su fecha', () => {
  const c = cuenta('a', { saldos: [saldo('2026-01', '10', '2026-02-03'), saldo('2026-03', '30')] })
  assert.equal(ultimoSaldo(c, '2025-12'), null)
  assert.deepEqual(ultimoSaldo(c, '2026-02'), saldo('2026-01', '10', '2026-02-03'))
  assert.deepEqual(ultimoSaldo(c, '2026-12'), saldo('2026-03', '30'))
  assert.equal(saldoEn(c, '2026-02'), 10n * M)
})

test('agrupar pone cada apartado bajo su cuenta madre y deja sueltos los demás', () => {
  const f = {
    cuentas: [
      cuenta('caja', { tipo: 'apartado', madre: 'nu' }),
      cuenta('nu'),
      cuenta('suelto', { tipo: 'apartado' }),
      cuenta('bbva'),
      cuenta('caja2', { tipo: 'apartado', madre: 'nu' }),
      cuenta('huerfano', { tipo: 'apartado', madre: 'no-existe' }),
    ],
  }
  assert.deepEqual(
    agrupar(f.cuentas).map((g) => [g.cuenta.id, g.apartados.map((a) => a.id)]),
    [['nu', ['caja', 'caja2']], ['suelto', []], ['bbva', []], ['huerfano', []]],
  )
})

const datos = (o = {}) => ({ nombre: 'Nu', institucion: 'Nu México', tipo: 'cuenta', ...o })

test('conCuenta agrega una cuenta limpia y sin saldos', () => {
  const f = conCuenta({ cuentas: [] }, 'a', datos({ nombre: '  Nu ', institucion: ' Nu México ', madre: 'x', impuestos: true }))
  assert.deepEqual(f.cuentas, [
    { id: 'a', nombre: 'Nu', institucion: 'Nu México', tipo: 'cuenta', impuestos: true, saldos: [] },
  ])
})

test('conCuenta edita conservando saldos y valida con cuentaError', () => {
  const inicial = {
    cuentas: [cuenta('a', { nombre: 'Nu', saldos: [saldo('2026-01', '5')] }), cuenta('b', { nombre: 'BBVA' })],
  }
  const f = conCuenta(inicial, 'b', datos({ nombre: 'Caja', tipo: 'apartado', madre: 'a' }))
  assert.deepEqual(f.cuentas[1], { id: 'b', nombre: 'Caja', institucion: 'Nu México', tipo: 'apartado', madre: 'a', saldos: [] })
  assert.deepEqual(conCuenta(inicial, 'a', datos({ nombre: 'Nu 2' })).cuentas[0].saldos, [saldo('2026-01', '5')])
  // Su propio nombre no cuenta como repetido; el de otra sí.
  assert.equal(conCuenta(inicial, 'a', datos({ nombre: 'nu' })).cuentas[0].nombre, 'nu')
  assert.throws(() => conCuenta(inicial, 'a', datos({ nombre: 'bbva' })), /Ya tienes una cuenta con ese nombre/)
  assert.throws(() => conCuenta(inicial, 'c', datos({ nombre: '' })), /El nombre/)
  assert.equal(inicial.cuentas[1].nombre, 'BBVA')
})

test('conCuenta no convierte en apartado una cuenta que tiene apartados', () => {
  const inicial = { cuentas: [cuenta('a'), cuenta('b', { tipo: 'apartado', madre: 'a' })] }
  assert.throws(() => conCuenta(inicial, 'a', datos({ tipo: 'apartado' })), /tiene apartados/)
})

test('desdePrimerSaldo quita los meses anteriores al primer saldo de cualquier cuenta', () => {
  const meses = ['2026-08', '2026-09', '2026-10', '2026-11']
  assert.deepEqual(desdePrimerSaldo({ cuentas: [cuenta('a')] }, meses), [])
  const f = { cuentas: [cuenta('a', { saldos: [saldo('2026-10', '1')] }), cuenta('b', { saldos: [saldo('2026-09', '1')] })] }
  assert.deepEqual(desdePrimerSaldo(f, meses), ['2026-09', '2026-10', '2026-11'])
  const viejo = { cuentas: [cuenta('a', { saldos: [saldo('2025-01', '1')] })] }
  assert.deepEqual(desdePrimerSaldo(viejo, meses), meses)
})

test('prefsConFinanzas aplica el cambio sobre lo último guardado, no sobre una copia vieja', () => {
  // Pestaña A abrió con estos datos; desde el celular (B) se capturaron saldos.
  const viejo = { cuentas: [cuenta('a', { nombre: 'Cuenta Demo', saldos: [saldo('2026-12', '24750.00')] })] }
  const guardado = {
    rfc: 'XAXX010101000',
    lineas: ['Web'],
    finanzas: conSaldos(viejo, '2026-12', '2026-12-15', { a: '41000' }, '2026-12-15'),
  }
  const agregar = (f) => conCuenta(f, 'mp', datos({ nombre: 'Mercado Pago', institucion: '' }))
  const prefs = prefsConFinanzas(guardado, agregar)
  assert.deepEqual(prefs.finanzas.cuentas.map((c) => [c.nombre, c.saldos.map((s) => s.monto)]), [
    ['Cuenta Demo', ['41000']],
    ['Mercado Pago', []],
  ])
  // Las demás claves de prefs se conservan y lo guardado no se muta.
  assert.equal(prefs.rfc, 'XAXX010101000')
  assert.deepEqual(prefs.lineas, ['Web'])
  assert.equal(guardado.finanzas.cuentas.length, 1)
  // Prefs vacías o basura empiezan sin cuentas.
  assert.deepEqual(prefsConFinanzas(null, (f) => f), { finanzas: { cuentas: [] } })
  assert.deepEqual(prefsConFinanzas({ finanzas: 'x' }, (f) => f).finanzas, { cuentas: [] })
})

test('editarCuenta no revive una cuenta que otra sesión ya borró', () => {
  const f = { cuentas: [cuenta('a', { nombre: 'Nu', saldos: [saldo('2026-01', '5')] })] }
  assert.deepEqual(editarCuenta(f, 'a', datos({ nombre: 'Nu 2' })).cuentas[0].saldos, [saldo('2026-01', '5')])
  assert.throws(() => editarCuenta(f, 'b', datos({ nombre: 'BBVA' })), (e) =>
    e instanceof CuentaBorrada && e.message === 'Esta cuenta se borró en otra sesión; ya actualicé la lista.')
})

test('editar sin cambios una cuenta guardada con nombre repetido no falla', () => {
  // Dos sesiones guardaron «Nu» y «nu»; editar cualquiera sin cambiar el nombre se permite.
  const f = { cuentas: [cuenta('a', { nombre: 'Nu' }), cuenta('b', { nombre: 'nu' })] }
  assert.equal(editarCuenta(f, 'b', datos({ nombre: 'nu', institucion: '' })).cuentas[1].nombre, 'nu')
  assert.equal(cuentaError({ nombre: 'nu', institucion: '', tipo: 'cuenta' }, [f.cuentas[0]], 'nu'), null)
  // Cambiarlo a otro nombre repetido sigue sin permitirse.
  const g = { cuentas: [...f.cuentas, cuenta('c', { nombre: 'BBVA' })] }
  assert.throws(() => editarCuenta(g, 'b', datos({ nombre: 'bbva' })), /Ya tienes una cuenta con ese nombre/)
})

test('readFinanzas conserva una tarjeta con sus campos y descarta los inválidos sin perder la cuenta', () => {
  const f = readFinanzas({
    cuentas: [
      { ...cuenta('t', { tipo: 'tarjeta' }), terminacion: '1234', corte: 13, limite: 3 },
      { ...cuenta('u', { tipo: 'tarjeta' }), terminacion: '12', corte: 40, limite: 0 },
      { ...cuenta('v'), terminacion: '1234', corte: 13 },
    ],
  })
  assert.deepEqual(f.cuentas.map((c) => c.id), ['t', 'u', 'v'])
  assert.deepEqual([f.cuentas[0].terminacion, f.cuentas[0].corte, f.cuentas[0].limite], ['1234', 13, 3])
  assert.equal(f.cuentas[1].tipo, 'tarjeta')
  assert.deepEqual([f.cuentas[1].terminacion, f.cuentas[1].corte, f.cuentas[1].limite], [undefined, undefined, undefined])
  assert.equal(f.cuentas[2].terminacion, undefined)
  assert.equal(f.cuentas[2].corte, undefined)
})

test('readFinanzas deja solo una cuenta de operación y valida el reparto', () => {
  const f = readFinanzas({
    cuentas: [{ ...cuenta('a'), operacion: true }, { ...cuenta('b'), operacion: true }],
    reparto: [{ cuentaId: 'a', porcentaje: 40 }, { cuentaId: 'b', porcentaje: 60 }],
  })
  assert.deepEqual(f.cuentas.map((c) => c.operacion), [true, undefined])
  assert.equal(f.reparto.length, 2)
  assert.equal(readFinanzas({ cuentas: [cuenta('a')], reparto: [{ cuentaId: 'a', porcentaje: 90 }] }).reparto, undefined)
})

test('cuentaError valida los campos de tarjeta y la cuenta de operación', () => {
  const t = { nombre: 'Nu crédito', institucion: 'Nu', tipo: 'tarjeta', terminacion: '1234', corte: 13, limite: 3 }
  assert.equal(cuentaError(t, []), null)
  assert.match(cuentaError({ ...t, terminacion: '12' }, []), /4 dígitos/)
  assert.match(cuentaError({ ...t, corte: 32 }, []), /corte/)
  assert.match(cuentaError({ ...t, limite: 0 }, []), /límite/)
  assert.match(cuentaError({ ...t, tipo: 'cuenta' }, []), /solo de tarjetas/)
  const op = { nombre: 'Principal', institucion: '', tipo: 'cuenta', operacion: true }
  assert.equal(cuentaError(op, []), null)
  assert.match(cuentaError({ ...op, nombre: 'Otra' }, [{ ...cuenta('x'), operacion: true }]), /operación/)
})

test('repartoError exige enteros que sumen 100 sobre cuentas existentes', () => {
  const cs = [cuenta('a'), cuenta('b')]
  assert.equal(repartoError([{ cuentaId: 'a', porcentaje: 40 }, { cuentaId: 'b', porcentaje: 60 }], cs), null)
  assert.equal(repartoError([{ cuentaId: 'a', porcentaje: 40 }, { cuentaId: 'b', porcentaje: 50 }], cs), 'Los porcentajes deben sumar 100.')
  assert.match(repartoError([{ cuentaId: 'z', porcentaje: 100 }], cs), /no existe/)
  assert.match(repartoError([{ cuentaId: 'a', porcentaje: 50.5 }, { cuentaId: 'b', porcentaje: 49.5 }], cs), /entero/)
})

test('sinCuenta descarta el reparto que usaba la cuenta borrada', () => {
  const f = { cuentas: [cuenta('a'), cuenta('b')], reparto: [{ cuentaId: 'a', porcentaje: 100 }] }
  assert.equal(sinCuenta(f, 'b').reparto.length, 1)
  assert.equal(sinCuenta(f, 'a').reparto, undefined)
})

test('resumen no cuenta las tarjetas ni como saldo ni como cuenta sin saldo', async () => {
  const { resumen } = await import('../src/finanzas.ts')
  const f = { cuentas: [
    { id: 'a', nombre: 'A', institucion: '', tipo: 'cuenta', saldos: [{ mes: '2026-12', fecha: '2026-12-01', monto: '100' }] },
    { id: 't', nombre: 'T', institucion: '', tipo: 'tarjeta', saldos: [] },
  ] }
  assert.deepEqual(resumen(f, '2026-12'), { total: 100000000n, apartados: 0n, impuestos: 0n, sinSaldo: 0 })
})

// ---- Revisión final (UI): F26
import { avisoBorrar, conCuenta as conCuentaF26 } from '../src/finanzas.ts'

test('avisoBorrar avisa que se quita el reparto si la cuenta estaba en él', () => {
  const f = {
    cuentas: [
      { id: 'a', nombre: 'Ahorro', institucion: 'Nu', tipo: 'cuenta', saldos: [] },
      { id: 'b', nombre: 'Operación', institucion: 'BBVA', tipo: 'cuenta', saldos: [] },
    ],
    reparto: [{ cuentaId: 'a', porcentaje: 40 }, { cuentaId: 'b', porcentaje: 60 }],
  }
  assert.match(avisoBorrar(f, f.cuentas[0], 0), /reparto/)
  assert.match(avisoBorrar(f, f.cuentas[0], 2), /Sus apartados se quedan/)
  const sinReparto = { cuentas: f.cuentas }
  assert.doesNotMatch(avisoBorrar(sinReparto, f.cuentas[0], 0), /reparto/)
  assert.equal(avisoBorrar(sinReparto, f.cuentas[0], 0), '¿Borrar Ahorro? También se borra su historial de saldos.')
})

test('conCuenta no deja convertir en tarjeta una cuenta que está en el reparto', () => {
  const f = {
    cuentas: [
      { id: 'a', nombre: 'Ahorro', institucion: 'Nu', tipo: 'cuenta', saldos: [] },
      { id: 'b', nombre: 'Operación', institucion: 'BBVA', tipo: 'cuenta', saldos: [] },
    ],
    reparto: [{ cuentaId: 'a', porcentaje: 40 }, { cuentaId: 'b', porcentaje: 60 }],
  }
  assert.throws(
    () => conCuentaF26(f, 'a', { nombre: 'Ahorro', institucion: 'Nu', tipo: 'tarjeta', corte: 20, limite: 10 }),
    /reparto/,
  )
  // Sin reparto, o fuera de él, sí se puede.
  assert.equal(conCuentaF26({ cuentas: f.cuentas }, 'a', { nombre: 'Ahorro', institucion: 'Nu', tipo: 'tarjeta' }).cuentas[0].tipo, 'tarjeta')
  // Editar otra cosa de una cuenta del reparto sigue funcionando.
  assert.equal(conCuentaF26(f, 'a', { nombre: 'Ahorro 2', institucion: 'Nu', tipo: 'cuenta' }).cuentas[0].nombre, 'Ahorro 2')
})
