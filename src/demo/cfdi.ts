// Modo demo: genera un CFDI 4.0 de ejemplo a partir de una factura guardada y
// lee XML CFDI en el navegador con las mismas reglas que la función
// `leer-cfdi` (functions/cfdi/main.go). Solo se usa con VITE_DEMO=1.
import type { Details, Fiscal } from '../model'

const AMOUNT = /^\d{1,18}(\.\d{1,6})?$/
const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/

const toUnits = (v: string) => {
  const [w, f = ''] = v.split('.')
  return BigInt(w) * 1000000n + BigInt(f.padEnd(6, '0').slice(0, 6))
}
const fromUnits = (v: bigint, decimals = 6) => {
  const neg = v < 0n
  const abs = neg ? -v : v
  const s =
    String(abs / 1000000n) + '.' + String(abs % 1000000n).padStart(6, '0').slice(0, decimals)
  return (neg ? '-' : '') + s
}
const esc = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
const money2 = (v: bigint) => fromUnits(((v + 5000n) / 10000n) * 10000n, 2)

// A CFDI 4.0 with a fictitious stamp. Line amounts are split from the
// subtotal (total − VAT + withheld taxes); only the totals are meaningful.
export function cfdiXml(d: Details): string {
  const vat = toUnits(d.vat || '0'),
    vatW = toUnits(d.vatWithheld || '0'),
    isr = toUnits(d.isr || '0')
  const subtotal = toUnits(d.total) - vat + vatW + isr
  const lines = d.lines.length ? d.lines : [{ description: 'Servicio', code: '81111500', quantity: '1' }]
  const per = subtotal / BigInt(lines.length)
  const conceptos = lines
    .map((l, i) => {
      const importe = i === lines.length - 1 ? subtotal - per * BigInt(lines.length - 1) : per
      const qty = Number(l.quantity) > 0 ? l.quantity : '1'
      const unit = (importe * 1000000n) / toUnits(qty)
      return (
        `    <cfdi:Concepto ClaveProdServ="${esc(l.code)}" Cantidad="${esc(qty)}" ClaveUnidad="${
          l.code.startsWith('8') ? 'E48' : 'H87'
        }" Descripcion="${esc(l.description)}" ValorUnitario="${fromUnits(unit)}" Importe="${money2(
          importe,
        )}" ObjetoImp="02"/>`
      )
    })
    .join('\n')
  const traslado =
    vat > 0n
      ? `      <cfdi:Traslado Base="${money2(subtotal)}" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="${money2(vat)}"/>`
      : `      <cfdi:Traslado Base="${money2(subtotal)}" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.000000" Importe="0.00"/>`
  const retenciones = [
    ...(vatW > 0n ? [`      <cfdi:Retencion Impuesto="002" Importe="${money2(vatW)}"/>`] : []),
    ...(isr > 0n ? [`      <cfdi:Retencion Impuesto="001" Importe="${money2(isr)}"/>`] : []),
  ]
  const impuestos =
    `  <cfdi:Impuestos${retenciones.length ? ` TotalImpuestosRetenidos="${money2(vatW + isr)}"` : ''} TotalImpuestosTrasladados="${money2(vat)}">\n` +
    (retenciones.length ? `    <cfdi:Retenciones>\n${retenciones.join('\n')}\n    </cfdi:Retenciones>\n` : '') +
    `    <cfdi:Traslados>\n${traslado}\n    </cfdi:Traslados>\n  </cfdi:Impuestos>`
  const attrs = [
    'Version="4.0"',
    `Serie="${d.cfdiType === 'E' ? 'NC' : 'A'}"`,
    `Folio="${parseInt(d.uuid.slice(0, 4), 16)}"`,
    `Fecha="${d.issued}T${String(9 + (parseInt(d.uuid.slice(4, 6), 16) % 9)).padStart(2, '0')}:15:12"`,
    ...(d.formaPago ? [`FormaPago="${d.formaPago}"`] : []),
    `SubTotal="${money2(subtotal)}"`,
    `Moneda="${d.currency}"`,
    ...(d.exchangeRate ? [`TipoCambio="${d.exchangeRate}"`] : []),
    `Total="${d.total}"`,
    `TipoDeComprobante="${d.cfdiType}"`,
    'Exportacion="01"',
    ...(d.paymentMethod ? [`MetodoPago="${d.paymentMethod}"`] : []),
    'LugarExpedicion="76000"',
  ]
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- CFDI de demostración con datos ficticios. No tiene validez fiscal. -->
<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" ${attrs.join(' ')}>
  <cfdi:Emisor Rfc="${esc(d.issuer.rfc)}" Nombre="${esc(d.issuer.name.toUpperCase())}" RegimenFiscal="${
    d.issuer.rfc.length === 13 ? '626' : '601'
  }"/>
  <cfdi:Receptor Rfc="${esc(d.receiver.rfc)}" Nombre="${esc(d.receiver.name.toUpperCase())}" DomicilioFiscalReceptor="76000" RegimenFiscalReceptor="${
    /^X[AE]XX010101000$/.test(d.receiver.rfc) ? '616' : d.receiver.rfc.length === 13 ? '626' : '601'
  }" UsoCFDI="${d.cfdiType === 'E' ? 'G02' : 'G03'}"/>
  <cfdi:Conceptos>
