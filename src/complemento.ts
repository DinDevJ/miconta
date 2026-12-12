import type { Attachment, Details, Fiscal } from './model'

// What a payment complement (CFDI type P) does to the user's invoices. Same
// rule as `applyPayment` in functions/cfdi/api.go.
export type ComplementPlan = {
  // Existing invoices to mark as paid on `date`.
  apply: { uuid: string; date: string }[]
  // Existing invoices paid in installments: they must be captured by hand.
  partial: string[]
  // Related invoices that are not in the account.
  missing: string[]
  // Invoices in `apply` that already had a different payment date.
  changed: { uuid: string; from: string; to: string }[]
}

// `existing` holds the UUIDs (uppercase) already in the account and
// `paidOn` their current payment date, when they have one. If a UUID appears
// in several payments, the latest date wins; on the same date a partial one
// wins, so it is never marked paid by mistake.
export function planComplement(
  f: Fiscal,
  existing: Set<string>,
  paidOn: Map<string, string> = new Map(),
): ComplementPlan {
  const latest = new Map<string, { date: string; partial: boolean }>()
  for (const p of f.payments ?? [])
    for (const d of p.docs) {
      const uuid = d.uuid.toUpperCase()
      const prev = latest.get(uuid)
      if (!prev || p.date > prev.date || (p.date === prev.date && d.partial))
        latest.set(uuid, { date: p.date, partial: d.partial })
    }
  const plan: ComplementPlan = { apply: [], partial: [], missing: [], changed: [] }
  for (const [uuid, { date, partial }] of latest) {
    if (!existing.has(uuid)) plan.missing.push(uuid)
    else if (partial) plan.partial.push(uuid)
    else {
      plan.apply.push({ uuid, date })
      const from = paidOn.get(uuid)
      if (from && from !== date) plan.changed.push({ uuid, from, to: date })
    }
  }
  return plan
}

// Attachment name of a complement's XML on each invoice it pays.
export const complementName = (uuid: string) =>
  'complemento-' + uuid.slice(0, 8).toLowerCase() + '.xml'

// The stored payload once the complement is applied: paid on `date`, with the
// complement's XML attached only if the invoice does not already have it.
export function withComplement(
  stored: Details,
  date: string,
  file: Attachment | null,
): Details {
  const attachments = Array.isArray(stored.attachments) ? stored.attachments : []
  return {
    ...stored,
    paidOn: date,
    attachments:
      !file || attachments.some((a) => a.name === file.name)
        ? attachments
        : [...attachments, file],
  }
}
