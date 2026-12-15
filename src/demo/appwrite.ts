// Modo demo (VITE_DEMO=1): reemplazo en memoria del SDK `appwrite`.
// vite.config.ts apunta el import 'appwrite' a este archivo solo en el modo
// demo, así que src/api.ts no cambia y no se hace ninguna llamada de red.
// Imita lo que api.ts usa: Account, TablesDB, Storage, Functions, Query, ID,
// Permission, Role, AppwriteException y Client.call. Los datos viven en la
// memoria de la pestaña: al recargar vuelven a la semilla; la sesión se
// conserva en sessionStorage.
import {
  DEMO_EMAIL,
  DEMO_PASSWORD,
  DEMO_USER_ID,
  PERSONA,
  crearSemilla,
  type Archivo,
  type FilaAcuse,
  type FilaFactura,
  type Miembro,
  type Semilla,
} from './semilla'
import { cfdiXml, isCfdiError, readCfdi } from './cfdi'
import { simplePdf } from './pdf'
import type { Details } from '../model'

export class AppwriteException extends Error {
  code: number
  type: string
  response: string
  constructor(message: string, code = 0, type = '', response = '') {
    super(message)
    this.name = 'AppwriteException'
    this.code = code
    this.type = type
    this.response = response
  }
}

export const ExecutionMethod = {
  GET: 'GET',
  POST: 'POST',
  PUT: 'PUT',
  PATCH: 'PATCH',
  DELETE: 'DELETE',
  OPTIONS: 'OPTIONS',
  HEAD: 'HEAD',
} as const

let counter = 0
export const ID = {
  unique: () =>
    (Date.now().toString(16) + (++counter).toString(16).padStart(4, '0') + Math.random().toString(16).slice(2)).slice(0, 20),
  custom: (id: string) => id,
}
export const Role = { user: (id: string) => 'user:' + id, users: () => 'users', any: () => 'any' }
export const Permission = {
  read: (role: string) => `read("${role}")`,
  update: (role: string) => `update("${role}")`,
  delete: (role: string) => `delete("${role}")`,
  write: (role: string) => `write("${role}")`,
  create: (role: string) => `create("${role}")`,
}
type Q = { method: string; attribute?: string; values?: unknown[] }
const q = (method: string, attribute?: string, values?: unknown[]) =>
  JSON.stringify({ method, attribute, values })
export const Query = {
  equal: (attribute: string, value: unknown) => q('equal', attribute, Array.isArray(value) ? value : [value]),
  between: (attribute: string, start: unknown, end: unknown) => q('between', attribute, [start, end]),
  orderAsc: (attribute: string) => q('orderAsc', attribute),
  orderDesc: (attribute: string) => q('orderDesc', attribute),
  limit: (n: number) => q('limit', undefined, [n]),
  cursorAfter: (id: string) => q('cursorAfter', undefined, [id]),
}

// ---------------------------------------------------------------- state
const SESSION_KEY = 'miconta-demo-sesion'
const pause = (ms = 120) => new Promise((r) => setTimeout(r, ms))
const todayLocal = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
let semilla: Promise<Semilla> | null = null
const state = () => (semilla ??= crearSemilla(todayLocal()))
const notFound = (what = 'El registro solicitado no existe.') =>
  new AppwriteException(what, 404, 'row_not_found')
const unauthorized = () =>
  new AppwriteException('No hay una sesión activa.', 401, 'general_unauthorized_scope')
const signedIn = () => sessionStorage.getItem(SESSION_KEY) === DEMO_USER_ID
async function data() {
  if (!signedIn()) throw unauthorized()
  return state()
}
const now = () => new Date().toISOString().replace('Z', '+00:00')

function usuario(s: Semilla) {
  return {
    $id: DEMO_USER_ID,
    $createdAt: '2025-10-20T16:00:00.000+00:00',
    $updatedAt: now(),
    name: PERSONA.name,
    email: DEMO_EMAIL,
    phone: '',
    emailVerification: true,
    phoneVerification: false,
    mfa: false,
    status: true,
    labels: ['admin'],
    prefs: s.prefs,
    registration: '2025-10-20T16:00:00.000+00:00',
    passwordUpdate: '2025-10-20T16:00:00.000+00:00',
    accessedAt: now(),
    targets: [],
  }
}

// ---------------------------------------------------------------- client
export class Client {
  setEndpoint(_: string) {
    return this
  }
  setProject(_: string) {
    return this
  }
  // Only used by api.ts `fileBytes` with the URL from `getFileDownload`.
  async call(_method: string, url: URL | string): Promise<ArrayBuffer> {
    const s = await data()
    const fileId = new URL(String(url)).searchParams.get('fileId') ?? ''
    const file = s.archivos.get(fileId)
    if (!file) throw notFound('El archivo no existe.')
    await pause(80)
    return (await fileBlob(s, file)).arrayBuffer()
  }
}

