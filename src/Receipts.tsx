import { useEffect, useState, type FormEvent } from 'react'
import { Download, FileText, Plus } from 'lucide-react'
import { Modal } from './ImportDialog'
import {
  download,
  editReceipt,
  listReceipts,
  saveReceipt,
  setReceiptPayment,
  validatePDF,
  type Receipt,
  type ReceiptFields,
} from './api'
import {
  dateLabel,
  message,
  money,
  monthLabel,
  taxAmount,
  today,
  units,
} from './model'
import { readDate } from './settings'

const mxn = (amount: string) => money(units(amount), 'MXN')
function ReceiptForm({
  month,
  userId,
  receipt,
  close,
  saved,
}: {
  month: string
  userId: string
  receipt: Receipt | null
  close: () => void
  saved: (month: string) => void
}) {
  const initial = {
    month,
    amount: '',
    vat: '',
    isr: '',
    favor: '',
    dueDate: '',
    captureLine: '',
    paidOn: '',
    folio: '',
  }
  const [fields, setFields] = useState<ReceiptFields>(
    receipt
      ? {
          month,
          amount: receipt.amount,
          vat: receipt.vat,
          isr: receipt.isr,
          favor: receipt.favor,
          dueDate: receipt.dueDate,
          captureLine: receipt.captureLine,
          paidOn: receipt.paidOn,
          folio: receipt.folio,
        }
      : initial,
  )
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [hint, setHint] = useState('')
  function change(key: keyof ReceiptFields, value: string) {
    setFields((old) => ({ ...old, [key]: value }))
  }
  async function select(pdf?: File) {
    if (!pdf) return
    setBusy(true)
    setError('')
    setHint('Leyendo el acuse…')
    setFile(null)
    setFields(initial)
    try {
      await validatePDF(pdf)
    } catch (e) {
      setError(message(e))
      setBusy(false)
      setHint('')
      return
    }
    setFile(pdf)
    try {
      const { readReceipt } = await import('./readReceipt')
      const found = await readReceipt(pdf)
      setFields({
        ...initial,
        month: found.month || month,
        amount: found.amount ?? '',
        vat: found.vat ?? '',
        isr: found.isr ?? '',
        favor: found.favor ?? '',
        captureLine: found.captureLine ?? '',
        dueDate: found.dueDate ?? '',
      })
      setHint(
        found.vat !== undefined
          ? 'Revisa los datos leídos antes de guardar.'
          : 'El IVA no se pudo identificar. Puedes capturarlo desde el acuse o dejarlo pendiente.',
      )
    } catch {
      setHint('Captura los datos del acuse. El texto del PDF no se pudo leer.')
    } finally {
      setBusy(false)
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (!receipt && !file) {
      setError('Selecciona el PDF del acuse.')
      return
    }
    const line = fields.captureLine.replace(/\s+/g, '').toUpperCase()
    if (line && !/^[A-Z0-9]{20}$/.test(line)) {
      setError('La línea de captura debe tener 20 letras o números.')
      return
    }
    if (fields.isr && !taxAmount.test(fields.isr)) {
      setError('Revisa el ISR declarado a pagar.')
      return
    }
    if (fields.favor && !taxAmount.test(fields.favor)) {
      setError('Revisa el saldo a favor que queda.')
      return
    }
    const data = { ...fields, captureLine: line }
    setBusy(true)
    try {
      if (receipt) await editReceipt(receipt.id, data)
      else await saveReceipt(userId, file!, data)
      saved(fields.month)
    } catch (e) {
      setError(message(e))
      setBusy(false)
    }
  }
  return (
    <Modal
      title={receipt ? 'Editar acuse del SAT' : 'Subir acuse del SAT'}
      close={close}
      locked={busy}
    >
      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          {!receipt && (
            <label>
              PDF del acuse
              <input
                type="file"
                accept=".pdf,application/pdf"
                onChange={(e) => void select(e.target.files?.[0])}
              />
            </label>
          )}
          {hint && (
            <p className="hint" role="status">
              {hint}
            </p>
          )}
          <label>
            Mes declarado
            <input
              type="month"
              required
              value={fields.month}
              onChange={(e) => change('month', e.target.value)}
            />
          </label>
          <div className="two">
            {(['vat', 'amount'] as const).map((key) => (
              <label key={key}>
                {key === 'vat'
                  ? 'IVA a pagar (MXN)'
                  : 'Total a pagar al SAT (MXN)'}
                <input
                  inputMode="decimal"
                  pattern={'[0-9]{1,18}(\\.[0-9]{1,2})?'}
                  required={key === 'amount'}
                  placeholder={key === 'vat' ? 'Pendiente' : ''}
                  value={fields[key]}
                  onChange={(e) => change(key, e.target.value)}
                />
              </label>
            ))}
          </div>
          <label>
            ISR declarado a pagar (MXN, opcional)
            <input
              inputMode="decimal"
              maxLength={25}
              placeholder="Vacío si no lo declaraste"
              value={fields.isr}
              onChange={(e) => change('isr', e.target.value)}
            />
          </label>
          <label>
            Saldo a favor que queda (MXN, opcional)
            <input
              inputMode="decimal"
              maxLength={25}
              placeholder="0 si no queda saldo a favor"
              value={fields.favor}
              onChange={(e) => change('favor', e.target.value)}
            />
          </label>
          <label>
            Línea de captura
            <input
              maxLength={32}
              value={fields.captureLine}
              onChange={(e) => change('captureLine', e.target.value)}
            />
          </label>
          <label>
            Fecha límite de pago
            <input
              type="date"
              value={fields.dueDate}
              onChange={(e) => change('dueDate', e.target.value)}
            />
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="actions">
            <button type="button" className="secondary" onClick={close}>
              Cancelar
            </button>
            <button className="primary" disabled={busy || (!file && !receipt)}>
              Guardar acuse
            </button>
          </div>
        </fieldset>
      </form>
    </Modal>
  )
}

// Bank payment date and folio, saved when each field loses focus. They stay
// editable while saving so moving from one field to the other keeps focus.
function PaymentFields({
  receipt,
  save,
}: {
  receipt: Receipt
  save: (change: { paidOn?: string; folio?: string }) => void
}) {
  const [paidOn, setPaidOn] = useState(receipt.paidOn),
    [folio, setFolio] = useState(receipt.folio)
  return (
    <>
      <div className="two">
        <label>
          Fecha de pago en banco
          <small className="help">
            La fecha en que se cargó el pago en tu banco
          </small>
          <input
            type="date"
            value={paidOn}
            onChange={(e) => setPaidOn(e.target.value)}
            onBlur={() => {
              if (paidOn !== receipt.paidOn) save({ paidOn })
            }}
          />
        </label>
        <label>
          Folio de operación
          <small className="help">
            El folio o número de operación del comprobante bancario
          </small>
          <input
            maxLength={64}
            value={folio}
            onChange={(e) => setFolio(e.target.value)}
            onBlur={() => {
              const value = folio.trim()
              if (value !== receipt.folio) save({ folio: value })
            }}
          />
        </label>
      </div>
      {(!receipt.paidOn || !receipt.folio) && (
        <p className="error">Falta fecha o folio: no se restará en la anual</p>
      )}
    </>
  )
}

export function Receipts({
  userId,
  month,
  selectMonth,
  changed,
}: {
  userId: string
  month: string
  selectMonth: (month: string) => void
  changed?: () => void
}) {
  const [items, setItems] = useState<Receipt[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState('')
  const [editing, setEditing] = useState<Receipt | 'new' | null>(null),
    [version, setVersion] = useState(0),
    [changing, setChanging] = useState(false)
  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    listReceipts(month)
      .then((list) => {
        if (active) setItems(list)
      })
      .catch((e) => {
        if (active) setError(message(e))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [month, version])
  const currentMonth = today().slice(0, 7)
  // Unchecking "Pagado" keeps the stored date and folio; the annual book
  // ignores them while the receipt is not paid.
  async function pay(
    receipt: Receipt,
    change: Partial<Pick<Receipt, 'paid' | 'paidOn' | 'folio'>>,
  ) {
    const payment = {
      paid: receipt.paid,
      paidOn: receipt.paidOn,
      folio: receipt.folio,
      ...change,
    }
    if (payment.paidOn && !readDate(payment.paidOn)) {
      setError('Revisa la fecha de pago en banco.')
      return
    }
    setChanging(true)
    setError('')
    function update(value: typeof payment) {
      setItems((old) =>
        old.map((r) => (r.id === receipt.id ? { ...r, ...value } : r)),
      )
    }
    update(payment)
    try {
      await setReceiptPayment(receipt.id, payment)
    } catch (e) {
      update({ paid: receipt.paid, paidOn: receipt.paidOn, folio: receipt.folio })
      setError(message(e))
    } finally {
      setChanging(false)
    }
  }
  function renderReceipt(r: Receipt, latest: boolean) {
    return (
      <div className="sat-detail" key={r.id}>
        <p className="sat-state">
          {r.paid && r.paidOn && r.folio ? (
            <span className="chip good">Pagada</span>
          ) : (
            <span className="chip warn">Presentada sin pago</span>
          )}
        </p>
        <div className="sat-values">
          <div>
            <small>{r.paid ? 'IVA pagado' : 'IVA declarado a pagar'}</small>
            <strong>{r.vat ? mxn(r.vat) : 'Pendiente de captura'}</strong>
          </div>
          <div>
            <small>Total a pagar al SAT</small>
            <strong>{mxn(r.amount)}</strong>
          </div>
          {r.captureLine && (
            <div>
              <small>Línea de captura</small>
              <code>{r.captureLine}</code>
            </div>
          )}
          {r.dueDate && (
            <div>
              <small>Fecha límite</small>
              <b>
                {dateLabel(r.dueDate)} de {r.dueDate.slice(0, 4)}
              </b>
            </div>
          )}
        </div>
        <div className="sat-tools">
          {latest ? (
            <label className="sat-check">
              <input
                type="checkbox"
                checked={r.paid}
                disabled={changing}
                onChange={(e) => void pay(r, { paid: e.target.checked })}
              />
              Ya pagué este mes
            </label>
          ) : (
            <span>
              {r.paid ? 'Marcado como pagado' : 'Pago sin marcar'}
              {r.paid && r.paidOn && ` el ${dateLabel(r.paidOn)} de ${r.paidOn.slice(0, 4)}`}
              {r.paid && r.folio && ` · folio ${r.folio}`}
            </span>
          )}
          <button
            className="secondary"
            onClick={() =>
              download({ id: r.fileId, name: r.filename, type: 'PDF' }).catch(
                (e) => setError(message(e)),
              )
            }
          >
            <Download size={15} />
            Descargar PDF
          </button>
          <button className="secondary" onClick={() => setEditing(r)}>
            Editar acuse
          </button>
        </div>
        {latest && r.paid && (
          <PaymentFields
            key={r.id}
            receipt={r}
            save={(change) => void pay(r, change)}
          />
        )}
      </div>
    )
  }
  return (
    <section
      className="panel sat-panel"
      aria-label="Declaración mensual del SAT"
    >
      <div className="sat-head">
        <div>
          <h2>
            <FileText size={18} />
            Declaración mensual del SAT
          </h2>
          <small>
            {monthLabel(month)} ·{' '}
            {month < currentMonth
              ? 'Mes concluido'
              : month === currentMonth
                ? 'Mes en curso'
                : 'Mes futuro'}
          </small>
        </div>
        <button className="secondary" onClick={() => setEditing('new')}>
          <Plus size={16} />
          Subir acuse
        </button>
      </div>
      {error && (
        <p role="alert" className="error">
          {error}{' '}
          <button onClick={() => setVersion((v) => v + 1)}>Reintentar</button>
        </p>
      )}
      {loading ? (
        <p className="hint">Cargando acuses…</p>
      ) : items[0] ? (
        <>
          {renderReceipt(items[0], true)}
          {items.length > 1 && (
            <details>
              <summary>Acuses anteriores ({items.length - 1})</summary>
              {items.slice(1).map((r) => renderReceipt(r, false))}
            </details>
          )}
        </>
      ) : (
        !error && <p className="hint">Sin acuse para este mes.</p>
      )}
      {editing && (
        <ReceiptForm
          receipt={editing === 'new' ? null : editing}
          userId={userId}
          month={month}
          close={() => setEditing(null)}
          saved={(m) => {
            setEditing(null)
            selectMonth(m)
            setVersion((v) => v + 1)
            changed?.()
          }}
        />
      )}
    </section>
  )
}
