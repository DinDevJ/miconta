// Guardado de préstamos desde el navegador: la lógica de `listPrestamos`,
// `crearPrestamo` y `editarPrestamo` de api.ts con los pasos de Appwrite
// inyectados, como `metasGuardado.ts`. Puro y probado
// (`tests/prestamos-guardado.test.mjs`). No hay duplicados por nombre: dos
// préstamos a la misma persona son válidos.
import type { Cuenta } from './finanzas.ts'
import { MAX_PRESTAMOS, payloadPrestamo, prestamoError, readPrestamo, type DatosPrestamo, type Prestamo } from './prestamos.ts'
import { filaDelDueno } from './movimientos.ts'

// Las columnas de una fila nueva de `prestamos` (sin id ni permisos).
export type FilaPrestamo = { creada: string; payload: string }

// La entrada y salida de `crearPrestamoCon` y `editarPrestamoCon` (en api.ts,
// Appwrite), siempre sobre la fila con el id del préstamo.
export type PasosPrestamo = {
  // Todos los préstamos guardados del dueño (`listPrestamos`).
  listar: () => Promise<Prestamo[]>
  // Las cuentas de Finanzas guardadas, para validar de dónde salió el dinero.
  cuentas: () => Promise<Cuenta[]>
  // Crea la fila con los permisos del dueño.
  crear: (fila: FilaPrestamo) => Promise<Prestamo>
  // La fila guardada como préstamo; null si no existe o no es del dueño.
  leer: () => Promise<Prestamo | null>
  // Reescribe solo el `payload` de la fila.
  escribir: (payload: string) => Promise<Prestamo>
  // El error es por falta de permiso de crear en la tabla.
  sinPermiso: (err: unknown) => boolean
}

export const SIN_TABLA_PRESTAMOS = 'Falta crear la tabla prestamos en Appwrite (ver la guía de préstamos).'
// Un 401 puede ser la sesión vencida, la falta del permiso de crear o de la
// tabla (`infra/resources.json`).
export const SIN_PERMISO_PRESTAMO =
  'No pude guardar el préstamo. Cierra sesión y vuelve a entrar; si sigue igual, falta crear la tabla prestamos en Appwrite o darle permiso de crear (ver la guía de préstamos).'
export const LIMITE_PRESTAMOS = `Ya tienes ${MAX_PRESTAMOS} préstamos; borra alguno para agregar otro.`

// El préstamo que se edita ya no está (se borró en otra sesión).
export class PrestamoBorrado extends Error {
  constructor() {
    super('Ese préstamo ya no existe; quizá se borró en otra sesión.')
    this.name = 'PrestamoBorrado'
  }
}

export type FilaLeida = { $id: string; $permissions?: unknown; payload?: unknown; creada?: unknown }

// Orden de creación y luego por id.
const porCreacion = (a: Prestamo, b: Prestamo) =>
  a.creada !== b.creada ? (a.creada < b.creada ? -1 : 1) : a.id < b.id ? -1 : a.id > b.id ? 1 : 0

// Las filas de `prestamos` como préstamos: solo las del dueño (`filaDelDueno`:
// con `create("users")`, otro usuario podría crear una legible por todos), sin
// las ilegibles (`readPrestamo`), en orden de creación y luego por id.
export function filasDePrestamos(rows: FilaLeida[], userId: string): Prestamo[] {
  const prestamos: Prestamo[] = []
  for (const row of rows) {
    if (!filaDelDueno(row, userId)) continue
    const p = readPrestamo(row)
    if (p) prestamos.push(p)
  }
  return prestamos.sort(porCreacion)
}

// El préstamo `id` con los datos `d` (persona sin espacios de más).
const nuevoPrestamo = (id: string, d: DatosPrestamo, creada: string): Prestamo => ({
  ...d,
  persona: typeof d.persona === 'string' ? d.persona.trim() : d.persona,
  pagos: d.pagos ?? [],
  id,
  creada,
})

