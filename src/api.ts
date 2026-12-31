import {
  Account,
  AppwriteException,
  Client,
  ExecutionMethod,
  Functions,
  ID,
  type Models,
  Permission,
  Query,
  Role,
  Storage,
  TablesDB,
} from 'appwrite'
import type {
  Attachment,
  Details,
  Direction,
  Entry,
  Fiscal,
  Payment,
} from './model'
import {
  exchangeRateValid,
  formaPagoOf,
  cleanDetails,
  invoiceXml,
  isCancelled,
  isForeign,
  taxAmount,
} from './model'
import { paymentDefaults, paymentPatch, recoveredPayment } from './cierre'
import { readSettings, type Settings } from './settings'
import { prefsConFinanzas, type Cuenta, type Finanzas } from './finanzas'
import { avisoDeFila, compararMovimientos, enMexico, filaDelDueno, leerPayload, prefsConReglas, type Aviso, type Correccion, type MarcaPrestamo, type RespuestaCajita, type Regla } from './movimientos'
import { crearGasto, filaGastoManual, type DatosGasto } from './gastoManual'
import { importZip, zipInvoice, type ZipSummary } from './masivo'
import { leerPush, prefsConPush, type PushPrefs, type Suscripcion } from './push'
import type { DatosMeta, Meta } from './metas'
import { SIN_TABLA_METAS, crearMetaCon, editarMetaCon, filasDeMetas, type PasosMeta } from './metasGuardado'
import type { DatosPrestamo, Prestamo } from './prestamos'
import { PrestamoBorrado, SIN_TABLA_PRESTAMOS, crearPrestamoCon, editarPrestamoCon, filasDePrestamos, type PasosPrestamo } from './prestamosGuardado'
import {
  complementName,
  planComplement,
  withComplement,
  type ComplementPlan,
} from './complemento'

const client = new Client()
  .setEndpoint(
    import.meta.env.VITE_APPWRITE_ENDPOINT ||
      'https://sfo.cloud.appwrite.io/v1',
  )
  .setProject(
    import.meta.env.VITE_APPWRITE_PROJECT_ID || '6b14866d00247557e2b0',
  )
export const account = new Account(client)
const db = new TablesDB(client)
const storage = new Storage(client)
const functions = new Functions(client)
const table = { databaseId: 'miconta', tableId: 'facturas' }
const bucketId = 'comprobantes'
const isCode = (err: unknown, code: number) =>
  err instanceof AppwriteException && err.code === code
export const sessionMissing = (err: unknown) => isCode(err, 401)
// El id del usuario con sesión, para los permisos de lo que crea el navegador y
// para quedarse solo con sus filas (`filaDelDueno`). Se guarda en el módulo;
// `olvidarUsuario` lo borra al iniciar o cerrar sesión.
let usuarioActual: Promise<string> | null = null
export function olvidarUsuario() {
  usuarioActual = null
}
function idUsuario(): Promise<string> {
  if (!usuarioActual) {
    const p = account.get().then((u) => u.$id)
    usuarioActual = p
    p.catch(() => {
      if (usuarioActual === p) usuarioActual = null
    })
  }
  return usuarioActual
}
export async function signIn(email: string, password: string) {
  olvidarUsuario()
  await account.createEmailPasswordSession({ email, password })
  return account.get()
}
// A stored payload; a damaged one is reported in Spanish with its UUID.
function readPayload(payload: string, uuid: string): Details {
  try {
    return JSON.parse(payload)
  } catch {
    throw new Error('No se pudo leer la factura ' + uuid + '.')
  }
}
const rowEntry = (row: Models.DefaultRow): Entry => ({
  id: row.$id,
  issued: row.issued,
  direction: row.direction,
  payment: row.payment,
  details: cleanDetails(JSON.parse(row.payload)),
})
async function listWhere(filters: string[]): Promise<Entry[]> {
  const result: Entry[] = []
  let cursor = ''
  for (;;) {
    const queries = [...filters, Query.orderAsc('$id'), Query.limit(100)]
    if (cursor) queries.push(Query.cursorAfter(cursor))
    const { rows } = await db.listRows({ ...table, queries, total: false })
    for (const row of rows) result.push(rowEntry(row))
    if (rows.length < 100) break
    cursor = rows[rows.length - 1].$id
  }
  return result.sort(
    (a, b) => b.issued.localeCompare(a.issued) || a.id.localeCompare(b.id),
  )
}
export function listMonth(month: string): Promise<Entry[]> {
  return listWhere([Query.equal('month', month)])
}
// Invoices whose issue month is between both months, inclusive.
export function listSince(fromMonth: string, toMonth: string): Promise<Entry[]> {
  return listWhere([Query.between('month', fromMonth, toMonth)])
}
export async function readXML(file: File): Promise<Fiscal> {
  if (file.size > 1048576) throw new Error('El XML supera 1 MB.')
  const run = await functions.createExecution({
    functionId: 'leer-cfdi',
    body: await file.text(),
    method: ExecutionMethod.POST,
    headers: { 'content-type': 'application/xml' },
  })
  let data
  try {
    data = JSON.parse(run.responseBody)
  } catch {
    throw new Error('Appwrite no pudo leer el CFDI. Vuelve a intentarlo.')
  }
  if (run.responseStatusCode !== 200 || !data.uuid)
    throw new Error(data.error || 'El XML no se pudo importar.')
  return data
}
export async function validatePDF(file: File) {
  if (file.size > 10485760) throw new Error('El PDF supera 10 MB.')
  if (!(await file.slice(0, 5).text()).startsWith('%PDF-'))
    throw new Error('El archivo seleccionado no tiene formato PDF.')
}
const ownerPermissions = (userId: string) => {
  const role = Role.user(userId)
  return [
    Permission.read(role),
    Permission.update(role),
    Permission.delete(role),
  ]
}
const invoiceRowId = async (userId: string, identity: string) =>
  (await digest(new TextEncoder().encode(userId + '|' + identity))).slice(0, 36)
