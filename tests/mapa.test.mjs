import test from 'node:test'
import assert from 'node:assert/strict'
import { columnasMapa, moverCuenta } from '../src/mapa.ts'
import { agrupar, CuentaBorrada } from '../src/finanzas.ts'

const cuenta = (id, tipo = 'cuenta', opts = {}) => ({
  id, nombre: opts.nombre ?? 'Cuenta ' + id, institucion: opts.institucion ?? 'Banco Demo', tipo,
  ...(opts.madre ? { madre: opts.madre } : {}),
  saldos: opts.saldos ?? [],
})
const apartado = (id, madre, opts = {}) => cuenta(id, 'apartado', { ...opts, madre })
const tarjeta = (id) => cuenta(id, 'tarjeta')

// Parecido a lo del dueño, con datos falsos: tres cuentas de débito (una con
// seis apartados, otra con uno, otra sin apartados), una cuenta sin saldo,
// un apartado sin madre y tres tarjetas, con los tipos intercalados.
function demo() {
  return {
    cuentas: [
      cuenta('nu', 'cuenta', { institucion: 'Nu' }),
      apartado('nu-1', 'nu'),
      apartado('nu-2', 'nu'),
      tarjeta('t-nu'),
      apartado('nu-3', 'nu'),
      apartado('nu-4', 'nu'),
      apartado('suelto', undefined),
      apartado('nu-5', 'nu'),
      apartado('nu-6', 'nu'),
      cuenta('mp', 'cuenta', { institucion: 'Mercado Pago' }),
      apartado('mp-1', 'mp'),
      tarjeta('t-bbva'),
      cuenta('bbva', 'cuenta', { institucion: 'BBVA' }),
      cuenta('bienestar', 'cuenta'),
      apartado('huerfano', 'ya-no-existe'),
      tarjeta('t-mp'),
    ],
    reparto: [{ cuentaId: 'nu-1', porcentaje: 100 }],
  }
}
const ids = (cs) => cs.map((c) => c.id)

test('columnasMapa: débito, apartados por madre y tarjetas en el orden guardado', () => {
  const m = columnasMapa(demo())
  assert.deepEqual(ids(m.debito), ['nu', 'mp', 'bbva', 'bienestar'])
  assert.deepEqual(ids(m.tarjetas), ['t-nu', 't-bbva', 't-mp'])
  assert.deepEqual(
    m.grupos.map((g) => [g.madre?.id ?? null, ids(g.apartados)]),
    [
      ['nu', ['nu-1', 'nu-2', 'nu-3', 'nu-4', 'nu-5', 'nu-6']],
      ['mp', ['mp-1']],
      // Sin cuenta madre (o con una madre que ya no existe), al final.
      [null, ['suelto', 'huerfano']],
    ],
  )
})

test('columnasMapa: una madre sin apartados no genera grupo y sin sueltos no hay grupo final', () => {
  const f = { cuentas: [cuenta('a'), cuenta('b'), apartado('b-1', 'b'), tarjeta('t')] }
  const m = columnasMapa(f)
  assert.deepEqual(m.grupos.map((g) => g.madre?.id ?? null), ['b'])
  assert.deepEqual(ids(m.debito), ['a', 'b'])
})

test('columnasMapa: los grupos siguen el orden de sus madres aunque los apartados vayan antes', () => {
  const f = { cuentas: [apartado('b-1', 'b'), apartado('a-1', 'a'), cuenta('a'), cuenta('b')] }
  assert.deepEqual(columnasMapa(f).grupos.map((g) => g.madre.id), ['a', 'b'])
})

test('columnasMapa: un apartado cuya madre es otro apartado o una tarjeta queda sin madre', () => {
  const f = { cuentas: [cuenta('a'), apartado('x', 'a'), apartado('y', 'x'), tarjeta('t'), apartado('z', 't')] }
  assert.deepEqual(columnasMapa(f).grupos.map((g) => [g.madre?.id ?? null, ids(g.apartados)]), [
    ['a', ['x']],
    [null, ['y', 'z']],
  ])
})