${conceptos}
  </cfdi:Conceptos>
${impuestos}
  <cfdi:Complemento>
    <tfd:TimbreFiscalDigital Version="1.1" UUID="${d.uuid}" FechaTimbrado="${d.issued}T18:00:00" RfcProvCertif="DEM010101AA1" NoCertificadoSAT="00000000000000000000"/>
  </cfdi:Complemento>
</cfdi:Comprobante>
`
}

class CfdiError extends Error {}
const fail = (m: string): never => {
  throw new CfdiError(m)
}
const kids = (el: Element | null | undefined, name: string) =>
  el ? Array.from(el.children).filter((c) => c.localName === name) : []
const kid = (el: Element | null | undefined, name: string) => kids(el, name)[0] ?? null
const attr = (el: Element | null, name: string) => el?.getAttribute(name) ?? ''

type Tax = { code: string; factor: string; amount: string }
function readTaxes(el: Element | null) {
  const list = (group: string, item: string): Tax[] =>
    kids(kid(el, group), item).map((t) => ({
      code: attr(t, 'Impuesto'),
      factor: attr(t, 'TipoFactor'),
      amount: attr(t, 'Importe'),
    }))
  return { transfers: list('Traslados', 'Traslado'), withheld: list('Retenciones', 'Retencion') }
}
function sumTax(items: Tax[], code: string) {
  let total = 0n
  for (const t of items) {
    if (t.code !== code || t.factor === 'Exento') continue
    if (!AMOUNT.test(t.amount)) fail('El desglose de impuestos contiene un importe inválido.')
    total += toUnits(t.amount)
  }
  return fromUnits(total)
}
const date10 = (v: string) =>
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(v) && !isNaN(Date.parse(v + 'Z')) ? v.slice(0, 10) : ''

// Same output and messages as `parse` in functions/cfdi/main.go.
export function readCfdi(text: string): Fiscal {
  if (text.length > 1048576) fail('El XML supera 1 MB.')
  const doc = new DOMParser().parseFromString(text.replace(/^﻿/, ''), 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) fail('No se pudo leer el XML del comprobante.')
  const root = doc.documentElement
  const ns: Record<string, string> = {
    '3.3': 'http://www.sat.gob.mx/cfd/3',
    '4.0': 'http://www.sat.gob.mx/cfd/4',
  }
  const version = attr(root, 'Version')
  if (root.localName !== 'Comprobante' || !ns[version] || root.namespaceURI !== ns[version])
    fail('Se requiere un CFDI 3.3 o 4.0.')
  const type = attr(root, 'TipoDeComprobante')
  if (type !== 'I' && type !== 'E' && type !== 'P')
    fail('El libro admite facturas de ingreso, notas de crédito y complementos de pago. Este CFDI es de otro tipo.')
  const issued = date10(attr(root, 'Fecha'))
  const party = (name: string) => {
    const el = kid(root, name)
    return { name: attr(el, 'Nombre'), rfc: attr(el, 'Rfc') }
  }
  const issuer = party('Emisor'),
    receiver = party('Receptor')
  const total = attr(root, 'Total'),
    currency = attr(root, 'Moneda')
  const lines = kids(kid(root, 'Conceptos'), 'Concepto').map((c) => ({
    description: attr(c, 'Descripcion'),
    code: attr(c, 'ClaveProdServ'),
    quantity: attr(c, 'Cantidad'),
  }))
  const complement = kid(root, 'Complemento')
  const stamp = complement
    ? Array.from(complement.getElementsByTagNameNS('http://www.sat.gob.mx/TimbreFiscalDigital', 'TimbreFiscalDigital'))[0]
    : undefined
  const uuid = attr(stamp ?? null, 'UUID')
  const formaPago = attr(root, 'FormaPago')
  if (type === 'P') {
    if (!issued || !UUID.test(uuid) || !issuer.rfc || !receiver.rfc || !AMOUNT.test(total) || !/^[A-Z]{3}$/.test(currency))
      fail('Revisa que el complemento de pago tenga fecha, RFC y UUID de timbrado.')
    const pagos = complement
      ? [
          ...Array.from(complement.getElementsByTagNameNS('http://www.sat.gob.mx/Pagos', 'Pago')),
          ...Array.from(complement.getElementsByTagNameNS('http://www.sat.gob.mx/Pagos20', 'Pago')),
        ]
      : []
    if (!pagos.length) fail('El complemento de pago no tiene pagos.')
    const payments = pagos.map((p) => {
      const date = date10(attr(p, 'FechaPago'))
      if (!date) fail('Revisa la fecha de cada pago del complemento.')
      const docs = kids(p, 'DoctoRelacionado')
      if (!docs.length)
        fail('Cada pago del complemento debe tener al menos un documento relacionado.')
      return {
        date,
        docs: docs.map((d) => {
          const id = attr(d, 'IdDocumento'),
            number = attr(d, 'NumParcialidad'),
            balance = attr(d, 'ImpSaldoInsoluto')
          if (!UUID.test(id))
            fail('Un documento relacionado del complemento no tiene un UUID válido.')
          if ((number && !/^\d{1,9}$/.test(number)) || (balance && !AMOUNT.test(balance)))
            fail('Un documento relacionado del complemento tiene parcialidad o saldo inválidos.')
          return {
            uuid: id.toUpperCase(),
            partial: (!!number && Number(number) > 1) || (!!balance && toUnits(balance) > 0n),
          }
        }),
      }
    })
    return {
      vat: '0.000000',
      vatWithheld: '0.000000',
      isr: '0.000000',
      uuid: uuid.toUpperCase(),
      issued,
      currency,
      total,
      cfdiType: 'P',
      issuer,
      receiver,
      lines,
      ...(formaPago ? { formaPago } : {}),
      payments,
    }
  }
  if (!issued || !AMOUNT.test(total) || !/^[A-Z]{3}$/.test(currency) || !UUID.test(uuid) || !issuer.rfc || !receiver.rfc || !lines.length)
    fail('Revisa que el CFDI tenga fecha, total, moneda, RFC, conceptos y UUID de timbrado.')
  const method = attr(root, 'MetodoPago')
  if (method && method !== 'PUE' && method !== 'PPD') fail('Método de pago no reconocido.')
  const exchangeRate = attr(root, 'TipoCambio')
  if (exchangeRate && !AMOUNT.test(exchangeRate)) fail('El tipo de cambio no es válido.')
  const global = readTaxes(kid(root, 'Impuestos'))
  let { transfers, withheld } = global
  const perLine = kids(kid(root, 'Conceptos'), 'Concepto').map((c) => readTaxes(kid(c, 'Impuestos')))
  if (!transfers.length) transfers = perLine.flatMap((t) => t.transfers)
  if (!withheld.length) withheld = perLine.flatMap((t) => t.withheld)
  return {
    vat: sumTax(transfers, '002'),
    vatWithheld: sumTax(withheld, '002'),
    isr: sumTax(withheld, '001'),
    uuid: uuid.toUpperCase(),
    issued,
    currency,
    total,
    cfdiType: type as 'I' | 'E',
    issuer,
    receiver,
    lines,
    paymentMethod: method as Fiscal['paymentMethod'],
    exchangeRate,
    ...(formaPago ? { formaPago } : {}),
  }
}

export const isCfdiError = (e: unknown): e is Error => e instanceof CfdiError
