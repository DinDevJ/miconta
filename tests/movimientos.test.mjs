import test from 'node:test'
import assert from 'node:assert/strict'
import {
  bancoDe,
  leerMonto,
  leerAviso,
  aplicar,
  emparejarTraspasos,
  movimientosDe,
  resumenMovimientos,
  ultimoAvisoPorBanco,
  readReglas,
  reglaError,
  normalizarTexto,
  CATEGORIAS,
  prefsConReglas,
  filtrarMovimientos,
} from '../src/movimientos.ts'

const NU = 'com.nu.production'
const BBVA = 'com.bancomer.mbanking'
const MP = 'com.mercadopago.wallet'

let n = 0
function aviso(fuente, titulo, texto, fecha = '2026-12-01', extra = {}) {
  n++
  return {
    id: 'a' + n,
    month: fecha.slice(0, 7),
    fecha,
    fuente,
    estado: 'nuevo',
    payload: {
      eventId: 'e' + n,
      tipoMensaje: 'notification',
      recibido: fecha + 'T12:00:00Z',
      fuente,
      titulo,
      texto,
      ...extra,
    },
  }
}
const leer = (...args) => leerAviso(aviso(...args))

test('bancoDe: paquetes y correos', () => {
  assert.equal(bancoDe(NU), 'Nu')
  assert.equal(bancoDe(BBVA), 'BBVA')
  assert.equal(bancoDe(MP), 'Mercado Pago')
  assert.equal(bancoDe('com.citibanamex.banamexmobile'), 'Banamex')
  assert.equal(bancoDe('com.otra.app'), 'Otro')
  assert.equal(bancoDe('avisos@nu.com.mx'), 'Nu')
  assert.equal(bancoDe('Avisos <alertas@bbva.mx>'), 'BBVA')
  assert.equal(bancoDe('no-reply@mercadopago.com'), 'Mercado Pago')
  assert.equal(bancoDe('alguien@ejemplo.com'), 'Correo')
})

test('leerMonto: formatos', () => {
  assert.equal(leerMonto('$1,234.56'), 1_234_560000n)
  assert.equal(leerMonto('Pagaste $120.00 a X'), 120_000000n)
  assert.equal(leerMonto('$155.'), 155_000000n)
  assert.equal(leerMonto('$ 1 234,56'), null)
  assert.equal(leerMonto('$1,23'), null)
  assert.equal(leerMonto('sin dinero'), null)
  for (const raro of ['$1.234,56', '$1,234.567', '$1.234', '$1234.567']) {
    assert.equal(leerMonto(raro), null, raro)
  }
  assert.equal(leerMonto('$155'), 155_000000n)
  assert.equal(leerMonto('$0.50'), 500000n)
  assert.equal(leerMonto('$1,000,000.00'), 1_000_000_000000n)
  assert.equal(leerMonto('$12.5'), 12_500000n)
  assert.equal(leerMonto('por $155.00.'), 155_000000n)
  assert.equal(leerMonto('$276.00 15 mayo 02:19h'), 276_000000n)
})

test('Nu: compra con terminación', () => {
  const m = leer(
    NU,
    'Compra aprobada por $155.00',
    'Compraste en ALTURA PADEL CLUB con tu tarjeta con terminación 1234 por $155.00.',
  )
  assert.equal(m.banco, 'Nu')
  assert.equal(m.tipo, 'gasto')
  assert.equal(m.monto, 155_000000n)
  assert.equal(m.comercio, 'ALTURA PADEL CLUB')
  assert.equal(m.terminacion, '1234')
  assert.equal(m.origen, 'lector')
})

test('Nu: compra sin terminación', () => {
  const m = leer(NU, 'Compra aprobada por $155.00', 'Compraste en OXXO CENTRO por $155.00.')
  assert.equal(m.tipo, 'gasto')
  assert.equal(m.comercio, 'OXXO CENTRO')
  assert.equal(m.terminacion, '')
})

test('Nu: recibido, enviado, pago a TDC, servicio', () => {
  const r = leer(NU, '¡Recibiste una transferencia!', 'Recibiste $2,500.00 en tu Cuenta Nu.')
  assert.equal(r.tipo, 'ingreso')
  assert.equal(r.monto, 2500_000000n)
  const e = leer(NU, 'Transferencia exitosa', 'Enviaste $1,000.00 a JUAN PEREZ.')
  assert.equal(e.tipo, 'gasto')
  assert.equal(e.comercio, 'JUAN PEREZ')
  assert.equal(e.monto, 1000_000000n)
  const t = leer(NU, 'Pago recibido', 'Recibimos tu pago por $3,000.00')
  assert.equal(t.tipo, 'traspaso')
  assert.equal(t.monto, 3000_000000n)
  const s = leer(NU, 'Tu pago a CFE fue exitoso', 'El pago de $450.00 a CFE fue exitoso.')
  assert.equal(s.tipo, 'gasto')
  assert.equal(s.categoria, 'Servicios')
  assert.equal(s.monto, 450_000000n)
})

