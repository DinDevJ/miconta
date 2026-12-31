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
  cajitaRespondida,
  bancoConComprasTarjeta,
  TIPOS_ELEGIBLES,
  enMexico,
  compararMovimientos,
  marcaPrestamoValida,
} from '../src/movimientos.ts'
import { units } from '../src/model.ts'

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

// ---------------------------------------------------------------- revisión final (dominio)

test('F1: un payload sin texto (aviso oculto) no truena y queda por revisar', async () => {
  const { avisoDeFila, leerPayload } = await import('../src/movimientos.ts')
  const fila = {
    $id: 'r1', month: '2026-12', fecha: '2026-12-10', fuente: NU, estado: 'nuevo',
    payload: JSON.stringify({ eventId: 'e1', tipoMensaje: 'notification', recibido: '2026-12-10T12:00:00Z', fuente: NU, titulo: 'Nu' }),
  }
  const a = avisoDeFila(fila)
  assert.equal(a.payload.texto, '')
  const m = leerAviso(a)
  assert.equal(m.tipo, 'revisar')
  assert.equal(m.texto, 'Nu — ')
  assert.equal(movimientosDe([a], [], []).length, 1)
  // Texto o título que no son cadena se vuelven ''.
  const raro = leerPayload('{"titulo":5,"texto":{"a":1}}')
  assert.equal(raro.texto, '')
  assert.equal(raro.titulo, '')
  assert.equal(leerPayload('{"texto":null}').texto, '')
  assert.doesNotThrow(() => movimientosDe([{ ...a, payload: raro }], [{ texto: 'xx', tipo: 'gasto' }], []))
})

test('R15: cada lector marca el medio (tarjeta o cuenta)', () => {
  const medio = (...args) => leer(...args).medio
  assert.equal(medio(NU, 'x', 'Compraste en OXXO con tu tarjeta con terminación 1234 por $1.00.'), 'tarjeta')
  assert.equal(medio(NU, 'x', 'Compraste en OXXO por $1.00.'), 'tarjeta')
  assert.equal(medio(NU, 'x', 'Recibiste $1.00 en tu Cuenta Nu.'), 'cuenta')
  assert.equal(medio(NU, 'x', 'Enviaste $1.00 a JUAN PEREZ.'), 'cuenta')
  assert.equal(medio(NU, 'x', 'El pago de $1.00 a CFE fue exitoso.'), 'cuenta')
  assert.equal(medio(NU, 'x', 'Recibimos tu pago por $1.00'), 'tarjeta')
  assert.equal(medio(BBVA, 'BBVA', 'COMPRA TDC EN OXXO $1.00 15 mayo'), 'tarjeta')
  assert.equal(medio(BBVA, 'BBVA', 'Compra con TDD 1234 en OXXO $1.00 15 mayo'), 'tarjeta')
  assert.equal(medio(BBVA, 'BBVA', 'Tienes un abono a tu cuenta *1234 de $1.00.'), 'cuenta')
  assert.equal(medio(BBVA, 'BBVA', 'Se hizo un cargo a tu cuenta *1234 de $1.00.'), 'cuenta')
  assert.equal(medio(MP, 'MP', 'Recibiste $1.00'), 'cuenta')
  assert.equal(medio(MP, 'MP', 'Te enviaron $1.00'), 'cuenta')
  assert.equal(medio(MP, 'MP', 'Pagaste $1.00 a ALIEXPRESS'), 'cuenta')
  // Sin lector no hay medio.
  assert.equal(medio(BBVA, 'BBVA', 'Pago recibido en TDC de $200.00'), undefined)
})

test('F11: un cargo a la cuenta BBVA paga la tarjeta: es traspaso, no otro gasto', () => {
  const c = leer(BBVA, 'BBVA', 'Se hizo un cargo a tu cuenta *5678 de $3,000.00.')
  assert.equal(c.tipo, 'traspaso')
  assert.equal(c.monto, 3000_000000n)
  const ms = movimientosDe(
    [
      aviso(BBVA, 'BBVA', 'COMPRA TDC EN SORIANA $3,000.00 20 nov', '2026-11-20'),
      aviso(BBVA, 'BBVA', 'Se hizo un cargo a tu cuenta *5678 de $3,000.00.', '2026-12-10'),
    ],
    [],
    [],
  )
  const gastos = resumenMovimientos(ms, '2026-11').gastos + resumenMovimientos(ms, '2026-12').gastos
  assert.equal(gastos, 3000_000000n)
})

