// Pure rules for the SAT bulk download ZIP ("descarga masiva"): which files
// to read, whose invoice each one is and the cancellations in its metadata.
import type { ComplementPlan } from './complemento.ts'
import { paymentDefaults } from './cierre.ts'
import {
  message,
  type Details,
  type Direction,
  type Fiscal,
  type Payment,
} from './model.ts'
import { normalizeRFC, REVIEW } from './settings.ts'

export type ZipSummary = {
  nuevas: number
  existentes: number
  ajenas: number
  complementos: number
  canceladas: number
  // Invoices whose payment date a complement changed (same warning as the
  // single XML import).
  cambios: { uuid: string; from: string; to: string }[]
  errores: { archivo: string; error: string }[]
}

export const MAX_ZIP_XML = 2000
// RFC genérico del público en general.
const PUBLIC_RFC = 'XAXX010101000'

// Metadata rows (`~` separated, with a header). Only `Uuid`, `Estatus`
// (`0` = cancelled) and `FechaCancelacion` are used; UUIDs come back in
// uppercase, like the CFDI reader returns them.
export function readMetadata(
  text: string,
): { uuid: string; cancelada: string | null }[] {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/)
  const head = (lines[0] ?? '').split('~').map((h) => h.trim().toLowerCase())
  const col = {
    uuid: head.indexOf('uuid'),
    status: head.indexOf('estatus'),
    date: head.indexOf('fechacancelacion'),
  }
  if (Object.values(col).some((i) => i < 0))
    throw new Error('No reconozco este archivo de metadatos')
  const result: { uuid: string; cancelada: string | null }[] = []
  for (const line of lines.slice(1)) {
    if (!line.trim()) continue
    const cells = line.split('~').map((c) => c.trim())
    const uuid = (cells[col.uuid] ?? '').toUpperCase()
    if (!uuid) continue
    result.push({
      uuid,
      cancelada:
        cells[col.status] === '0' ? (cells[col.date] ?? '').slice(0, 10) : null,
    })
  }
  return result
}

// 'venta' when the user issued it, 'compra' when the user received it.
export function classify(f: Fiscal, rfc: string): 'venta' | 'compra' | null {
  const own = normalizeRFC(rfc)
  if (!own) return null
  if (normalizeRFC(f.issuer.rfc) === own) return 'venta'
  if (normalizeRFC(f.receiver.rfc) === own) return 'compra'
  return null
}

// The row of a new invoice from the ZIP, saved like the Muse ones
// (`functions/cfdi/api.go`): "Por revisar", payment by `paymentDefaults`.
export function zipInvoice(
  f: Fiscal,
  direction: Direction,
): { payment: Payment; details: Details } {
  const { payment, paidOn } = paymentDefaults(f)
  const { exchangeRate, payments: _payments, ...rest } = f
  void _payments
  return {
    payment,
    details: {
      ...rest,
      ...(f.currency !== 'MXN' && exchangeRate ? { exchangeRate } : {}),
      ...(paidOn ? { paidOn } : {}),
      platform: REVIEW,
      category: REVIEW,
      // Same rule as Muse; the receiver of a purchase is the user.
      general:
        direction === 'venta' &&
        normalizeRFC(f.receiver.rfc) === PUBLIC_RFC,
      attachments: [],
    },
  }
}

// The ZIP entries to read: CFDI XML first, then the metadata `.txt`.
// Folders, macOS metadata and hidden files are ignored.
export function orderZip(names: string[]): { xml: string[]; txt: string[] } {
  const xml: string[] = []
  const txt: string[] = []
  for (const name of names) {
    const parts = name.split('/')
    if (
      name.endsWith('/') ||
      parts[0] === '__MACOSX' ||
      parts.some((p) => p !== '.' && p.startsWith('.'))
    )
      continue
    const lower = name.toLowerCase()
    if (lower.endsWith('.xml')) xml.push(name)
    else if (lower.endsWith('.txt')) txt.push(name)
  }
  if (xml.length > MAX_ZIP_XML)
    throw new Error('El ZIP tiene demasiados archivos (máx. 2,000).')
  return { xml, txt }
}

