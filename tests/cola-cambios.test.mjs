import test from 'node:test'
import assert from 'node:assert/strict'
import { conservar, crearCola, crearColaCompartida } from '../src/colaCambios.ts'
import { moverCuenta } from '../src/mapa.ts'
import { CuentaBorrada } from '../src/finanzas.ts'

// Datos falsos: tres tarjetas y una cuenta, como en el mapa de cuentas.
const cuenta = (id, tipo) => ({ id, nombre: 'Demo ' + id, institucion: 'Banco Demo', tipo, saldos: [] })
const demo = () => ({
  rfc: 'XAXX010101000',
  reglas: [{ id: 'r1', texto: 'cafe', tipo: 'gasto', categoria: 'Comida' }],
  finanzas: { cuentas: [cuenta('deb', 'cuenta'), cuenta('a', 'tarjeta'), cuenta('b', 'tarjeta'), cuenta('c', 'tarjeta')] },
})
const ids = (s) => s.finanzas.cuentas.map((c) => c.id).join(',')
const mover = (id, destino) => (s) => ({ ...s, finanzas: moverCuenta(s.finanzas, id, destino) })

// Un servidor falso: guarda una copia (como JSON) y responde cuando se le pide.
function servidor(inicial) {
  let guardado = structuredClone(inicial)
  const esperando = []
  const guardados = []
  return {
    leer: () => structuredClone(guardado),
    // Como `saveFinanzas`: aplica el cambio a lo guardado al momento de correr.
    trabajo: (paso) => () =>
      new Promise((ok, mal) => {
        esperando.push({
          ok: () => {
            guardado = structuredClone(paso(structuredClone(guardado)))
            guardados.push(ids(guardado))
            ok(structuredClone(guardado))
          },
          mal,
        })
      }),
    esperando,
    guardados,
    get guardado() {
      return guardado
    },
  }
}

const tick = () => new Promise((r) => setImmediate(r))

function vista(inicial) {
  let actual = inicial
  const mostrados = []
  return {
    leer: () => actual,
    mostrar: (x) => {
      actual = x
      mostrados.push(ids(x))
    },
    get actual() {
      return actual
    },
    mostrados,
  }
}

test('conservar: lo que vale lo mismo conserva su identidad', () => {
  const antes = demo()
  const igual = structuredClone(antes)
  assert.equal(conservar(antes, igual), antes)
  const cambiado = structuredClone(antes)
  cambiado.finanzas.cuentas[1].nombre = 'Otra'
  const r = conservar(antes, cambiado)
  assert.notEqual(r, antes)
  assert.deepEqual(r, cambiado)
  assert.equal(r.reglas, antes.reglas)
  assert.equal(r.finanzas.cuentas[0], antes.finanzas.cuentas[0])
  assert.notEqual(r.finanzas.cuentas[1], antes.finanzas.cuentas[1])
  assert.equal(r.finanzas.cuentas[1].saldos, antes.finanzas.cuentas[1].saldos)
})

test('conservar: llaves nuevas o quitadas, arreglos de otro largo, bigint y null', () => {
  assert.deepEqual(conservar({ a: 1 }, { a: 1, b: 2 }), { a: 1, b: 2 })
  assert.deepEqual(conservar({ a: 1, b: 2 }, { a: 1 }), { a: 1 })
  const sinB = conservar({ a: 1, b: undefined }, { a: 1 })
  assert.equal('b' in sinB, false)
  assert.deepEqual(conservar([1, 2], [1, 2, 3]), [1, 2, 3])
  assert.deepEqual(conservar([1, 2, 3], [1, 2]), [1, 2])
  const big = { m: 5n }
  assert.equal(conservar(big, { m: 5n }), big)
  assert.equal(conservar({ x: null }, { x: null }).x, null)
  assert.deepEqual(conservar({ x: null }, { x: { y: 1 } }), { x: { y: 1 } })
  // Algo que no es JSON plano se compara por identidad.
  const fecha = new Date(0)
  assert.notEqual(conservar(fecha, new Date(0)), fecha)
})