test('moverCuenta: arriba y abajo dentro del grupo', () => {
  const f = demo()
  // Débito: mp sube por encima de nu, saltando apartados y tarjetas.
  assert.deepEqual(ids(columnasMapa(moverCuenta(f, 'mp', 'arriba')).debito), ['mp', 'nu', 'bbva', 'bienestar'])
  assert.deepEqual(ids(columnasMapa(moverCuenta(f, 'nu', 'abajo')).debito), ['mp', 'nu', 'bbva', 'bienestar'])
  // Apartados de la misma madre.
  const g = columnasMapa(moverCuenta(f, 'nu-3', 'arriba')).grupos[0]
  assert.deepEqual(ids(g.apartados), ['nu-1', 'nu-3', 'nu-2', 'nu-4', 'nu-5', 'nu-6'])
  // Tarjetas entre tarjetas.
  assert.deepEqual(ids(columnasMapa(moverCuenta(f, 't-nu', 'abajo')).tarjetas), ['t-bbva', 't-nu', 't-mp'])
  // Sin cuenta madre: su propio grupo.
  const sueltos = columnasMapa(moverCuenta(f, 'huerfano', 'arriba')).grupos.at(-1)
  assert.deepEqual(ids(sueltos.apartados), ['huerfano', 'suelto'])
})

test('moverCuenta: arriba en el primero y abajo en el último no cambian nada', () => {
  const f = demo()
  for (const [id, destino] of [
    ['nu', 'arriba'], ['bienestar', 'abajo'], ['nu-1', 'arriba'], ['nu-6', 'abajo'],
    ['mp-1', 'arriba'], ['mp-1', 'abajo'], ['t-nu', 'arriba'], ['t-mp', 'abajo'], ['suelto', 'arriba'], ['huerfano', 'abajo'],
  ])
    assert.deepEqual(moverCuenta(f, id, destino), f, `${id} ${destino}`)
})

test('moverCuenta: nunca cruza grupos', () => {
  const f = demo()
  // El último apartado de Nu no baja a los de Mercado Pago ni a los sueltos.
  const m = columnasMapa(moverCuenta(f, 'nu-6', 'abajo'))
  assert.deepEqual(ids(m.grupos[0].apartados), ids(columnasMapa(f).grupos[0].apartados))
  assert.equal(moverCuenta(f, 'nu-6', 'abajo').cuentas.find((c) => c.id === 'nu-6').madre, 'nu')
  // La tarjeta t-nu está entre nu-2 y nu-3 en el arreglo: subir nu-3 no la mueve
  // entre las tarjetas ni cambia las demás columnas.
  const subir = columnasMapa(moverCuenta(f, 'nu-3', 'arriba'))
  assert.deepEqual(ids(subir.tarjetas), ids(columnasMapa(f).tarjetas))
  assert.deepEqual(ids(subir.debito), ids(columnasMapa(f).debito))
  // Bajar una tarjeta no la pone entre las cuentas de débito ni los apartados.
  const bajar = columnasMapa(moverCuenta(f, 't-bbva', 'abajo'))
  assert.deepEqual(ids(bajar.tarjetas), ['t-nu', 't-mp', 't-bbva'])
  assert.deepEqual(ids(bajar.debito), ids(columnasMapa(f).debito))
  assert.deepEqual(bajar.grupos.map((g) => ids(g.apartados)), columnasMapa(f).grupos.map((g) => ids(g.apartados)))
})

test('moverCuenta: antesDe dentro del grupo; vecino de otro grupo o inexistente → al final del grupo', () => {
  const f = demo()
  assert.deepEqual(
    ids(columnasMapa(moverCuenta(f, 'nu-5', { antesDe: 'nu-2' })).grupos[0].apartados),
    ['nu-1', 'nu-5', 'nu-2', 'nu-3', 'nu-4', 'nu-6'],
  )
  assert.deepEqual(ids(columnasMapa(moverCuenta(f, 't-mp', { antesDe: 't-nu' })).tarjetas), ['t-mp', 't-nu', 't-bbva'])
  // Antes de sí misma: sin cambio.
  assert.deepEqual(moverCuenta(f, 'mp', { antesDe: 'mp' }), f)
  // Vecino de otro grupo: al final de su grupo.
  assert.deepEqual(
    ids(columnasMapa(moverCuenta(f, 'nu-2', { antesDe: 'mp-1' })).grupos[0].apartados),
    ['nu-1', 'nu-3', 'nu-4', 'nu-5', 'nu-6', 'nu-2'],
  )
  assert.deepEqual(ids(columnasMapa(moverCuenta(f, 'nu', { antesDe: 't-mp' })).debito), ['mp', 'bbva', 'bienestar', 'nu'])
  // Vecino que ya no existe (se borró en otra sesión): al final de su grupo.
  assert.deepEqual(ids(columnasMapa(moverCuenta(f, 't-nu', { antesDe: 'borrada' })).tarjetas), ['t-bbva', 't-mp', 't-nu'])
  // El último del grupo con un vecino inexistente se queda donde está.
  assert.deepEqual(moverCuenta(f, 't-mp', { antesDe: 'borrada' }), f)
})

