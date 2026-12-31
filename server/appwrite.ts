// Cliente REST mínimo de Appwrite para las funciones de Vercel del consejero.
// Solo usa `fetch`; nada del navegador ni del SDK. La llave de servidor solo
// toca las preferencias y crea un JWT del dueño: las filas se leen con ese JWT,
// como el dueño, para que la seguridad por fila deje fuera las de otros usuarios.
import type { Receipt } from '../src/api.ts'
import { readSettings } from '../src/settings.ts'
import { cleanDetails, type Entry } from '../src/model.ts'
import { avisoDeFila, filaDelDueno, type Aviso } from '../src/movimientos.ts'
import { payloadMeta, type Meta } from '../src/metas.ts'
import { SIN_TABLA_METAS, filasDeMetas } from '../src/metasGuardado.ts'
import type { Prestamo } from '../src/prestamos.ts'
import { SIN_TABLA_PRESTAMOS, filasDePrestamos } from '../src/prestamosGuardado.ts'
import type { Datos } from './panorama.ts'

export type EntornoAppwrite = {
  endpoint: string
  project: string
  key: string
  userId: string
}
export type FetchImpl = typeof fetch

const PAGINA = 100
const BASE_DATOS = 'miconta'

const DURACION_JWT = 900 // segundos; basta para una invocación

const headers = (env: EntornoAppwrite, json = false): Record<string, string> => ({
  'X-Appwrite-Project': env.project,
  'X-Appwrite-Key': env.key,
  ...(json ? { 'Content-Type': 'application/json' } : {}),
})

// Sin llave: con el JWT Appwrite aplica la seguridad por fila del dueño.
const headersJwt = (env: EntornoAppwrite, jwt: string, json = false): Record<string, string> => ({
  'X-Appwrite-Project': env.project,
  'X-Appwrite-JWT': jwt,
  ...(json ? { 'Content-Type': 'application/json' } : {}),
})

// Mismas consultas que serializa el SDK de `appwrite`.
const consulta = (method: string, attribute?: string, values?: unknown[]) =>
  JSON.stringify({ method, ...(attribute ? { attribute } : {}), ...(values ? { values } : {}) })

// Una tabla que no existe da 404 al listar: `SinTabla` (mismo mensaje que
// `leerJson`) lo distingue de otro error.
class SinTabla extends Error {}

async function leerJson(res: Response, recurso: string): Promise<unknown> {
  if (!res.ok) throw new Error(`No se pudo leer ${recurso} de Appwrite (HTTP ${res.status}).`)
  try {
    return await res.json()
  } catch {
    throw new Error(`Appwrite devolvió una respuesta ilegible al leer ${recurso}.`)
  }
}

type Fila = { $id: string; [columna: string]: any } // eslint-disable-line @typescript-eslint/no-explicit-any

// JWT de corta duración del dueño (POST /users/{id}/jwts, scope users.write).
export async function crearJwt(env: EntornoAppwrite, fetchImpl: FetchImpl = fetch): Promise<string> {
  const res = await fetchImpl(`${env.endpoint}/users/${env.userId}/jwts`, {
    method: 'POST',
    headers: headers(env, true),
    body: JSON.stringify({ duration: DURACION_JWT }),
  })
  const cuerpo = (await leerJson(res, 'el acceso del usuario')) as { jwt?: unknown } | null
  if (!cuerpo || typeof cuerpo.jwt !== 'string' || !cuerpo.jwt)
    throw new Error('Appwrite no devolvió el acceso del usuario.')
  return cuerpo.jwt
}