test('tres «Subir» seguidos: la vista cambia al instante y lo guardado queda en el orden final', async () => {
  const srv = servidor(demo())
  const v = vista(demo())
  const cola = crearCola(v)
  const p1 = cola.encolar(srv.trabajo(mover('c', 'arriba')), mover('c', 'arriba'))
  assert.equal(ids(v.actual), 'deb,a,c,b')
  const p2 = cola.encolar(srv.trabajo(mover('c', 'arriba')), mover('c', 'arriba'))
  assert.equal(ids(v.actual), 'deb,c,a,b')
  const p3 = cola.encolar(srv.trabajo(mover('b', 'arriba')), mover('b', 'arriba'))
  assert.equal(ids(v.actual), 'deb,c,b,a')
  assert.equal(cola.pendientes(), 3)
  // Solo un guardado a la vez, en orden.
  await tick()
  assert.equal(srv.esperando.length, 1)
  srv.esperando.shift().ok()
  await p1
  // El resultado intermedio no deshace en pantalla los movimientos siguientes.
  assert.equal(ids(v.actual), 'deb,c,b,a')
  await tick()
  assert.equal(srv.esperando.length, 1)
  srv.esperando.shift().ok()
  await p2
  assert.equal(ids(v.actual), 'deb,c,b,a')
  await tick()
  srv.esperando.shift().ok()
  await p3
  assert.deepEqual(srv.guardados, ['deb,a,c,b', 'deb,c,a,b', 'deb,c,b,a'])
  assert.equal(ids(v.actual), 'deb,c,b,a')
  assert.equal(cola.pendientes(), 0)
  // Solo se pintó al pulsar: los guardados que regresan lo mismo no repintan.
  assert.deepEqual(v.mostrados, ['deb,a,c,b', 'deb,c,a,b', 'deb,c,b,a'])
})

test('lo guardado se aplica sobre lo que hay en el servidor, no sobre la copia de la pestaña', async () => {
  // Otra sesión agregó una tarjeta: el guardado la conserva y la vista la muestra.
  const otra = demo()
  otra.finanzas.cuentas.push(cuenta('d', 'tarjeta'))
  const srv = servidor(otra)
  const v = vista(demo())
  const cola = crearCola(v)
  const p = cola.encolar(srv.trabajo(mover('c', 'arriba')), mover('c', 'arriba'))
  assert.equal(ids(v.actual), 'deb,a,c,b')
  await tick()
  srv.esperando.shift().ok()
  await p
  assert.equal(ids(v.actual), 'deb,a,c,b,d')
  assert.equal(ids(srv.guardado), 'deb,a,c,b,d')
})

test('un guardado que falla quita su cambio, deja los demás y no detiene la cola', async () => {
  const srv = servidor(demo())
  const v = vista(demo())
  const cola = crearCola(v)
  const p1 = cola.encolar(srv.trabajo(mover('c', 'arriba')), mover('c', 'arriba'))
  const p2 = cola.encolar(srv.trabajo(mover('a', 'abajo')), mover('a', 'abajo'))
  assert.equal(ids(v.actual), 'deb,c,a,b')
  await tick()
  srv.esperando.shift().mal(new Error('Sin conexión'))
  await assert.rejects(p1, /Sin conexión/)
  // Se ve lo guardado (sin mover c) con el cambio que sigue pendiente.
  assert.equal(ids(v.actual), 'deb,b,a,c')
  await tick()
  assert.equal(srv.esperando.length, 1)
  srv.esperando.shift().ok()
  await p2
  assert.equal(ids(v.actual), 'deb,b,a,c')
  assert.deepEqual(srv.guardados, ['deb,b,a,c'])
})

