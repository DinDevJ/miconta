// Gastos anotados a mano («Agregar gasto»): la fila de `movimientos` que crea
// o reescribe el navegador. Puro y probado; la escritura vive en api.ts
// (`crearGastoManual`, `editarGastoManual`).
import { bancoDeCuenta, type Cuenta } from './finanzas.ts'
import { money, units } from './model.ts'
import {
  CATEGORIAS,
  enMexico,
  esManual,
  FUENTE_MANUAL,
  gastoManualError,
  normalizarMonto,
  type Aviso,
  type Banco,
  type GastoManual,
} from './movimientos.ts'
import { BANCOS, corteQueContiene, fechaPrimerCorte, limiteDelCorte } from './tarjetas.ts'

// Lo que se teclea en el diálogo. `categoria` '' es «Sin categoría».
export type DatosGasto = {
  monto: string
  comercio: string
  categoria: string
  cuentaId: string
  fecha: string
  nota?: string
}

// Las columnas de la fila (sin permisos ni id).
export type FilaGasto = {
  month: string
  fecha: string
  fuente: typeof FUENTE_MANUAL
  estado: 'revisado'
  payload: string
}

// El `Banco` de movimientos de una cuenta (por su institución o la de su cuenta
// madre); 'Otro' si el banco no tiene lector de avisos o no se reconoce.
export function bancoDeGasto(c: Cuenta, cuentas: Cuenta[]): Banco {
  const clave = bancoDeCuenta(c, cuentas)
  return (clave && BANCOS[clave].aviso) || 'Otro'
}

const esInstante = (v: unknown): v is string => enMexico(v) !== null

// La fila de un gasto anotado a mano con id `id`. `ahora` (ISO) es el momento
// de guardar: da «hoy» en México para validar y, al crear, la hora de captura.
// Con `previo` (el payload guardado, al editar) conserva su hora de captura y
// sus demás llaves, y reescribe solo `manual` y `recibido`; la cuenta ya
// borrada puede quedarse si no se cambia. `recibido` es la hora de captura solo
// si la fecha del gasto es la de la captura en México; si no, '' (sin hora: no
// se adelanta una compra de otro día). Un dato inválido lanza un Error con el
// motivo en español (`gastoManualError`).
export function filaGastoManual(
  id: string,
  d: DatosGasto,
  cuentas: Cuenta[],
  ahora: string,
  previo?: Aviso['payload'] | null,
): FilaGasto {
  const hoy = enMexico(ahora)?.fecha ?? ahora.slice(0, 10)
  const error = gastoManualError({ ...d, hoy })
  if (error) throw new Error(error)
  const anterior = previo?.manual && typeof previo.manual === 'object' ? previo.manual : undefined
  const cuenta = cuentas.find((c) => c.id === d.cuentaId)
  let banco: string
  let medio: GastoManual['medio']
  if (cuenta) {
    banco = bancoDeGasto(cuenta, cuentas)
    medio = cuenta.tipo === 'tarjeta' ? 'tarjeta' : 'cuenta'
  } else if (anterior && anterior.cuentaId === d.cuentaId) {
    banco = typeof anterior.banco === 'string' ? anterior.banco : 'Otro'
    medio = anterior.medio === 'tarjeta' ? 'tarjeta' : 'cuenta'
  } else throw new Error('Elige con qué pagaste.')
  const capturado = anterior && esInstante(anterior.capturado) ? anterior.capturado : ahora
  const nota = d.nota?.trim() ?? ''
  const manual: GastoManual = {
    monto: normalizarMonto(d.monto),
    comercio: d.comercio.trim(),
    categoria: (CATEGORIAS as readonly string[]).includes(d.categoria) ? d.categoria : '',
    cuentaId: d.cuentaId,
    banco,
    medio,
    ...(nota ? { nota } : {}),
    capturado,
  }
  const recibido = enMexico(capturado)?.fecha === d.fecha ? capturado : ''
  const base = previo ?? {
    eventId: id,
    tipoMensaje: 'manual',
    fuente: FUENTE_MANUAL,
    fuenteNombre: 'Anotado a mano',
    titulo: '',
    texto: '',
  }
  return {
    month: d.fecha.slice(0, 7),
    fecha: d.fecha,
    fuente: FUENTE_MANUAL,
    estado: 'revisado',
    payload: JSON.stringify({ ...base, recibido, manual }),
  }
}

