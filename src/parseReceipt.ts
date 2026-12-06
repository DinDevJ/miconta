import type { ReceiptFields } from './api'

const months = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
]

// Only suggest values next to an explicit label. The user confirms every field.
export function receiptSuggestions(raw: string): Partial<ReceiptFields> {
  const text = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  const fields: Partial<ReceiptFields> = {}
  const line = text.match(
    /linea de captura\s*:?\s*([a-z\d]{4}(?:\s*[a-z\d]{4}){4})(?![a-z\d])/i,
  )?.[1]
  if (line && /\d/.test(line))
    fields.captureLine = line.replace(/\s/g, '').toUpperCase()
  const uniqueAmount = (source: string, labels: string) => {
    const rx = new RegExp(
      '(?:' +
        labels +
        ')\\s*:?\\s*\\$?\\s*(\\d[\\d,]*(?:\\.\\d{1,2})?)(?![\\d.])',
      'gi',
    )
    const values = new Set(
      [...source.matchAll(rx)].map((m) => m[1].replaceAll(',', '')),
    )
    if (values.size === 1) return [...values][0]
  }
  fields.amount = uniqueAmount(
    text,
    'importe total a pagar|cantidad total a pagar|total a pagar',
  )
  if (fields.amount === undefined && /linea de captura/i.test(text)) {
    fields.amount = uniqueAmount(
      text.split(/linea de captura/i).at(-1)!,
      'importe a pagar',
    )
  }
  const directVAT = uniqueAmount(
    text.replace(
      /retencion(?:es)?\s+(?:de\s+)?(?:IVA|impuesto al valor agregado)/gi,
      'retenciones',
    ),
    '(?:impuesto al valor agregado|\\bIVA)\\s+(?:a pagar|pagado)',
  )
  const vatAmounts = new Set<string>()
  if (directVAT !== undefined) vatAmounts.add(directVAT)
  const concepts = text.split(/concepto de pago\s*\d*\s*:/i).slice(1)
  for (const section of concepts) {
    const block = section.split(
      /linea de captura|importe total a pagar|detalle del pago/i,
    )[0]
    if (
      !/^(?:\s*impuesto al valor agregado|\s*IVA\b)/i.test(block) ||
      /reten|retencion/i.test(block.split(/a cargo|cantidad|a favor/i)[0])
    )
      continue
    const vat = uniqueAmount(block, 'cantidad a pagar|importe a pagar')
    if (vat !== undefined) vatAmounts.add(vat)
  }
  if (vatAmounts.size === 1) fields.vat = [...vatAmounts][0]
  const favor = uniqueAmount(text, 'saldo a favor|cantidad a favor')
  if (favor !== undefined) fields.favor = favor
  const period = text.match(
    /periodo(?: de la declaracion)?\s*:\s*([a-z]+)\b(?:\s+(?:de\s+)?(20\d{2}))?/i,
  )
  const year =
    period?.[2] || text.match(/ejercicio(?: fiscal)?\s*:\s*(20\d{2})\b/i)?.[1]
  const month = period ? months.indexOf(period[1].toLowerCase()) + 1 : 0
  if (year && month) fields.month = year + '-' + String(month).padStart(2, '0')
  const date = text.match(
    /(?:vigente hasta(?: el)?|fecha (?:limite de pago|de vencimiento)|vigencia)\s*:?\s*(\d{1,2})[\s/-]+(?:de\s+)?(\d{1,2}|[a-z]+)[\s/-]+(?:de\s+)?(\d{4})\b/i,
  )
  if (date) {
    const m = /^\d+$/.test(date[2])
      ? Number(date[2])
      : months.findIndex((name) => name.startsWith(date[2].toLowerCase())) + 1
    const d = new Date(Number(date[3]), m - 1, Number(date[1]), 12)
    if (d.getMonth() === m - 1 && d.getDate() === Number(date[1]))
      fields.dueDate = [
        date[3],
        String(m).padStart(2, '0'),
        date[1].padStart(2, '0'),
      ].join('-')
  }
  return fields
}
