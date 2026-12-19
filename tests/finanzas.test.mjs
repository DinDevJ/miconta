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

// ---- Paso 6, entrega 1: rendimiento, compras a meses, cambio de tipo y cajitas de Nu
import {
  normalizarRendimiento, msiError, conMsi, sinMsi, pierdeHistorial, fechaBase, esCajitaNu, madreDe,
} from '../src/finanzas.ts'
import { units } from '../src/model.ts'

const base = () => ({
  cuentas: [
    { id: 'n', nombre: 'Nu Débito', institucion: 'Nu', tipo: 'cuenta', saldos: [] },
    { id: 'c', nombre: 'Cajita', institucion: 'Nu', tipo: 'apartado', rendimiento: 13, saldos: [] },
    { id: 't', nombre: 'Crédito', institucion: 'BBVA', tipo: 'tarjeta', corte: 13, limite: 3, saldos: [] },
  ],
})
const msiValida = (o = {}) => ({
  concepto: 'Laptop', monto: '12000.00', meses: 12, fecha: '2026-11-20', primerMes: '2026-12', ...o,
})

test('readFinanzas conserva rendimiento y msi válidos y descarta los malos', () => {
  const f = readFinanzas({ cuentas: [
    { id: 'c', nombre: 'Cajita', institucion: 'Nu', tipo: 'apartado', rendimiento: 13, saldos: [] },
    { id: 'x', nombre: 'Mala', tipo: 'cuenta', rendimiento: 0, saldos: [] },
    { id: 't', nombre: 'Crédito', tipo: 'tarjeta', rendimiento: 5, msi: [
      { id: 'm1', concepto: 'Laptop', monto: '12000.00', meses: 12, fecha: '2026-11-20', primerMes: '2026-12' },
      { id: 'm2', concepto: '', monto: '-1', meses: 1, fecha: 'x', primerMes: '2026-13' },
    ], saldos: [] },
  ] })
  assert.equal(f.cuentas[0].rendimiento, 13)
  assert.equal(f.cuentas[1].rendimiento, undefined)
  assert.equal(f.cuentas[2].rendimiento, undefined) // una tarjeta no rinde
  assert.deepEqual(f.cuentas[2].msi.map((m) => m.id), ['m1'])
})

test('readFinanzas lee msi solo en tarjetas, sin ids repetidos, hasta 60 y con movimientoId opcional', () => {
  const m = (id, o = {}) => ({ id, ...msiValida(), ...o })
  const muchas = Array.from({ length: 65 }, (_, i) => m('m' + i))
  const f = readFinanzas({ cuentas: [
    { id: 't', nombre: 'Crédito', institucion: 'BBVA', tipo: 'tarjeta', saldos: [], msi: [
      m('a', { movimientoId: 'mov1' }), m('a'), m(''), m('b', { movimientoId: '' }), m('c', { meses: 61 }),
      m('d', { meses: 2.5 }), m('e', { concepto: 'x'.repeat(61) }), m('f', { fecha: '2026-02-30' }), null, 'x',
    ] },
    { id: 'u', nombre: 'Otra', institucion: 'Nu', tipo: 'tarjeta', saldos: [], msi: muchas },
    { id: 'k', nombre: 'Cuenta', institucion: 'Nu', tipo: 'cuenta', saldos: [], msi: [m('a')], rendimiento: 13.555 },
    { id: 'v', nombre: 'Sin msi', institucion: 'Nu', tipo: 'tarjeta', saldos: [], msi: 'x' },
  ] })
  const [t, u, k, v] = f.cuentas
  assert.deepEqual(t.msi.map((x) => x.id), ['a', 'b'])
  assert.equal(t.msi[0].movimientoId, 'mov1')
  assert.equal('movimientoId' in t.msi[1], false)
  assert.deepEqual(t.msi[0], { id: 'a', ...msiValida(), movimientoId: 'mov1' })
  assert.equal(u.msi.length, 60)
  assert.equal('msi' in k, false)
  assert.equal(k.rendimiento, undefined) // más de 2 decimales
  assert.equal('msi' in v, false)
})