// Las columnas que se reescriben de un gasto ya guardado.
export type CambioGasto = Pick<FilaGasto, 'month' | 'fecha' | 'payload'>

// JSON con las llaves ordenadas, para comparar payloads sin depender del orden.
function canonico(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(canonico).join(',') + ']'
  if (v && typeof v === 'object')
    return (
      '{' +
      Object.keys(v)
        .sort()
        .map((k) => JSON.stringify(k) + ':' + canonico((v as Record<string, unknown>)[k]))
        .join(',') +
      '}'
    )
  return JSON.stringify(v) ?? 'null'
}

// Tras un reintento de crear (409, o la fila hallada después de un error), lo
// guardado puede ser de un intento anterior con otros datos: el dueño pudo
// corregir el formulario después de un error ambiguo. Devuelve las columnas a
// reescribir con `d` (conserva la hora de captura guardada), o null si lo
// guardado ya es `d`.
export function reescrituraTrasReintento(
  guardado: Aviso,
  d: DatosGasto,
  cuentas: Cuenta[],
  ahora: string,
): CambioGasto | null {
  const fila = filaGastoManual(guardado.id, d, cuentas, ahora, guardado.payload)
  const igual =
    fila.month === guardado.month &&
    fila.fecha === guardado.fecha &&
    canonico(JSON.parse(fila.payload)) === canonico(guardado.payload)
  return igual ? null : { month: fila.month, fecha: fila.fecha, payload: fila.payload }
}

// La entrada y salida de `crearGasto` (en api.ts, Appwrite).
export type PasosGasto = {
  // Crea la fila con los permisos del dueño.
  crear: (fila: FilaGasto) => Promise<Aviso>
  // La fila guardada con ese id, o null si no existe.
  leer: () => Promise<Aviso | null>
  // Reescribe month, fecha y payload de la fila guardada.
  reescribir: (cambio: CambioGasto) => Promise<Aviso>
  // El error es por falta de permiso de crear en la tabla.
  sinPermiso: (err: unknown) => boolean
}

// Un 401 puede ser la sesión vencida o la falta del permiso de crear en la tabla.
export const SIN_PERMISO_CREAR =
  'No pude guardar. Cierra sesión y vuelve a entrar; si sigue igual, falta dar permiso de crear en la tabla movimientos (ver la guía del paso 5).'

// Crea el gasto anotado a mano `id` con `d`. Un error tras el que la fila sí
// quedó guardada (409 o respuesta perdida) cuenta como guardado, pero si lo
// guardado es de un intento anterior con otros datos, se reescribe con `d`:
// lo que se devuelve es siempre lo que quedó guardado. Sin permiso de crear en
// la tabla, lo dice en español.
export async function crearGasto(
  id: string,
  d: DatosGasto,
  cuentas: Cuenta[],
  ahora: string,
  pasos: PasosGasto,
): Promise<Aviso> {
  const fila = filaGastoManual(id, d, cuentas, ahora)
  try {
    return await pasos.crear(fila)
  } catch (err) {
    if (pasos.sinPermiso(err)) throw new Error(SIN_PERMISO_CREAR)
    // Una respuesta perdida puede seguir a una escritura que sí se hizo.
    const guardado = await pasos.leer().catch(() => null)
    if (!guardado) throw err
    const cambio = reescrituraTrasReintento(guardado, d, cuentas, ahora)
    return cambio ? pasos.reescribir(cambio) : guardado
  }
}

// El aviso «Gasto anotado: $X MXN en <comercio>.» con lo que quedó guardado.
// null si el aviso no trae un gasto a mano legible.
export function textoGastoAnotado(a: Aviso): string | null {
  const g = esManual(a) ? a.payload.manual : undefined
  if (!g || typeof g !== 'object' || typeof g.monto !== 'string' || typeof g.comercio !== 'string') return null
  const monto = normalizarMonto(g.monto)
  if (!/^\d+(\.\d{1,2})?$/.test(monto)) return null
  return `Gasto anotado: ${money(units(monto), 'MXN')} en ${g.comercio.trim()}.`
}