async function digest(bytes: ArrayBuffer | Uint8Array<ArrayBuffer>) {
  const buffer = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(buffer), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('')
}
const duplicate = 'Este comprobante ya está en tu cuenta.'
export async function saveInvoice(
  userId: string,
  direction: Direction,
  payment: Payment,
  details: Details,
  xml: File | null,
  pdf: File | null,
) {
  if (!xml && !pdf) throw new Error('Selecciona al menos un archivo.')
  const identity = details.uuid || (await digest(await pdf!.arrayBuffer()))
  const rowId = await invoiceRowId(userId, identity)
  const permissions = ownerPermissions(userId)
  try {
    await db.getRow({ ...table, rowId })
    throw new Error(duplicate)
  } catch (err) {
    if (!isCode(err, 404)) throw err
  }
  const files: Attachment[] = []
  let savingRow = false
  try {
    for (const [type, file] of [
      ['XML', xml],
      ['PDF', pdf],
    ] as const) {
      if (!file) continue
      const id = ID.unique()
      files.push({ type, id, name: file.name })
      await storage.createFile({ bucketId, fileId: id, file, permissions })
    }
    savingRow = true
    await db.createRow({
      ...table,
      rowId,
      permissions,
      data: {
        month: details.issued.slice(0, 7),
        issued: details.issued,
        direction,
        payment,
        payload: JSON.stringify({ ...details, attachments: files }),
      },
    })
  } catch (err) {
    // A lost response can follow a successful write. Preserve its files.
    if (savingRow && !isCode(err, 409)) {
      try {
        const stored = await db.getRow({ ...table, rowId })
        const existing: Details = JSON.parse(stored.payload)
        if (
          existing.attachments.some((old) => files.some((f) => f.id === old.id))
        )
          return
      } catch (check) {
        if (!isCode(check, 404)) throw err
      }
    }
    await Promise.allSettled(
      files.map((f) => storage.deleteFile({ bucketId, fileId: f.id })),
    )
    if (isCode(err, 409)) throw new Error(duplicate)
    throw err
  }
}
// Marks as paid the user's invoices that a payment complement (CFDI type P)
// settles and attaches its XML to them. It never creates a row. Same rule as
// `applyPayment` in functions/cfdi/api.go.
export async function applyComplement(
  userId: string,
  xml: File,
  f: Fiscal,
): Promise<ComplementPlan> {
  if (f.cfdiType !== 'P') throw new Error('El XML no es un complemento de pago.')
  const uuids = [
    ...new Set(
      (f.payments ?? []).flatMap((p) => p.docs.map((d) => d.uuid.toUpperCase())),
    ),
  ]
  const rows = new Map<string, { rowId: string; payload: Details }>()
  for (const uuid of uuids) {
    const rowId = await invoiceRowId(userId, uuid)
    try {
      const row = await db.getRow({ ...table, rowId })
      rows.set(uuid, { rowId, payload: readPayload(row.payload, uuid) })
    } catch (err) {
      if (!isCode(err, 404)) throw err
    }
  }
  const paidOn = new Map<string, string>()
  for (const [uuid, row] of rows)
    if (typeof row.payload.paidOn === 'string') paidOn.set(uuid, row.payload.paidOn)
  const plan = planComplement(f, new Set(rows.keys()), paidOn)
  if (!plan.apply.length && !plan.partial.length)
    throw new Error('Primero carga la factura ' + plan.missing.join(', ') + '.')
  if (!plan.apply.length) return plan

  // Upload the XML once, and only if some invoice does not have it yet.
  const name = complementName(f.uuid)
  const lacksFile = (p: Details) =>
    !(Array.isArray(p.attachments) && p.attachments.some((a) => a.name === name))
  let file: Attachment | null = null
  if (plan.apply.some(({ uuid }) => lacksFile(rows.get(uuid)!.payload))) {
    const id = ID.unique()
    await storage.createFile({
      bucketId,
      fileId: id,
      file: new File([xml], name, { type: 'application/xml' }),
      permissions: ownerPermissions(userId),
    })
    file = { type: 'XML', id, name }
  }
  let updated = 0
  for (const { uuid, date } of plan.apply) {
    const row = rows.get(uuid)!
    try {
      await db.updateRow({
        ...table,
        rowId: row.rowId,
        data: {
          payment: 'cobrada',
          payload: JSON.stringify(withComplement(row.payload, date, file)),
        },
      })
      updated++
    } catch (err) {
      if (!updated && file)
        await storage.deleteFile({ bucketId, fileId: file.id }).catch(() => {})
      throw err
    }
  }
  return plan
}
// Marks an invoice as cancelled at the SAT on `fecha`, or clears it with null.
export function setCancelled(entry: Entry, fecha: string | null): Promise<Entry> {
  if (fecha !== null && !/^\d{4}-\d{2}-\d{2}$/.test(fecha))
    return Promise.reject(new Error('Revisa la fecha de cancelación.'))
  return updatePayload(entry, (details, payment) => {
    const { cancelada: _old, ...rest } = details
    return {
      payment,
      details: fecha ? { ...rest, cancelada: { fecha } } : rest,
    }
  })
}
// Imports the SAT bulk download ("descarga masiva"): a ZIP with CFDI XML
// and metadata `.txt`, or a metadata `.txt` on its own. New invoices are
// saved like the Muse ones; see `importZip` in masivo.ts for the order.
export async function importSatZip(
  userId: string,
  rfc: string,
  file: File,
  progress: (done: number, total: number) => void,
): Promise<ZipSummary> {
  let names = [file.name]
  let xmlFile = async (_name: string): Promise<File> => file
  let text = (_name: string) => file.text()
  if (!/\.txt$/i.test(file.name)) {
    const JSZip = (await import('jszip')).default
    let zip: InstanceType<typeof JSZip>
    try {
      zip = await JSZip.loadAsync(file)
    } catch {
      throw new Error('No se pudo abrir el ZIP. Revisa que sea la descarga del SAT.')
    }
    names = Object.values(zip.files)
      .filter((f) => !f.dir)
      .map((f) => f.name)
    xmlFile = async (name) =>
      new File([await zip.file(name)!.async('blob')], name.split('/').pop()!, {
        type: 'application/xml',
      })
    text = (name) => zip.file(name)!.async('string')
  }
  return importZip(
    names,
    rfc,
    {
      read: async (name) => readXML(await xmlFile(name)),
      async save(name, f, direction) {
        const { payment, details } = zipInvoice(f, direction)
        try {
          await saveInvoice(userId, direction, payment, details, await xmlFile(name), null)
          return 'nueva'
        } catch (e) {
          if (e instanceof Error && e.message === duplicate) return 'existente'
          throw e
        }
      },
      complement: async (name, f) =>
        applyComplement(userId, await xmlFile(name), f),
      text,
      async cancel(uuid, fecha) {
        let row: Models.DefaultRow
        try {
          row = await db.getRow({
            ...table,
            rowId: await invoiceRowId(userId, uuid),
          })
        } catch (err) {
          if (isCode(err, 404)) return false
          throw err
        }
        // Parsed here so a damaged row is reported with its UUID.
        readPayload(row.payload, uuid)
        const found = rowEntry(row)
        if (isCancelled(found)) return false
        await setCancelled(found, fecha)
        return true
      },
    },
    progress,
  )
}
// Bytes of a file in the `comprobantes` bucket (invoices and acuses).
export async function fileBytes(fileId: string): Promise<ArrayBuffer> {
  const url = new URL(storage.getFileDownload({ bucketId, fileId }))
  return client.call('get', url, {}, {}, 'arrayBuffer')
}
export function saveBlob(blob: Blob, name: string) {
  const objectURL = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = objectURL
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(objectURL), 30000)
}
export async function download(file: Attachment) {
  saveBlob(new Blob([await fileBytes(file.id)]), file.name)
}

