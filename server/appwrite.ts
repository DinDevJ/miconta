// Cliente REST mínimo de Appwrite para las funciones de Vercel del consejero.
// Solo usa `fetch` y la llave de servidor; nada del navegador ni del SDK.
import type { Receipt } from '../src/api.ts'
import { readSettings } from '../src/settings.ts'
import { cleanDetails, type Entry } from '../src/model.ts'
import { avisoDeFila, type Aviso } from '../src/movimientos.ts'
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

const headers = (env: EntornoAppwrite, json = false): Record<string, string> => ({
  'X-Appwrite-Project': env.project,
  'X-Appwrite-Key': env.key,
  ...(json ? { 'Content-Type': 'application/json' } : {}),
})

// Mismas consultas que serializa el SDK de `appwrite`.
const consulta = (method: string, attribute?: string, values?: unknown[]) =>
  JSON.stringify({ method, ...(attribute ? { attribute } : {}), ...(values ? { values } : {}) })

async function leerJson(res: Response, recurso: string): Promise<unknown> {
  if (!res.ok) throw new Error(`No se pudo leer ${recurso} de Appwrite (HTTP ${res.status}).`)
  try {
    return await res.json()
  } catch {
    throw new Error(`Appwrite devolvió una respuesta ilegible al leer ${recurso}.`)
  }
}

type Fila = { $id: string; [columna: string]: any } // eslint-disable-line @typescript-eslint/no-explicit-any

// Todas las filas de la tabla que cumplen `filtros`, con cursor como el cliente web.
async function filas(
  env: EntornoAppwrite,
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
    const res = await fetchImpl(url, { headers: headers(env) })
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
// posteriores) y los avisos de los meses `desde`..`hasta` (AAAA-MM). Una fila
// de factura dañada rompe la carga; un aviso dañado se descarta.
export async function cargarDatos(
  env: EntornoAppwrite,
  desde: string,
  hasta: string,
  hoy: string,
  fetchImpl: FetchImpl = fetch,
): Promise<Datos> {
  const [prefs, facturas, acuses, avisos] = await Promise.all([
    leerPrefs(env, fetchImpl),
    filas(env, 'facturas', [consulta('between', 'month', ['0000-01', '9999-12'])], consulta('orderAsc', '$id'), fetchImpl),
    filas(env, 'acuses', [consulta('between', 'month', ['0000-01', '9999-12'])], consulta('orderDesc', '$createdAt'), fetchImpl),
    filas(env, 'movimientos', [consulta('between', 'month', [desde, hasta])], consulta('orderAsc', '$id'), fetchImpl),
  ])
  return {
    settings: readSettings(prefs),
    facturas: facturas.map(entrada),
    acuses: acuses.map(acuse),
    avisos: avisos.map(avisoDeFila).filter((a): a is Aviso => a !== null),
    hoy,
  }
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