async function fileBlob(s: Semilla, f: Archivo): Promise<Blob> {
  if (f.blob) return f.blob
  if (f.factura) {
    const row = s.facturas.find((r) => r.$id === f.factura)
    if (!row) throw notFound('El archivo no existe.')
    const d: Details = JSON.parse(row.payload)
    if (f.mime === 'application/xml') return new Blob([cfdiXml(d)], { type: f.mime })
    const party = row.direction === 'venta' ? d.receiver : d.issuer
    return new Blob(
      [
        simplePdf(d.cfdiType === 'E' ? 'Nota de crédito' : 'Factura', [
          'Emisor: ' + d.issuer.name + ' (' + d.issuer.rfc + ')',
          'Receptor: ' + d.receiver.name + ' (' + d.receiver.rfc + ')',
          'Fecha de emisión: ' + d.issued,
          'Folio fiscal (UUID): ' + d.uuid,
          'Método de pago: ' + (d.paymentMethod || 'PUE') + '   Forma de pago: ' + (d.formaPago || '99'),
          '',
          ...d.lines.map((l) => l.quantity + ' x ' + l.description),
          '',
          'IVA trasladado: $' + (d.vat || '0'),
          ...(Number(d.vatWithheld) ? ['IVA retenido: $' + d.vatWithheld] : []),
          ...(Number(d.isr) ? ['ISR retenido: $' + d.isr] : []),
          'Total: $' + d.total + ' ' + d.currency + (d.exchangeRate ? '  (tipo de cambio ' + d.exchangeRate + ')' : ''),
          '',
          'Contraparte: ' + party.name,
        ]) as Uint8Array<ArrayBuffer>,
      ],
      { type: f.mime },
    )
  }
  const acuse = s.acuses.find((a) => a.$id === f.acuse)
  if (!acuse) throw notFound('El archivo no existe.')
  return new Blob(
    [
      simplePdf('Acuse de recibo - Declaración provisional', [
        'RFC: ' + PERSONA.rfc + '   Nombre: ' + PERSONA.name,
        'Régimen Simplificado de Confianza (626)',
        'Periodo: ' + acuse.month,
        'Línea de captura: ' + acuse.captureLine,
        'Fecha límite de pago: ' + acuse.dueDate,
        '',
        'IVA a cargo: $' + acuse.vat,
        'Saldo a favor de IVA que queda: $' + (acuse.favor || '0'),
        'ISR RESICO a cargo: $' + acuse.isr,
        'Total a pagar: $' + acuse.amount,
      ]) as Uint8Array<ArrayBuffer>,
    ],
    { type: f.mime },
  )
}

// ---------------------------------------------------------------- account
export class Account {
  constructor(_: Client) {}
  async get() {
    await pause(60)
    return usuario(await data())
  }
  async createEmailPasswordSession({ email, password }: { email: string; password: string }) {
    await pause(350)
    if (email.trim().toLowerCase() !== DEMO_EMAIL || password !== DEMO_PASSWORD)
      throw new AppwriteException(
        'Credenciales incorrectas.',
        401,
        'user_invalid_credentials',
      )
    sessionStorage.setItem(SESSION_KEY, DEMO_USER_ID)
    await state()
    return { $id: 'sesion-demo', userId: DEMO_USER_ID }
  }
  async deleteSession(_: { sessionId: string }) {
    await pause(80)
    sessionStorage.removeItem(SESSION_KEY)
    return {}
  }
  async getPrefs() {
    await pause(60)
    return structuredClone((await data()).prefs)
  }
  async updatePrefs({ prefs }: { prefs: Record<string, unknown> }) {
    await pause(150)
    const s = await data()
    s.prefs = structuredClone(prefs)
    return usuario(s)
  }
  async createRecovery(_: { email: string; url: string }) {
    await pause(300)
    return {}
  }
  async updateRecovery(_: { userId: string; secret: string; password: string }) {
    await pause(200)
    throw new AppwriteException(
      'En el demo no se envían correos ni se cambian contraseñas. Entra con las credenciales de demostración.',
      400,
      'demo',
    )
  }
}

// ---------------------------------------------------------------- tables
type Fila = FilaFactura | FilaAcuse
type Ref = { databaseId: string; tableId: string }
function tabla(s: Semilla, tableId: string): Fila[] {
  if (tableId === 'facturas') return s.facturas
  if (tableId === 'acuses') return s.acuses
  throw notFound('La tabla no existe.')
}
const field = (row: Fila, key: string) => (row as unknown as Record<string, unknown>)[key]