test('F7: el traspaso se empareja antes que el SAT; el depósito no cuenta como ingreso', () => {
  const avisos = [
    aviso(NU, 'Transferencia exitosa', 'Enviaste $1,234.00 a Juan Perez.', '2026-12-14'),
    aviso(BBVA, 'BBVA', 'Tienes un abono a tu cuenta *5678 de $1,234.00.', '2026-12-14'),
    aviso(BBVA, 'BBVA', 'Se hizo un cargo a tu cuenta *5678 de $1,234.00.', '2026-12-14'),
  ]
  const acuses = [{ amount: '1234.00', paidOn: '2026-12-14' }]
  const ms = movimientosDe(avisos, [], acuses)
  const tipo = (id) => ms.find((m) => m.id === id).tipo
  assert.equal(tipo(avisos[0].id), 'traspaso')
  assert.equal(tipo(avisos[1].id), 'traspaso')
  assert.equal(tipo(avisos[2].id), 'impuestos')
  const r = resumenMovimientos(ms, '2026-12')
  assert.equal(r.ingresos, 0n)
  assert.equal(r.gastos, 0n)
})

test('F7: un acuse marca a lo más un movimiento y prefiere el cargo a la cuenta', () => {
  const acuses = [{ amount: '1234.00', paidOn: '2026-12-14' }]
  const compra = aviso(BBVA, 'BBVA', 'COMPRA TDC EN OXXO $1,234.00 14 dic', '2026-12-14')
  const cargo = aviso(BBVA, 'BBVA', 'Se hizo un cargo a tu cuenta *5678 de $1,234.00.', '2026-12-15')
  const otra = aviso(NU, 'x', 'Compraste en TIENDA con tu tarjeta con terminación 1234 por $1,234.00.', '2026-12-14')
  const ms = movimientosDe([compra, cargo, otra], [], acuses)
  const tipo = (a) => ms.find((m) => m.id === a.id).tipo
  assert.equal(tipo(cargo), 'impuestos')
  assert.equal(tipo(compra), 'gasto')
  assert.equal(tipo(otra), 'gasto')
  // Dos acuses del mismo monto marcan dos movimientos.
  const dos = movimientosDe([compra, otra], [], [...acuses, { amount: '1234.00', paidOn: '2026-12-13' }])
  assert.deepEqual(dos.map((m) => m.tipo), ['impuestos', 'impuestos'])
})

test('F8: una compra con tarjeta nunca se empareja como traspaso', () => {
  const ms = movimientosDe(
    [
      aviso(NU, 'x', 'Recibiste $1,000.00 en tu Cuenta Nu.', '2026-12-10'),
      aviso(BBVA, 'BBVA', 'COMPRA TDC EN WALMART $1,000.00 11 dic', '2026-12-11'),
    ],
    [],
    [],
  )
  assert.deepEqual(ms.map((m) => m.tipo), ['gasto', 'ingreso'])
  assert.ok(ms.every((m) => m.origen === 'lector'))
  const r = resumenMovimientos(ms, '2026-12')
  assert.equal(r.ingresos, 1000_000000n)
  assert.equal(r.gastos, 1000_000000n)
  // Un pago de servicio desde la cuenta tampoco es traspaso.
  const servicio = movimientosDe(
    [
      aviso(NU, 'x', 'El pago de $450.00 a CFE fue exitoso.', '2026-12-10'),
      aviso(BBVA, 'BBVA', 'Tienes un abono a tu cuenta *5678 de $450.00.', '2026-12-10'),
    ],
    [],
    [],
  )
  assert.deepEqual(servicio.map((m) => m.tipo).sort(), ['gasto', 'ingreso'])
})

// ---- Revisión final (UI): F24 y F27
import { correccionDe, lineasUltimoAviso } from '../src/movimientos.ts'
import { fullDate } from '../src/inicio.ts'

test('correccionDe guarda «Sin categoría» como categoría vacía y aplicar la respeta', () => {
  const a = aviso(NU, 'Compra aprobada', 'Compraste en CAFE DEMO con tu tarjeta con terminación 1111 por $155.00.')
  const m = aplicar(leerAviso(a), a, [])
  assert.equal(m.categoria, 'Otros')
  const c = correccionDe(m, undefined, { tipo: m.tipo, categoria: '', nota: '' })
  assert.deepEqual(c, { categoria: '' })
  const corregido = { ...a, payload: { ...a.payload, correccion: c } }
  const r = aplicar(leerAviso(corregido), corregido, [{ texto: 'cafe demo', categoria: 'Comida' }])
  assert.equal(r.categoria, '')
  assert.equal(r.origen, 'correccion')
})