test('BBVA: TDC, TDD y abono', () => {
  const a = leer(BBVA, 'BBVA', 'COMPRA TDC EN UBER EATS $276.00 15 mayo 02:19h')
  assert.equal(a.tipo, 'gasto')
  assert.equal(a.monto, 276_000000n)
  assert.equal(a.comercio, 'UBER EATS')
  assert.equal(a.categoria, 'Comida')
  const b = leer(BBVA, 'BBVA', 'Compra con TDD 1234 en OXXO REFORMA $89.50 15 mayo 02:19h')
  assert.equal(b.monto, 89_500000n)
  assert.equal(b.terminacion, '1234')
  assert.equal(b.categoria, 'Súper')
  const c = leer(BBVA, 'BBVA', 'Tienes un abono a tu cuenta *1234 de $5,000.00. Consulta tu saldo.')
  assert.equal(c.tipo, 'ingreso')
  assert.equal(c.monto, 5000_000000n)
  assert.equal(c.terminacion, '1234')
})

test('Mercado Pago', () => {
  const a = leer(MP, 'Mercado Pago', 'Recibiste $300.00')
  assert.equal(a.tipo, 'ingreso')
  assert.equal(a.monto, 300_000000n)
  const b = leer(MP, 'Mercado Pago', 'Pagaste $120.00 a ALIEXPRESS')
  assert.equal(b.tipo, 'gasto')
  assert.equal(b.categoria, 'Compras en línea')
})

test('montos raros, publicidad y avisos ocultos', () => {
  assert.equal(leer(NU, 'Nu', 'Recibiste $ 1 234,56 en tu Cuenta Nu.').tipo, 'revisar')
  assert.equal(leer(NU, 'Nu', '¡Aprovecha 3 meses sin intereses!').tipo, 'ignorado')
  assert.equal(leer(NU, 'Nu', 'Contenido sensible oculto').tipo, 'revisar')
  assert.equal(leer(NU, 'Nu', '').tipo, 'revisar')
  assert.equal(leer(BBVA, 'BBVA', 'Pago recibido en TDC de $200.00').tipo, 'revisar')
})

test('reglas y correcciones: corrección > regla > lector', () => {
  const a = aviso(BBVA, 'BBVA', 'COMPRA TDC EN UBER EATS MX $276.00 15 mayo 02:19h')
  const reglas = [{ texto: 'UBER EATS', categoria: 'Entretenimiento' }]
  assert.equal(aplicar(leerAviso(a), a, []).categoria, 'Comida')
  const r = aplicar(leerAviso(a), a, reglas)
  assert.equal(r.categoria, 'Entretenimiento')
  assert.equal(r.origen, 'regla')
  const acento = [{ texto: 'úbér eats', categoria: 'Salud' }]
  assert.equal(aplicar(leerAviso(a), a, acento).categoria, 'Salud')
  const c = aviso(BBVA, 'BBVA', 'COMPRA TDC EN UBER EATS MX $276.00', '2026-12-01', {
    correccion: { tipo: 'traspaso', nota: 'mío' },
  })
  const rc = aplicar(leerAviso(c), c, reglas)
  assert.equal(rc.tipo, 'traspaso')
  assert.equal(rc.origen, 'correccion')
  assert.equal(rc.nota, 'mío')
  assert.equal(rc.categoria, 'Entretenimiento')
})

test('traspasos: pareja dentro de 2 días', () => {
  const avisos = [
    aviso(NU, 'Transferencia exitosa', 'Enviaste $1,000.00 a JUAN PEREZ.', '2026-12-01'),
    aviso(BBVA, 'BBVA', 'Tienes un abono a tu cuenta *1234 de $1,000.00.', '2026-12-02'),
  ]
  const ms = movimientosDe(avisos, [], [])
  assert.deepEqual(ms.map((m) => m.tipo), ['traspaso', 'traspaso'])
  assert.deepEqual(ms.map((m) => m.origen), ['pareja', 'pareja'])
})

