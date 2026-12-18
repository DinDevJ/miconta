import { money, units } from './model.ts'
import {
  avisoDespuesDelSaldo,
  esCajitaNu,
  fechaBase,
  madreDe,
  ultimoSaldo,
  type Cuenta,
  type Finanzas,
  type Saldo,
} from './finanzas.ts'
import { cajitaRespondida, type Movimiento } from './movimientos.ts'

// Pendientes de cajita: los avisos de cajita de Nu que el dueño aún no contesta
// y que su saldo capturado todavía no refleja.

export function cajitasNu(f: Finanzas): Cuenta[] {
  return f.cuentas.filter((c) => esCajitaNu(c, f.cuentas))
}

// Los últimos saldos (hasta el mes de `hoy`) de las cajitas de Nu y sus
// madres; null si alguna no tiene saldo: todo aviso es posterior.
function saldosNu(f: Finanzas, hoy: string): Saldo[] | null {
  const mes = hoy.slice(0, 7)
  const cuentas = new Set<Cuenta>()
  for (const c of cajitasNu(f)) {
    cuentas.add(c)
    const madre = madreDe(c, f.cuentas)
    if (madre) cuentas.add(madre)
  }
  const saldos: Saldo[] = []
  for (const c of cuentas) {
    const s = ultimoSaldo(c, mes)
    if (!s) return null
    saldos.push(s)
  }
  return saldos
}

// La fecha base más vieja entre las cajitas de Nu y sus madres, con el último
// saldo hasta el mes de `hoy`. '' si alguna no tiene saldo: todo aviso es
// posterior.
export function baseNu(f: Finanzas, hoy: string): string {
  const saldos = saldosNu(f, hoy)
  if (!saldos) return ''
  let base = ''
  for (const s of saldos) {
    const b = fechaBase(s)
    if (!base || b < base) base = b
  }
  return base
}

// Avisos de cajita (no ignorados) sin respuesta y posteriores
// (`avisoDespuesDelSaldo`) a alguno de los saldos de las cajitas de Nu y sus
// madres, del más reciente al más viejo. Sin cajitas de Nu no hay pendientes.
export function pendientesCajita(movs: Movimiento[], f: Finanzas, hoy: string): Movimiento[] {
  if (cajitasNu(f).length === 0) return []
  const saldos = saldosNu(f, hoy)
  const posterior = (m: Movimiento) => saldos === null || saldos.some((s) => avisoDespuesDelSaldo(m, s))
  return movs
    .filter((m) => m.clase === 'cajita' && m.tipo === 'cajita' && !cajitaRespondida(m) && posterior(m))
    .sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : a.id < b.id ? 1 : -1))
}

// Detalle de un aviso de cajita en Movimientos: el dueño contesta o corrige el
// monto aunque el aviso ya no sea pendiente.

// True si el último saldo capturado de `cajita` (hasta el mes de `hoy`) ya
// incluye el aviso: no es posterior a ese saldo (`avisoDespuesDelSaldo`).
// Sin saldo, nada lo incluye.
export function cajitaYaIncluida(m: Movimiento, cajita: Cuenta, hoy: string): boolean {
  const s = ultimoSaldo(cajita, hoy.slice(0, 7))
  return !!s && !avisoDespuesDelSaldo(m, s)
}

// Lo que el dueño ya contestó, para decirlo en el detalle; null si falta.
export function registroCajita(m: Movimiento, cajitas: Cuenta[]): string | null {
  if (m.enSaldo) return 'Ya registrado: ya estaba en tu saldo'
  if (m.monto === null) return null
  const nombre = cajitas.find((c) => c.id === m.cajita)?.nombre ?? 'una cajita que ya no está en Finanzas'
  return `Ya registrado: ${money(m.monto, 'MXN')} en ${nombre}`
}

// Un monto guardado (millonésimas, hasta 2 decimales) como texto para la caja.
export function montoEditable(monto: bigint): string {
  const centavos = (monto < 0n ? -monto : monto) / 10_000n
  return `${monto < 0n ? '-' : ''}${centavos / 100n}.${String(centavos % 100n).padStart(2, '0')}`
}

// ---------------------------------------------------------------- tope

// Las cuentas con tope de rendimiento cuyo saldo estimado (`estimados`) ya lo
// alcanzó: lo que pase del tope no rinde.
export function enSuTope(cuentas: Cuenta[], est: Map<string, { monto: bigint }>): Set<string> {
  const out = new Set<string>()
  for (const c of cuentas) {
    const e = est.get(c.id)
    if (c.tope !== undefined && e && e.monto >= units(c.tope)) out.add(c.id)
  }
  return out
}

export type OpcionCajita = { id: string; texto: string; deshabilitada: boolean }

// Las cajitas para contestar un aviso. A una entrada («Agregaste dinero a tu
// Cajita») no se le puede poner una cajita que ya está en su tope (`enTope`),
// salvo la que ya tenía contestada (para corregir el monto); a una salida, sí.
// `inicial`: la contestada, luego `ultimaCajita`, luego la primera disponible;
// '' si no hay. `sinCajita`: ninguna disponible, Guardar no aplica.
export function opcionesCajita(
  m: Movimiento,
  cajitas: Cuenta[],
  enTope: Set<string>,
  ultimaCajita?: string,
): { opciones: OpcionCajita[]; inicial: string; ayuda: string | null; sinCajita: boolean } {
  const entrada = m.direccion !== 'salida'
  const opciones = cajitas.map((c) => {
    const deshabilitada = entrada && enTope.has(c.id) && c.id !== m.cajita
    return { id: c.id, texto: deshabilitada ? `${c.nombre} (en su tope)` : c.nombre, deshabilitada }
  })
  const libres = opciones.filter((o) => !o.deshabilitada)
  const inicial = [m.cajita, ultimaCajita].find((id) => id && libres.some((o) => o.id === id)) ?? libres[0]?.id ?? ''
  const sinCajita = cajitas.length > 0 && libres.length === 0
  let ayuda: string | null = null
  if (sinCajita) {
    const [unica] = cajitas
    ayuda =
      cajitas.length === 1 && unica.tope !== undefined
        ? `${unica.nombre} ya está en su tope de ${money(units(unica.tope), 'MXN')}: no recibe más dinero.`
        : 'Tus cajitas ya están en su tope: no reciben más dinero.'
  }
  return { opciones, inicial, ayuda, sinCajita }
}
