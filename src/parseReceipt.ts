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
  // VAT figures only count inside the taxpayer's own VAT (not ISR, not
  // withholdings): an explicit "IVA <label>" or a VAT concept block.
  const ownVAT = text.replace(
    /retencion(?:es)?\s+(?:de\s+)?(?:IVA|impuesto al valor agregado)/gi,
    'retenciones',
  )
  const vatLabel = '(?:impuesto al valor agregado|\\bIVA)\\s+'
  const conceptBlocks = text
    .split(/concepto de pago\s*\d*\s*:/i)
    .slice(1)
    .map(
      (section) =>
        section.split(/linea de captura|importe total a pagar|detalle del pago/i)[0],
    )
    .filter(
      (block) => !/reten/i.test(block.split(/a cargo|cantidad|a favor/i)[0]),
    )
  const vatBlocks = conceptBlocks.filter((block) =>
    /^(?:\s*impuesto al valor agregado|\s*IVA\b)/i.test(block),
  )
  const isrBlocks = conceptBlocks.filter((block) =>
    /^(?:\s*impuesto sobre la renta|\s*ISR\b)/i.test(block),
  )
  const vatOnly = (direct: string, inBlock: string) => {
    const amounts = new Set<string>()
    const value = uniqueAmount(ownVAT, vatLabel + '(?:' + direct + ')')
    if (value !== undefined) amounts.add(value)
    for (const block of vatBlocks) {
      const v = uniqueAmount(block, inBlock)
      if (v !== undefined) amounts.add(v)
    }
    if (amounts.size === 1) return [...amounts][0]
  }
  const vat = vatOnly('a pagar|pagado', 'cantidad a pagar|importe a pagar')
  if (vat !== undefined) fields.vat = vat
  const favor = vatOnly(
    'saldo a favor|cantidad a favor',
    'saldo a favor|cantidad a favor',
  )
  if (favor !== undefined) fields.favor = favor
  const isrAmounts = new Set<string>()
  for (const block of isrBlocks) {
    const v = uniqueAmount(block, 'cantidad a pagar|importe a pagar')
    if (v !== undefined) isrAmounts.add(v)
  }
  if (isrAmounts.size === 1) fields.isr = [...isrAmounts][0]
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