test('correccionDe: quitar una categoría corregida antes la deja vacía, no vuelve a la regla', () => {
  const a = aviso(NU, 'Compra aprobada', 'Compraste en CAFE DEMO con tu tarjeta con terminación 1111 por $155.00.', '2026-12-01', {
    correccion: { categoria: 'Salud' },
  })
  const m = aplicar(leerAviso(a), a, [])
  assert.equal(m.categoria, 'Salud')
  assert.deepEqual(correccionDe(m, a.payload.correccion, { tipo: m.tipo, categoria: '', nota: '' }), { categoria: '' })
  // Una categoría vacía ya guardada se conserva si no se toca.
  const vacia = { categoria: '' }
  assert.deepEqual(correccionDe({ ...m, categoria: '' }, vacia, { tipo: m.tipo, categoria: '', nota: '' }), { categoria: '' })
  // Sin cambios ni corrección previa no se guarda nada: sigue a las reglas.
  assert.deepEqual(correccionDe({ ...m, categoria: 'Otros' }, undefined, { tipo: m.tipo, categoria: 'Otros', nota: ' ' }), {})
  assert.deepEqual(correccionDe(m, undefined, { tipo: 'ingreso', categoria: 'Salud', nota: ' ok ' }), { tipo: 'ingreso', nota: 'ok' })
})

test('lineasUltimoAviso usa la fecha larga, no la ISO', () => {
  const avisos = [aviso(NU, 't', 'x', '2026-12-15'), aviso(NU, 't', 'x', '2026-12-02'), aviso(BBVA, 't', 'x', '2026-11-30')]
  assert.deepEqual(lineasUltimoAviso(avisos, fullDate), [
    `Último aviso de Nu: ${fullDate('2026-12-15')}`,
    `Último aviso de BBVA: ${fullDate('2026-11-30')}`,
  ])
  assert.doesNotMatch(lineasUltimoAviso(avisos, fullDate).join(' '), /2026-12-15/)
})

test('E2E: un traspaso emparejado o un pago al SAT no conserva la categoría de gasto', () => {
  const avisos = [
    aviso(NU, 'Transferencia exitosa', 'Enviaste $2,000.00 a JUAN PEREZ.', '2026-12-10'),
    aviso(BBVA, 'BBVA', 'Tienes un abono a tu cuenta *5678 de $2,000.00.', '2026-12-10'),
    aviso(BBVA, 'BBVA', 'COMPRA TDC EN SAT $1,250.00 15 dic', '2026-12-15'),
    aviso(BBVA, 'BBVA', 'COMPRA TDC EN OXXO $50.00 15 dic', '2026-12-15'),
  ]
  // Antes de emparejar, el envío y la compra al SAT eran gastos con categoría.
  const sueltos = movimientosDe(avisos, [], [])
  assert.ok(sueltos.filter((m) => m.tipo === 'gasto').every((m) => m.categoria !== ''))
  const ms = movimientosDe(avisos, [], [{ amount: '1250.00', paidOn: '2026-12-15' }])
  const por = (id) => ms.find((m) => m.id === id)
  assert.deepEqual([por(avisos[0].id).tipo, por(avisos[0].id).categoria], ['traspaso', ''])
  assert.deepEqual([por(avisos[1].id).tipo, por(avisos[1].id).categoria], ['traspaso', ''])
  assert.deepEqual([por(avisos[2].id).tipo, por(avisos[2].id).categoria], ['impuestos', ''])
  // El resumen solo cuenta el gasto real.
  const r = resumenMovimientos(ms, '2026-12')
  assert.equal(r.gastos, 50_000_000n)
  assert.equal(r.ingresos, 0n)
  assert.deepEqual(r.porCategoria.map((c) => c.categoria), [por(avisos[3].id).categoria])
})

test('publicidad con cifra que ningún lector reconoce queda ignorada (aviso real de Mercado Pago)', () => {
  const m = leer(
    MP,
    'Gana $400 por compartir💸',
    '¡Invita a tus amigo a comprar una terminal y empieza el año ganando con Mercado Pago!💛',
  )
  assert.equal(m.tipo, 'ignorado')
  assert.equal(m.monto, null)
  assert.equal(leer(NU, 'Promoción', 'Obtén $200 de cashback en tu próxima compra').tipo, 'ignorado')
  assert.equal(leer(BBVA, '', 'Aprovecha 12 meses sin intereses desde $1,000').tipo, 'ignorado')
})