// El aviso tras cerrar «Agregar gasto» con `anotados` (en el orden en que se
// guardaron): uno solo es `textoGastoAnotado`; varios, cuántos y el último.
// null si no hay ninguno o el último no se puede leer.
export function textoGastosAnotados(anotados: Aviso[]): string | null {
  const ultimo = anotados.at(-1)
  const texto = ultimo ? textoGastoAnotado(ultimo) : null
  if (!texto || anotados.length === 1) return texto
  return `Anotaste ${anotados.length} gastos. El último: ${texto.replace(/^Gasto anotado: /, '')}`
}

// El aviso dentro del diálogo tras «Guardar y anotar otro» (`anotados`: los
// guardados con el diálogo abierto, en orden). Lleva la cuenta, así que cambia
// en cada guardado aunque el gasto sea idéntico al anterior (un lector de
// pantalla lo vuelve a anunciar). '' sin ninguno.
export function textoAnotarOtro(anotados: Aviso[]): string {
  if (!anotados.length) return ''
  return (
    textoGastosAnotados(anotados) ??
    (anotados.length === 1 ? 'Gasto anotado.' : `Anotaste ${anotados.length} gastos.`)
  )
}

// «Agregar gasto» se ofrece solo con alguna tarjeta o cuenta: «Pagaste con»
// no ofrece apartados.
export const puedeAnotarGastos = (cuentas: Cuenta[]): boolean =>
  cuentas.some((c) => c.tipo === 'tarjeta' || c.tipo === 'cuenta')

// El formulario tras «Guardar y anotar otro»: vacío para el siguiente gasto,
// con la misma cuenta y la misma fecha (lo normal es anotar varias compras del
// mismo día con la misma tarjeta). La categoría vuelve a seguir al comercio.
export const siguienteGasto = (d: Required<DatosGasto>): Required<DatosGasto> => ({
  monto: '',
  comercio: '',
  categoria: '',
  cuentaId: d.cuentaId,
  fecha: d.fecha,
  nota: '',
})

// Lo guardado de un gasto anotado a mano, para prellenar el diálogo al editar
// (`capturado`: la hora en que se anotó, o '' si no se puede leer). null si el
// aviso no es manual o su payload no trae `manual`.
export function formularioDeGasto(a: Aviso): (Required<DatosGasto> & { capturado: string }) | null {
  const g = esManual(a) ? a.payload.manual : undefined
  if (!g || typeof g !== 'object' || Array.isArray(g)) return null
  const texto = (v: unknown) => (typeof v === 'string' ? v : '')
  return {
    monto: texto(g.monto),
    comercio: texto(g.comercio),
    categoria: texto(g.categoria),
    cuentaId: texto(g.cuentaId),
    fecha: a.fecha,
    nota: texto(g.nota),
    capturado: esInstante(g.capturado) ? g.capturado : '',
  }
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/

// La fecha límite del pago en que entra un gasto del día `fecha` con la tarjeta
// `t` (para «Entra en lo que pagas el …» del diálogo): la del periodo que
// contiene esa fecha, el mismo que suman `aPagarEstimado`/`proximosPagos`.
// null si no es tarjeta, le falta día de corte o de pago, la fecha no es
// AAAA-MM-DD o el gasto es de antes del primer corte de una tarjeta nueva
// (`antesDelPrimerCorte`): ese periodo no se paga en miconta.
export function limiteDelGasto(t: Cuenta, fecha: string): string | null {
  if (!conCorte(t, fecha) || antesDelPrimerCorte(t, fecha)) return null
  return limiteDelCorte(t, corteQueContiene(t.corte!, fecha))
}

// Un gasto de una tarjeta nueva cuyo periodo cierra antes de su primer corte
// (`primerCorte`): `periodoPorPagar` empieza en el periodo del primer corte, así
// que ningún «Por pagar» lo suma. false si no es tarjeta con corte y límite.
export function antesDelPrimerCorte(t: Cuenta, fecha: string): boolean {
  if (!conCorte(t, fecha)) return false
  const primero = fechaPrimerCorte(t)
  return primero !== null && corteQueContiene(t.corte!, fecha) < primero
}

export const AYUDA_ANTES_DEL_PRIMER_CORTE = 'Es de antes de tu primer corte: no entra en los pagos que sigo.'

const conCorte = (t: Cuenta, fecha: string) =>
  t.tipo === 'tarjeta' && t.corte !== undefined && t.limite !== undefined && FECHA.test(fecha)