test('normalizarRendimiento acepta 13% y 13.5 y rechaza 13,5', () => {
  assert.equal(normalizarRendimiento('13%'), 13)
  assert.equal(normalizarRendimiento(' 13.5 '), 13.5)
  assert.equal(normalizarRendimiento(''), null)
  assert.equal(normalizarRendimiento('   '), null)
  assert.equal(normalizarRendimiento('13,5'), 'invalido')
  assert.equal(normalizarRendimiento('101'), 'invalido')
  assert.equal(normalizarRendimiento('0'), 'invalido')
  assert.equal(normalizarRendimiento('13.555'), 'invalido')
  assert.equal(normalizarRendimiento('100 %'), 100)
  // Dos decimales que no son exactos en coma flotante (1.1 * 100 ≠ 110).
  for (const r of ['1.1', '2.05', '10.15', '0.07']) assert.equal(normalizarRendimiento(r), Number(r))
})

test('editar el corte de una tarjeta conserva sus msi', () => {
  const f = conMsi(base(), 't', 'm1', msiValida())
  const g = editarCuenta(f, 't', { nombre: 'Crédito', institucion: 'BBVA', tipo: 'tarjeta', corte: 10, limite: 1 })
  assert.equal(g.cuentas.find((c) => c.id === 't').msi.length, 1)
  assert.equal(g.cuentas.find((c) => c.id === 't').corte, 10)
})

test('cambiar a tarjeta o desde tarjeta borra saldos y msi', () => {
  const f = conSaldos(base(), '2026-12', '2026-12-18', { c: '500' }, '2026-12-18')
  assert.equal(pierdeHistorial(f.cuentas.find((c) => c.id === 'c'), 'tarjeta'), true)
  const g = editarCuenta(f, 'c', { nombre: 'Cajita', institucion: 'Nu', tipo: 'tarjeta' })
  assert.deepEqual(g.cuentas.find((c) => c.id === 'c').saldos, [])
  // Desde tarjeta: se van la deuda capturada y las compras a meses.
  const h = conSaldos(conMsi(base(), 't', 'm1', msiValida()), '2026-12', '2026-12-18', { t: '900' }, '2026-12-18')
  const tarjeta = h.cuentas.find((c) => c.id === 't')
  assert.equal(pierdeHistorial(tarjeta, 'cuenta'), true)
  assert.equal(pierdeHistorial(tarjeta, 'tarjeta'), false)
  const i = editarCuenta(h, 't', { nombre: 'Crédito', institucion: 'BBVA', tipo: 'cuenta' }).cuentas.find((c) => c.id === 't')
  assert.deepEqual(i.saldos, [])
  assert.equal('msi' in i, false)
  // Entre cuenta y apartado no se pierde nada; sin historial tampoco hay qué perder.
  assert.equal(pierdeHistorial(f.cuentas.find((c) => c.id === 'c'), 'cuenta'), false)
  assert.equal(pierdeHistorial(base().cuentas[1], 'tarjeta'), false)
  assert.equal(pierdeHistorial(undefined, 'tarjeta'), false)
})

test('rendimiento en una tarjeta es error de formulario', () => {
  assert.match(cuentaError({ nombre: 'T', institucion: '', tipo: 'tarjeta', rendimiento: 5 }, []), /solo de cuentas y apartados/)
  assert.equal(cuentaError({ nombre: 'A', institucion: '', tipo: 'apartado', rendimiento: 13.5 }, []), null)
  assert.equal(cuentaError({ nombre: 'A', institucion: '', tipo: 'apartado', rendimiento: 10.15 }, []), null)
  for (const r of [0, -1, 100.01, 13.555])
    assert.equal(
      cuentaError({ nombre: 'A', institucion: '', tipo: 'cuenta', rendimiento: r }, []),
      'El rendimiento debe ser mayor que 0 y hasta 100, con punto decimal y hasta 2 decimales, como 13.5.',
    )
})

test('conCuenta guarda el rendimiento de cuentas y apartados', () => {
  const f = conCuenta({ cuentas: [] }, 'a', datos({ tipo: 'apartado', rendimiento: 13 }))
  assert.equal(f.cuentas[0].rendimiento, 13)
  // Quitar el rendimiento al editar lo borra.
  assert.equal('rendimiento' in editarCuenta(f, 'a', datos({ tipo: 'apartado' })).cuentas[0], false)
  // Como `madre` o el corte, en una tarjeta el rendimiento se descarta.
  assert.equal('rendimiento' in conCuenta({ cuentas: [] }, 't', datos({ tipo: 'tarjeta', rendimiento: 5 })).cuentas[0], false)
  assert.throws(() => conCuenta({ cuentas: [] }, 'a', datos({ rendimiento: 0 })), /mayor que 0 y hasta 100/)
})