export class TablesDB {
  constructor(_: Client) {}
  async listRows({ tableId, queries = [] }: Ref & { queries?: string[]; total?: boolean }) {
    await pause(90)
    const s = await data()
    let rows = [...tabla(s, tableId)]
    const parsed: Q[] = queries.map((x) => JSON.parse(x))
    let limit = 25
    let cursor = ''
    for (const x of parsed) {
      const a = x.attribute ?? ''
      const v = x.values ?? []
      if (x.method === 'equal') rows = rows.filter((r) => v.includes(field(r, a)))
      else if (x.method === 'between')
        rows = rows.filter((r) => String(field(r, a)) >= String(v[0]) && String(field(r, a)) <= String(v[1]))
      else if (x.method === 'limit') limit = Number(v[0])
      else if (x.method === 'cursorAfter') cursor = String(v[0])
    }
    for (const x of parsed) {
      const a = x.attribute ?? ''
      if (x.method === 'orderAsc') rows.sort((p, r) => String(field(p, a)).localeCompare(String(field(r, a))))
      if (x.method === 'orderDesc') rows.sort((p, r) => String(field(r, a)).localeCompare(String(field(p, a))))
    }
    if (cursor) {
      const i = rows.findIndex((r) => r.$id === cursor)
      rows = i < 0 ? [] : rows.slice(i + 1)
    }
    const page = rows.slice(0, limit).map((r) => ({ ...r }))
    return { total: rows.length, rows: page }
  }
  async getRow({ tableId, rowId }: Ref & { rowId: string }) {
    await pause(40)
    const row = tabla(await data(), tableId).find((r) => r.$id === rowId)
    if (!row) throw notFound()
    return { ...row }
  }
  async createRow({ tableId, rowId, data: values }: Ref & { rowId: string; data: Record<string, unknown>; permissions?: string[] }) {
    await pause(120)
    const s = await data()
    const list = tabla(s, tableId)
    if (list.some((r) => r.$id === rowId))
      throw new AppwriteException('Ya existe un registro con ese identificador.', 409, 'row_already_exists')
    const stamp = now()
    const row = {
      $id: rowId,
      $sequence: list.length + 1,
      $tableId: tableId,
      $databaseId: 'miconta',
      $createdAt: stamp,
      $updatedAt: stamp,
      $permissions: [],
      ...(tableId === 'acuses' ? { paid: false, paidOn: '', folio: '' } : {}),
      ...values,
    } as unknown as Fila
    ;(list as Fila[]).push(row)
    return { ...row }
  }
  async updateRow({ tableId, rowId, data: values }: Ref & { rowId: string; data: Record<string, unknown> }) {
    await pause(90)
    const list = tabla(await data(), tableId)
    const i = list.findIndex((r) => r.$id === rowId)
    if (i < 0) throw notFound()
    list[i] = { ...list[i], ...values, $updatedAt: now() } as Fila
    return { ...list[i] }
  }
  async deleteRow({ tableId, rowId }: Ref & { rowId: string }) {
    await pause(90)
    const list = tabla(await data(), tableId)
    const i = list.findIndex((r) => r.$id === rowId)
    if (i < 0) throw notFound()
    list.splice(i, 1)
    return {}
  }
}

// ---------------------------------------------------------------- storage
export class Storage {
  constructor(_: Client) {}
  async createFile({ fileId, file }: { bucketId: string; fileId: string; file: File; permissions?: string[] }) {
    await pause(150)
    const s = await data()
    s.archivos.set(fileId, { name: file.name, mime: file.type || 'application/octet-stream', blob: file })
    return { $id: fileId, name: file.name, sizeOriginal: file.size }
  }
  async deleteFile({ fileId }: { bucketId: string; fileId: string }) {
    await pause(60)
    ;(await data()).archivos.delete(fileId)
    return {}
  }
  getFileDownload({ bucketId, fileId }: { bucketId: string; fileId: string }) {
    return `https://demo.invalid/v1/storage/buckets/${bucketId}/files/${fileId}/download?fileId=${encodeURIComponent(fileId)}`
  }
}

// ---------------------------------------------------------------- functions
const reply = (status: number, body: unknown) => ({
  $id: 'ejecucion-demo',
  status: 'completed',
  responseStatusCode: status,
  responseBody: JSON.stringify(body),
})
export class Functions {
  constructor(_: Client) {}
  async createExecution({ functionId, body = '' }: { functionId: string; body?: string; method?: string; headers?: Record<string, string> }) {
    await pause(250)
    const s = await data()
    if (functionId === 'leer-cfdi') {
      try {
        return reply(200, readCfdi(body))
      } catch (e) {
        if (isCfdiError(e)) return reply(422, { error: e.message })
        return reply(422, { error: 'No se pudo leer el XML del comprobante.' })
      }
    }
    if (functionId === 'gestionar-usuarios') {
      const input = JSON.parse(body) as { action: string; name?: string; email?: string }
      if (input.action === 'list') return reply(200, { users: s.miembros, total: s.miembros.length })
      if (input.action === 'create') {
        const name = (input.name ?? '').trim(),
          email = (input.email ?? '').trim().toLowerCase()
        if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
          return reply(400, { error: 'Revisa el nombre y el correo.' })
        if (s.miembros.some((m) => m.email === email))
          return reply(409, { error: 'Ya existe una cuenta con ese correo.' })
        const m: Miembro = { $id: ID.unique(), name, email }
        s.miembros.push(m)
        return reply(201, m)
      }
      return reply(400, { error: 'Acción no reconocida.' })
    }
    return reply(404, { error: 'Función no disponible en el demo.' })
  }
}

export type Models = Record<string, never>
