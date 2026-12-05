import { useState, type FormEvent } from 'react'
import { Modal } from './ImportDialog'
import { recoverTaxes, saveTaxes } from './api'
import {
  dateLabel,
  message,
  missingTaxes,
  money,
  monthlyTaxes,
  partyName,
  taxAmount,
  type Entry,
} from './model'

export function TaxReport({
  rows,
  month,
  close,
  select,
}: {
  rows: Entry[]
  month: string
  close: () => void
  select: (row: Entry) => void
}) {
  const groups = monthlyTaxes(rows)
  const pending = rows.filter(missingTaxes)
  return (
    <Modal title="Impuestos del mes" close={close}>
      <p className="hint">
        {month} · Por fecha de emisión. Las notas de crédito restan en su
        movimiento.
      </p>
      {groups.map(([currency, t]) => (
        <section key={currency}>
          <h4>{currency}</h4>
          <dl>
            {[
              ['IVA de ventas', t.salesVAT],
              ['IVA de compras', t.purchaseVAT],
              ['IVA acumulado', t.salesVAT - t.purchaseVAT],
              ['ISR retenido en ventas', t.salesISR],
              ['ISR retenido en compras', t.purchaseISR],
            ].map(([label, value]) => (
              <div key={String(label)}>
                <dt>{String(label)}</dt>
                <dd>{money(value as bigint, currency)}</dd>
              </div>
            ))}
          </dl>
          {!!(t.missingVAT || t.missingISR) && (
            <p className="hint">
              Importes parciales. IVA pendiente en {t.missingVAT} e ISR
              pendiente en {t.missingISR} comprobante(s).
            </p>
          )}
        </section>
      ))}
      {!groups.length && (
        <p className="hint">Aún no hay facturas en este mes.</p>
      )}
      <p className="hint">
        El ISR mostrado corresponde a retenciones documentadas. Tu régimen y
        otros datos fiscales intervienen en el cálculo del ISR a pagar.
      </p>
      {pending.length > 0 && (
        <>
          <h4>Comprobantes por completar</h4>
          <ul className="member-list">
            {pending.map((row) => (
              <li key={row.id}>
                <button className="text-btn" onClick={() => select(row)}>
                  {partyName(row)} · {dateLabel(row.issued)}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </Modal>
  )
}

export function TaxEditor({
  entry,
  changed,
}: {
  entry: Entry
  changed: (entry: Entry) => void
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const hasXML = entry.details.attachments.some((f) => f.type === 'XML')
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setError('')
    setBusy(true)
    try {
      if (hasXML) {
        changed(await recoverTaxes(entry))
        return
      }
      const vat = String(f.get('vat')).trim(),
        isr = String(f.get('isr')).trim()
      if (!taxAmount.test(vat) || !taxAmount.test(isr))
        throw new Error(
          'Captura importes válidos. Usa 0 si no se incluye ese impuesto.',
        )
      changed(await saveTaxes(entry, vat, isr))
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="account-form tax-editor" onSubmit={submit}>
      <h4>Completar impuestos</h4>
      {!hasXML && (
        <div className="two">
          <label>
            IVA trasladado
            <input
              required
              name="vat"
              inputMode="decimal"
              defaultValue={entry.details.vat}
            />
          </label>
          <label>
            ISR retenido
            <input
              required
              name="isr"
              inputMode="decimal"
              defaultValue={entry.details.isr}
            />
          </label>
        </div>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <button className="secondary" disabled={busy}>
        {hasXML ? 'Leer impuestos del XML' : 'Guardar impuestos'}
      </button>
    </form>
  )
}