test('desdePrimerSaldo ignora la deuda de una tarjeta y evolucion también', () => {
  const f = { cuentas: [
    { id: 't', nombre: 'Crédito', institucion: 'BBVA', tipo: 'tarjeta', saldos: [saldo('2026-06', '5000')] },
    { id: 'a', nombre: 'Ahorro', institucion: 'Banco Demo', tipo: 'cuenta', saldos: [saldo('2026-10', '100')] },
  ] }
  const lastMonths = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']
  assert.equal(desdePrimerSaldo(f, lastMonths)[0], '2026-10')
  assert.equal(evolucion(f, ['2026-10'])[0].total, units('100'))
})

test('fechaBase de una captura atrasada es el último día de su mes', () => {
  assert.equal(fechaBase({ mes: '2026-11', fecha: '2026-12-18', monto: '1' }), '2026-11-30')
  assert.equal(fechaBase({ mes: '2026-12', fecha: '2026-12-18', monto: '1' }), '2026-12-18')
  assert.equal(fechaBase({ mes: '2028-02', fecha: '2028-03-01', monto: '1' }), '2028-02-29')
})

test('msiError valida concepto, monto, meses, fecha y primer mes', () => {
  assert.equal(msiError(msiValida()), null)
  assert.equal(msiError(msiValida({ concepto: '   ' })), 'El concepto debe tener de 1 a 60 caracteres.')
  assert.equal(msiError(msiValida({ concepto: 'x'.repeat(61) })), 'El concepto debe tener de 1 a 60 caracteres.')
  assert.equal(msiError(msiValida({ monto: '-1' })), 'El monto debe ser un número sin signo con hasta 2 decimales.')
  for (const meses of [1, 61, 2.5])
    assert.equal(msiError(msiValida({ meses })), 'Los meses deben ser de 2 a 60.')
  // «Otro» número, hasta 60.
  for (const meses of [48, 60]) assert.equal(msiError(msiValida({ meses })), null)
  assert.equal(msiError(msiValida({ fecha: '2026-02-30' })), 'La fecha de compra no es válida.')
  assert.equal(msiError(msiValida({ primerMes: '2026-13' })), 'El primer mes no es válido.')
})

test('conMsi agrega y edita; sinMsi borra; una tarjeta borrada lanza CuentaBorrada', () => {
  const f = conMsi(base(), 't', 'm1', msiValida({ concepto: ' Laptop ', monto: '$12,000.00', movimientoId: 'mov1' }))
  assert.deepEqual(f.cuentas.find((c) => c.id === 't').msi, [{ id: 'm1', ...msiValida(), movimientoId: 'mov1' }])
  const g = conMsi(f, 't', 'm1', msiValida({ meses: 6 }))
  assert.deepEqual(g.cuentas.find((c) => c.id === 't').msi, [{ id: 'm1', ...msiValida({ meses: 6 }) }])
  const h = conMsi(g, 't', 'm2', msiValida({ concepto: 'Tele' }))
  assert.deepEqual(h.cuentas.find((c) => c.id === 't').msi.map((m) => m.id), ['m1', 'm2'])
  assert.deepEqual(sinMsi(h, 't', 'm1').cuentas.find((c) => c.id === 't').msi.map((m) => m.id), ['m2'])
  assert.equal(f.cuentas.find((c) => c.id === 't').msi.length, 1) // no muta
  assert.throws(() => conMsi(base(), 'z', 'm1', msiValida()), CuentaBorrada)
  assert.throws(() => sinMsi(base(), 'z', 'm1'), CuentaBorrada)
  assert.throws(() => conMsi(base(), 't', 'm1', msiValida({ meses: 1 })), /Los meses deben ser de 2 a 60/)
  assert.throws(() => conMsi(base(), 'c', 'm1', msiValida()), /solo de tarjetas/)
  let llena = base()
  for (let i = 0; i < 60; i++) llena = conMsi(llena, 't', 'm' + i, msiValida())
  assert.throws(() => conMsi(llena, 't', 'otra', msiValida()), /hasta 60/)
  assert.equal(conMsi(llena, 't', 'm0', msiValida({ meses: 3 })).cuentas[2].msi[0].meses, 3)
})