// What the import does with each ZIP entry. `api.ts` provides them on top of
// jszip and Appwrite, so the order and the counting stay testable here.
export type ZipSteps = {
  // The CFDI reader (function `leer-cfdi`) on an XML entry.
  read: (name: string) => Promise<Fiscal>
  // Saves a new invoice; 'existente' when its UUID is already in the account.
  save: (
    name: string,
    f: Fiscal,
    direction: Direction,
  ) => Promise<'nueva' | 'existente'>
  // Applies a payment complement (throws when none of its invoices exists).
  complement: (name: string, f: Fiscal) => Promise<ComplementPlan>
  // Text of a metadata entry.
  text: (name: string) => Promise<string>
  // Marks the invoice as cancelled; false when it is not in the account or
  // was already cancelled.
  cancel: (uuid: string, fecha: string) => Promise<boolean>
}

// Invoices are read 3 at a time; payment complements wait until every
// invoice of the ZIP is saved, and the metadata goes last so it can cancel
// invoices of the same ZIP. A failure is reported and never stops the rest.
export async function importZip(
  names: string[],
  rfc: string,
  steps: ZipSteps,
  progress: (done: number, total: number) => void = () => {},
): Promise<ZipSummary> {
  const { xml, txt } = orderZip(names)
  const summary: ZipSummary = {
    nuevas: 0,
    existentes: 0,
    ajenas: 0,
    complementos: 0,
    canceladas: 0,
    cambios: [],
    errores: [],
  }
  const fail = (archivo: string, e: unknown) =>
    summary.errores.push({ archivo, error: message(e) })
  const total = xml.length + txt.length
  let done = 0
  const step = () => progress(++done, total)
  progress(0, total)

  const complements: { name: string; f: Fiscal }[] = []
  // A UUID repeated in the ZIP is saved once; the copies count as existing.
  const seen = new Set<string>()
  let next = 0
  const worker = async () => {
    while (next < xml.length) {
      const name = xml[next++]
      try {
        const f = await steps.read(name)
        const direction = classify(f, rfc)
        const uuid = f.uuid.toUpperCase()
        if (!direction) summary.ajenas++
        else if (seen.has(uuid)) summary.existentes++
        else {
          seen.add(uuid)
          if (f.cfdiType === 'P') {
            complements.push({ name, f })
            continue
          }
          if ((await steps.save(name, f, direction)) === 'nueva') summary.nuevas++
          else summary.existentes++
        }
      } catch (e) {
        fail(name, e)
      }
      step()
    }
  }
  await Promise.all([worker(), worker(), worker()])

  // One at a time: two complements may pay the same invoice.
  complements.sort((a, b) => a.name.localeCompare(b.name))
  for (const { name, f } of complements) {
    try {
      const plan = await steps.complement(name, f)
      if (plan.apply.length) summary.complementos++
      summary.cambios.push(...plan.changed)
      for (const uuid of plan.partial)
        fail(name, new Error('Pago parcial: captúralo a mano (' + uuid + ').'))
      if (plan.apply.length)
        for (const uuid of plan.missing)
          fail(name, new Error('Falta cargar la factura ' + uuid + '.'))
    } catch (e) {
      fail(name, e)
    }
    step()
  }

  for (const name of txt) {
    try {
      const rows = readMetadata(await steps.text(name))
      for (const { uuid, cancelada } of rows) {
        if (cancelada === null) continue
        try {
          if (await steps.cancel(uuid, cancelada)) summary.canceladas++
        } catch (e) {
          fail(name, new Error(uuid + ': ' + message(e)))
        }
      }
    } catch (e) {
      fail(name, e)
    }
    step()
  }
  return summary
}