export type Member = { $id: string; name: string; email: string }
type Members = { users: Member[]; total: number }
export function manageUsers(input: {
  action: 'list'
  cursor?: string
}): Promise<Members>
export function manageUsers(input: {
  action: 'create'
  name: string
  email: string
}): Promise<Member>
export async function manageUsers(input: {
  action: string
  cursor?: string
  name?: string
  email?: string
}): Promise<Member | Members> {
  const run = await functions.createExecution({
    functionId: 'gestionar-usuarios',
    method: ExecutionMethod.POST,
    body: JSON.stringify(input),
    headers: { 'content-type': 'application/json' },
  })
  let result
  try {
    result = JSON.parse(run.responseBody)
  } catch {
    throw new Error('No se pudo confirmar la respuesta del panel de usuarios.')
  }
  if (run.responseStatusCode < 200 || run.responseStatusCode >= 300)
    throw new Error(result.error || 'No se pudo completar la solicitud.')
  return result
}
export async function sendAccessLink(email: string) {
  try {
    await account.createRecovery({ email, url: window.location.origin + '/' })
  } catch (e) {
    if (!(e instanceof AppwriteException && e.type === 'user_not_found'))
      throw e
  }
}
export type Taxes = Pick<Details, 'vat' | 'vatWithheld' | 'isr'>
export async function saveTaxes(
  entry: Entry,
  taxes: Taxes & Pick<Details, 'formaPago'>,
): Promise<Entry> {
  // Merge into the stored payload so a second tab's changes are not lost.
  const stored = await db.getRow({ ...table, rowId: entry.id })
  const details: Details = { ...JSON.parse(stored.payload), ...taxes }
  await db.updateRow({
    ...table,
    rowId: entry.id,
    data: { payload: JSON.stringify(details) },
  })
  return { ...entry, payment: stored.payment, details: cleanDetails(details) }
}
export async function loadSettings(): Promise<Settings> {
  return readSettings(await account.getPrefs())
}
export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  // Merge into the raw preferences so unrelated keys are never lost.
  const stored = (await account.getPrefs()) as Record<string, unknown>
  const merged: Record<string, unknown> = { ...stored, ...patch }
  if (patch.apiToken === null) delete merged.apiToken
  if (patch.saldoInicial === null) delete merged.saldoInicial
  if (patch.notifToken === null) delete merged.notifToken
  if (patch.mcpToken === null) delete merged.mcpToken
  await account.updatePrefs({ prefs: merged })
  return readSettings(merged)
}
// Applies `cambio` to the finanzas stored now, not to this tab's copy, so
// balances or accounts saved from another session are never overwritten.
// With `soloSiCambia`, nothing is written when `cambio` returns the same
// object it got (nothing to change in what is stored).
export async function saveFinanzas(
  cambio: (f: Finanzas) => Finanzas,
  { soloSiCambia = false }: { soloSiCambia?: boolean } = {},
): Promise<Settings> {
  let igual = false
  const merged = prefsConFinanzas(await account.getPrefs(), (f) => {
    const nuevo = cambio(f)
    igual = nuevo === f
    return nuevo
  })
  if (!(soloSiCambia && igual)) await account.updatePrefs({ prefs: merged })
  return readSettings(merged)
}
// Same as `saveFinanzas`, for the movement rules (`prefs.movimientos.reglas`).
export async function saveReglas(
  cambio: (r: Regla[]) => Regla[],
): Promise<Settings> {
  const merged = prefsConReglas(await account.getPrefs(), cambio)
  await account.updatePrefs({ prefs: merged })
  return readSettings(merged)
}
// Same as `saveFinanzas`, for this account's push settings: applies `cambio`
// to the stored subscriptions (`prefs.push.suscripciones`) and, when given,
// sets `prefs.push.rendimiento`; returns what was saved.
export async function savePush(
  cambio: (l: Suscripcion[]) => Suscripcion[],
  rendimiento?: boolean,
): Promise<PushPrefs> {
  const merged = prefsConPush(await account.getPrefs(), cambio, rendimiento)
  await account.updatePrefs({ prefs: merged })
  return leerPush(merged)
}
export async function loadPush(): Promise<PushPrefs> {
  return leerPush(await account.getPrefs())
}
// The public VAPID key, read only when the owner presses «Activar».
export async function leerClavePush(): Promise<string> {
  const sinClave = 'Las notificaciones aún no están configuradas en el servidor.'
  const res = await fetch('/api/push/clave').catch(() => {
    throw new Error('No pude conectar con el servidor. Revisa tu conexión y vuelve a intentar.')
  })
  if (res.status !== 200) throw new Error(sinClave)
  const cuerpo = (await res.json().catch(() => null)) as { clave?: unknown } | null
  if (!cuerpo || typeof cuerpo.clave !== 'string' || !cuerpo.clave) throw new Error(sinClave)
  return cuerpo.clave
}
export type Labels = { platform: string; category: string; general: boolean; linea: string }
export async function updateLabels(entry: Entry, labels: Labels): Promise<Entry> {
  const stored = await db.getRow({ ...table, rowId: entry.id })
  const { linea, ...rest } = labels
  const details: Details = { ...JSON.parse(stored.payload), ...rest }
  // An empty line means "Sin línea": the key is removed, never stored blank.
  if (linea.trim()) details.linea = linea.trim()
  else delete details.linea
  await db.updateRow({
    ...table,
    rowId: entry.id,
    data: { payload: JSON.stringify(details) },
  })
  return { ...entry, payment: stored.payment, details: cleanDetails(details) }
}
const foreignNoXml = 'Este gasto del extranjero no tiene XML.'
export async function recoverTaxes(entry: Entry): Promise<Entry> {
  if (isForeign(entry)) throw new Error(foreignNoXml)
  const xml = invoiceXml(entry.details.attachments)
  if (!xml) throw new Error('Este comprobante requiere captura manual.')
  const parsed = await readXML(
    new File([await fileBytes(xml.id)], xml.name, { type: 'application/xml' }),
  )
  if (parsed.vat == null || parsed.vatWithheld == null || parsed.isr == null)
    throw new Error('El lector del CFDI no devolvió el desglose fiscal.')
  return saveTaxes(entry, {
    vat: parsed.vat,
    vatWithheld: parsed.vatWithheld,
    isr: parsed.isr,
    ...formaPagoOf(parsed),
  })
}
async function updatePayload(
  entry: Entry,
  change: (
    details: Details,
    payment: Payment,
  ) => { payment: Payment; details: Details },
): Promise<Entry> {
  // Reread the stored row so a second tab's changes are not lost.
  const stored = await db.getRow({ ...table, rowId: entry.id })
  const next = change(
    readPayload(stored.payload, entry.details.uuid),
    stored.payment,
  )
  await db.updateRow({
    ...table,
    rowId: entry.id,
    data: { payment: next.payment, payload: JSON.stringify(next.details) },
  })
  return { ...entry, payment: next.payment, details: cleanDetails(next.details) }
}
export function setPaid(entry: Entry, paidOn: string | null): Promise<Entry> {
  return updatePayload(entry, (details, payment) =>
    paymentPatch({ ...entry, payment, details }, paidOn),
  )
}
export async function setExchangeRate(entry: Entry, rate: string): Promise<Entry> {
  if (!exchangeRateValid(rate)) throw new Error('Revisa el tipo de cambio.')
  return updatePayload(entry, (details, payment) => ({
    payment,
    details: { ...details, exchangeRate: rate },
  }))
}
export function setNoAcreditable(entry: Entry, value: boolean): Promise<Entry> {
  return updatePayload(entry, (details, payment) => {
    const { noAcreditable: _old, ...rest } = details
    return { payment, details: value ? { ...rest, noAcreditable: true } : rest }
  })
}
// Reads the invoice's XML again to fill what older rows lack: the payment
// method and, for every row, `formaPago` (see `recoveredPayment`).
export async function recoverPayment(entry: Entry): Promise<Entry> {
  if (isForeign(entry)) throw new Error(foreignNoXml)
  const xml = invoiceXml(entry.details.attachments)
  if (!xml) throw new Error('Este comprobante requiere captura manual.')
  const parsed = await readXML(
    new File([await fileBytes(xml.id)], xml.name, { type: 'application/xml' }),
  )
  return updatePayload(entry, (details, payment) =>
    recoveredPayment({ ...entry, payment, details }, parsed),
  )
}
export async function deleteInvoice(entry: Entry) {
  // Remove the row first so the ledger never lists missing files.
  await db.deleteRow({ ...table, rowId: entry.id })
  await Promise.allSettled(
    entry.details.attachments.map((f) =>
      storage.deleteFile({ bucketId, fileId: f.id }),
    ),
  )
}