test('esCajitaNu por institución propia o por madre Nu; madreDe cae en la única cuenta Nu', () => {
  const nu = { id: 'n', nombre: 'Nu Débito', institucion: 'Nu', tipo: 'cuenta', saldos: [] }
  const propia = { id: 'p', nombre: 'Cajita', institucion: 'Nu', tipo: 'apartado', saldos: [] }
  const hija = { id: 'h', nombre: 'Cajita 2', institucion: '', tipo: 'apartado', madre: 'n', saldos: [] }
  const mp = { id: 'm', nombre: 'Apartado MP', institucion: 'Mercado Pago', tipo: 'apartado', saldos: [] }
  const tarjetaNu = { id: 't', nombre: 'Crédito Nu', institucion: 'Nu', tipo: 'tarjeta', saldos: [] }
  const cuentas = [nu, propia, hija, mp, tarjetaNu]
  assert.equal(esCajitaNu(propia, cuentas), true)
  assert.equal(madreDe(propia, cuentas), nu)
  assert.equal(esCajitaNu(hija, cuentas), true)
  assert.equal(madreDe(hija, cuentas), nu)
  assert.equal(esCajitaNu(mp, cuentas), false)
  assert.equal(madreDe(mp, cuentas), null)
  assert.equal(esCajitaNu(nu, cuentas), false) // una cuenta no es cajita
  assert.equal(esCajitaNu(tarjetaNu, cuentas), false)
  // Con dos cuentas Nu no se adivina la madre; sin ninguna, tampoco hay.
  const otraNu = { ...nu, id: 'n2', nombre: 'Nu 2' }
  assert.equal(madreDe(propia, [...cuentas, otraNu]), null)
  assert.equal(madreDe(propia, [propia]), null)
  // Una madre que no es de Nu no vuelve cajita al apartado.
  const banco = { id: 'b', nombre: 'Banco', institucion: 'Banco Demo', tipo: 'cuenta', saldos: [] }
  const hijaBanco = { ...hija, id: 'hb', madre: 'b' }
  assert.equal(esCajitaNu(hijaBanco, [banco, hijaBanco]), false)
  assert.equal(madreDe(hijaBanco, [banco, hijaBanco]), banco)
})

// ---- Primer corte de una tarjeta nueva
test('cuentaError: el primer corte es solo de tarjetas y debe ser AAAA-MM', () => {
  const t = { nombre: 'MP', institucion: 'Mercado Pago', tipo: 'tarjeta', corte: 7, limite: 18 }
  assert.equal(cuentaError({ ...t, primerCorte: '2027-01' }, []), null)
  assert.equal(
    cuentaError({ nombre: 'Cajita', institucion: 'Nu', tipo: 'apartado', primerCorte: '2027-01' }, []),
    'La terminación, el corte, el límite y el primer corte son solo de tarjetas.',
  )
  for (const malo of ['2027-13', '27-01', '2027-1', ''])
    assert.equal(cuentaError({ ...t, primerCorte: malo }, []), 'El primer corte debe ser un mes válido (AAAA-MM).', malo)
})

test('readFinanzas conserva un primer corte válido y descarta el malo sin perder la tarjeta', () => {
  const f = readFinanzas({
    cuentas: [
      { ...cuenta('t', { tipo: 'tarjeta' }), corte: 7, limite: 18, primerCorte: '2027-01' },
      { ...cuenta('u', { tipo: 'tarjeta' }), corte: 7, limite: 18, primerCorte: '2027-13' },
      { ...cuenta('v'), primerCorte: '2027-01' },
    ],
  })
  assert.deepEqual(f.cuentas.map((c) => c.id), ['t', 'u', 'v'])
  assert.equal(f.cuentas[0].primerCorte, '2027-01')
  assert.equal('primerCorte' in f.cuentas[1], false)
  assert.equal(f.cuentas[1].corte, 7)
  assert.equal('primerCorte' in f.cuentas[2], false)
})

test('conCuenta guarda el primer corte de una tarjeta y lo descarta al cambiarla a cuenta', () => {
  const f = conCuenta({ cuentas: [] }, 't', datos({ tipo: 'tarjeta', corte: 7, limite: 18, primerCorte: '2027-01' }))
  assert.equal(f.cuentas[0].primerCorte, '2027-01')
  assert.equal('primerCorte' in editarCuenta(f, 't', datos({ tipo: 'tarjeta', corte: 7, limite: 18 })).cuentas[0], false)
  assert.equal('primerCorte' in editarCuenta(f, 't', datos({ tipo: 'cuenta', primerCorte: '2027-01' })).cuentas[0], false)
  assert.throws(() => conCuenta({ cuentas: [] }, 't', datos({ tipo: 'tarjeta', primerCorte: '2027-13' })), /primer corte/)
})

// ---- Tope de rendimiento
import { topeCuentaError } from '../src/finanzas.ts'