test('la palabra de publicidad no tapa un aviso reconocido ni uno raro sin publicidad', () => {
  // Real, de Nu: un lector lo reconoce aunque el texto dijera algo de promoción.
  const real = leer(NU, 'Transferencia exitosa', 'Enviaste $1.37 a Yo BBVA.')
  assert.equal(real.tipo, 'gasto')
  assert.equal(real.medio, 'cuenta')
  assert.equal(real.clase, 'transferencia')
  assert.equal(real.comercio, 'Yo BBVA')
  assert.equal(real.monto, 1370000n)
  // Con cifra, sin lector y sin palabras de publicidad: sigue por revisar.
  assert.equal(leer(NU, 'Movimiento', 'Se registró un cargo de $50.00').tipo, 'revisar')
  // "abono" no es "bono" ni "regalo".
  assert.equal(leer(BBVA, '', 'Recibiste un abono de $300.00 en tu cuenta').tipo, 'revisar')
})

// ---------------------------------------------------------------- cajitas de Nu

const nu = (titulo, texto, extra = {}, fecha = '2026-12-17') => aviso(NU, titulo, texto, fecha, extra)

test('los avisos reales de cajita de Nu son tipo cajita con dirección', () => {
  const r = leerAviso(nu('Retiraste dinero de tu Cajita 🤑', 'Tus ahorros ya están disponibles para ti en el saldo de tu Cuenta.'))
  assert.equal(r.tipo, 'cajita')
  assert.equal(r.clase, 'cajita')
  assert.equal(r.direccion, 'salida')
  assert.equal(r.monto, null)
  assert.equal(cajitaRespondida(r), false)
  const a = leerAviso(
    nu(
      'Agregaste dinero a tu Cajita 💰',
      '¡Tu dinero ya está trabajando para ti! Lo haremos crecer y podrás cumplir tus propósitos más rápido.',
    ),
  )
  assert.equal(a.tipo, 'cajita')
  assert.equal(a.direccion, 'entrada')
  // Sin distinguir mayúsculas ni acentos.
  assert.equal(leerAviso(nu('AGREGASTE DINERO A TU CAJITA', 'x')).direccion, 'entrada')
  // Solo Nu: el mismo título de otro banco no es cajita.
  assert.notEqual(leer(BBVA, 'Agregaste dinero a tu Cajita', 'x').tipo, 'cajita')
})

test('un aviso de cajita con texto vacío u oculto sigue siendo cajita', () => {
  assert.equal(leerAviso(nu('Agregaste dinero a tu Cajita 💰', '')).tipo, 'cajita')
  assert.equal(leerAviso(nu('Agregaste dinero a tu Cajita 💰', 'Contenido sensible oculto')).tipo, 'cajita')
})

test('la respuesta guardada da monto y cajita, o enSaldo', () => {
  const r = leerAviso(nu('Retiraste dinero de tu Cajita', 'x', { cajita: { monto: '500.00', cuentaId: 'turbo' } }))
  assert.equal(r.monto, units('500.00'))
  assert.equal(r.cajita, 'turbo')
  assert.equal(cajitaRespondida(r), true)
  const s = leerAviso(nu('Retiraste dinero de tu Cajita', 'x', { cajita: { enSaldo: true } }))
  assert.equal(s.enSaldo, true)
  assert.equal(s.monto, null)
  assert.equal(cajitaRespondida(s), true)
  const malo = leerAviso(nu('Retiraste dinero de tu Cajita', 'x', { cajita: { monto: '-3', cuentaId: 'turbo' } }))
  assert.equal(malo.monto, null)
  assert.equal(malo.cajita, undefined)
  assert.equal(cajitaRespondida(malo), false)
  assert.equal(leerAviso(nu('Retiraste dinero de tu Cajita', 'x', { cajita: { monto: '5', cuentaId: '' } })).monto, null)
  // Un monto de $0 no es una respuesta: el aviso sigue pendiente.
  for (const monto of ['0', '0.00', '000']) {
    const cero = leerAviso(nu('Retiraste dinero de tu Cajita', 'x', { cajita: { monto, cuentaId: 'turbo' } }))
    assert.equal(cero.monto, null, monto)
    assert.equal(cero.cajita, undefined, monto)
    assert.equal(cajitaRespondida(cero), false, monto)
  }
})

test('montoCajitaError: el monto de un movimiento de cajita es mayor que 0 y habla de monto, no de saldo', async () => {
  const { montoCajitaError } = await import('../src/movimientos.ts')
  const msj = 'El monto debe ser mayor que 0, sin signo y con hasta 2 decimales, como 1,000.50.'
  for (const ok of ['1', '0.01', '1000.50']) assert.equal(montoCajitaError(ok), null, ok)
  for (const mal of ['', '0', '0.00', '-5', '1,000.50', '1.234', 'abc']) assert.equal(montoCajitaError(mal), msj, mal)
})

