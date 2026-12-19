// Gastos anotados a mano («Agregar gasto»): la fila de `movimientos` que crea
// o reescribe el navegador. Puro y probado; la escritura vive en api.ts
// (`crearGastoManual`, `editarGastoManual`).
import { bancoDeCuenta, type Cuenta } from './finanzas.ts'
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