test('readFinanzas conserva un tope válido con rendimiento y descarta los malos', () => {
  const f = readFinanzas({ cuentas: [
    { id: 'turbo', nombre: 'Cajita Turbo', institucion: 'Nu', tipo: 'apartado', rendimiento: 13, tope: '25000.00', saldos: [] },
    { id: 'sin', nombre: 'Sin rendimiento', institucion: 'Nu', tipo: 'apartado', tope: '25000.00', saldos: [] },
    { id: 'cero', nombre: 'Cero', institucion: 'Nu', tipo: 'apartado', rendimiento: 13, tope: '0', saldos: [] },
    { id: 'texto', nombre: 'Con comas', institucion: 'Nu', tipo: 'cuenta', rendimiento: 13, tope: '25,000', saldos: [] },
    { id: 'num', nombre: 'Número', institucion: 'Nu', tipo: 'cuenta', rendimiento: 13, tope: 25000, saldos: [] },
    { id: 'neg', nombre: 'Negativo', institucion: 'Nu', tipo: 'cuenta', rendimiento: 13, tope: '-5', saldos: [] },
    { id: 't', nombre: 'Crédito', institucion: 'BBVA', tipo: 'tarjeta', rendimiento: 13, tope: '25000.00', saldos: [] },
  ] })
  const tope = (id) => f.cuentas.find((c) => c.id === id).tope
  assert.equal(tope('turbo'), '25000.00')
  for (const id of ['sin', 'cero', 'texto', 'num', 'neg', 't']) assert.equal(tope(id), undefined, id)
  // La cuenta se queda aunque su tope se descarte.
  assert.equal(f.cuentas.length, 7)
})

test('topeCuentaError nombra la cuenta; vacío o válido no es error', () => {
  for (const t of ['', '  ', '25000', '25,000.00', '$25,000', '0.01']) assert.equal(topeCuentaError('Cajita Turbo', t), null, t)
  for (const t of ['0', '0.00', '-5', 'mucho', '25,00', '1.234'])
    assert.equal(
      topeCuentaError('Cajita Turbo', t),
      'El tope de rendimiento de Cajita Turbo debe ser un número mayor que 0 con hasta 2 decimales, como 25,000.00.',
      t,
    )
})

test('cuentaError: el tope necesita rendimiento, no va en tarjetas y debe ser mayor que 0', () => {
  const apartado = (o) => ({ nombre: 'Turbo', institucion: 'Nu', tipo: 'apartado', ...o })
  assert.equal(cuentaError(apartado({ rendimiento: 13, tope: '25000' }), []), null)
  assert.equal(cuentaError(apartado({ tope: '25000' }), []), 'El tope de rendimiento necesita un rendimiento anual.')
  assert.equal(
    cuentaError({ nombre: 'T', institucion: '', tipo: 'tarjeta', tope: '25000' }, []),
    'El tope de rendimiento es solo de cuentas y apartados.',
  )
  assert.equal(
    cuentaError(apartado({ rendimiento: 13, tope: '0' }), []),
    'El tope de rendimiento de Turbo debe ser un número mayor que 0 con hasta 2 decimales, como 25,000.00.',
  )
})

test('conCuenta guarda el tope normalizado y lo quita al vaciarlo o al pasar a tarjeta', () => {
  const f = conCuenta({ cuentas: [] }, 'a', datos({ tipo: 'apartado', rendimiento: 13, tope: '$25,000' }))
  assert.equal(f.cuentas[0].tope, '25000')
  assert.equal('tope' in editarCuenta(f, 'a', datos({ tipo: 'apartado', rendimiento: 13 })).cuentas[0], false)
  assert.equal('tope' in conCuenta({ cuentas: [] }, 't', datos({ tipo: 'tarjeta', tope: '25000' })).cuentas[0], false)
  assert.throws(() => conCuenta({ cuentas: [] }, 'a', datos({ tipo: 'apartado', tope: '25000' })), /necesita un rendimiento anual/)
})

// Neto contra el mes pasado: solo saldos capturados, arrastrados como `saldoEn`.
import { netoVsMesPasado } from '../src/finanzas.ts'

test('netoVsMesPasado: cambio del Neto capturado entre los dos meses', () => {
  const f = {
    cuentas: [
      cuenta('a', { saldos: [saldo('2026-11', '10000'), saldo('2026-12', '12500.50')] }),
      cuenta('b', { tipo: 'apartado', saldos: [saldo('2026-10', '3000')] }),
      cuenta('t', { tipo: 'tarjeta', saldos: [saldo('2026-11', '2000'), saldo('2026-12', '1500')] }),
    ],
  }
  // Noviembre: 10000 + 3000 − 2000 = 11000; diciembre: 12500.50 + 3000 − 1500 = 14000.50
  assert.deepEqual(netoVsMesPasado(f, '2026-12'), { estado: 'cambio', cambio: 3000500000n, nuevas: 0 })
})

