import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import {
  FileArchive,
  FileCode2,
  FileText,
  LoaderCircle,
  Paperclip,
  X,
} from 'lucide-react'
import {
  applyComplement,
  importSatZip,
  readXML,
  saveInvoice,
  validatePDF,
} from './api'
import type { ComplementPlan } from './complemento'
import type { ZipSummary } from './masivo'
import { paymentDefaults } from './cierre'
import {
  foreignDefaults,
  foreignDetails,
  foreignError,
  type ForeignInput,
} from './extranjero'
import {
  categories,
  exchangeRateValid,
  taxAmount,
  freshFiscal,
  message,
  type Details,
  type Direction,
  type Fiscal,
  type Payment,
} from './model'
import { platformOptions, type Platforms } from './settings'

// Optional business line; a line removed from Configuración stays selectable
// on the invoices that already have it.
export function LineaSelect({
  lineas,
  value,
  onChange,
}: {
  lineas: string[]
  value: string
  onChange: (linea: string) => void
}) {
  return (
    <label>
      Línea de negocio
      <select
        aria-label="Línea de negocio"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">Sin línea</option>
        {platformOptions(lineas, value).map((l) => (
          <option key={l}>{l}</option>
        ))}
      </select>
      {lineas.length === 0 && (
        <small className="hint">Agrega tus líneas en Configuración</small>
      )}
    </label>
  )
}