// Todas las filas de la tabla que cumplen `filtros`, con cursor como el cliente
// web, leídas como el dueño (JWT).
async function filas(
  env: EntornoAppwrite,
  jwt: string,
  tabla: string,
  filtros: string[],
  orden: string,
  fetchImpl: FetchImpl,
): Promise<Fila[]> {
  const todas: Fila[] = []
  let cursor = ''
  for (;;) {
    const queries = [...filtros, orden, consulta('limit', undefined, [PAGINA])]
    if (cursor) queries.push(consulta('cursorAfter', undefined, [cursor]))
    const params = new URLSearchParams()
    for (const q of queries) params.append('queries[]', q)
    params.set('total', 'false')
    const url = `${env.endpoint}/tablesdb/${BASE_DATOS}/tables/${tabla}/rows?${params}`
    const res = await fetchImpl(url, { headers: headersJwt(env, jwt) })
    if (res.status === 404) throw new SinTabla(`No se pudo leer la tabla ${tabla} de Appwrite (HTTP 404).`)
    const cuerpo = (await leerJson(res, `la tabla ${tabla}`)) as { rows?: Fila[] }
    const rows = Array.isArray(cuerpo.rows) ? cuerpo.rows : []
    todas.push(...rows)
    if (rows.length < PAGINA) return todas
    cursor = rows[rows.length - 1].$id
  }
}

const entrada = (row: Fila): Entry => ({
  id: row.$id,
  issued: row.issued,
  direction: row.direction,
  payment: row.payment,
  details: cleanDetails(JSON.parse(row.payload)),
})

const acuse = (row: Fila): Receipt => ({
  id: row.$id,
  fileId: row.fileId,
  filename: row.filename,
  month: row.month,
  amount: row.amount,
  vat: row.vat || '',
  favor: row.favor || '',
  isr: row.isr || '',
  paid: row.paid === true,
  captureLine: row.captureLine || '',
  dueDate: row.dueDate || '',
  paidOn: row.paidOn || '',
  folio: row.folio || '',
})

// Un aviso de `movimientos` leído como el dueño (JWT): null si no existe, no es
// suyo (404, o legible pero sin su permiso de borrar: `filaDelDueno`, porque con
// `create("users")` otro usuario podría crear una fila con `read("any")`) o su
// payload está dañado; otro error lanza.
export async function leerFilaAviso(
  env: EntornoAppwrite,
  id: string,
  fetchImpl: FetchImpl = fetch,
): Promise<Aviso | null> {
  const jwt = await crearJwt(env, fetchImpl)
  const url = `${env.endpoint}/tablesdb/${BASE_DATOS}/tables/movimientos/rows/${encodeURIComponent(id)}`
  const res = await fetchImpl(url, { headers: headersJwt(env, jwt) })
  if (res.status === 404) return null
  const row = await leerJson(res, 'el aviso')
  if (!row || typeof row !== 'object' || typeof (row as Fila).$id !== 'string') return null
  if (!filaDelDueno(row as Fila, env.userId)) return null
  return avisoDeFila(row as Fila)
}

export async function leerPrefs(
  env: EntornoAppwrite,
  fetchImpl: FetchImpl = fetch,
): Promise<Record<string, unknown>> {
  const res = await fetchImpl(`${env.endpoint}/users/${env.userId}/prefs`, { headers: headers(env) })
  const prefs = await leerJson(res, 'las preferencias del usuario')
  return prefs && typeof prefs === 'object' && !Array.isArray(prefs) ? (prefs as Record<string, unknown>) : {}
}

// Lo que necesita el panorama: preferencias, TODAS las facturas y acuses (el
// pago al SAT y el flujo dependen de meses anteriores y de anticipos
// posteriores) y los avisos de los meses `desde`..`hasta` (AAAA-MM), que quedan
// en `ventana`. Solo las filas que el dueño puede leer; de los avisos, además,
// solo los suyos (`filaDelDueno`, ver `avisosConJwt`). Una fila de factura
// dañada rompe la carga; un aviso dañado se descarta.
export async function cargarDatos(
  env: EntornoAppwrite,
  desde: string,
  hasta: string,
  hoy: string,
  fetchImpl: FetchImpl = fetch,
): Promise<Datos> {
  const [prefs, jwt] = await Promise.all([leerPrefs(env, fetchImpl), crearJwt(env, fetchImpl)])
  const [facturas, acuses, avisos] = await Promise.all([
    filas(env, jwt, 'facturas', [consulta('between', 'month', ['0000-01', '9999-12'])], consulta('orderAsc', '$id'), fetchImpl),
    filas(env, jwt, 'acuses', [consulta('between', 'month', ['0000-01', '9999-12'])], consulta('orderDesc', '$createdAt'), fetchImpl),
    avisosConJwt(env, jwt, desde, hasta, fetchImpl),
  ])
  return {
    settings: readSettings(prefs),
    facturas: facturas.map(entrada),
    acuses: acuses.map(acuse),
    avisos,
    ventana: { desde, hasta },
    hoy,
  }
}

