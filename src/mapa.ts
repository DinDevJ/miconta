// Mapa de cuentas: débito, sus apartados y tarjetas en columnas, y el orden
// que el dueño elige. Puro y probado. El orden es el del arreglo `cuentas`
// (sin campo nuevo); cada movimiento se aplica con `saveFinanzas` sobre lo
// guardado, nunca con un índice de la pestaña.
import { CuentaBorrada, type Cuenta, type Finanzas } from './finanzas.ts'

export type Destino = 'arriba' | 'abajo' | { antesDe: string }
export type GrupoMapa = { madre: Cuenta | null; apartados: Cuenta[] }
export type ColumnasMapa = { debito: Cuenta[]; grupos: GrupoMapa[]; tarjetas: Cuenta[] }

// El grupo dentro del cual se mueve una cuenta: las de débito, las tarjetas,
// los apartados de cada madre y los apartados sin madre (o con una madre que
// ya no es una cuenta de débito).
function grupo(c: Cuenta, cuentas: Cuenta[]): string {
  if (c.tipo !== 'apartado') return c.tipo
  const madre = c.madre && cuentas.some((o) => o.id === c.madre && o.tipo === 'cuenta')
  return madre ? 'apartado:' + c.madre : 'apartado'
}

// Las tres columnas en el orden guardado. Cada grupo de apartados sigue el
// orden de su madre; una madre sin apartados no tiene grupo, y los apartados
// sin madre van al final, en el grupo con `madre: null`.
export function columnasMapa(f: Finanzas): ColumnasMapa {
  const debito = f.cuentas.filter((c) => c.tipo === 'cuenta')
  const grupos: GrupoMapa[] = debito
    .map((madre) => ({ madre, apartados: f.cuentas.filter((a) => grupo(a, f.cuentas) === 'apartado:' + madre.id) }))
    .filter((g) => g.apartados.length > 0)
  const sueltos = f.cuentas.filter((a) => grupo(a, f.cuentas) === 'apartado')
  if (sueltos.length) grupos.push({ madre: null, apartados: sueltos })
  return { debito, grupos, tarjetas: f.cuentas.filter((c) => c.tipo === 'tarjeta') }
}

// Mueve la cuenta `id` dentro de su grupo: una posición arriba o abajo, o
// antes de `antesDe` (arrastre). Si el vecino ya no existe o es de otro grupo,
// va al final de su grupo. Las demás cuentas no cambian de lugar. Lanza
// `CuentaBorrada` si `id` ya no existe; en los extremos no cambia nada.
export function moverCuenta(f: Finanzas, id: string, destino: Destino): Finanzas {
  const cuenta = f.cuentas.find((c) => c.id === id)
  if (!cuenta) throw new CuentaBorrada()
  const suyo = grupo(cuenta, f.cuentas)
  const orden = f.cuentas.filter((c) => grupo(c, f.cuentas) === suyo)
  const desde = orden.indexOf(cuenta)
  const resto = f.cuentas.filter((c) => c !== cuenta)
  // Se saca la cuenta y se vuelve a poner justo antes o justo después de un
  // compañero de grupo: el orden relativo de las demás no cambia.
  const antes = (c: Cuenta) => resto.indexOf(c)
  const despues = (c: Cuenta) => resto.indexOf(c) + 1
  let lugar: number
  if (destino === 'arriba') {
    if (desde === 0) return f
    lugar = antes(orden[desde - 1])
  } else if (destino === 'abajo') {
    if (desde === orden.length - 1) return f
    lugar = despues(orden[desde + 1])
  } else {
    if (destino.antesDe === id) return f
    const vecino = orden.find((c) => c.id === destino.antesDe)
    // Soltarla sobre la que ya tiene justo debajo en su grupo no cambia el
    // orden del grupo: no se reacomoda el arreglo (ni se guarda nada) aunque
    // entre ambas haya cuentas de otros grupos.
    if (vecino && vecino === orden[desde + 1]) return f
    if (vecino) lugar = antes(vecino)
    else if (desde === orden.length - 1) return f
    else lugar = despues(orden[orden.length - 1])
  }
  const cuentas = [...resto.slice(0, lugar), cuenta, ...resto.slice(lugar)]
  if (cuentas.every((c, i) => c === f.cuentas[i])) return f
  return { ...f, cuentas }
}
