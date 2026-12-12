import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { Landmark } from 'lucide-react'
import { Modal } from './ImportDialog'
import {
  listReceiptsSince,
  listSince,
  recoverPayment,
  sessionMissing,
  type Receipt,
} from './api'
import {
  carryChain,
  declarationWarnings,
  declaredCarry,
  declaredDiff,
  declaredPayment,
  isrClose,
  latestByMonth,
  nextMonth,
  rereadPayment,
  roundPesos,
  type CarryStep,
  type DeclaredPayment,
  type IsrClose,
} from './cierre'
import {
  dateLabel,
  invoiceXml,
  message,
  money,
  monthLabel,
  partyName,
  type Entry,
} from './model'
import type { Settings } from './settings'

// One load per range, shared by the card and the panel.
type Slot = {
  state: 'cargando' | 'listo' | 'error'
  entries: Entry[]
  receipts: Map<string, Receipt>
  error: string
}
const slots = new Map<string, Slot>()
const listeners = new Set<() => void>()
// XML files that failed to yield the payment method this session.
const failedRecovery = new Set<string>()
// Views outside the close (the ledger) that show recovered invoices.
const recoveryListeners = new Set<(entry: Entry) => void>()

export function onPaymentRecovered(listener: (entry: Entry) => void) {
  recoveryListeners.add(listener)
  return () => {
    recoveryListeners.delete(listener)
  }
}