async function avisosConJwt(
  env: EntornoAppwrite,
  jwt: string,
  desde: string,
  hasta: string,
  fetchImpl: FetchImpl,
): Promise<Aviso[]> {
  const rows = await filas(env, jwt, 'movimientos', [consulta('between', 'month', [desde, hasta])], consulta('orderAsc', '$id'), fetchImpl)
  // Solo las filas del dueño (`filaDelDueno`): con `create("users")` otro
  // usuario podría crear una fila con `read("any")` que el JWT también lee.
  return rows
    .filter((r) => filaDelDueno(r, env.userId))
    .map(avisoDeFila)
    .filter((a): a is Aviso => a !== null)
}

// Solo los avisos de los meses `desde`..`hasta` (AAAA-MM), leídos como el
// dueño; un aviso dañado se descarta.
export async function leerAvisos(
  env: EntornoAppwrite,
  desde: string,
  hasta: string,
  fetchImpl: FetchImpl = fetch,
): Promise<Aviso[]> {
  return avisosConJwt(env, await crearJwt(env, fetchImpl), desde, hasta, fetchImpl)
}

// Lee las preferencias de ahora, aplica `cambio` y manda el objeto completo
// (Appwrite reemplaza `prefs` entero, así que nada se pierde).
export async function guardarPrefs(
  env: EntornoAppwrite,
  cambio: (p: Record<string, unknown>) => Record<string, unknown>,
  fetchImpl: FetchImpl = fetch,
): Promise<void> {
  const actuales = await leerPrefs(env, fetchImpl)
  const res = await fetchImpl(`${env.endpoint}/users/${env.userId}/prefs`, {
    method: 'PATCH',
    headers: headers(env, true),
    body: JSON.stringify({ prefs: cambio(actuales) }),
  })
  if (!res.ok) throw new Error(`No se pudieron guardar las preferencias del usuario en Appwrite (HTTP ${res.status}).`)
}

// ---------------------------------------------------------------- metas

// Las filas de `metas` como el dueño, para la API de Muse (`server/metas.ts`).
export type FilasMetas = {
  // Todas sus metas (solo las filas con su permiso de borrar, sin las ilegibles).
  listar: () => Promise<Meta[]>
  // La meta `id`; null si no existe o no es suya.
  leer: (id: string) => Promise<Meta | null>
  // Crea la fila `m.id` con `creada` y el `payload`, con los permisos del dueño.
  crear: (m: Meta) => Promise<Meta>
  // Reescribe solo el `payload` de la fila `m.id`.
  escribir: (m: Meta) => Promise<Meta>
  // Borra la meta `id` si es suya; false si no existe o no es suya.
  borrar: (id: string) => Promise<boolean>
}

// read, update y delete para el dueño, como `ownerPermissions` en api.ts.
export const permisosDueno = (userId: string): string[] => [
  `read("user:${userId}")`,
  `update("user:${userId}")`,
  `delete("user:${userId}")`,
]

