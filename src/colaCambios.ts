// Cola de guardados con cambios optimistas (pura, sin React ni Appwrite;
// probada). Finanzas la usa para reordenar cuentas sin esperar a la red:
// el cambio se ve al instante y los guardados van uno tras otro, en el orden
// en que se pidieron, para que uno no pise al otro.
//
// - `encolar(trabajo, optimista)`: si hay `optimista`, se aplica de inmediato
//   a lo que se ve. `trabajo` (p. ej. `saveFinanzas(cambio)`, que aplica el
//   cambio a lo guardado) corre cuando terminan los anteriores, aunque alguno
//   haya fallado.
// - Al volver un trabajo se muestra lo guardado con los cambios optimistas que
//   siguen en la cola encima: un resultado intermedio nunca deshace en
//   pantalla los movimientos posteriores.
// - Si un trabajo falla, se quita su cambio optimista (se vuelve a lo último
//   guardado con los que siguen pendientes) y el error llega a quien encoló.
// - Lo que se muestra conserva los objetos que no cambiaron (`conservar`): un
//   guardado que regresa lo mismo que ya se ve no provoca otro render.
// - `crearColaCompartida`: una sola cola para todas las instancias de una
//   vista que se desmonta y se vuelve a montar (Finanzas al cambiar de vista).
export type Paso<T> = (x: T) => T

export type Cola<T> = {
  encolar: (trabajo: () => Promise<T>, optimista?: Paso<T>) => Promise<T>
  pendientes: () => number
}

type Item<T> = { optimista?: Paso<T> }

// Un paso que lanza (p. ej. `CuentaBorrada`) no cambia nada.
function intentar<T>(paso: Paso<T>, x: T): T {
  try {
    return paso(x)
  } catch {
    return x
  }
}

const plano = (x: unknown): x is Record<string, unknown> => {
  if (x === null || typeof x !== 'object' || Array.isArray(x)) return false
  const proto = Object.getPrototypeOf(x)
  return proto === Object.prototype || proto === null
}

// `nuevo` con los objetos y arreglos de `antes` que valen lo mismo: si todo
// vale lo mismo, devuelve `antes` tal cual. Solo para datos JSON (objetos
// planos, arreglos y primitivos, incluidos bigint); cualquier otra cosa se
// compara por identidad.
export function conservar<T>(antes: T, nuevo: T): T {
  if (Object.is(antes, nuevo)) return antes
  if (Array.isArray(antes) && Array.isArray(nuevo)) {
    const r = nuevo.map((x, i) => (i < antes.length ? conservar(antes[i], x) : x))
    return r.length === antes.length && r.every((x, i) => x === antes[i]) ? antes : (r as T)
  }
  if (plano(antes) && plano(nuevo)) {
    const r: Record<string, unknown> = {}
    let igual = Object.keys(antes).length === Object.keys(nuevo).length
    for (const k of Object.keys(nuevo)) {
      const tiene = Object.prototype.hasOwnProperty.call(antes, k)
      r[k] = tiene ? conservar(antes[k], nuevo[k]) : nuevo[k]
      if (!tiene || r[k] !== antes[k]) igual = false
    }
    return igual ? antes : (r as T)
  }
  return nuevo
}

// `leer` da lo que se ve ahora; `mostrar` lo reemplaza (solo se llama si
// algo cambió).
export function crearCola<T>({ leer, mostrar }: { leer: () => T; mostrar: (x: T) => void }): Cola<T> {
  let cadena: Promise<unknown> = Promise.resolve()
  const pendientes: Item<T>[] = []
  // Lo último guardado que se conoce; al empezar una cola vacía, lo que se ve
  // (se lee al encolar, no al crear: una cola compartida se crea sin vista).
  let base = undefined as T
  const encima = (x: T) => pendientes.reduce((y, it) => (it.optimista ? intentar(it.optimista, y) : y), x)
  const pintar = (x: T) => {
    const antes = leer()
    const nuevo = conservar(antes, x)
    if (nuevo !== antes) mostrar(nuevo)
  }
  const quitar = (it: Item<T>) => {
    const i = pendientes.indexOf(it)
    if (i >= 0) pendientes.splice(i, 1)
  }
  return {
    pendientes: () => pendientes.length,
    encolar(trabajo, optimista) {
      if (pendientes.length === 0) base = leer()
      const item: Item<T> = { optimista }
      pendientes.push(item)
      if (optimista) pintar(intentar(optimista, leer()))
      const hecho = cadena.then(() => trabajo())
      cadena = hecho.catch(() => undefined)
      return hecho.then(
        (guardado) => {
          quitar(item)
          base = guardado
          pintar(encima(guardado))
          return guardado
        },
        (e: unknown) => {
          quitar(item)
          if (item.optimista) pintar(encima(base))
          throw e
        },
      )
    },
  }
}

export type Vista<T> = { leer: () => T; mostrar: (x: T) => void }

// Una cola que vive más que la vista que la usa. Al montarse, cada instancia
// se `conecta` (reemplaza a la anterior): sus guardados esperan a los que la
// instancia vieja dejó en curso, y lo que estos devuelvan se pinta en la vista
// nueva, no en la copia congelada de la vieja. `conectar` devuelve con qué
// desconectarse al desmontarse: solo quita la vista si sigue siendo esa (una
// instancia vieja que se desmonta tarde no desconecta a la nueva).
// `conectarBase` pone la vista que se usa cuando no hay ninguna instancia
// conectada (App, que siempre está montada: sus `settings`), así otra pantalla
// (Inicio, con «Agregar gasto» a meses) puede encolar aunque Finanzas nunca se
// haya montado, y lo que vuelva tras desmontar Finanzas llega a App. Sin base
// ni instancia, encolar lanza.
export function crearColaCompartida<T>(): {
  cola: Cola<T>
  conectar: (v: Vista<T>) => () => void
  conectarBase: (v: Vista<T>) => () => void
} {
  let vista: Vista<T> | null = null
  let base: Vista<T> | null = null
  const actual = () => {
    const v = vista ?? base
    if (!v) throw new Error('Cola sin vista conectada')
    return v
  }
  return {
    cola: crearCola<T>({ leer: () => actual().leer(), mostrar: (x) => actual().mostrar(x) }),
    conectar: (v) => {
      vista = v
      return () => {
        if (vista === v) vista = null
      }
    },
    conectarBase: (v) => {
      base = v
      return () => {
        if (base === v) base = null
      }
    },
  }
}