test('sin cambio optimista (un formulario) se muestra lo guardado al volver', async () => {
  const srv = servidor(demo())
  const v = vista(demo())
  const cola = crearCola(v)
  const renombrar = (s) => ({
    ...s,
    finanzas: { ...s.finanzas, cuentas: s.finanzas.cuentas.map((c) => (c.id === 'a' ? { ...c, nombre: 'Nueva' } : c)) },
  })
  const p1 = cola.encolar(srv.trabajo(renombrar))
  assert.equal(v.mostrados.length, 0)
  // Un «Subir» mientras el formulario guarda: se ve al instante y se guarda después.
  const p2 = cola.encolar(srv.trabajo(mover('b', 'arriba')), mover('b', 'arriba'))
  assert.equal(ids(v.actual), 'deb,b,a,c')
  await tick()
  srv.esperando.shift().ok()
  await p1
  assert.equal(v.actual.finanzas.cuentas.find((c) => c.id === 'a').nombre, 'Nueva')
  assert.equal(ids(v.actual), 'deb,b,a,c')
  await tick()
  srv.esperando.shift().ok()
  await p2
  assert.equal(ids(v.actual), 'deb,b,a,c')
  assert.equal(ids(srv.guardado), 'deb,b,a,c')
  assert.equal(srv.guardado.finanzas.cuentas.find((c) => c.id === 'a').nombre, 'Nueva')
})

test('un cambio que lanza (cuenta borrada) no cambia la vista y el error llega a quien encoló', async () => {
  const srv = servidor(demo())
  const v = vista(demo())
  const cola = crearCola(v)
  const p = cola.encolar(srv.trabajo(mover('zz', 'arriba')), mover('zz', 'arriba'))
  assert.equal(v.mostrados.length, 0)
  await tick()
  // El servidor también lo rechaza: `saveFinanzas` lanza `CuentaBorrada`.
  assert.throws(() => moverCuenta(srv.guardado.finanzas, 'zz', 'arriba'), CuentaBorrada)
  const espera = srv.esperando.shift()
  try {
    espera.ok()
  } catch (e) {
    espera.mal(e)
  }
  await assert.rejects(p, CuentaBorrada)
  assert.equal(ids(v.actual), 'deb,a,b,c')
  assert.equal(cola.pendientes(), 0)
})

test('cola compartida: la vista que se vuelve a montar espera los guardados de la vieja y recibe sus resultados', async () => {
  const srv = servidor(demo())
  const { cola, conectar } = crearColaCompartida()
  // Primera instancia de Finanzas: tres «Subir» con la red lenta.
  const vieja = vista(demo())
  conectar(vieja)
  const p1 = cola.encolar(srv.trabajo(mover('c', 'arriba')), mover('c', 'arriba'))
  const p2 = cola.encolar(srv.trabajo(mover('c', 'arriba')), mover('c', 'arriba'))
  const p3 = cola.encolar(srv.trabajo(mover('b', 'arriba')), mover('b', 'arriba'))
  assert.equal(ids(vieja.actual), 'deb,c,b,a')
  await tick()
  srv.esperando.shift().ok()
  await p1
  // El dueño va a Inicio y vuelve: la instancia nueva arranca con lo que App
  // tiene (lo último que pintó la vieja) y se conecta a la misma cola.
  const nueva = vista(vieja.actual)
  conectar(nueva)
  const p4 = cola.encolar(srv.trabajo(mover('a', 'arriba')), mover('a', 'arriba'))
  assert.equal(ids(nueva.actual), 'deb,c,a,b')
  // Un solo guardado a la vez: el de la instancia nueva espera a los de la vieja.
  await tick()
  assert.equal(srv.esperando.length, 1)
  srv.esperando.shift().ok()
  await p2
  await tick()
  assert.equal(srv.esperando.length, 1)
  srv.esperando.shift().ok()
  await p3
  await tick()
  srv.esperando.shift().ok()
  await p4
  // Lo guardado al final tiene los cuatro movimientos, en orden.
  assert.deepEqual(srv.guardados, ['deb,a,c,b', 'deb,c,a,b', 'deb,c,b,a', 'deb,c,a,b'])
  assert.equal(ids(nueva.actual), 'deb,c,a,b')
  // La vieja ya no recibe nada tras la conexión de la nueva.
  assert.deepEqual(vieja.mostrados, ['deb,a,c,b', 'deb,c,a,b', 'deb,c,b,a'])
})