test('traspasos: 3 días no empareja', () => {
  const avisos = [
    aviso(NU, 'x', 'Enviaste $1,000.00 a JUAN PEREZ.', '2026-12-01'),
    aviso(BBVA, 'BBVA', 'Tienes un abono a tu cuenta *1234 de $1,000.00.', '2026-12-04'),
  ]
  const ms = movimientosDe(avisos, [], [])
  assert.deepEqual(ms.map((m) => m.tipo).sort(), ['gasto', 'ingreso'])
})

test('dos compras idénticas con ids distintos quedan separadas', () => {
  const t = 'COMPRA TDC EN OXXO $50.00 15 mayo 02:19h'
  const ms = movimientosDe(
    [aviso(BBVA, 'BBVA', t), aviso(BBVA, 'BBVA', t)],
    [],
    [],
  )
  assert.equal(ms.length, 2)
  assert.deepEqual(ms.map((m) => m.tipo), ['gasto', 'gasto'])
  assert.ok(ms.every((m) => m.origen === 'lector'))
})

test('traspasos: lo corregido por el dueño no se empareja y cada uno empareja una vez', () => {
  const corr = aviso(NU, 'x', 'Enviaste $1,000.00 a JUAN PEREZ.', '2026-12-01', {
    correccion: { tipo: 'gasto' },
  })
  const ing = aviso(BBVA, 'BBVA', 'Tienes un abono a tu cuenta *1234 de $1,000.00.', '2026-12-01')
  const ms = movimientosDe([corr, ing], [], [])
  assert.deepEqual(ms.map((m) => m.tipo).sort(), ['gasto', 'ingreso'])
  const dos = movimientosDe(
    [
      aviso(NU, 'x', 'Enviaste $1,000.00 a A.', '2026-12-01'),
      aviso(NU, 'x', 'Enviaste $1,000.00 a B.', '2026-12-01'),
      aviso(BBVA, 'BBVA', 'Tienes un abono a tu cuenta *1234 de $1,000.00.', '2026-12-01'),
    ],
    [],
    [],
  )
  assert.equal(dos.filter((m) => m.tipo === 'traspaso').length, 2)
  assert.equal(dos.filter((m) => m.tipo === 'gasto').length, 1)
})

test('SAT: gasto igual a un acuse pagado es impuestos', () => {
  const acuses = [{ amount: '1234.00', paidOn: '2026-12-14' }]
  const a = aviso(BBVA, 'BBVA', 'COMPRA TDC EN SAT $1,234.00 15 dic 02:19h', '2026-12-15')
  assert.equal(movimientosDe([a], [], acuses)[0].tipo, 'impuestos')
  const lejos = aviso(BBVA, 'BBVA', 'COMPRA TDC EN SAT $1,234.00 15 dic', '2026-12-20')
  assert.equal(movimientosDe([lejos], [], acuses)[0].tipo, 'gasto')
  const c = aviso(BBVA, 'BBVA', 'COMPRA TDC EN SAT $1,234.00 15 dic', '2026-12-15', {
    correccion: { tipo: 'gasto' },
  })
  assert.equal(movimientosDe([c], [], acuses)[0].tipo, 'gasto')
})

test('movimientosDe ordena por fecha descendente', () => {
  const ms = movimientosDe(
    [
      aviso(MP, 'MP', 'Recibiste $10.00', '2026-12-01'),
      aviso(MP, 'MP', 'Recibiste $20.00', '2026-12-05'),
    ],
    [],
    [],
  )
  assert.deepEqual(ms.map((m) => m.fecha), ['2026-12-05', '2026-12-01'])
})

test('resumenMovimientos', () => {
  const avisos = [
    aviso(BBVA, 'BBVA', 'COMPRA TDC EN UBER EATS $276.00 15 mayo', '2026-12-03'),
    aviso(BBVA, 'BBVA', 'Compra con TDD 1234 en OXXO REFORMA $89.50 15 mayo', '2026-12-04'),
    aviso(BBVA, 'BBVA', 'COMPRA TDC EN RAPPI $100.00 15 mayo', '2026-12-05'),
    aviso(NU, 'Nu', 'Recibiste $2,500.00 en tu Cuenta Nu.', '2026-12-06'),
    aviso(NU, 'Nu', 'Recibimos tu pago por $3,000.00', '2026-12-06'),
    aviso(NU, 'Nu', 'Contenido sensible oculto', '2026-12-07'),
    aviso(NU, 'Nu', '¡Aprovecha 3 meses sin intereses!', '2026-12-07'),
    aviso(BBVA, 'BBVA', 'COMPRA TDC EN OXXO $999.00 15 mayo', '2026-11-30'),
  ]
  const r = resumenMovimientos(movimientosDe(avisos, [], []), '2026-12')
  assert.equal(r.ingresos, 2500_000000n)
  assert.equal(r.gastos, 465_500000n)
  assert.deepEqual(r.porCategoria, [
    { categoria: 'Comida', monto: 376_000000n },
    { categoria: 'Súper', monto: 89_500000n },
  ])
  assert.equal(r.revisar, 1)
  assert.equal(r.ignorados, 1)
  const bbva = r.porBanco.find((b) => b.banco === 'BBVA')
  assert.equal(bbva.gastos, 465_500000n)
  assert.equal(r.porBanco.find((b) => b.banco === 'Nu').ingresos, 2500_000000n)
})

