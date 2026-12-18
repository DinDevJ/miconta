import { esCajitaNu, fechaBase, madreDe, ultimoSaldo, type Cuenta, type Finanzas } from './finanzas.ts'
import { cajitaRespondida, type Movimiento } from './movimientos.ts'

// Pendientes de cajita: los avisos de cajita de Nu que el dueño aún no contesta
// y que su saldo capturado todavía no refleja.

export function cajitasNu(f: Finanzas): Cuenta[] {
  return f.cuentas.filter((c) => esCajitaNu(c, f.cuentas))
}

// La fecha base más vieja entre las cajitas de Nu y sus madres, con el último
// saldo hasta el mes de `hoy`. '' si alguna no tiene saldo: todo aviso es
// posterior. Un aviso del mismo día de la base ya está en el saldo capturado.
export function baseNu(f: Finanzas, hoy: string): string {
  const mes = hoy.slice(0, 7)
  const cuentas = new Set<Cuenta>()
  for (const c of cajitasNu(f)) {
    cuentas.add(c)
    const madre = madreDe(c, f.cuentas)
    if (madre) cuentas.add(madre)
  }
  let base = ''
  for (const c of cuentas) {
    const s = ultimoSaldo(c, mes)
    if (!s) return ''
    const b = fechaBase(s)
    if (!base || b < base) base = b
  }
  return base
}

// Avisos de cajita (no ignorados) sin respuesta y posteriores a `baseNu`, del
// más reciente al más viejo. Sin cajitas de Nu no hay pendientes.
export function pendientesCajita(movs: Movimiento[], f: Finanzas, hoy: string): Movimiento[] {
  if (cajitasNu(f).length === 0) return []
  const base = baseNu(f, hoy)
  return movs
    .filter((m) => m.clase === 'cajita' && m.tipo === 'cajita' && !cajitaRespondida(m) && m.fecha > base)
    .sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : a.id < b.id ? 1 : -1))
}