test('las reglas no cambian un aviso de cajita y una corrección solo puede ignorarlo', () => {
  const a = nu('Agregaste dinero a tu Cajita', 'x', { correccion: { tipo: 'gasto', categoria: 'Salud', nota: 'ahorro' } })
  const r = aplicar(leerAviso(a), a, [{ texto: 'cajita', tipo: 'gasto' }])
  assert.equal(r.tipo, 'cajita')
  assert.equal(r.categoria, '')
  assert.equal(r.nota, 'ahorro')
  const b = nu('Agregaste dinero a tu Cajita', 'x', { correccion: { tipo: 'ignorado' } })
  assert.equal(aplicar(leerAviso(b), b, []).tipo, 'ignorado')
})

test('readReglas descarta tipo cajita y reglaError lo rechaza', () => {
  assert.deepEqual(readReglas([{ texto: 'cajita', tipo: 'cajita' }]), [])
  assert.match(reglaError({ texto: 'cajita', tipo: 'cajita' }), /tipo válido/)
  assert.equal(TIPOS_ELEGIBLES.includes('cajita'), false)
  assert.deepEqual(TIPOS_ELEGIBLES, ['gasto', 'ingreso', 'traspaso', 'impuestos', 'ignorado', 'revisar'])
})

test('un movimiento de cajita respondido no cuenta en resumen, traspasos ni acuses', () => {
  const retiro = nu('Retiraste dinero de tu Cajita', 'x', { cajita: { monto: '500.00', cuentaId: 'turbo' } })
  const deposito = nu('Agregaste dinero a tu Cajita', 'x', { cajita: { monto: '500.00', cuentaId: 'turbo' } })
  const recibiste = nu('Nu', 'Recibiste $500.00 en tu Cuenta Nu.')
  // Un abono de otro banco: si la cajita contara como salida de cuenta, se emparejaría.
  const abono = aviso(BBVA, 'BBVA', 'Tienes un abono a tu cuenta *5678 de $500.00.', '2026-12-17')
  const acuses = [{ amount: '500.00', paidOn: '2026-12-17' }]
  const ms = movimientosDe([retiro, deposito, recibiste, abono], [], acuses)
  const de = (a) => ms.find((m) => m.id === a.id)
  assert.equal(de(retiro).tipo, 'cajita')
  assert.equal(de(retiro).origen, 'lector')
  assert.equal(de(deposito).tipo, 'cajita')
  assert.equal(de(recibiste).tipo, 'ingreso')
  assert.equal(de(abono).tipo, 'ingreso')
  assert.equal(ms.some((m) => m.tipo === 'impuestos' || m.tipo === 'traspaso'), false)
  const r = resumenMovimientos(ms, '2026-12')
  assert.equal(r.ingresos, 1000_000000n)
  assert.equal(r.gastos, 0n)
  assert.equal(r.revisar, 0)
  assert.equal(r.ignorados, 0)
  assert.deepEqual(r.porCategoria, [])
  assert.deepEqual(filtrarMovimientos(ms, 'todos').length, 4)
  assert.equal(['revisar', 'gastos', 'ingresos', 'traspasos'].some((f) => filtrarMovimientos(ms, f).some((m) => m.tipo === 'cajita')), false)
})

test('bancoConComprasTarjeta: Nu y BBVA sí, Mercado Pago no', () => {
  assert.equal(bancoConComprasTarjeta('Nu'), true)
  assert.equal(bancoConComprasTarjeta('BBVA'), true)
  assert.equal(bancoConComprasTarjeta('Mercado Pago'), false)
  assert.equal(bancoConComprasTarjeta('Banamex'), false)
})

test('solo el lector produce cajita: una corrección guardada con tipo cajita no cambia otro aviso', () => {
  const a = aviso(BBVA, 'BBVA', 'COMPRA TDC EN OXXO $50.00 15 mayo', '2026-12-17', { correccion: { tipo: 'cajita', nota: 'x' } })
  const r = aplicar(leerAviso(a), a, [])
  assert.equal(r.tipo, 'gasto')
  assert.equal(r.nota, 'x')
})

// ------------------------------------------------------------ frase en el título

test('el pago a la tarjeta Nu con la frase en el título se lee como pago de tarjeta', () => {
  const m = leer(NU, 'Recibimos tu pago por $13,518.69', '¡Muchas gracias! Con tu pago puntual cuidas tu historial…')
  assert.equal(m.tipo, 'traspaso')
  assert.equal(m.medio, 'tarjeta')
  assert.equal(m.clase, 'pagoTarjeta')
  assert.equal(m.monto, units('13518.69'))
})