test('ultimoAvisoPorBanco', () => {
  const m = ultimoAvisoPorBanco([
    aviso(NU, 'x', 'a', '2026-12-01'),
    aviso(NU, 'x', 'b', '2026-12-09'),
    aviso(BBVA, 'x', 'c', '2026-12-03'),
  ])
  assert.equal(m.get('Nu'), '2026-12-09')
  assert.equal(m.get('BBVA'), '2026-12-03')
  assert.equal(m.has('Banamex'), false)
})

test('readReglas y reglaError', () => {
  assert.deepEqual(readReglas(null), [])
  assert.deepEqual(readReglas('x'), [])
  const r = readReglas([
    { texto: ' uber ', categoria: 'Comida' },
    { texto: 'x', categoria: 'Comida' },
    { texto: 'ok', categoria: 'Inventada' },
    { texto: 'sat', tipo: 'impuestos' },
    { texto: 'tipo malo', tipo: 'raro', categoria: 'Salud' },
    7,
  ])
  assert.deepEqual(r, [
    { texto: 'uber', categoria: 'Comida' },
    { texto: 'sat', tipo: 'impuestos' },
    { texto: 'tipo malo', categoria: 'Salud' },
  ])
  assert.equal(readReglas(Array.from({ length: 300 }, () => ({ texto: 'ab' }))).length, 200)
  assert.equal(reglaError({ texto: 'uber', categoria: 'Comida' }), null)
  assert.match(reglaError({ texto: 'a' }), /2/)
  assert.ok(reglaError({ texto: 'x'.repeat(81) }))
  assert.ok(reglaError({ texto: 'uber', categoria: 'Nada' }))
  assert.ok(CATEGORIAS.includes('Otros'))
})

test('normalizarTexto', () => {
  assert.equal(normalizarTexto('  ÚBER   Eats\tMX '), 'uber eats mx')
})

test('prefsConReglas aplica el cambio a lo guardado y conserva el resto', () => {
  const guardado = {
    rfc: 'X',
    movimientos: { reglas: [{ texto: 'oxxo', categoria: 'Comida' }], otro: 1 },
  }
  const r = prefsConReglas(guardado, (l) => [...l, { texto: 'uber', tipo: 'gasto' }])
  assert.equal(r.rfc, 'X')
  assert.equal(r.movimientos.otro, 1)
  assert.deepEqual(r.movimientos.reglas, [
    { texto: 'oxxo', categoria: 'Comida' },
    { texto: 'uber', tipo: 'gasto' },
  ])
  assert.deepEqual(prefsConReglas(null, (l) => l).movimientos.reglas, [])
})

test('filtrarMovimientos reparte por tipo', () => {
  const m = (tipo) => ({ tipo })
  const lista = [m('gasto'), m('ingreso'), m('traspaso'), m('revisar'), m('ignorado')]
  assert.equal(filtrarMovimientos(lista, 'todos').length, 5)
  assert.deepEqual(filtrarMovimientos(lista, 'revisar').map((x) => x.tipo), ['revisar'])
  assert.deepEqual(filtrarMovimientos(lista, 'gastos').map((x) => x.tipo), ['gasto'])
  assert.deepEqual(filtrarMovimientos(lista, 'ingresos').map((x) => x.tipo), ['ingreso'])
  assert.deepEqual(filtrarMovimientos(lista, 'traspasos').map((x) => x.tipo), ['traspaso'])
})

test('leerPayload tolera payload vacío, dañado o que no es objeto', async () => {
  const { leerPayload } = await import('../src/movimientos.ts')
  assert.equal(leerPayload(''), null)
  assert.equal(leerPayload(undefined), null)
  assert.equal(leerPayload('{no es json'), null)
  assert.equal(leerPayload('null'), null)
  assert.equal(leerPayload('[1]'), null)
  assert.deepEqual(leerPayload('{"texto":"x"}'), { texto: 'x' })
})