function emit() {
  for (const listener of listeners) listener()
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// Forget every loaded range; mounted cards and panels reload theirs.
export function refreshCierre() {
  slots.clear()
  emit()
}

// Drop everything learned from the current account (logout or user change).
export function resetCierre() {
  failedRecovery.clear()
  refreshCierre()
}

// Entries load from the start: an invoice issued before the opening month
// can be paid after it. Receipts before the opening month are ignored.
function load(key: string, receiptsFrom: string, month: string) {
  let slot: Slot = {
    state: 'cargando',
    entries: [],
    receipts: new Map(),
    error: '',
  }
  const current = () => slots.get(key) === slot
  const update = (next: Slot) => {
    slot = next
    slots.set(key, slot)
    emit()
  }
  slots.set(key, slot)
  emit()
  Promise.all([
    listSince('0000-01', month),
    listReceiptsSince(receiptsFrom, month),
  ])
    .then(async ([entries, receipts]) => {
      if (!current()) return
      update({ ...slot, state: 'listo', entries, receipts: latestByMonth(receipts) })
      for (const entry of entries) {
        if (!current()) return
        if (
          !rereadPayment(entry) ||
          failedRecovery.has(entry.id) ||
          !invoiceXml(entry.details.attachments)
        )
          continue
        try {
          const updated = await recoverPayment(entry)
          // An XML without `formaPago` is not read again in this session.
          if (rereadPayment(updated)) failedRecovery.add(entry.id)
          for (const listener of recoveryListeners) listener(updated)
          if (current())
            update({
              ...slot,
              entries: slot.entries.map((e) => (e.id === entry.id ? updated : e)),
            })
        } catch (e) {
          if (sessionMissing(e)) return
          failedRecovery.add(entry.id)
        }
      }
    })
    .catch((e) => {
      if (current()) update({ ...slot, state: 'error', error: message(e) })
    })
}

export function useCierre(month: string, settings: Settings) {
  const opening = settings.saldoInicial
  const key = (opening?.mes ?? '0000-01') + '|' + month
  const slot = useSyncExternalStore(subscribe, () => slots.get(key))
  useEffect(() => {
    if (!slots.has(key)) load(key, opening?.mes ?? '0000-01', month)
  }, [key, slot])
  const chain = useMemo(
    () =>
      slot?.state === 'listo'
        ? carryChain(slot.entries, slot.receipts, opening, month)
        : null,
    [slot, opening?.mes, opening?.monto, month],
  )
  const isr = useMemo(
    () => (slot?.state === 'listo' ? isrClose(slot.entries, month) : null),
    [slot, month],
  )
  return {
    state: slot?.state ?? 'cargando',
    error: slot?.error ?? '',
    receipts: slot?.receipts ?? new Map<string, Receipt>(),
    isr,
    noOpening: !opening,
    step: chain?.steps.find((s) => s.month === month) ?? null,
    steps: chain?.steps ?? [],
  }
}

function previousMonth(month: string) {
  const year = Number(month.slice(0, 4))
  const m = Number(month.slice(5, 7))
  return m === 1
    ? String(year - 1).padStart(4, '0') + '-12'
    : month.slice(0, 5) + String(m - 1).padStart(2, '0')
}

// What to type in the SAT for the month: the receipt's declared values when
// the month has one (frozen), otherwise the computed amounts in whole pesos.
// `vat` is null when the receipt's VAT is pending (empty); `isr` when it is
// unknown (régimen other than 626, or not declared); `total` when the
// receipt has no amount.
type SatPayment = {
  vat: bigint | null
  isr: bigint | null
  total: bigint | null
  declared: DeclaredPayment | null
}

function satPayment(
  step: CarryStep | null,
  isr: IsrClose | null,
  receipt: Receipt | undefined,
  resico: boolean,
): SatPayment | null {
  if (receipt) {
    const declared = declaredPayment(receipt)
    return {
      vat: declared.vat,
      isr: declared.isr,
      total: declared.total,
      declared,
    }
  }
  if (!step) return null
  const vat = roundPesos(step.payable)
  const isrPayable = resico && isr ? roundPesos(isr.payable) : null
  return { vat, isr: isrPayable, total: vat + (isrPayable ?? 0n), declared: null }
}

// Rate in millionths as a percentage: 10000n → "1.00 %".
export function percent(rate: bigint) {
  const hundredths = rate / 100n
  return (
    String(hundredths / 100n) +
    '.' +
    String(hundredths % 100n).padStart(2, '0') +
    ' %'
  )
}

const RESICO_MISSING = 'Configura tu régimen RESICO (626) para calcular el ISR'

// Ask for the opening "saldo a favor" only while the carried saldo depends on
// it: no step yet, a provisional saldo, or no receipt for the previous month.
function asksOpening(
  noOpening: boolean,
  step: CarryStep | null,
  receipts: Map<string, Receipt>,
  month: string,
) {
  return (
    noOpening &&
    (!step || step.provisional || !receipts.has(previousMonth(month)))
  )
}

// Invoices left out of the computed totals for lack of a rate or of taxes,
// from the VAT close and, with RESICO, from the ISR close (once each).
function blockingLists(
  step: CarryStep | null,
  isr: IsrClose | null,
  resico: boolean,
) {
  const merge = (a: Entry[], b: Entry[]) => {
    const out = [...a]
    for (const e of b) if (!out.some((m) => m.id === e.id)) out.push(e)
    return out
  }
  const isrLists = resico && isr ? isr : { missingRate: [], missingTaxes: [] }
  return {
    missingRate: merge(step?.close.missingRate ?? [], isrLists.missingRate),
    missingTaxes: merge(step?.close.missingTaxes ?? [], isrLists.missingTaxes),
  }
}

const moneyOr = (v: bigint | null, empty: string) =>
  v === null ? empty : money(v, 'MXN')

export function SaldoCard({
  month,
  settings,
  open,
}: {
  month: string
  settings: Settings
  open: () => void
}) {
  const { state, step, noOpening, receipts, isr } = useCierre(month, settings)
  const name = (m: string) => monthLabel(m).split(' de ')[0]
  const prevMonth = previousMonth(month)
  const resico = settings.regimen === '626'
  const receipt = receipts.get(month)
  const pay = satPayment(step, isr, receipt, resico)
  const label = 'A pagar al SAT · ' + name(month)
  const amount = pay ? moneyOr(pay.total, '—') : '—'
  // In a declared month only the receipt's "saldo a favor" is shown, never
  // the computed one.
  const declaredFavor = receipt ? declaredCarry(receipt) : null
  const favor = pay?.declared
    ? declaredFavor !== null && !(pay.vat !== null && pay.vat > 0n)
      ? declaredFavor
      : 0n
    : step && step.payable === 0n
      ? step.computedFavorOut
      : 0n
  const parts: string[] = []
  if (pay) {
    parts.push(
      favor > 0n
        ? 'IVA a favor para ' + name(nextMonth(month)) + ' ' + money(favor, 'MXN')
        : pay.vat === null
          ? 'IVA pendiente'
          : 'IVA ' + money(pay.vat, 'MXN'),
    )
    if (pay.declared)
      parts.push(
        'ISR ' +
          moneyOr(pay.isr, '—') +
          (pay.declared.isrDerived ? ' (derivado del total)' : ''),
      )
    else if (resico) parts.push('ISR ' + money(pay.isr ?? 0n, 'MXN'))
    else parts.push('ISR sin calcular')
    if (pay.declared) parts.push('declarado')
    if (pay.declared && pay.vat === 0n && declaredFavor === null)
      parts.push('completa el saldo a favor del acuse')
  }
  if (step && step.carriedIn > 0n)
    parts.push(
      'saldo a favor de ' + name(prevMonth) + ' ' + money(step.carriedIn, 'MXN'),
    )
  if (step?.provisional && !pay?.declared) parts.push('provisional')
  if (pay && !pay.declared) {
    const blocking = blockingLists(step, isr, resico)
    if (blocking.missingRate.length > 0 || blocking.missingTaxes.length > 0)
      parts.push('faltan datos')
  }
  const askOpening = asksOpening(noOpening, step, receipts, month)
  if (step && askOpening) parts.push('Captura tu saldo a favor inicial')
  return (
    <button
      className="summary-card gradient-card neutral"
      onClick={open}
      aria-label={label + ': ' + amount + ', ver pago mensual al SAT'}
    >
      <div>
        <span className="metric-icon">
          <Landmark size={18} />
        </span>
        <b>{label}</b>
      </div>
      <strong>
        <span className="metric-amount">{amount}</span>
      </strong>
      <small>
        {state === 'cargando'
          ? 'Cargando'
          : state === 'error'
            ? 'No se pudo calcular'
            : !step && !pay
              ? noOpening
                ? 'Captura tu saldo a favor inicial'
                : 'No hay datos para este mes.'
              : parts.join(' · ')}
      </small>
    </button>
  )
}

export function CierrePanel({
  month,
  settings,
  close,
  select,
}: {
  month: string
  settings: Settings
  close: () => void
  select: (e: Entry) => void
}) {
  const { state, error, receipts, noOpening, step, steps, isr } = useCierre(
    month,
    settings,
  )
  const receipt = receipts.get(month)
  const resico = settings.regimen === '626'
  const diff = step ? declaredDiff(step, receipt) : null
  const pay = satPayment(step, isr, receipt, resico)
  const isrDiff =
    resico &&
    isr &&
    pay?.declared?.isr != null &&
    (pay.declared.isr - roundPesos(isr.payable) > 1_000_000n ||
      roundPesos(isr.payable) - pay.declared.isr > 1_000_000n)
      ? { declared: pay.declared.isr, computed: roundPesos(isr.payable) }
      : null
  const { missingRate, missingTaxes } = blockingLists(step, isr, resico)
  const declared = pay?.declared
  const unbalanced =
    declared &&
    !declared.isrDerived &&
    declared.vat !== null &&
    declared.isr !== null &&
    declared.total !== null &&
    (declared.vat + declared.isr - declared.total > 1_000_000n ||
      declared.total - declared.vat - declared.isr > 1_000_000n)
  const capture = pay && (
    <>
      <h4>A capturar en el SAT</h4>
      {pay.declared && <p className="hint">Declarado (acuse)</p>}
      <dl>
        {(
          [
            ['IVA', moneyOr(pay.vat, 'Pendiente')],
            ['ISR', moneyOr(pay.isr, '—')],
            ['Total', moneyOr(pay.total, '—')],
          ] as [string, string][]
        ).map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {pay.declared?.isrDerived && (
        <p className="hint">ISR derivado del total del acuse</p>
      )}
      {unbalanced && (
        <p className="error">El total del acuse no cuadra con IVA + ISR</p>
      )}
    </>
  )
  const lists: [string, Entry[], string?][] = step
    ? [
        ['Pendientes de fecha de pago', step.close.pending],
        ['Falta tipo de cambio', missingRate],
        ['Faltan impuestos', missingTaxes],
        ['No acreditables', step.close.noAcreditable],
        ['Método de pago supuesto', step.close.assumed],
        [
          'PPD en moneda extranjera',
          step.close.foreignPPD,
          'Se usó el tipo de cambio del CFDI; el correcto podría ser el de la fecha de pago. Verifica con tu contador.',
        ],
      ]
    : []
  return (
    <Modal title="Pago mensual al SAT" close={close}>
      <p className="hint">
        {monthLabel(month)} · Por fecha de pago, en pesos mexicanos.
      </p>
      {state === 'cargando' ? (
        <p role="status">Calculando el cierre…</p>
      ) : state === 'error' ? (
        <>
          <p role="alert" className="error">
            {error}
          </p>
          <button onClick={refreshCierre}>Reintentar</button>
        </>
      ) : (
        <>
          {asksOpening(noOpening, step, receipts, month) && (
            <p role="alert" className="error">
              Captura tu saldo a favor inicial
            </p>
          )}
          {step ? (
            <>
              {declarationWarnings(steps, receipts, month, settings.fechaAlta).map((w) => (
                <p key={w.month} className="error">
                  {w.receipt
                    ? 'Completa el saldo a favor del acuse de '
                    : 'Falta declarar '}
                  {monthLabel(w.month)}
                </p>
              ))}
              {diff && (
                <p className="error">
                  Declaraste {money(diff.declared, 'MXN')}, miconta calcula{' '}
                  {money(diff.computed, 'MXN')}
                </p>
              )}
              {isrDiff && (
                <p className="error">
                  Declaraste ISR {money(isrDiff.declared, 'MXN')}, miconta
                  calcula {money(isrDiff.computed, 'MXN')}
                </p>
              )}
              <h4>IVA</h4>
              <dl>
                {(
                  [
                    ['IVA trasladado cobrado', step.close.salesVAT],
                    ['IVA retenido por tus clientes', step.close.salesVATWithheld],
                    ['IVA acreditable pagado', step.close.purchaseVAT],
                    [
                      'IVA que retuviste a proveedores',
                      step.close.purchaseVATWithheld,
                    ],
                    [
                      'Saldo a favor de periodos anteriores' +
                        (step.provisional ? ' (provisional)' : ''),
                      step.carriedIn,
                    ],
                    step.computedFavorOut > 0n
                      ? [
                          'Saldo a favor para el siguiente mes',
                          step.computedFavorOut,
                        ]
                      : ['IVA a cargo', step.payable],
                    ...(step.declared !== null
                      ? [['Saldo a favor declarado en el acuse', step.declared]]
                      : []),
                  ] as [string, bigint][]
                ).map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{money(value, 'MXN')}</dd>
                  </div>
                ))}
              </dl>
              <h4>ISR (RESICO)</h4>
              {!resico ? (
                <p className="hint">{RESICO_MISSING}</p>
              ) : (
                isr && (
                  <>
                    {isr.overLimit && (
                      <p className="error">Superas el límite de RESICO</p>
                    )}
                    <dl>
                      {(
                        [
                          ['Ingresos cobrados sin IVA', money(isr.base, 'MXN')],
                          ['Tasa', percent(isr.rate)],
                          ['ISR del mes', money(isr.computed, 'MXN')],
                          ['ISR que te retuvieron', money(isr.withheld, 'MXN')],
                          ['ISR a pagar', money(isr.payable, 'MXN')],
                        ] as [string, string][]
                      ).map(([label, value]) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>{value}</dd>
                        </div>
                      ))}
                    </dl>
                  </>
                )
              )}
              {capture}
              {lists.map(
                ([title, entries, hint]) =>
                  entries.length > 0 && (
                    <section key={title}>
                      <h4>{title}</h4>
                      {hint && <p className="hint">{hint}</p>}
                      <ul className="member-list">
                        {entries.map((e) => (
                          <li key={e.id}>
                            <button
                              className="text-btn"
                              onClick={() => select(e)}
                            >
                              {partyName(e)} · {dateLabel(e.issued)}{' '}
                              {e.issued.slice(0, 4)}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ),
              )}
            </>
          ) : pay?.declared ? (
            capture
          ) : (
            !noOpening && <p className="hint">No hay datos para este mes.</p>
          )}
        </>
      )}
      <p className="hint">
        Verifica los nombres de los campos con tu contador o en el portal del
        SAT.
      </p>
    </Modal>
  )
}