test('no-regresión: la frase en el cuerpo se lee igual y el cuerpo gana al título', () => {
  const m = leer(NU, 'Pago recibido', 'Recibimos tu pago por $13,518.69')
  assert.deepEqual([m.tipo, m.medio, m.clase, m.monto], ['traspaso', 'tarjeta', 'pagoTarjeta', units('13518.69')])
  // Si el cuerpo ya lo lee un lector, el título no se usa aunque otro lector lo reconozca.
  const c = leer(NU, 'Recibimos tu pago por $5.00', 'Compraste en OXXO CENTRO por $155.00.')
  assert.deepEqual([c.tipo, c.comercio, c.monto, c.categoria], ['gasto', 'OXXO CENTRO', units('155'), 'Súper'])
})

test('publicidad con la cifra en el título sigue ignorada', () => {
  assert.equal(leer(NU, '¡Gana $400 por invitar a tus amigos!', 'Comparte tu código hoy.').tipo, 'ignorado')
})

test('si el lector coincide en el título, el monto sale del título aunque el cuerpo traiga otra cifra', () => {
  const p = leer(NU, 'Recibimos tu pago por $13,518.69', '¡Muchas gracias! Tu nuevo saldo es de $2,505.00.')
  assert.deepEqual([p.tipo, p.medio, p.clase, p.monto], ['traspaso', 'tarjeta', 'pagoTarjeta', units('13518.69')])
  const c = leer(NU, 'Compraste en OXXO por $100.00', 'Tu saldo disponible es $5,000.00')
  assert.deepEqual([c.tipo, c.comercio, c.monto, c.categoria], ['gasto', 'OXXO', units('100'), 'Súper'])
})

test('publicidad en el título sigue ignorada aunque un lector reconozca el título', () => {
  for (const [titulo, texto] of [
    ['Recibiste $200 de regalo', 'Úsalos en tu próxima compra antes del domingo.'],
    ['Recibiste $50 de cashback por tu compra', 'Ya están en tu cuenta.'],
    ['Te enviaron $100 de descuento', 'Participa en la promo'],
  ]) {
    const m = leer(MP, titulo, texto)
    assert.deepEqual([m.tipo, m.monto], ['ignorado', null], titulo)
  }
  // Un ingreso real con la frase en el título sí se lee.
  const r = leer(MP, 'Recibiste $200 de Juan Pérez', 'Ya está en tu cuenta.')
  assert.deepEqual([r.tipo, r.monto], ['ingreso', units('200')])
})

test('título reconocido con publicidad solo en el cuerpo: por revisar, con el monto del título', () => {
  const m = leer(NU, 'Recibimos tu pago por $13,518.69', '¡Muchas gracias! Gana hasta $400 invitando a tus amigos.')
  assert.deepEqual([m.tipo, m.monto], ['revisar', units('13518.69')])
  // Lo que ya se leía por el cuerpo no cambia, aunque el cuerpo traiga publicidad.
  const c = leer(NU, 'Nu', 'Compraste en OXXO por $100.00. Gana $50 de cashback.')
  assert.deepEqual([c.tipo, c.monto], ['gasto', units('100')])
})

// ------------------------------------------------------------ orden por día y hora

test('enMexico: instante, fecha y hora en UTC−6', () => {
  const z = enMexico('2026-12-18T02:30:00Z')
  assert.deepEqual(z, { instante: Date.UTC(2026, 11, 18, 2, 30), fecha: '2026-12-17', hora: '20:30' })
  assert.equal(enMexico('2026-12-17T20:41:05-06:00').hora, '20:41')
  assert.equal(enMexico('2026-12-17T20:41:05-06:00').fecha, '2026-12-17')
  assert.equal(enMexico(''), null)
  assert.equal(enMexico('ayer'), null)
  assert.equal(enMexico(undefined), null)
  // leerAviso lo pone en el movimiento; sin `recibido` legible, no.
  const m = leerAviso(aviso(NU, 'x', 'Compraste en OXXO por $1.00', '2026-12-17', { recibido: '2026-12-18T02:30:00Z' }))
  assert.equal(m.hora, '20:30')
  assert.equal(m.instante, Date.UTC(2026, 11, 18, 2, 30))
  const sin = leerAviso(aviso(NU, 'x', 'Compraste en OXXO por $1.00', '2026-12-17', { recibido: 'roto' }))
  assert.equal(sin.hora, undefined)
  assert.equal(sin.instante, undefined)
})

