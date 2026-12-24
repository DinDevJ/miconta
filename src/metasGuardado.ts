// Guardado de metas desde el navegador: la lógica de `listMetas`, `crearMeta`
// y `editarMeta` de api.ts con los pasos de Appwrite inyectados. Puro y
// probado (`tests/metas-api-navegador.test.mjs`).
import type { Cuenta } from './finanzas.ts'
import { claveMeta, metaError, payloadMeta, readMeta, type DatosMeta, type Meta } from './metas.ts'
import { filaDelDueno } from './movimientos.ts'

// Las columnas de una fila nueva de `metas` (sin id ni permisos).
export type FilaMeta = { creada: string; payload: string }

// La entrada y salida de `crearMetaCon` y `editarMetaCon` (en api.ts, Appwrite),
// siempre sobre la fila con el id de la meta.
export type PasosMeta = {
  // Todas las metas guardadas del dueño (`listMetas`).
  listar: () => Promise<Meta[]>
  // Las cuentas de Finanzas guardadas, para validar el apartado ligado.
  cuentas: () => Promise<Cuenta[]>
  // Crea la fila con los permisos del dueño.
  crear: (fila: FilaMeta) => Promise<Meta>
  // La fila guardada como meta; null si no existe o no es del dueño.
  leer: () => Promise<Meta | null>
  // Reescribe solo el `payload` de la fila.
  escribir: (payload: string) => Promise<Meta>
  // El error es por falta de permiso de crear en la tabla.
  sinPermiso: (err: unknown) => boolean
}

// Un 401 puede ser la sesión vencida, la falta del permiso de crear o de la
// tabla (`infra/resources.json`).
export const SIN_PERMISO_META =
  'No pude guardar la meta. Cierra sesión y vuelve a entrar; si sigue igual, falta crear la tabla metas en Appwrite o darle permiso de crear (ver la guía de metas).'
export const SIN_TABLA_METAS = 'Falta crear la tabla metas en Appwrite (ver la guía de metas).'

// La meta que se edita ya no está (otra sesión o Muse la borró).
export class MetaBorrada extends Error {
  constructor() {
    super('Esa meta ya no existe; quizá se borró en otra sesión.')
    this.name = 'MetaBorrada'
  }
}

type FilaLeida = { $id: string; $permissions?: unknown; payload?: unknown; creada?: unknown }

// Las filas de `metas` como metas: solo las del dueño (`filaDelDueno`: con
// `create("users")`, otro usuario podría crear una legible por todos), sin
// las ilegibles (`readMeta`), en orden de creación y luego por id.
export function filasDeMetas(rows: FilaLeida[], userId: string): Meta[] {
  const metas: Meta[] = []
  for (const row of rows) {
    if (!filaDelDueno(row, userId)) continue
    const m = readMeta(row)
    if (m) metas.push(m)
  }
  return metas.sort((a, b) =>
    a.creada !== b.creada ? (a.creada < b.creada ? -1 : 1) : a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  )
}

// La meta `id` con los datos `d`, sin `origen` (la creó el navegador).
const nuevaMeta = (id: string, d: DatosMeta, creada: string): Meta => ({
  ...d,
  nombre: typeof d.nombre === 'string' ? d.nombre.trim() : d.nombre,
  id,
  creada,
})

// Valida `m` como edición de la meta guardada `previa`. Si no cambió su
// clave (nombre y periodo), un duplicado que ya estaba guardado (dos
// creaciones simultáneas) no impide guardarla: no es uno nuevo. La usan
// `editarMetaCon` y el PATCH de la API para Muse (`server/metas.ts`).
export function errorAlEditar(m: Meta, previa: Meta, otras: Meta[], cuentas: Cuenta[]): string | null {
  const clave = claveMeta(previa.nombre, previa.para)
  const igual = claveMeta(m.nombre, m.para) === clave
  const lista = [previa, ...otras.filter((o) => o.id !== previa.id && !(igual && claveMeta(o.nombre, o.para) === clave))]
  return metaError(m, lista, cuentas, previa.id)
}

// Crea la meta `id` (de `nuevoIdMeta`, el mismo en cada reintento) con `d`,
// validada contra las metas guardadas (duplicados, máximo de 200, apartado).
// Si la fila ya está (un intento anterior que sí se guardó: 409 o respuesta
// perdida) es «ya guardada»: se devuelve, y si se guardó con otros datos se
// reescribe con `d` conservando su `creada`. `ahora` (ISO UTC) es `creada`.
export async function crearMetaCon(id: string, d: DatosMeta, ahora: string, pasos: PasosMeta): Promise<Meta> {
  const [otras, cuentas] = await Promise.all([pasos.listar(), pasos.cuentas()])
  const previa = otras.find((o) => o.id === id)
  if (previa) {
    const m = nuevaMeta(id, d, previa.creada)
    const error = errorAlEditar(m, previa, otras, cuentas)
    if (error) throw new Error(error)
    const payload = payloadMeta(m)
    return payload === payloadMeta(previa) ? previa : pasos.escribir(payload)
  }
  const m = nuevaMeta(id, d, ahora)
  const error = metaError(m, otras, cuentas, id)
  if (error) throw new Error(error)
  const fila = { creada: ahora, payload: payloadMeta(m) }
  try {
    return await pasos.crear(fila)
  } catch (err) {
    if (pasos.sinPermiso(err)) throw new Error(SIN_PERMISO_META)
    // Una respuesta perdida puede seguir a una escritura que sí se hizo.
    const guardada = await pasos.leer().catch(() => null)
    if (!guardada) throw err
    return payloadMeta(guardada) === fila.payload ? guardada : pasos.escribir(fila.payload)
  }
}

// Aplica `cambio` a la meta `id` tal como está guardada ahora (nunca a la copia
// de la pestaña, para que un +1 hecho en otro lugar no se pierda), la valida y
// reescribe solo su `payload`. Conserva `id`, `creada` y `origen`. Sin cambios
// no escribe. Lanza `MetaBorrada` si ya no existe o no es del dueño.
export async function editarMetaCon(id: string, cambio: (m: Meta) => Meta, pasos: PasosMeta): Promise<Meta> {
  const [otras, cuentas] = await Promise.all([pasos.listar(), pasos.cuentas()])
  // Lo guardado se lee al final, lo más cerca posible de la escritura.
  const previa = await pasos.leer()
  if (!previa) throw new MetaBorrada()
  const m: Meta = { ...cambio(previa), id, creada: previa.creada, origen: previa.origen }
  if (m.origen === undefined) delete m.origen
  const error = errorAlEditar(m, previa, otras, cuentas)
  if (error) throw new Error(error)
  const payload = payloadMeta(m)
  return payload === payloadMeta(previa) ? previa : pasos.escribir(payload)
}