test('moverCuenta: soltar sobre el compañero que ya está justo debajo no cambia nada', () => {
  const f = demo()
  // Entre ambos hay cuentas de otros grupos: aun así el orden no cambia, se
  // devuelve la misma referencia y no se guarda nada.
  for (const [id, vecino] of [['nu-2', 'nu-3'], ['mp', 'bbva'], ['t-nu', 't-bbva'], ['nu-1', 'nu-2']])
    assert.equal(moverCuenta(f, id, { antesDe: vecino }), f, `${id} antes de ${vecino}`)
  // El ejemplo de la revisión: [ap c1, tarjeta c2, cuenta c3, ap c0, ap c4, ap c5, cuenta c6].
  const g = {
    cuentas: [apartado('c1', undefined), tarjeta('c2'), cuenta('c3'), apartado('c0', undefined),
      apartado('c4', undefined), apartado('c5', undefined), cuenta('c6')],
  }
  assert.equal(moverCuenta(g, 'c3', { antesDe: 'c6' }), g)
})

test('moverCuenta: un id que ya no existe lanza CuentaBorrada', () => {
  for (const destino of ['arriba', 'abajo', { antesDe: 'nu' }])
    assert.throws(() => moverCuenta(demo(), 'borrada', destino), CuentaBorrada)
})

test('moverCuenta: no muta la entrada y conserva todo lo demás', () => {
  const f = demo()
  const copia = structuredClone(f)
  const g = moverCuenta(f, 'nu-4', 'arriba')
  assert.deepEqual(f, copia)
  assert.notEqual(g, f)
  assert.notEqual(g.cuentas, f.cuentas)
  // Mismas cuentas (los mismos objetos, sin cambios) y el reparto intacto.
  assert.deepEqual([...ids(g.cuentas)].sort(), [...ids(f.cuentas)].sort())
  for (const c of g.cuentas) assert.equal(c, f.cuentas.find((o) => o.id === c.id))
  assert.equal(g.reparto, f.reparto)
})

test('moverCuenta: el orden relativo de las demás cuentas no cambia', () => {
  const f = demo()
  const casos = [
    ['nu-3', 'arriba'], ['mp', 'abajo'], ['t-nu', { antesDe: 't-mp' }], ['nu-1', { antesDe: 'otra' }], ['suelto', 'abajo'],
  ]
  for (const [id, destino] of casos) {
    const g = moverCuenta(f, id, destino)
    assert.notDeepEqual(ids(g.cuentas), ids(f.cuentas), `${id} no se movió`)
    assert.deepEqual(ids(g.cuentas).filter((x) => x !== id), ids(f.cuentas).filter((x) => x !== id), `${id}`)
  }
})

test('agrupar respeta el orden que deja moverCuenta', () => {
  const f = moverCuenta(moverCuenta(demo(), 'mp', 'arriba'), 'nu-6', { antesDe: 'nu-1' })
  const g = agrupar(f.cuentas)
  const debito = g.filter((x) => x.cuenta.tipo === 'cuenta').map((x) => x.cuenta.id)
  assert.deepEqual(debito, ['mp', 'nu', 'bbva', 'bienestar'])
  assert.deepEqual(ids(g.find((x) => x.cuenta.id === 'nu').apartados), ['nu-6', 'nu-1', 'nu-2', 'nu-3', 'nu-4', 'nu-5'])
})