test('movimientosDe ordena por día y, dentro del día, por hora (sin hora al final)', () => {
  const dia = '2026-12-17'
  const avisos = [
    { ...aviso(NU, 'x', 'Compraste en A por $1.00', dia, { recibido: '2026-12-17T20:41:00-06:00' }), id: 'a' },
    { ...aviso(NU, 'x', 'Compraste en B por $2.00', dia, { recibido: '2026-12-17T09:00:00-06:00' }), id: 'z' },
    { ...aviso(NU, 'x', 'Compraste en C por $3.00', dia, { recibido: '' }), id: 'zz' },
    { ...aviso(NU, 'x', 'Compraste en D por $4.00', '2026-12-16', { recibido: '2026-12-16T23:59:00-06:00' }), id: 'b' },
    { ...aviso(NU, 'x', 'Compraste en E por $5.00', '2026-12-18', { recibido: '2026-12-18T00:01:00-06:00' }), id: 'c' },
  ]
  const orden = (lista) => movimientosDe(lista, [], []).map((m) => m.comercio)
  assert.deepEqual(orden(avisos), ['E', 'A', 'B', 'C', 'D'])
  // Mismo resultado sin importar el orden de entrada ni los ids.
  assert.deepEqual(orden([...avisos].reverse()), ['E', 'A', 'B', 'C', 'D'])
  const otrosIds = avisos.map((a, i) => ({ ...a, id: String(9 - i) }))
  assert.deepEqual(orden(otrosIds), ['E', 'A', 'B', 'C', 'D'])
})

test('compararMovimientos: fecha desc, instante desc, sin instante al final, luego id', () => {
  const lista = [
    { fecha: '2026-12-17', id: '1' },
    { fecha: '2026-12-17', id: '2', instante: 10 },
    { fecha: '2026-12-17', id: '3', instante: 20 },
    { fecha: '2026-12-18', id: '4' },
    { fecha: '2026-12-17', id: '5' },
  ]
  assert.deepEqual([...lista].sort(compararMovimientos).map((x) => x.id), ['4', '3', '2', '5', '1'])
})

// ---- Avisos ligados a un préstamo (datos falsos)

const MARCA = { prestamoId: 'p1', persona: 'Préstamo demo', tipo: 'entrega' }

test('un aviso ligado a un préstamo es traspaso sin categoría y conserva el sentido', () => {
  const a = aviso(NU, 'Transferencia exitosa', 'Enviaste $3,000.00 a CUENTA DEMO.', '2026-12-03', { prestamo: MARCA })
  const [m] = movimientosDe([a], [], [])
  assert.equal(m.tipo, 'traspaso')
  assert.equal(m.categoria, '')
  assert.equal(m.prestamo, 'Préstamo demo')
  assert.equal(m.sentido, 'sale')
  assert.equal(m.origen, 'correccion')
  assert.equal(m.monto, units('3000.00'))
  // Un pago recibido también: traspaso que entra.
  const pago = aviso(NU, 'x', 'Recibiste $500.00 en tu Cuenta Nu.', '2026-12-31', {
    prestamo: { ...MARCA, tipo: 'pago' },
  })
  const [p] = movimientosDe([pago], [], [])
  assert.equal(p.tipo, 'traspaso')
  assert.equal(p.sentido, 'entra')
  assert.equal(p.prestamo, 'Préstamo demo')
  // Sin marca, nada cambia.
  const [g] = movimientosDe([aviso(NU, 'x', 'Enviaste $3,000.00 a CUENTA DEMO.', '2026-12-03')], [], [])
  assert.equal(g.tipo, 'gasto')
  assert.ok(!('prestamo' in g))
})

test('la marca de préstamo gana a reglas y correcciones y emparejarTraspasos no la toca', () => {
  const ligado = aviso(NU, 'x', 'Enviaste $1,000.00 a TIENDA DEMO.', '2026-12-01', {
    prestamo: MARCA,
    correccion: { tipo: 'ingreso', categoria: 'Comida', nota: 'se lo di en la mañana' },
  })
  const reglas = [{ texto: 'tienda demo', tipo: 'gasto', categoria: 'Comida' }]
  // Un ingreso de otro banco del mismo monto al día siguiente y un acuse pagado del mismo monto.
  const abono = aviso(BBVA, 'BBVA', 'Tienes un abono a tu cuenta *1234 de $1,000.00.', '2026-12-02')
  const acuses = [{ amount: '1000.00', paidOn: '2026-12-01' }]
  const ms = movimientosDe([ligado, abono], reglas, acuses)
  const m = ms.find((x) => x.id === ligado.id)
  assert.equal(m.tipo, 'traspaso')
  assert.equal(m.categoria, '')
  assert.equal(m.origen, 'correccion')
  assert.equal(m.nota, 'se lo di en la mañana')
  const i = ms.find((x) => x.id === abono.id)
  assert.equal(i.tipo, 'ingreso')
  assert.equal(i.origen, 'lector')
})