const receiptTable = { databaseId: table.databaseId, tableId: 'acuses' }
export type ReceiptFields = {
  month: string
  amount: string
  vat: string
  favor: string
  isr: string
  captureLine: string
  dueDate: string
  // Bank payment date (YYYY-MM-DD) and transaction folio. Only
  // `setReceiptPayment` writes them; the acuse form keeps them as they are.
  paidOn: string
  folio: string
}
export type Receipt = ReceiptFields & {
  id: string
  fileId: string
  filename: string
  paid: boolean
}

async function listReceiptsWhere(filters: string[]): Promise<Receipt[]> {
  const result: Receipt[] = []
  let cursor = ''
  for (;;) {
    const queries = [...filters, Query.orderDesc('$createdAt'), Query.limit(100)]
    if (cursor) queries.push(Query.cursorAfter(cursor))
    const { rows } = await db.listRows({
      ...receiptTable,
      queries,
      total: false,
    })
    for (const row of rows) {
      result.push({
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
    }
    if (rows.length < 100) return result
    cursor = rows[rows.length - 1].$id
  }
}

export function listReceipts(month: string): Promise<Receipt[]> {
  return listReceiptsWhere([Query.equal('month', month)])
}

export function listReceiptsSince(
  fromMonth: string,
  toMonth: string,
): Promise<Receipt[]> {
  return listReceiptsWhere([Query.between('month', fromMonth, toMonth)])
}

// The acuse form's own columns: the payment ones are left to
// `setReceiptPayment`, so an edit never overwrites them.
function formColumns(fields: ReceiptFields) {
  const { paidOn: _paidOn, folio: _folio, ...rest } = fields
  return rest
}

export async function saveReceipt(
  userId: string,
  file: File,
  fields: ReceiptFields,
) {
  await validatePDF(file)
  const hash = await digest(await file.arrayBuffer())
  const rowId = (
    await digest(new TextEncoder().encode(userId + '|' + hash))
  ).slice(0, 36)
  const role = Role.user(userId)
  const permissions = [
    Permission.read(role),
    Permission.update(role),
    Permission.delete(role),
  ]
  const fileId = ID.unique()
  await storage.createFile({ bucketId, fileId, file, permissions })
  try {
    await db.createRow({
      ...receiptTable,
      rowId,
      permissions,
      data: { ...formColumns(fields), fileId, filename: file.name },
    })
  } catch (err) {
    // A network failure can happen after the service commits the row.
    if (!isCode(err, 409)) {
      try {
        const stored = await db.getRow({ ...receiptTable, rowId })
        if (stored.fileId === fileId) return
      } catch (check) {
        if (!isCode(check, 404)) throw err
      }
    }
    await storage.deleteFile({ bucketId, fileId })
    if (isCode(err, 409))
      throw new Error('Este PDF ya está guardado en tu cuenta.')
    throw err
  }
}

export async function editReceipt(rowId: string, data: ReceiptFields) {
  await db.updateRow({ ...receiptTable, rowId, data: formColumns(data) })
}

export async function setReceiptPayment(
  rowId: string,
  p: { paid: boolean; paidOn: string; folio: string },
) {
  await db.updateRow({ ...receiptTable, rowId, data: { ...p } })
}

// Bank notices posted by the phone (table `movimientos`). The rows belong to
// their owner through row security; only `payload` and `estado` are edited.
const movimientosTable = { databaseId: table.databaseId, tableId: 'movimientos' }
async function listMovimientosDonde(filtro: string[]): Promise<Aviso[]> {
  const result: Aviso[] = []
  const userId = await idUsuario()
  let cursor = ''
  for (;;) {
    const queries = [...filtro, Query.orderAsc('$id'), Query.limit(100)]
    if (cursor) queries.push(Query.cursorAfter(cursor))
    const { rows } = await db.listRows({ ...movimientosTable, queries, total: false })
    for (const row of rows) {
      // Solo las filas del dueño: con `create("users")`, otro usuario podría
      // crear una con `read("any")` que también se listaría aquí.
      if (!filaDelDueno(row, userId)) continue
      const aviso = avisoDeFila(row)
      if (aviso) result.push(aviso)
    }
    if (rows.length < 100) break
    cursor = rows[rows.length - 1].$id
  }
  // Mismo orden que la lista: día y hora de llegada (`payload.recibido`).
  return result
    .map((a) => ({ a, fecha: a.fecha, id: a.id, instante: enMexico(a.payload.recibido)?.instante }))
    .sort(compararMovimientos)
    .map((x) => x.a)
}
export const listMovimientos = (month: string): Promise<Aviso[]> =>
  listMovimientosDonde([Query.equal('month', month)])
// Los avisos de los meses `desde` a `hasta`, ambos incluidos (YYYY-MM).
export const listMovimientosRango = (desde: string, hasta: string): Promise<Aviso[]> =>
  listMovimientosDonde([Query.between('month', desde, hasta)])
// Deletes a bank notice for good (promotions or junk the owner doesn't want to
// keep). Row security lets only its owner do it; the phone won't resend it.
export async function borrarMovimiento(id: string): Promise<void> {
  await db.deleteRow({ ...movimientosTable, rowId: id })
}
// ---------------------------------------------------------------- gastos a mano

// El id de un gasto anotado a mano: se pide UNA vez al abrir el diálogo y se
// reutiliza en cada reintento, para que un doble clic o una respuesta perdida
// no creen dos filas.
export const nuevoIdGasto = (): string => ID.unique()

const sinPermiso = (err: unknown) =>
  err instanceof AppwriteException && (err.code === 401 || err.type === 'user_unauthorized')

// La fila guardada como aviso; null si no existe (404).
async function filaGuardada(id: string): Promise<Aviso | null> {
  try {
    return avisoDeFila(await db.getRow({ ...movimientosTable, rowId: id }))
  } catch (err) {
    if (isCode(err, 404)) return null
    throw err
  }
}

const avisoGuardado = (row: Parameters<typeof avisoDeFila>[0]): Aviso => {
  const aviso = avisoDeFila(row)
  if (!aviso) throw new Error('No pude leer el gasto tras guardarlo.')
  return aviso
}

// Crea el gasto anotado a mano `id` (de `nuevoIdGasto`) con los permisos del
// dueño (`crearGasto`): un 409, o un error tras el que la fila sí quedó
// guardada, cuenta como guardado, y si lo guardado es de un intento anterior
// con otros datos se reescribe con `d`. Devuelve lo que quedó guardado.
export async function crearGastoManual(id: string, d: DatosGasto, cuentas: Cuenta[]): Promise<Aviso> {
  return crearGasto(id, d, cuentas, new Date().toISOString(), {
    crear: async (data) => {
      const userId = await idUsuario()
      return avisoGuardado(await db.createRow({ ...movimientosTable, rowId: id, permissions: ownerPermissions(userId), data }))
    },
    leer: () => filaGuardada(id),
    reescribir: async (data) => avisoGuardado(await db.updateRow({ ...movimientosTable, rowId: id, data })),
    sinPermiso,
  })
}

// Reescribe un gasto anotado a mano: monto, comercio, categoría, cuenta, fecha
// y nota. Se aplica al contenido guardado (conserva la hora de captura), no a
// la copia de esta pestaña.
export async function editarGastoManual(a: Aviso, d: DatosGasto, cuentas: Cuenta[]): Promise<Aviso> {
  const stored = await db.getRow({ ...movimientosTable, rowId: a.id })
  const payload = leerPayload(stored.payload)
  if (!payload)
    throw new Error('No pude leer este gasto: su contenido guardado está dañado.')
  const fila = filaGastoManual(a.id, d, cuentas, new Date().toISOString(), payload)
  const row = await db.updateRow({
    ...movimientosTable,
    rowId: a.id,
    data: { month: fila.month, fecha: fila.fecha, payload: fila.payload },
  })
  const aviso = avisoDeFila(row)
  if (!aviso) throw new Error('No pude leer este gasto tras guardarlo.')
  return aviso
}

// Saves (or, with null, removes) the user's correction and marks the notice
// as reviewed. Applied to the stored payload, not to this tab's copy.
export async function corregirMovimiento(
  a: Aviso,
  c: Correccion | null,
): Promise<Aviso> {
  const stored = await db.getRow({ ...movimientosTable, rowId: a.id })
  const payload = leerPayload(stored.payload)
  if (!payload)
    throw new Error('No pude leer este aviso: su contenido guardado está dañado.')
  if (c) payload.correccion = c
  else delete payload.correccion
  const row = await db.updateRow({
    ...movimientosTable,
    rowId: a.id,
    data: { payload: JSON.stringify(payload), estado: 'revisado' },
  })
  const aviso = avisoDeFila(row)
  if (!aviso) throw new Error('No pude leer este aviso tras guardarlo.')
  return aviso
}

// Guarda lo que el dueño contestó a un aviso de cajita y lo marca revisado.
// Se aplica al contenido guardado, no a la copia de esta pestaña.
export async function responderCajita(a: Aviso, r: RespuestaCajita): Promise<Aviso> {
  const stored = await db.getRow({ ...movimientosTable, rowId: a.id })
  const payload = leerPayload(stored.payload)
  if (!payload)
    throw new Error('No pude leer este aviso: su contenido guardado está dañado.')
  payload.cajita = r
  const row = await db.updateRow({
    ...movimientosTable,
    rowId: a.id,
    data: { payload: JSON.stringify(payload), estado: 'revisado' },
  })
  const aviso = avisoDeFila(row)
  if (!aviso) throw new Error('No pude leer este aviso tras guardarlo.')
  return aviso
}

// Liga (o, con null, desliga) el aviso `avisoId` a un préstamo: pone o borra
// `payload.prestamo` y lo marca revisado. Se aplica al contenido guardado, no a
// la copia de esta pestaña; el préstamo no se toca (puede ya no existir).
export async function marcarAvisoPrestamo(avisoId: string, marca: MarcaPrestamo | null): Promise<Aviso> {
  const stored = await db.getRow({ ...movimientosTable, rowId: avisoId })
  const payload = leerPayload(stored.payload)
  if (!payload)
    throw new Error('No pude leer este aviso: su contenido guardado está dañado.')
  if (marca) payload.prestamo = marca
  else delete payload.prestamo
  const row = await db.updateRow({
    ...movimientosTable,
    rowId: avisoId,
    data: { payload: JSON.stringify(payload), estado: 'revisado' },
  })
  const aviso = avisoDeFila(row)
  if (!aviso) throw new Error('No pude leer este aviso tras guardarlo.')
  return aviso
}

// ---------------------------------------------------------------- metas

// Una fila por meta (tabla `metas`), con los permisos del dueño: editar o
// borrar una meta toca solo su fila, así que Muse y el navegador no se pisan.
const metasTable = { databaseId: table.databaseId, tableId: 'metas' }

// Todas las metas del dueño, paginando como `listMovimientosDonde` y solo con
// sus filas (`filaDelDueno`); en orden de creación.
export async function listMetas(): Promise<Meta[]> {
  const userId = await idUsuario()
  const rows: Models.DefaultRow[] = []
  let cursor = ''
  for (;;) {
    const queries = [Query.orderAsc('$id'), Query.limit(100)]
    if (cursor) queries.push(Query.cursorAfter(cursor))
    let page: Models.DefaultRow[]
    try {
      page = (await db.listRows({ ...metasTable, queries, total: false })).rows
    } catch (err) {
      if (isCode(err, 404)) throw new Error(SIN_TABLA_METAS)
      throw err
    }
    rows.push(...page)
    if (page.length < 100) break
    cursor = page[page.length - 1].$id
  }
  return filasDeMetas(rows, userId)
}

// El id de una meta nueva: se pide UNA vez al abrir el diálogo y se reutiliza
// en cada reintento, para que un doble clic o una respuesta perdida no creen
// dos filas.
export const nuevoIdMeta = (): string => ID.unique()

// La fila `id` como meta, leída de lo guardado; null si no existe o no es del
// dueño.
async function metaGuardada(id: string): Promise<Meta | null> {
  const userId = await idUsuario()
  let row: Models.DefaultRow
  try {
    row = await db.getRow({ ...metasTable, rowId: id })
  } catch (err) {
    if (isCode(err, 404)) return null
    throw err
  }
  return filasDeMetas([row], userId)[0] ?? null
}

function metaDeFila(row: Models.DefaultRow, userId: string): Meta {
  const m = filasDeMetas([row], userId)[0]
  if (!m) throw new Error('No pude leer la meta tras guardarla.')
  return m
}

// Los pasos de Appwrite sobre la fila `id` (`metasGuardado.ts`).
function pasosMeta(id: string): PasosMeta {
  return {
    listar: listMetas,
    cuentas: async () => (await loadSettings()).finanzas.cuentas,
    crear: async (data) => {
      const userId = await idUsuario()
      return metaDeFila(await db.createRow({ ...metasTable, rowId: id, permissions: ownerPermissions(userId), data }), userId)
    },
    leer: () => metaGuardada(id),
    escribir: async (payload) => {
      const userId = await idUsuario()
      return metaDeFila(await db.updateRow({ ...metasTable, rowId: id, data: { payload } }), userId)
    },
    sinPermiso,
  }
}

// Crea la meta `id` (de `nuevoIdMeta`) con los permisos del dueño, validada
// contra `listMetas()` y las cuentas de Finanzas guardadas. Un 409, o un error
// tras el que la fila sí quedó guardada, cuenta como «ya guardada».
export async function crearMeta(id: string, d: DatosMeta): Promise<Meta> {
  return crearMetaCon(id, d, new Date().toISOString(), pasosMeta(id))
}

// Aplica `cambio` a la meta tal como está guardada ahora (`db.getRow`, nunca a
// la copia de esta pestaña: un +1 hecho en Inicio, en otra pestaña o por Muse
// no se pierde), la valida y escribe solo su `payload`. Lanza `MetaBorrada` si
// ya no existe.
export async function editarMeta(id: string, cambio: (m: Meta) => Meta): Promise<Meta> {
  return editarMetaCon(id, cambio, pasosMeta(id))
}

// Borra la meta para siempre; si ya no existía, no hay nada que hacer.
export async function borrarMeta(id: string): Promise<void> {
  try {
    await db.deleteRow({ ...metasTable, rowId: id })
  } catch (err) {
    if (!isCode(err, 404)) throw err
  }
}

// ---------------------------------------------------------------- préstamos

// Una fila por préstamo (tabla `prestamos`), con los permisos del dueño, como
// las metas: marcar un pago toca solo la fila de ese préstamo.
const prestamosTable = { databaseId: table.databaseId, tableId: 'prestamos' }

// Todos los préstamos del dueño, paginando como `listMetas` y solo con sus
// filas (`filaDelDueno`); en orden de creación. Sin la tabla (404) lo dice.
export async function listPrestamos(): Promise<Prestamo[]> {
  const userId = await idUsuario()
  const rows: Models.DefaultRow[] = []
  let cursor = ''
  for (;;) {
    const queries = [Query.orderAsc('$id'), Query.limit(100)]
    if (cursor) queries.push(Query.cursorAfter(cursor))
    let page: Models.DefaultRow[]
    try {
      page = (await db.listRows({ ...prestamosTable, queries, total: false })).rows
    } catch (err) {
      if (isCode(err, 404)) throw new Error(SIN_TABLA_PRESTAMOS)
      throw err
    }
    rows.push(...page)
    if (page.length < 100) break
    cursor = page[page.length - 1].$id
  }
  return filasDePrestamos(rows, userId)
}

// El id de un préstamo nuevo: se pide UNA vez al abrir el diálogo y se
// reutiliza en cada reintento, para que un doble clic o una respuesta perdida
// no creen dos filas.
export const nuevoIdPrestamo = (): string => ID.unique()

// La fila `id` como préstamo, leída de lo guardado; null si no existe o no es
// del dueño.
async function prestamoGuardado(id: string): Promise<Prestamo | null> {
  const userId = await idUsuario()
  let row: Models.DefaultRow
  try {
    row = await db.getRow({ ...prestamosTable, rowId: id })
  } catch (err) {
    if (isCode(err, 404)) return null
    throw err
  }
  return filasDePrestamos([row], userId)[0] ?? null
}

// El préstamo `id` como está guardado ahora, sin escribir nada (para borrarlo
// con sus avisos ligados de verdad). Lanza `PrestamoBorrado` si ya no existe.
export async function leerPrestamo(id: string): Promise<Prestamo> {
  const p = await prestamoGuardado(id)
  if (!p) throw new PrestamoBorrado()
  return p
}

function prestamoDeFila(row: Models.DefaultRow, userId: string): Prestamo {
  const p = filasDePrestamos([row], userId)[0]
  if (!p) throw new Error('No pude leer el préstamo tras guardarlo.')
  return p
}

// Los pasos de Appwrite sobre la fila `id` (`prestamosGuardado.ts`).
function pasosPrestamo(id: string): PasosPrestamo {
  return {
    listar: listPrestamos,
    cuentas: async () => (await loadSettings()).finanzas.cuentas,
    crear: async (data) => {
      const userId = await idUsuario()
      return prestamoDeFila(await db.createRow({ ...prestamosTable, rowId: id, permissions: ownerPermissions(userId), data }), userId)
    },
    leer: () => prestamoGuardado(id),
    escribir: async (payload) => {
      const userId = await idUsuario()
      return prestamoDeFila(await db.updateRow({ ...prestamosTable, rowId: id, data: { payload } }), userId)
    },
    sinPermiso,
  }
}

// Crea el préstamo `id` (de `nuevoIdPrestamo`) con los permisos del dueño,
// validado contra `listPrestamos()` (máximo 100) y las cuentas de Finanzas
// guardadas. Un 409, o un error tras el que la fila sí quedó guardada, cuenta
// como «ya guardado».
export async function crearPrestamo(id: string, d: DatosPrestamo): Promise<Prestamo> {
  return crearPrestamoCon(id, d, new Date().toISOString(), pasosPrestamo(id))
}

// Aplica `cambio` al préstamo tal como está guardado ahora (`db.getRow`, nunca a
// la copia de esta pestaña: un pago marcado en otra pestaña no se pierde), lo
// valida y escribe solo su `payload`. Lanza `PrestamoBorrado` si ya no existe.
export async function editarPrestamo(id: string, cambio: (p: Prestamo) => Prestamo): Promise<Prestamo> {
  return editarPrestamoCon(id, cambio, pasosPrestamo(id))
}

// Borra el préstamo para siempre; si ya no existía, no hay nada que hacer. No
// toca los avisos: quien borra quita antes sus marcas (`PrestamoDialog`, con lo
// que relee de lo guardado).
export async function borrarPrestamo(id: string): Promise<void> {
  try {
    await db.deleteRow({ ...prestamosTable, rowId: id })
  } catch (err) {
    if (!isCode(err, 404)) throw err
  }
}