// Lee y escribe las filas de `metas` solo con el JWT del dueño (nunca con la
// llave), creado una vez y solo cuando se usa la primera fila: antes de
// autenticar no se pide. Los errores dicen el recurso y el estado HTTP, nunca
// el contenido de una meta.
export function filasMetas(env: EntornoAppwrite, fetchImpl: FetchImpl = fetch): FilasMetas {
  let jwt: Promise<string> | null = null
  const acceso = () => (jwt ??= crearJwt(env, fetchImpl))
  const base = `${env.endpoint}/tablesdb/${BASE_DATOS}/tables/metas/rows`
  const urlFila = (id: string) => `${base}/${encodeURIComponent(id)}`
  const comoMeta = (row: unknown): Meta => {
    const m = row && typeof row === 'object' ? filasDeMetas([row as Fila], env.userId)[0] : undefined
    if (!m) throw new Error('Appwrite devolvió una meta ilegible.')
    return m
  }
  const guardada = async (res: Response): Promise<Meta> => {
    if (!res.ok) throw new Error(`No se pudo guardar la meta en Appwrite (HTTP ${res.status}).`)
    return comoMeta(await leerJson(res, 'la meta'))
  }
  // La fila tal como está, si es del dueño (`filaDelDueno`).
  const filaPropia = async (id: string): Promise<Fila | null> => {
    const res = await fetchImpl(urlFila(id), { headers: headersJwt(env, await acceso()) })
    if (res.status === 404) return null
    const row = await leerJson(res, 'la meta')
    if (!row || typeof row !== 'object' || typeof (row as Fila).$id !== 'string') return null
    return filaDelDueno(row as Fila, env.userId) ? (row as Fila) : null
  }
  return {
    listar: async () => {
      try {
        const rows = await filas(env, await acceso(), 'metas', [], consulta('orderAsc', '$id'), fetchImpl)
        return filasDeMetas(rows, env.userId)
      } catch (err) {
        if (err instanceof SinTabla) throw new Error(SIN_TABLA_METAS)
        throw err
      }
    },
    leer: async (id) => {
      const row = await filaPropia(id)
      return row ? (filasDeMetas([row], env.userId)[0] ?? null) : null
    },
    crear: async (m) => {
      const res = await fetchImpl(base, {
        method: 'POST',
        headers: headersJwt(env, await acceso(), true),
        body: JSON.stringify({
          rowId: m.id,
          data: { creada: m.creada, payload: payloadMeta(m) },
          permissions: permisosDueno(env.userId),
        }),
      })
      return guardada(res)
    },
    escribir: async (m) => {
      const res = await fetchImpl(urlFila(m.id), {
        method: 'PATCH',
        headers: headersJwt(env, await acceso(), true),
        body: JSON.stringify({ data: { payload: payloadMeta(m) } }),
      })
      return guardada(res)
    },
    borrar: async (id) => {
      if (!(await filaPropia(id))) return false
      const res = await fetchImpl(urlFila(id), { method: 'DELETE', headers: headersJwt(env, await acceso()) })
      if (res.status === 404) return false
      if (!res.ok) throw new Error(`No se pudo borrar la meta en Appwrite (HTTP ${res.status}).`)
      return true
    },
  }
}

// ---------------------------------------------------------------- préstamos

// Las filas de `prestamos` como el dueño, para la herramienta MCP (solo lectura).
export type FilasPrestamos = {
  // Todos sus préstamos (solo las filas con su permiso de borrar, sin las ilegibles).
  listar: () => Promise<Prestamo[]>
}

// Lee las filas de `prestamos` solo con el JWT del dueño (nunca con la llave),
// creado solo cuando se usa, como `filasMetas`. Sin la tabla lanza
// `SIN_TABLA_PRESTAMOS`; los errores nunca llevan el contenido de un préstamo.
export function filasPrestamos(env: EntornoAppwrite, fetchImpl: FetchImpl = fetch): FilasPrestamos {
  return {
    listar: async () => {
      try {
        const jwt = await crearJwt(env, fetchImpl)
        const rows = await filas(env, jwt, 'prestamos', [], consulta('orderAsc', '$id'), fetchImpl)
        return filasDePrestamos(rows, env.userId)
      } catch (err) {
        if (err instanceof SinTabla) throw new Error(SIN_TABLA_PRESTAMOS)
        throw err
      }
    },
  }
}