test('una marca de préstamo dañada se ignora', () => {
  for (const prestamo of [
    { persona: 5 },
    { prestamoId: 'p1', persona: '', tipo: 'pago' },
    { prestamoId: '', persona: 'Préstamo demo', tipo: 'pago' },
    { prestamoId: 'p1', persona: 'Préstamo demo', tipo: 'otro' },
    'Préstamo demo',
    [MARCA],
    null,
  ]) {
    const [m] = movimientosDe([aviso(NU, 'x', 'Enviaste $1,000.00 a TIENDA DEMO.', '2026-12-01', { prestamo })], [], [])
    assert.equal(m.tipo, 'gasto')
    assert.ok(!('prestamo' in m))
  }
  assert.equal(marcaPrestamoValida({ persona: 5 }), null)
  assert.deepEqual(marcaPrestamoValida({ ...MARCA, persona: '  Préstamo demo  ', extra: 1 }), MARCA)
  assert.equal(marcaPrestamoValida({ ...MARCA, persona: 'x'.repeat(100) }).persona, 'x'.repeat(80))
})

test('un manual o una cajita no toman la marca', () => {
  const manual = {
    id: 'g1',
    month: '2026-12',
    fecha: '2026-12-05',
    fuente: 'manual',
    estado: 'revisado',
    payload: {
      eventId: '',
      tipoMensaje: 'manual',
      recibido: '',
      fuente: 'manual',
      texto: '',
      manual: { monto: '120.00', comercio: 'Tienda demo', categoria: 'Súper', cuentaId: 'c1', banco: 'Otro', medio: 'cuenta', capturado: '2026-12-05T18:00:00Z' },
      prestamo: MARCA,
    },
  }
  const [g] = movimientosDe([manual], [], [])
  assert.equal(g.tipo, 'gasto')
  assert.equal(g.categoria, 'Súper')
  assert.ok(!('prestamo' in g))
  const caj = aviso(NU, 'Agregaste dinero a tu Cajita 💰', '', '2026-12-05', { prestamo: MARCA })
  const [c] = movimientosDe([caj], [], [])
  assert.equal(c.tipo, 'cajita')
  assert.ok(!('prestamo' in c))
})

test('correccionSoloNota: la nota de un aviso ligado conserva lo corregido antes y al desligar vuelve', async () => {
  const { correccionSoloNota } = await import('../src/movimientos.ts')
  // Un aviso por revisar, corregido a ingreso y luego ligado a un préstamo.
  const previa = { tipo: 'ingreso', categoria: '' }
  const a = aviso(NU, 'x', 'Recibiste $500.00 en tu Cuenta Nu.', '2026-12-31', {
    prestamo: { ...MARCA, tipo: 'pago' },
    correccion: previa,
  })
  const [m] = movimientosDe([a], [], [])
  assert.equal(m.tipo, 'traspaso')
  // «Guardar nota»: solo cambia la nota; el tipo y la categoría quedan como estaban.
  const c = correccionSoloNota(previa, ' se lo pagó en efectivo ')
  assert.deepEqual(c, { tipo: 'ingreso', categoria: '', nota: 'se lo pagó en efectivo' })
  // Con correccionDe se habría escrito el traspaso de la marca.
  assert.equal(correccionDe(m, previa, { tipo: m.tipo, categoria: m.categoria, nota: 'x' }).tipo, 'traspaso')
  // Al desligar (sin marca), el aviso vuelve a ser ingreso con su nota.
  const desligado = { ...a, payload: { ...a.payload, correccion: c, prestamo: undefined } }
  delete desligado.payload.prestamo
  const [d] = movimientosDe([desligado], [], [])
  assert.equal(d.tipo, 'ingreso')
  assert.equal(d.nota, 'se lo pagó en efectivo')
  // Sin corrección previa solo se guarda la nota (o nada).
  assert.deepEqual(correccionSoloNota(undefined, 'ok'), { nota: 'ok' })
  assert.deepEqual(correccionSoloNota(undefined, '  '), {})
  assert.deepEqual(correccionSoloNota({ nota: 'vieja' }, ''), {})
})