export function Modal({
  title,
  close,
  locked = false,
  children,
}: {
  title: string
  close: () => void
  locked?: boolean
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        if (!locked) close()
      }}
    >
      <div className="modal-head">
        <h2>{title}</h2>
        <button
          type="button"
          className="icon"
          aria-label="Cerrar"
          onClick={close}
          disabled={locked}
        >
          <X size={19} />
        </button>
      </div>
      <div className="modal-body">{children}</div>
    </dialog>
  )
}
type Props = {
  userId: string
  // RFC from Configuración; the SAT ZIP needs it to tell sales from purchases.
  rfc: string
  initial: Direction
  platforms: Platforms
  lineas: string[]
  close: () => void
  saved: (month: string) => void
  // A payment complement or the SAT ZIP changed invoices that may be in any
  // month.
  complemented: () => void
}
export default function ImportDialog({
  userId,
  rfc,
  initial,
  platforms,
  lineas,
  close,
  saved,
  complemented,
}: Props) {
  const [direction, setDirection] = useState<Direction>(initial)
  const [fiscal, setFiscal] = useState<Fiscal>(freshFiscal)
  const [xml, setXML] = useState<File | null>(null),
    [pdf, setPDF] = useState<File | null>(null)
  const [platform, setPlatform] = useState(platforms[initial][0]),
    [custom, setCustom] = useState('')
  const [category, setCategory] = useState(categories[0]),
    [general, setGeneral] = useState(false),
    [linea, setLinea] = useState('')
  const [method, setMethod] = useState<'PUE' | 'PPD'>('PUE'),
    [paidOn, setPaidOn] = useState(freshFiscal().issued),
    [description, setDescription] = useState('')
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  // A foreign expense: manual purchase capture only, outside every tax.
  const [extranjero, setExtranjero] = useState(false)
  const abroad = extranjero && !xml && direction === 'compra'
  // An XML rate is final; without one the user may type it.
  const [xmlRate, setXMLRate] = useState(false)
  // A payment complement (CFDI type P) is applied, never saved as a row.
  const [complement, setComplement] = useState<{
    file: File
    fiscal: Fiscal
  } | null>(null)
  const [plan, setPlan] = useState<ComplementPlan | null>(null)
  // The SAT bulk download being imported, then its summary.
  const [zip, setZip] = useState<{
    name: string
    done: number
    total: number
    summary: ZipSummary | null
  } | null>(null)
  const partyKey = direction === 'compra' ? 'issuer' : 'receiver'
  const change = <K extends keyof Fiscal>(key: K, value: Fiscal[K]) =>
    setFiscal((prev) => ({ ...prev, [key]: value }))
  async function select(type: 'XML' | 'PDF', file?: File) {
    if (!file) return
    setError('')
    setBusy(true)
    try {
      if (type === 'XML') {
        const data = await readXML(file)
        if (data.cfdiType === 'P') {
          setComplement({ file, fiscal: data })
          setPlan(null)
          return
        }
        setFiscal(data)
        setXMLRate(!!data.exchangeRate)
        setXML(file)
        setExtranjero(false)
        setGeneral(data.receiver.rfc === 'XAXX010101000')
      } else {
        await validatePDF(file)
        setPDF(file)
      }
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (abroad) {
      if (!pdf) {
        setError('Sube el comprobante en PDF.')
        return
      }
      const input: ForeignInput = {
        proveedor: fiscal.issuer.name,
        concepto: description,
        fecha: fiscal.issued,
        total: fiscal.total,
        currency: fiscal.currency,
        exchangeRate: fiscal.exchangeRate,
        platform: (platform === 'Otra' && custom.trim()) || platform,
        category,
        linea,
      }
      const problem = foreignError(input)
      if (problem) {
        setError(problem)
        return
      }
      setBusy(true)
      try {
        await saveInvoice(
          userId,
          'compra',
          'cobrada',
          foreignDetails(input),
          null,
          pdf,
        )
        saved(input.fecha.slice(0, 7))
      } catch (e) {
        setError(message(e))
        setBusy(false)
      }
      return
    }
    if (!xml && !pdf) {
      setError('Selecciona un XML o un PDF.')
      return
    }
    if (
      !xml &&
      (!/^\d{1,18}(\.\d{1,6})?$/.test(fiscal.total) ||
        !/^[A-Z]{3}$/.test(fiscal.currency))
    ) {
      setError('Revisa el total y la clave de moneda.')
      return
    }
    if (
      !xml &&
      (!description.trim() ||
        (!(direction === 'venta' && general) && !fiscal[partyKey].name.trim()))
    ) {
      setError('Completa el concepto y el nombre del proveedor o cliente.')
      return
    }
    if (!xml && [fiscal.vat, fiscal.vatWithheld, fiscal.isr].some((v) => v && !taxAmount.test(v))) {
      setError('Revisa los importes de IVA, IVA retenido e ISR.')
      return
    }
    const foreign = fiscal.currency !== 'MXN'
    if (foreign && fiscal.exchangeRate && !exchangeRateValid(fiscal.exchangeRate)) {
      setError('Revisa el tipo de cambio.')
      return
    }
    // With XML the CFDI method decides; manual capture uses the form fields.
    let payment: Payment, paid: string | undefined
    if (xml) ({ payment, paidOn: paid } = paymentDefaults(fiscal))
    else if (method === 'PUE') {
      payment = 'cobrada'
      paid = paidOn || fiscal.issued
    } else {
      payment = paidOn ? 'cobrada' : 'abierta'
      paid = paidOn || undefined
    }
    const { exchangeRate, ...rest } = fiscal
    const details: Details = {
      ...rest,
      ...(foreign && exchangeRate ? { exchangeRate } : {}),
      ...(xml ? {} : { paymentMethod: method }),
      ...(paid ? { paidOn: paid } : {}),
      lines: xml
        ? fiscal.lines
        : [{ description: description.trim(), code: '', quantity: '1' }],
      platform: (platform === 'Otra' && custom.trim()) || platform,
      category,
      general: direction === 'venta' && general,
      attachments: [],
      ...(linea ? { linea } : {}),
    }
    setBusy(true)
    try {
      await saveInvoice(
        userId,
        direction,
        payment,
        details,
        xml,
        pdf,
      )
      saved(fiscal.issued.slice(0, 7))
    } catch (e) {
      setError(message(e))
      setBusy(false)
    }
  }
  async function applyPayment() {
    if (!complement) return
    setError('')
    setBusy(true)
    try {
      const result = await applyComplement(
        userId,
        complement.file,
        complement.fiscal,
      )
      setPlan(result)
      if (result.apply.length) complemented()
    } catch (e) {
      setError(message(e))
      // Some invoices may already be marked paid before the failure.
      complemented()
    } finally {
      setBusy(false)
    }
  }
  async function importZip(file?: File) {
    if (!file) return
    setError('')
    if (!rfc) {
      setError('Captura tu RFC en Configuración para importar el ZIP')
      return
    }
    setBusy(true)
    setZip({ name: file.name, done: 0, total: 0, summary: null })
    try {
      const summary = await importSatZip(userId, rfc, file, (done, total) =>
        setZip((z) => z && { ...z, done, total }),
      )
      setZip((z) => z && { ...z, summary })
      if (summary.nuevas || summary.complementos || summary.canceladas)
        complemented()
    } catch (e) {
      setZip(null)
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  if (zip) {
    const s = zip.summary
    return (
      <Modal title="Importar ZIP del SAT" close={close} locked={busy}>
        <div className="extracted">
          <FileArchive size={16} />
          {zip.name}
        </div>
        {!s ? (
          <p className="hint" role="status">
            <LoaderCircle className="spin" size={16} /> Procesando {zip.done}{' '}
            de {zip.total}
          </p>
        ) : (
          <ul className="complement-result" role="status">
            <li>Nuevas: {s.nuevas}</li>
            <li>Ya existentes: {s.existentes}</li>
            <li>No tuyas: {s.ajenas}</li>
            <li>Complementos aplicados: {s.complementos}</li>
            <li>Canceladas marcadas: {s.canceladas}</li>
            {s.cambios.map((c, i) => (
              <li key={'c' + i}>
                Cambió la fecha de pago de {c.uuid}: {c.from} → {c.to}.
              </li>
            ))}
            <li>Errores: {s.errores.length}</li>
            {s.errores.map((e, i) => (
              <li key={i}>
                {e.archivo}: {e.error}
              </li>
            ))}
          </ul>
        )}
        <div className="actions">
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={close}
          >
            Cerrar
          </button>
        </div>
      </Modal>
    )
  }
  if (complement) {
    const related = new Set(
      (complement.fiscal.payments ?? []).flatMap((p) =>
        p.docs.map((d) => d.uuid),
      ),
    ).size
    return (
      <Modal title="Importar factura" close={close} locked={busy}>
        <div className="extracted">
          <Paperclip size={16} />
          Complemento de pago: pagará {related} factura(s)
        </div>
        <p className="hint">
          {complement.file.name} · No se guarda como movimiento: marca como
          pagadas las facturas que liquida y se adjunta a cada una.
        </p>
        {plan && (
          <ul className="complement-result" role="status">
            <li>
              {plan.apply.length === 1
                ? '1 factura marcada como pagada.'
                : plan.apply.length + ' facturas marcadas como pagadas.'}
            </li>
            {plan.changed.map((c) => (
              <li key={'c' + c.uuid}>
                Cambió la fecha de pago de {c.uuid}: {c.from} → {c.to}.
              </li>
            ))}
            {plan.partial.map((uuid) => (
              <li key={'p' + uuid}>
                Pago parcial: captúralo a mano ({uuid}).
              </li>
            ))}
            {plan.missing.map((uuid) => (
              <li key={'m' + uuid}>Falta cargar la factura {uuid}.</li>
            ))}
          </ul>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={
              plan
                ? close
                : () => {
                    setComplement(null)
                    setError('')
                  }
            }
          >
            {plan ? 'Cerrar' : 'Elegir otro archivo'}
          </button>
          {!plan && (
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() => void applyPayment()}
            >
              {busy && <LoaderCircle className="spin" size={16} />}Aplicar
              complemento
            </button>
          )}
        </div>
      </Modal>
    )
  }
  return (
    <Modal title="Importar factura" close={close} locked={busy}>
      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          <div className="segmented">
            {(['compra', 'venta'] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={direction === v}
                onClick={() => {
                  setDirection(v)
                  setPlatform(platforms[v][0])
                  setCustom('')
                  setExtranjero(false)
                }}
              >
                {v === 'compra' ? 'Compra recibida' : 'Venta emitida'}
              </button>
            ))}
          </div>
          <p className="hint">
            Selecciona los archivos de una misma factura. El XML completa los
            datos automáticamente.
          </p>
          <div className="two files">
            {(['XML', 'PDF'] as const).map((type) => {
              const file = type === 'XML' ? xml : pdf
              return (
                <div className="filebox" key={type}>
                  <label>
                    {type === 'XML' ? <FileCode2 /> : <FileText />}
                    <b>{file ? file.name : 'Agregar ' + type}</b>
                    <small>
                      {type === 'XML' ? 'CFDI · hasta 1 MB' : 'Hasta 10 MB'}
                    </small>
                    <input
                      aria-label={'Agregar ' + type}
                      type="file"
                      accept={type === 'XML' ? '.xml' : '.pdf'}
                      onChange={(e) => {
                        void select(type, e.target.files?.[0])
                        e.target.value = ''
                      }}
                    />
                  </label>
                  {file && (
                    <button
                      type="button"
                      aria-label={'Quitar ' + type}
                      onClick={() => {
                        if (type === 'XML') {
                          setXML(null)
                          setFiscal(freshFiscal())
                          setXMLRate(false)
                          setGeneral(false)
                        } else setPDF(null)
                      }}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              )
            })}
          </div>
          <div className="filebox">
            <label>
              <FileArchive />
              <b>Importar ZIP del SAT</b>
              <small>
                {rfc
                  ? 'Descarga masiva: XML y metadatos (.zip o .txt)'
                  : 'Captura tu RFC en Configuración para importar el ZIP'}
              </small>
              <input
                aria-label="Importar ZIP del SAT"
                type="file"
                accept=".zip,.txt"
                onChange={(e) => {
                  void importZip(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </label>
          </div>
          {!xml && direction === 'compra' && (
            <label className="check foreign-check">
              <input
                type="checkbox"
                checked={extranjero}
                onChange={(e) => {
                  setExtranjero(e.target.checked)
                  // Suggested values for a foreign service; the user may change them.
                  if (e.target.checked) {
                    const d = foreignDefaults(platforms.compra, categories)
                    setPlatform(d.platform)
                    setCategory(d.category)
                  }
                }}
              />
              <span>
                Gasto del extranjero (sin factura mexicana)
                <small className="help">
                  Servicios como servidores, dominios o APIs que te cobran desde
                  otro país. Cuentan para tu flujo de dinero, pero no para tus
                  impuestos.
                </small>
              </span>
            </label>
          )}
          {xml && (
            <div className="extracted">
              <Paperclip size={16} />
              CFDI{' '}
              {fiscal.cfdiType === 'E'
                ? 'de egreso'
                : fiscal.cfdiType === 'P'
                  ? 'de pago'
                  : 'de ingreso'}{' '}
              ·{' '}
              {fiscal.lines.length} concepto(s)
            </div>
          )}
          {direction === 'venta' && (
            <label>
              Destinatario
              <select
                aria-label="Destinatario"
                value={general ? 'general' : 'cliente'}
                onChange={(e) => setGeneral(e.target.value === 'general')}
              >
                <option value="cliente">Cliente identificado</option>
                <option value="general">Público en general</option>
              </select>
            </label>
          )}
          {!(direction === 'venta' && general) && (
            <label>
              {direction === 'compra' ? 'Proveedor' : 'Cliente'}
              <input
                required
                readOnly={!!xml}
                maxLength={abroad ? 120 : 250}
                value={
                  xml
                    ? fiscal[partyKey].name || fiscal[partyKey].rfc
                    : fiscal[partyKey].name
                }
                onChange={(e) =>
                  change(partyKey, {
                    ...fiscal[partyKey],
                    name: e.target.value,
                  })
                }
              />
            </label>
          )}
          {xml ? (
            <div className="concept-list">
              <b>Productos o servicios del XML</b>
              <ul>
                {fiscal.lines.map((l, i) => (
                  <li key={i}>
                    {l.quantity} × {l.description}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <label>
              Producto o servicio
              <textarea
                required
                maxLength={2000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Descripción del concepto facturado"
              />
            </label>
          )}
          <div className="two">
            <label>
              {abroad ? 'Fecha de cobro' : 'Fecha de emisión'}
              <input
                type="date"
                required
                readOnly={!!xml}
                value={fiscal.issued}
                onChange={(e) => {
                  // PUE pays on the issue date, so keep both in step.
                  if (!xml && method === 'PUE' && paidOn === fiscal.issued)
                    setPaidOn(e.target.value)
                  change('issued', e.target.value)
                }}
              />
              {abroad && (
                <small className="help">
                  El día en que el cargo salió de tu cuenta.
                </small>
              )}
            </label>
            {!abroad && (
              <label>
                Tipo de documento
                <select
                  aria-label="Tipo de documento"
                  disabled={!!xml}
                  value={fiscal.cfdiType}
                  onChange={(e) =>
                    change('cfdiType', e.target.value as 'I' | 'E')
                  }
                >
                  <option value="I">Factura</option>
                  <option value="E">Nota de crédito</option>
                </select>
              </label>
            )}
          </div>
          <div className="two">
            <label>
              Total
              <input
                required
                inputMode="decimal"
                readOnly={!!xml}
                maxLength={25}
                placeholder="0.00"
                value={fiscal.total}
                onChange={(e) => change('total', e.target.value)}
              />
              {!xml && (
                <small className="help">
                  {abroad
                    ? fiscal.currency !== 'MXN'
                      ? 'El total en esa moneda; abajo escribe el tipo de cambio que te aplicó tu banco.'
                      : 'El total del cargo, tal como aparece en el comprobante.'
                    : 'El total con IVA tal como aparece en la factura.'}
                </small>
              )}
            </label>
            <label>
              Moneda
              <input
                required
                maxLength={3}
                pattern="[A-Z]{3}"
                readOnly={!!xml}
                value={fiscal.currency}
                onChange={(e) =>
                  change('currency', e.target.value.toUpperCase())
                }
              />
              {abroad && (
                <small className="help">
                  Captura lo que te cobró tu banco en pesos
                </small>
              )}
            </label>
          </div>
          {!abroad && (
            <>
              <div className="two">
                <label>
                  IVA trasladado
                  <input
                    inputMode="decimal"
                    maxLength={25}
                    readOnly={!!xml}
                    placeholder="Importe o 0"
                    value={fiscal.vat ?? ''}
                    onChange={(e) => change('vat', e.target.value)}
                  />
                  {!xml && (
                    <small className="help">
                      Déjalo vacío si aún no lo sabes; escribe 0 si la factura
                      no lleva IVA.
                    </small>
                  )}
                </label>
                <label>
                  IVA retenido
                  <input
                    inputMode="decimal"
                    maxLength={25}
                    readOnly={!!xml}
                    placeholder="Importe o 0"
                    value={fiscal.vatWithheld ?? ''}
                    onChange={(e) => change('vatWithheld', e.target.value)}
                  />
                </label>
              </div>
              <div className="two">
                <label>
                  ISR retenido
                  <input
                    inputMode="decimal"
                    maxLength={25}
                    readOnly={!!xml}
                    placeholder="Importe o 0"
                    value={fiscal.isr ?? ''}
                    onChange={(e) => change('isr', e.target.value)}
                  />
                  {!xml && (
                    <small className="help">
                      {direction === 'compra'
                        ? 'Solo si tú le retuviste ISR al proveedor; si no, 0.'
                        : 'Solo si tu cliente te retuvo ISR; si no, 0.'}
                    </small>
                  )}
                </label>
              </div>
            </>
          )}
          {fiscal.currency !== 'MXN' && (
            <label>
              Tipo de cambio a pesos
              <input
                inputMode="decimal"
                maxLength={25}
                required={abroad}
                readOnly={xmlRate}
                placeholder="Ej. 17.25"
                value={fiscal.exchangeRate ?? ''}
                onChange={(e) => change('exchangeRate', e.target.value.trim())}
              />
            </label>
          )}
          {!xml && !abroad && (
            <p className="hint">
              Puedes completar los impuestos después. Escribe 0 si el
              comprobante no los incluye.
            </p>
          )}
          <div className="two">
            <label>
              Plataforma
              <select
                aria-label="Plataforma"
                value={platform}
                onChange={(e) => setPlatform(e.target.value)}
              >
                {platforms[direction].map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
            <label>
              Clasificación
              <select
                aria-label="Clasificación"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {categories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          </div>
          {platform === 'Otra' && (
            <label>
              Nombre de la plataforma (opcional)
              <input
                maxLength={120}
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
              />
            </label>
          )}
          <LineaSelect lineas={lineas} value={linea} onChange={setLinea} />
          {abroad ? (
            <p className="hint">
              Se registra pagado en la fecha de cobro, sin IVA acreditable y
              fuera de tus impuestos. Sube el comprobante en PDF.
            </p>
          ) : xml ? (
            <p className="hint">
              Método de pago del CFDI:{' '}
              {fiscal.paymentMethod || 'no indicado (se toma como PUE)'}.
              {fiscal.paymentMethod === 'PPD'
                ? ' Quedará por ' +
                  (direction === 'venta' ? 'cobrar' : 'pagar') +
                  ' hasta que captures la fecha.'
                : ' Se registra ' +
                  (direction === 'venta' ? 'cobrada' : 'pagada') +
                  ' en la fecha de emisión.'}
            </p>
          ) : (
            <div className="two">
              <label>
                Método de pago
                <select
                  aria-label="Método de pago"
                  value={method}
                  onChange={(e) => {
                    const m = e.target.value as 'PUE' | 'PPD'
                    setMethod(m)
                    setPaidOn(m === 'PUE' ? fiscal.issued : '')
                  }}
                >
                  <option value="PUE">PUE · Una sola exhibición</option>
                  <option value="PPD">PPD · Parcialidades o diferido</option>
                </select>
              </label>
              <label>
                {direction === 'venta' ? 'Fecha de cobro' : 'Fecha de pago'}
                <input
                  type="date"
                  value={paidOn}
                  onChange={(e) => setPaidOn(e.target.value)}
                />
              </label>
            </div>
          )}
        </fieldset>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={close}
          >
            Cancelar
          </button>
          <button className="primary" disabled={busy}>
            {busy && <LoaderCircle className="spin" size={16} />}Guardar factura
          </button>
        </div>
      </form>
    </Modal>
  )
}