test('netoVsMesPasado: una cuenta o tarjeta nueva no entra y se cuenta', () => {
  const f = {
    cuentas: [
      cuenta('a', { saldos: [saldo('2026-11', '1000'), saldo('2026-12', '900')] }),
      // Empezar a capturar una deuda este mes no fabrica una caída.
      cuenta('t', { tipo: 'tarjeta', saldos: [saldo('2026-12', '50000')] }),
      cuenta('c', { saldos: [saldo('2026-12', '70000')] }),
    ],
  }
  assert.deepEqual(netoVsMesPasado(f, '2026-12'), { estado: 'cambio', cambio: -100n * M, nuevas: 2 })
})

test('netoVsMesPasado: pagar una tarjeta no fabrica una ganancia', () => {
  const f = {
    cuentas: [
      cuenta('a', { saldos: [saldo('2026-11', '10000'), saldo('2026-12', '7000')] }),
      cuenta('t', { tipo: 'tarjeta', saldos: [saldo('2026-11', '3000'), saldo('2026-12', '0')] }),
    ],
  }
  assert.deepEqual(netoVsMesPasado(f, '2026-12'), { estado: 'cambio', cambio: 0n, nuevas: 0 })
})

test('netoVsMesPasado: sin capturas de este mes pide actualizar los saldos', () => {
  const f = {
    cuentas: [
      cuenta('a', { saldos: [saldo('2026-10', '1000'), saldo('2026-11', '1200')] }),
      cuenta('t', { tipo: 'tarjeta', saldos: [saldo('2026-11', '300')] }),
      // Una cuenta nueva de este mes no se compara: no basta para comparar.
      cuenta('c', { saldos: [saldo('2026-12', '5')] }),
    ],
  }
  assert.deepEqual(netoVsMesPasado(f, '2026-12'), { estado: 'sinCapturas', nuevas: 1 })
})

test('netoVsMesPasado: sin cuentas comparables se oculta', () => {
  assert.equal(netoVsMesPasado({ cuentas: [] }, '2026-12'), null)
  const nuevas = {
    cuentas: [
      cuenta('a', { saldos: [saldo('2026-12', '1000')] }),
      cuenta('t', { tipo: 'tarjeta', saldos: [saldo('2026-12', '300')] }),
      cuenta('s'),
    ],
  }
  assert.equal(netoVsMesPasado(nuevas, '2026-12'), null)
  // Un saldo de un mes futuro (otro reloj) no cuenta como captura de este mes.
  const futuro = { cuentas: [cuenta('a', { saldos: [saldo('2027-01', '1000')] })] }
  assert.equal(netoVsMesPasado(futuro, '2026-12'), null)
})

test('netoVsMesPasado: enero se compara con diciembre del año anterior', () => {
  const f = { cuentas: [cuenta('a', { saldos: [saldo('2026-12', '100'), saldo('2027-01', '150')] })] }
  assert.deepEqual(netoVsMesPasado(f, '2027-01'), { estado: 'cambio', cambio: 50n * M, nuevas: 0 })
})

import { textoNetoVsMesPasado } from '../src/finanzas.ts'

test('textoNetoVsMesPasado: el signo va en el texto', () => {
  assert.deepEqual(textoNetoVsMesPasado({ estado: 'cambio', cambio: 1000n * M, nuevas: 0 }), {
    cambio: '+$1,000.00 MXN vs el mes pasado',
    nota: null,
  })
  assert.deepEqual(textoNetoVsMesPasado({ estado: 'cambio', cambio: -2500500000n, nuevas: 1 }), {
    cambio: '−$2,500.50 MXN vs el mes pasado',
    nota: '1 cuenta nueva no entra en la comparación',
  })
  assert.deepEqual(textoNetoVsMesPasado({ estado: 'cambio', cambio: 0n, nuevas: 3 }), {
    cambio: 'Igual que el mes pasado',
    nota: '3 cuentas nuevas no entran en la comparación',
  })
  assert.deepEqual(textoNetoVsMesPasado({ estado: 'sinCapturas', nuevas: 0 }), {
    cambio: 'Actualiza tus saldos para comparar',
    nota: null,
  })
  assert.equal(textoNetoVsMesPasado(null), null)
})