test('cola compartida: sin vista conectada no se puede encolar', () => {
  const { cola } = crearColaCompartida()
  assert.throws(() => cola.encolar(async () => demo()), /sin vista/)
})

// App conecta su vista como base (`conectarBase`): Inicio puede guardar una
// compra a meses aunque Finanzas nunca se haya montado, sin «Cola sin vista».
test('cola compartida sin Finanzas montada: la base (App) recibe lo guardado', async () => {
  const srv = servidor(demo())
  const { cola, conectarBase } = crearColaCompartida()
  const app = vista(demo())
  conectarBase(app)
  const p = cola.encolar(srv.trabajo(mover('c', 'arriba')))
  await tick()
  srv.esperando.shift().ok()
  await p
  assert.deepEqual(app.mostrados, ['deb,a,c,b'])
})

test('cola compartida: Finanzas se monta encima de la base y al desmontarse vuelve la base; sin carreras', async () => {
  const srv = servidor(demo())
  const { cola, conectar, conectarBase } = crearColaCompartida()
  const app = vista(demo())
  conectarBase(app)
  // Inicio guarda (la red lenta) y el dueño abre Finanzas, que reordena.
  const p1 = cola.encolar(srv.trabajo(mover('c', 'arriba')))
  const fin = vista(app.actual)
  // Como Finanzas: lo que pinta también lo guarda en App (`saved`).
  const desconectar = conectar({ leer: fin.leer, mostrar: (x) => (fin.mostrar(x), app.mostrar(x)) })
  const p2 = cola.encolar(srv.trabajo(mover('b', 'arriba')), mover('b', 'arriba'))
  assert.equal(ids(fin.actual), 'deb,b,a,c')
  await tick()
  // Uno a la vez: el reordenamiento espera al guardado de Inicio.
  assert.equal(srv.esperando.length, 1)
  srv.esperando.shift().ok()
  await p1
  // El resultado de Inicio se pinta en Finanzas con el reordenamiento encima.
  assert.equal(ids(fin.actual), 'deb,a,b,c')
  // El dueño vuelve a Inicio antes de que termine el reordenamiento, y desde
  // Inicio anota otra compra a meses (otro guardado detrás).
  desconectar()
  const p3 = cola.encolar(srv.trabajo(mover('c', 'arriba')))
  await tick()
  assert.equal(srv.esperando.length, 1)
  srv.esperando.shift().ok()
  await p2
  await tick()
  srv.esperando.shift().ok()
  await p3
  // Lo guardado tiene los tres cambios, en orden: nada se pisó.
  assert.deepEqual(srv.guardados, ['deb,a,c,b', 'deb,a,b,c', 'deb,a,c,b'])
  // Lo de después de desmontar llega a App (la base), no a la vista desmontada.
  assert.equal(ids(app.actual), 'deb,a,c,b')
  assert.deepEqual(fin.mostrados, ['deb,b,a,c', 'deb,a,b,c'])
})

test('cola compartida: desconectar una instancia vieja no quita la nueva', async () => {
  const srv = servidor(demo())
  const { cola, conectar, conectarBase } = crearColaCompartida()
  const app = vista(demo())
  conectarBase(app)
  const vieja = vista(demo())
  const quitarVieja = conectar(vieja)
  const nueva = vista(demo())
  conectar(nueva)
  // React desmonta la vieja después de montar la nueva.
  quitarVieja()
  const p = cola.encolar(srv.trabajo(mover('c', 'arriba')))
  await tick()
  srv.esperando.shift().ok()
  await p
  assert.deepEqual(nueva.mostrados, ['deb,a,c,b'])
  assert.deepEqual(app.mostrados, [])
  assert.deepEqual(vieja.mostrados, [])
})