// Valida `p` como edición del préstamo guardado `previa`. Una cuenta de origen
// que no cambió no se revisa: si se borró de Finanzas se conserva (como el
// apartado de una meta) y no impide marcar pagos.
function errorAlEditar(p: Prestamo, previa: Prestamo, cuentas: Cuenta[]): string | null {
  const datos: DatosPrestamo = p.cuentaId === previa.cuentaId ? { ...p, cuentaId: undefined } : p
  return prestamoError(datos, cuentas)
}

// Crea el préstamo `id` (de `nuevoIdPrestamo`, el mismo en cada reintento) con
// `d`, validado (`prestamoError`, máximo de 100). Si la fila ya está (un intento
// anterior que sí se guardó: 409 o respuesta perdida) es «ya guardado»: se
// devuelve, y si se guardó con otros datos se reescribe con `d` conservando su
// `creada`. `ahora` (ISO UTC) es `creada`.
export async function crearPrestamoCon(id: string, d: DatosPrestamo, ahora: string, pasos: PasosPrestamo): Promise<Prestamo> {
  const [otros, cuentas] = await Promise.all([pasos.listar(), pasos.cuentas()])
  const previa = otros.find((o) => o.id === id)
  if (previa) {
    const p = nuevoPrestamo(id, d, previa.creada)
    const error = errorAlEditar(p, previa, cuentas)
    if (error) throw new Error(error)
    const payload = payloadPrestamo(p)
    return payload === payloadPrestamo(previa) ? previa : pasos.escribir(payload)
  }
  const p = nuevoPrestamo(id, d, ahora)
  const error = prestamoError(p, cuentas)
  if (error) throw new Error(error)
  if (otros.length >= MAX_PRESTAMOS) throw new Error(LIMITE_PRESTAMOS)
  const fila = { creada: ahora, payload: payloadPrestamo(p) }
  try {
    return await pasos.crear(fila)
  } catch (err) {
    if (pasos.sinPermiso(err)) throw new Error(SIN_PERMISO_PRESTAMO)
    // Una respuesta perdida puede seguir a una escritura que sí se hizo.
    const guardada = await pasos.leer().catch(() => null)
    if (!guardada) throw err
    return payloadPrestamo(guardada) === fila.payload ? guardada : pasos.escribir(fila.payload)
  }
}

// Aplica `cambio` al préstamo `id` tal como está guardado ahora (nunca a la
// copia de la pestaña, para que un pago marcado en otro lugar no se pierda), lo
// valida y reescribe solo su `payload`. Conserva `id` y `creada`. Sin cambios
// no escribe. Lanza `PrestamoBorrado` si ya no existe o no es del dueño.
export async function editarPrestamoCon(
  id: string,
  cambio: (p: Prestamo) => Prestamo,
  pasos: PasosPrestamo,
): Promise<Prestamo> {
  const cuentas = await pasos.cuentas()
  // Lo guardado se lee al final, lo más cerca posible de la escritura.
  const previa = await pasos.leer()
  if (!previa) throw new PrestamoBorrado()
  const p: Prestamo = { ...cambio(previa), id, creada: previa.creada }
  const error = errorAlEditar(p, previa, cuentas)
  if (error) throw new Error(error)
  const payload = payloadPrestamo(p)
  return payload === payloadPrestamo(previa) ? previa : pasos.escribir(payload)
}

// La lista con `p` en lugar del préstamo de su id (o agregado, en orden de
// creación), para `usePrestamos` tras guardar.
export function conPrestamo(prestamos: Prestamo[], p: Prestamo): Prestamo[] {
  const i = prestamos.findIndex((x) => x.id === p.id)
  if (i >= 0) return prestamos.map((x, k) => (k === i ? p : x))
  return [...prestamos, p].sort(porCreacion)
}
export const sinPrestamo = (prestamos: Prestamo[], id: string): Prestamo[] => prestamos.filter((p) => p.id !== id)
