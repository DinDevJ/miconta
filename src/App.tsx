import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FolderOpen,
  LoaderCircle,
  Plus,
  Search,
  Trash2,
  Calculator,
  ChartNoAxesCombined,
  X,
} from 'lucide-react'
import {
  account,
  olvidarUsuario,
  deleteInvoice,
  download,
  listMonth,
  sessionMissing,
  setExchangeRate,
  setPaid,
  setNoAcreditable,
  setCancelled,
  recoverPayment,
  signIn,
  recoverTaxes,
  loadSettings,
  updateLabels,
} from './api'
import {
  REVIEW,
  platformOptions,
  readSettings,
  type Settings,
} from './settings'
import { paidDate } from './cierre'
import { orZero, paymentLabel, paymentTone } from './inicio'
import { comprobantes, foreignNote } from './extranjero'
import { Inicio } from './Inicio'
import {
  CierrePanel,
  SaldoCard,
  onPaymentRecovered,
  refreshCierre,
  resetCierre,
} from './Cierre'
import ImportDialog, { LineaSelect, Modal } from './ImportDialog'
import {
  cashWarning,
  dateLabel,
  documentLabel,
  exchangeRateValid,
  invoiceXml,
  isCancelled,
  isForeign,
  lineaLabel,
  message,
  money,
  monthLabel,
  monthlyTaxes,
  netVAT,
  missingTaxes,
  partyName,
  paymentMethodLabel,
  today,
  totals,
  units,
  categories,
  type Attachment,
  type Entry,
} from './model'
import { Analytics, PorLinea } from './Analytics'
import AdminPanel from './AdminPanel'
import { SettingsPanel } from './Settings'
import { Anual } from './Anual'
import { Finanzas } from './Finanzas'
import { Metas } from './Metas'
import { colaFinanzas } from './colaFinanzas'
import { leerPendiente, sinPendiente } from './enlace'
import { Receipts } from './Receipts'
import { TaxEditor, TaxReport } from './Taxes'
import { Access, readRecovery, type Recovery } from './Access'
import {
  AuthFondo,
  Brand,
  CuentaCard,
  Segmented,
  Sidebar,
  TabBar,
  TopBar,
  initials,
  listViews,
  type View,
} from './Shell'
import { TemaToggle } from './Tema'
import './style.css'

type User = Awaited<ReturnType<typeof account.get>>
function Login({
  done,
  token,
  clear,
}: {
  done: (user: User) => void
  token: Recovery | null
  clear: () => void
}) {
  const [recover, setRecover] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields = new FormData(e.currentTarget)
    setError('')
    setBusy(true)
    try {
      done(
        await signIn(
          String(fields.get('email')).trim(),
          String(fields.get('password')),
        ),
      )
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="auth">
      <AuthFondo />
      <header className="auth-brand">
        <Brand />
        <p className="auth-tag">Tu contabilidad, mes a mes</p>
      </header>
      <div className="auth-box">
        <section className="card auth-card">
          {recover || token ? (
            <Access
              token={token}
              back={() => {
                clear()
                setRecover(false)
              }}
            />
          ) : (
            <div>
              <h2>Entra a tu cuenta</h2>
              <p>Usa el correo que registró tu administrador.</p>
              <form onSubmit={submit}>
                <label>
                  Correo electrónico
                  <input
                    type="email"
                    name="email"
                    required
                    autoComplete="email"
                    placeholder="tu@correo.com"
                  />
                  <small className="help">
                    El mismo con el que tu administrador creó tu cuenta.
                  </small>
                </label>
                <label>
                  Contraseña
                  <input
                    name="password"
                    type="password"
                    minLength={1}
                    maxLength={256}
                    required
                    autoComplete="current-password"
                    placeholder="Tu contraseña"
                  />
                  <small className="help">
                    Si no la recuerdas, usa «Activar o recuperar mi acceso».
                  </small>
                </label>
                {error && (
                  <p className="error" role="alert">
                    {error}
                  </p>
                )}
                <button className="primary wide" disabled={busy}>
                  {busy ? <LoaderCircle className="spin" size={16} /> : null}
                  Iniciar sesión
                  <ArrowRight size={16} />
                </button>
              </form>
              <p className="switch">
                <button className="text-btn" onClick={() => setRecover(true)}>
                  Activar o recuperar mi acceso
                </button>
              </p>
            </div>
          )}
        </section>
      </div>
    </main>
  )
}
function shiftMonth(month: string, delta: number) {
  const d = new Date(month + '-15T12:00:00')
  d.setMonth(d.getMonth() + delta)
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
}
function Detail({
  entry,
  settings,
  close,
  changed,
  removed,
}: {
  entry: Entry
  settings: Settings
  close: () => void
  changed: (entry: Entry) => void
  removed: () => void
}) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const [paidOn, setPaidOn] = useState(
    () => paidDate(entry).date ?? today(),
  )
  const [rate, setRate] = useState(entry.details.exchangeRate ?? '')
  const [cancelledOn, setCancelledOn] = useState(
    () => entry.details.cancelada?.fecha ?? today(),
  )
  const [editing, setEditing] = useState(false),
    [labels, setLabels] = useState({
      platform: entry.details.platform,
      category: entry.details.category,
      general: entry.details.general,
      linea: entry.details.linea ?? '',
    })
  async function act(fn: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  const d = entry.details
  const paid = paidDate(entry)
  const sale = entry.direction === 'venta'
  // No CFDI behind it: nothing to cancel, re-read or credit.
  const foreign = isForeign(entry)
  return (
    <Modal title="Detalle de factura" close={close} locked={busy}>
      <div className="detail-title">
        <span className={'pill ' + entry.direction}>
          {entry.direction === 'compra' ? 'Compra' : 'Venta'}
        </span>
        {isCancelled(entry) && <span className="pill cancelled-tag">Cancelada</span>}
        {foreign && <span className="chip plain">Extranjero</span>}
        <h3>{partyName(entry)}</h3>
        <strong>
          {money(units(d.total) * (d.cfdiType === 'E' ? -1n : 1n), d.currency)}
        </strong>
      </div>
      <dl>
        {[
          ['Emisión', entry.issued],
          ['Documento', documentLabel(entry)],
          ['Plataforma', d.platform],
          ['Clasificación', d.category],
          ['Línea de negocio', lineaLabel(entry)],
          ['Emisor', [d.issuer.name, d.issuer.rfc].filter(Boolean).join(' · ')],
          [
            'Receptor',
            [d.receiver.name, d.receiver.rfc].filter(Boolean).join(' · ') ||
              (d.general ? 'Público en general' : ''),
          ],
          ['Folio fiscal', d.uuid],
          [
            'IVA trasladado',
            d.vat ? money(units(d.vat), d.currency) : 'Por completar',
          ],
          [
            'IVA retenido',
            d.vatWithheld
              ? money(units(d.vatWithheld), d.currency)
              : 'Por completar',
          ],
          [
            'ISR retenido',
            d.isr ? money(units(d.isr), d.currency) : 'Por completar',
          ],
          [sale ? 'Cobro' : 'Pago', paymentLabel(entry)],
          ['Método de pago', paymentMethodLabel(entry)],
          [
            sale ? 'Fecha de cobro' : 'Fecha de pago',
            paid.date
              ? dateLabel(paid.date) + (paid.assumed ? ' (supuesta)' : '')
              : '',
          ],
          [
            'Tipo de cambio',
            d.currency !== 'MXN' && d.exchangeRate ? d.exchangeRate : '',
          ],
          [
            'IVA para el cierre',
            foreign
              ? 'Fuera de impuestos (gasto del extranjero)'
              : entry.direction === 'compra' && d.noAcreditable
                ? 'No acreditable'
                : '',
          ],
        ]
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
      </dl>
      {cashWarning(entry) && (
        <p className="cash-warning" role="note">
          Pagada en efectivo por más de $2,000: puede no ser deducible ni
          acreditable.
        </p>
      )}
      <h4>Productos y servicios</h4>
      <ul className="detail-lines">
        {d.lines.map((l, i) => (
          <li key={i}>
            <b>
              {l.quantity} × {l.description}
            </b>
            {l.code && <small>Clave SAT {l.code}</small>}
          </li>
        ))}
      </ul>
      {editing ? (
        <form
          className="labels-form"
          onSubmit={(e) => {
            e.preventDefault()
            void act(async () => {
              changed(await updateLabels(entry, labels))
              setEditing(false)
            })
          }}
        >
          <label>
            Plataforma
            <select
              aria-label="Plataforma"
              value={labels.platform}
              onChange={(e) => setLabels({ ...labels, platform: e.target.value })}
            >
              {platformOptions(
                settings.plataformas[entry.direction],
                d.platform,
              ).map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label>
            Clasificación
            <select
              aria-label="Clasificación"
              value={labels.category}
              onChange={(e) => setLabels({ ...labels, category: e.target.value })}
            >
              {(d.category === REVIEW
                ? [...categories, REVIEW]
                : categories
              ).map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <LineaSelect
            lineas={settings.lineas}
            value={labels.linea}
            onChange={(linea) => setLabels({ ...labels, linea })}
          />
          {entry.direction === 'venta' && (
            <label className="check">
              <input
                type="checkbox"
                checked={labels.general}
                onChange={(e) =>
                  setLabels({ ...labels, general: e.target.checked })
                }
              />
              Público en general
            </label>
          )}
          <div className="actions">
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => setEditing(false)}
            >
              Cancelar
            </button>
            <button className="primary" disabled={busy}>
              Guardar clasificación
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => {
            setLabels({
              platform: d.platform,
              category: d.category,
              general: d.general,
              linea: d.linea ?? '',
            })
            setEditing(true)
          }}
        >
          Editar clasificación
        </button>
      )}
      {entry.direction === 'compra' && !foreign && (
        <label className="check">
          <input
            type="checkbox"
            checked={!!d.noAcreditable}
            disabled={busy}
            onChange={(e) =>
              void act(async () => {
                changed(await setNoAcreditable(entry, e.target.checked))
              })
            }
          />
          No acreditable
        </label>
      )}
      {!foreign && (
        <div className="cancel-row">
          <label className="check">
            <input
              type="checkbox"
              checked={isCancelled(entry)}
              disabled={busy || (!isCancelled(entry) && !cancelledOn)}
              onChange={(e) =>
                void act(async () => {
                  changed(
                    await setCancelled(
                      entry,
                      e.target.checked ? cancelledOn : null,
                    ),
                  )
                })
              }
            />
            Cancelada en el SAT
          </label>
          <input
            type="date"
            aria-label="Fecha de cancelación"
            value={cancelledOn}
            disabled={busy || isCancelled(entry)}
            onChange={(e) => setCancelledOn(e.target.value)}
          />
          <small className="help">
            La fecha que muestra el SAT al consultar la factura cancelada.
          </small>
        </div>
      )}
      {!foreign &&
        (d.paymentMethod == null || d.formaPago == null) &&
        invoiceXml(d.attachments) && (
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() =>
              void act(async () => {
                const updated = await recoverPayment(entry)
                changed(updated)
                if (updated.details.formaPago == null)
                  setError('El XML no trae forma de pago.')
              })
            }
          >
            {d.paymentMethod == null
              ? 'Leer método de pago'
              : 'Leer forma de pago del XML'}
          </button>
        )}
      {d.currency !== 'MXN' && (
        <form
          className="labels-form"
          onSubmit={(e) => {
            e.preventDefault()
            if (!exchangeRateValid(rate)) {
              setError('Revisa el tipo de cambio.')
              return
            }
            void act(async () => {
              changed(await setExchangeRate(entry, rate))
            })
          }}
        >
          <label>
            Tipo de cambio a pesos
            <input
              inputMode="decimal"
              maxLength={25}
              placeholder="Ej. 17.25"
              value={rate}
              disabled={busy}
              onChange={(e) => setRate(e.target.value.trim())}
            />
          </label>
          {!d.exchangeRate && (
            <p className="hint">
              Sin tipo de cambio, esta factura no cuenta en el cierre de IVA.
            </p>
          )}
          <div className="actions">
            <button
              className="secondary"
              disabled={busy || !rate || rate === d.exchangeRate}
            >
              Guardar tipo de cambio
            </button>
          </div>
        </form>
      )}
      {!foreign && missingTaxes(entry) && (
        <TaxEditor entry={entry} changed={changed} />
      )}
      <h4>Archivos originales</h4>
      <div className="downloads">
        {d.attachments.map((f: Attachment) => (
          <button
            key={f.id}
            className="secondary"
            disabled={busy}
            onClick={() => act(() => download(f))}
          >
            <Download size={15} />
            {f.type}
            <span>{f.name}</span>
          </button>
        ))}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="actions">
        <button
          disabled={busy}
          className="secondary danger"
          onClick={() => {
            if (
              confirm(
                'Se eliminará esta factura y sus archivos originales. Esta acción no se puede deshacer.',
              )
            )
              act(async () => {
                await deleteInvoice(entry)
                removed()
              })
          }}
        >
          <Trash2 size={15} />
          Eliminar factura
        </button>
        {paid.date !== null ? (
          <>
            <label>
              {sale ? 'Fecha de cobro' : 'Fecha de pago'}
              <input
                type="date"
                value={paidOn}
                disabled={busy}
                onChange={(e) => setPaidOn(e.target.value)}
              />
              <small className="help">
                El día en que el dinero llegó (venta) o salió (compra) de tu cuenta.
              </small>
            </label>
            <button
              disabled={
                busy || !paidOn || (paidOn === paid.date && !paid.assumed)
              }
              className="secondary"
              onClick={() =>
                act(async () => {
                  changed(await setPaid(entry, paidOn))
                })
              }
            >
              Guardar fecha
            </button>
            {/* A foreign expense is always paid (spec, decision 7). */}
            {!foreign && (
              <button
                disabled={busy}
                className="primary"
                onClick={() =>
                  act(async () => {
                    changed(await setPaid(entry, null))
                  })
                }
              >
                {sale ? 'Volver a marcar por cobrar' : 'Volver a marcar por pagar'}
              </button>
            )}
          </>
        ) : (
          <>
            <label>
              {sale ? 'Fecha de cobro' : 'Fecha de pago'}
              <input
                type="date"
                value={paidOn}
                disabled={busy}
                onChange={(e) => setPaidOn(e.target.value)}
              />
              <small className="help">
                El día en que el dinero llegó (venta) o salió (compra) de tu cuenta.
              </small>
            </label>
            <button
              disabled={busy || !paidOn}
              className="primary"
              onClick={() =>
                act(async () => {
                  changed(await setPaid(entry, paidOn))
                })
              }
            >
              {sale ? 'Marcar como cobrada' : 'Marcar como pagada'}
            </button>
          </>
        )}
      </div>
    </Modal>
  )
}

function Ledger({ user, logout }: { user: User; logout: () => void }) {
  // El enlace de la notificación (`?pendiente=`) se lee ya con sesión, así que
  // sobrevive al inicio de sesión, y abre Finanzas.
  const [pendiente, setPendiente] = useState(() => leerPendiente(location.search))
  const [month, setMonth] = useState(today().slice(0, 7)),
    [view, setView] = useState<View>(pendiente ? 'Finanzas' : 'Inicio')
  const [rows, setRows] = useState<Entry[]>([]),
    [loaded, setLoaded] = useState(''),
    [error, setError] = useState('')
  const [reload, refresh] = useState(0),
    [search, setSearch] = useState(''),
    // 'todas', 'sin' (no line) or 'l:' + the line's name.
    [lineaFilter, setLineaFilter] = useState('todas'),
    [importing, setImporting] = useState(false),
    [selectedId, setSelected] = useState<string | null>(null)
  const [adminOpen, setAdminOpen] = useState(false),
    [settingsOpen, setSettingsOpen] = useState(false),
    [taxOpen, setTaxOpen] = useState(false),
    [cierreOpen, setCierreOpen] = useState(false),
    [graphs, setGraphs] = useState(false)
  // An invoice opened from the VAT close may belong to another month.
  const [outside, setOutside] = useState<Entry | null>(null)
  const [settings, setSettings] = useState<Settings>(() => readSettings({}))
  const [settingsState, setSettingsState] = useState<
      'cargando' | 'listo' | 'error'
    >('cargando'),
    [settingsTry, setSettingsTry] = useState(0)
  // App es la vista base de la cola de Finanzas (`colaFinanzas`): un guardado
  // de prefs.finanzas desde Inicio (una compra a meses al agregar un gasto),
  // o uno que vuelve con Finanzas desmontada, pone aquí las settings nuevas.
  // `vistaSettings` es lo que se ve ahora, aunque React no haya vuelto a pintar.
  const vistaSettings = useRef(settings)
  useLayoutEffect(() => {
    vistaSettings.current = settings
  }, [settings])
  useLayoutEffect(
    () =>
      colaFinanzas.conectarBase({
        leer: () => vistaSettings.current,
        mostrar: (s) => {
          vistaSettings.current = s
          setSettings(s)
        },
      }),
    [],
  )
  // The VAT close cache is module-level: never let it outlive this user.
  useEffect(() => {
    resetCierre()
    return resetCierre
  }, [])
  // The VAT close may recover a legacy payment method; show it in the ledger.
  useEffect(
    () =>
      onPaymentRecovered((updated) => {
        setRows((current) =>
          current.map((r) => (r.id === updated.id ? updated : r)),
        )
        setOutside((o) => (o?.id === updated.id ? updated : o))
      }),
    [],
  )
  useEffect(() => {
    let active = true
    setSettingsState('cargando')
    loadSettings()
      .then((s) => {
        if (!active) return
        setSettings(s)
        setSettingsState('listo')
      })
      .catch(() => active && setSettingsState('error'))
    return () => {
      active = false
    }
  }, [settingsTry])
  // XML files that failed to yield taxes this session; retry only on demand.
  const failedRecovery = useRef(new Set<string>())
  const [notice, setNotice] = useState(''),
    [accountError, setAccountError] = useState('')
  useEffect(() => {
    let active = true
    setLoaded('')
    setError('')
    listMonth(month)
      .then((data) => {
        if (active) {
          setRows(data)
          setLoaded(month)
          void (async () => {
            let recovered = false
            for (const entry of data) {
              if (!active) break
              if (
                !missingTaxes(entry) ||
                failedRecovery.current.has(entry.id) ||
                !invoiceXml(entry.details.attachments)
              )
                continue
              try {
                const updated = await recoverTaxes(entry)
                recovered = true
                if (active)
                  setRows((current) =>
                    current.map((r) =>
                      r.id === entry.id
                        ? { ...r, details: updated.details }
                        : r,
                    ),
                  )
              } catch (e) {
                if (sessionMissing(e)) break
                // Keep the invoice pending and allow retry from its detail.
                failedRecovery.current.add(entry.id)
              }
            }
            if (recovered) refreshCierre()
          })()
        }
      })
      .catch((e) => {
        if (active) {
          if (sessionMissing(e)) logout()
          else setError(message(e))
        }
      })
    return () => {
      active = false
    }
  }, [month, reload])
  const ready = loaded === month && !error
  const selected =
    rows.find((r) => r.id === selectedId) ??
    (outside?.id === selectedId ? outside : null)
  const all = ready ? rows : []
  const purchases = all.filter((e) => e.direction === 'compra'),
    sales = all.filter((e) => e.direction === 'venta'),
    outstanding = sales.filter(
      (e) =>
        !isCancelled(e) &&
        !isForeign(e) &&
        e.details.cfdiType !== 'E' &&
        paidDate(e).date === null,
    )
  const monthly = view === 'Libro mensual'
  const group =
    view === 'Compras'
      ? purchases
      : view === 'Ventas'
        ? sales
        : view === 'Por cobrar'
          ? outstanding
          : all
  const query = search.trim().toLocaleLowerCase('es')
  // Only narrows the list; the month's tax figures never change with it.
  // Lines from Configuración, then any other line saved on this month's rows.
  const lineaOptions = [
    ...new Set([
      ...settings.lineas,
      ...all.flatMap((e) => (e.details.linea ? [e.details.linea] : [])),
      ...(lineaFilter.startsWith('l:') ? [lineaFilter.slice(2)] : []),
    ]),
  ]
  const filtered = group.filter(
    (e) =>
      (lineaFilter === 'todas' ||
        (lineaFilter === 'sin'
          ? !e.details.linea
          : e.details.linea === lineaFilter.slice(2))) &&
      (!query ||
        [
          partyName(e),
          e.details.platform,
          e.details.uuid,
          e.details.linea ?? '',
          ...e.details.lines.map((l) => l.description),
        ].some((s) => s.toLocaleLowerCase('es').includes(query))),
  )
  const narrowed = !!query || lineaFilter !== 'todas'
  function selectView(v: View) {
    setAdminOpen(false)
    setSettingsOpen(false)
    setView(v)
    setSearch('')
    setLineaFilter('todas')
    setNotice('')
  }
  function selectMonth(m: string) {
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) {
      setMonth(m)
      setNotice('')
    }
  }
  const cards = [
    {
      label: 'Compras',
      icon: ArrowDownLeft,
      list: purchases,
      color: 'purple',
      note: foreignNote(purchases),
    },
    { label: 'Ventas', icon: ArrowUpRight, list: sales, color: 'blue', note: null },
  ]
  const isAdmin = !!user.labels?.includes('admin')
  async function signOut() {
    try {
      await account.deleteSession({ sessionId: 'current' })
      logout()
    } catch (e) {
      setAccountError(message(e))
    }
  }
  const nav = {
    view,
    panel: settingsOpen
      ? ('ajustes' as const)
      : adminOpen && isAdmin
        ? ('usuarios' as const)
        : null,
    admin: isAdmin,
    email: user.email,
    name: user.name,
    selectView,
    openSettings: () => {
      setAdminOpen(false)
      setSettingsOpen(true)
    },
    openUsers: () => {
      setSettingsOpen(false)
      setAdminOpen(true)
    },
    logout: signOut,
  }
  const noticeBox = notice && (
    <div className="notice" role="status">
      <Check size={17} />
      {notice}
      <button
        className="icon"
        aria-label="Descartar aviso"
        onClick={() => setNotice('')}
      >
        <X size={14} />
      </button>
    </div>
  )
  const cuenta = (
    <CuentaCard
      email={user.email}
      admin={isAdmin}
      openUsers={nav.openUsers}
      logout={signOut}
    />
  )
  return (
    <div className="shell">
      <Sidebar {...nav} />
      <main className="workspace">
        {accountError && (
          <p className="error" role="alert">
            {accountError}
          </p>
        )}
        {settingsOpen ? (
          settingsState === 'listo' ? (
            <SettingsPanel
              userId={user.$id}
              settings={settings}
              rows={rows}
              saved={setSettings}
              close={() => setSettingsOpen(false)}
              cuenta={cuenta}
            />
          ) : (
            <div className="body admin-page">
              {cuenta}
              <section className="panel">
                {settingsState === 'cargando' ? (
                  <p role="status">Cargando configuración…</p>
                ) : (
                  <>
                    <p role="alert" className="error">
                      No se pudo cargar la configuración.
                    </p>
                    <button onClick={() => setSettingsTry((n) => n + 1)}>
                      Reintentar
                    </button>
                  </>
                )}
                <button onClick={() => setSettingsOpen(false)}>Cerrar</button>
              </section>
            </div>
          )
        ) : adminOpen && user.labels?.includes('admin') ? (
          <AdminPanel close={() => setAdminOpen(false)} />
        ) : view === 'Libro anual' || view === 'Finanzas' || view === 'Metas' ? (
          <>
            <TopBar>
              <TemaToggle />
            </TopBar>
            <div className="body">
              {settingsState !== 'listo' ? (
                settingsState === 'cargando' ? (
                  <p role="status">Cargando configuración…</p>
                ) : (
                  <>
                    <p role="alert" className="error">
                      No se pudo cargar la configuración.
                    </p>
                    <button onClick={() => setSettingsTry((n) => n + 1)}>
                      Reintentar
                    </button>
                  </>
                )
              ) : view === 'Metas' ? (
                <Metas settings={settings} />
              ) : view === 'Finanzas' ? (
                <Finanzas
                  settings={settings}
                  saved={setSettings}
                  enfocar={pendiente ?? undefined}
                  enfocado={() => {
                    history.replaceState(null, '', location.pathname + sinPendiente(location.search))
                    setPendiente(null)
                  }}
                />
              ) : (
                <Anual
                  settings={settings}
                  initialYear={month.slice(0, 4)}
                  openMonth={(m) => {
                    selectMonth(m)
                    setCierreOpen(true)
                  }}
                  openSettings={() => {
                    setAdminOpen(false)
                    setSettingsOpen(true)
                  }}
                />
              )}
            </div>
          </>
        ) : (
          <>
            <TopBar title={view}>
              <div className="period">
                <button
                  className="icon"
                  aria-label="Mes anterior"
                  onClick={() => selectMonth(shiftMonth(month, -1))}
                >
                  <ChevronLeft size={15} />
                </button>
                <label className="month">
                  <CalendarDays size={16} />
                  {monthLabel(month)}
                  <input
                    aria-label="Seleccionar mes"
                    type="month"
                    value={month}
                    onChange={(e) => selectMonth(e.target.value)}
                  />
                </label>
                <button
                  className="icon"
                  aria-label="Mes siguiente"
                  onClick={() => selectMonth(shiftMonth(month, 1))}
                >
                  <ChevronRight size={15} />
                </button>
              </div>
              <TemaToggle />
              <button
                className="primary"
                disabled={settingsState !== 'listo'}
                title={
                  settingsState === 'cargando'
                    ? 'Cargando configuración…'
                    : settingsState === 'error'
                      ? 'No se pudo cargar la configuración'
                      : undefined
                }
                onClick={() => setImporting(true)}
              >
                <Plus size={17} />
                Subir factura
              </button>
            </TopBar>
            {view === 'Inicio' ? (
              <div className="body">
                {noticeBox}
                <Inicio
                  name={user.name}
                  month={month}
                  rows={all}
                  ready={ready}
                  error={error}
                  reload={reload}
                  settings={settings}
                  settingsState={settingsState}
                  retrySettings={() => setSettingsTry((n) => n + 1)}
                  ventas={sales}
                  compras={purchases}
                  porCobrar={outstanding}
                  select={(e) => setSelected(e.id)}
                  selectView={selectView}
                  openSettings={nav.openSettings}
                  openCierre={(m) => {
                    selectView('Libro mensual')
                    selectMonth(m)
                    setCierreOpen(true)
                  }}
                />
              </div>
            ) : (
              <div className="body">
                {listViews.includes(view) && (
                  <Segmented view={view} select={selectView} />
                )}
                <div className="summary">
                  {cards.map(({ label, icon: Icon, list, color, note }) => (
                    <button
                      key={label}
                      className={'summary-card gradient-card ' + color}
                      onClick={() => selectView(label as View)}
                    >
                      <div>
                        <span className="metric-icon">
                          <Icon size={18} />
                        </span>
                        <b>{label}</b>
                      </div>
                      <strong>
                        {!ready
                          ? '—'
                          : orZero(totals(list)).map(
                              (value) => (
                                <span className="metric-amount" key={value}>
                                  {value}
                                </span>
                              ),
                            )}
                      </strong>
                      <small>
                        {ready
                          ? comprobantes(list) +
                            ' ' +
                            (comprobantes(list) === 1
                              ? 'comprobante'
                              : 'comprobantes')
                          : 'Cargando'}
                      </small>
                      {note && <small className="foreign-note">{note}</small>}
                    </button>
                  ))}
                  <button
                    className="summary-card gradient-card neutral"
                    onClick={() => setTaxOpen(true)}
                    disabled={!ready}
                    aria-label="IVA acumulado, ver desglose de impuestos"
                  >
                    <div>
                      <span className="metric-icon">
                        <Calculator size={18} />
                      </span>
                      <b>IVA acumulado</b>
                    </div>
                    <strong>
                      {!ready
                        ? '—'
                        : monthlyTaxes(all).length
                          ? monthlyTaxes(all).map(([currency, t]) => (
                              <span className="metric-amount" key={currency}>
                                {t.missingVAT === t.count
                                  ? 'Pendiente'
                                  : money(netVAT(t), currency)}
                              </span>
                            ))
                          : '$0.00 MXN'}
                    </strong>
                    <small>
                      {all.some(missingTaxes)
                        ? 'Hay importes pendientes'
                        : 'Neto de ventas, compras y retenciones'}
                    </small>
                  </button>
                  {settingsState === 'listo' ? (
                    <SaldoCard
                      month={month}
                      settings={settings}
                      open={() => setCierreOpen(true)}
                    />
                  ) : (
                    <button
                      className="summary-card gradient-card neutral"
                      disabled
                    >
                      <div>
                        <b>A pagar al SAT</b>
                      </div>
                      <strong>—</strong>
                      <small>
                        {settingsState === 'cargando'
                          ? 'Cargando'
                          : 'No se pudo cargar la configuración'}
                      </small>
                    </button>
                  )}
                </div>
                {monthly && (
                  <Receipts
                    key={month}
                    userId={user.$id}
                    month={month}
                    selectMonth={selectMonth}
                    changed={refreshCierre}
                  />
                )}
                {monthly && !error && (
                  <button
                    className="graph-toggle secondary"
                    aria-expanded={graphs}
                    aria-controls="monthly-graphs"
                    onClick={() => setGraphs((v) => !v)}
                  >
                    <ChartNoAxesCombined size={17} />
                    {graphs ? 'Ocultar gráficas' : 'Ver gráficas del mes'}
                  </button>
                )}
                {monthly && !error && (
                  <div
                    id="monthly-graphs"
                    className={graphs ? '' : 'mobile-folded'}
                  >
                    {ready ? (
                      <>
                        <Analytics key={month} rows={all} month={month} />
                        <PorLinea
                          rows={all}
                          month={month}
                          reload={reload}
                          lineas={
                            settingsState === 'listo' ? settings.lineas : null
                          }
                          openSettings={nav.openSettings}
                        />
                      </>
                    ) : (
                      <div className="charts pending" aria-hidden="true">
                        <div className="panel activity" />
                        <div className="panel" />
                        <div className="panel" />
                      </div>
                    )}
                  </div>
                )}
                {noticeBox}
                <section className="register" id="registro">
                  <div className="register-head">
                    <div>
                      <h2>
                        {monthly
                          ? 'Facturas del mes'
                          : view === 'Por cobrar'
                            ? 'Cobros pendientes'
                            : view === 'Compras'
                              ? 'Facturas recibidas'
                              : 'Facturas emitidas'}
                      </h2>
                    </div>
                    <div className="register-tools">
                      <select
                        className="line-filter"
                        aria-label="Filtrar por línea"
                        value={lineaFilter}
                        onChange={(e) => setLineaFilter(e.target.value)}
                      >
                        <option value="todas">Todas las líneas</option>
                        <option value="sin">Sin línea</option>
                        {lineaOptions.map((l) => (
                          <option key={l} value={'l:' + l}>
                            {l}
                          </option>
                        ))}
                      </select>
                      <label className="search">
                        <Search size={16} />
                        <input
                          aria-label="Buscar facturas"
                          value={search}
                          onChange={(e) => setSearch(e.target.value)}
                          placeholder="Buscar factura…"
                        />
                      </label>
                    </div>
                  </div>
                  {error ? (
                    <div className="empty">
                      <p role="alert">{error}</p>
                      <button
                        className="secondary"
                        onClick={() => refresh((n) => n + 1)}
                      >
                        Volver a intentar
                      </button>
                    </div>
                  ) : !ready ? (
                    <div className="empty" role="status">
                      <LoaderCircle className="spin" />
                      Cargando facturas…
                    </div>
                  ) : filtered.length === 0 ? (
                    <div className="empty">
                      <span className="empty-icon">
                        <FolderOpen size={30} />
                      </span>
                      <h3>
                        {narrowed
                          ? 'Sin coincidencias'
                          : view === 'Por cobrar'
                            ? 'No hay cobros pendientes'
                            : 'Sin facturas este mes'}
                      </h3>
                      <p>
                        {narrowed
                          ? 'Prueba con un proveedor, un concepto, un folio u otra línea.'
                          : view === 'Por cobrar'
                            ? 'Aquí aparecerán las ventas que marques por cobrar.'
                            : 'Importa un XML o PDF para registrar tu primera factura del periodo.'}
                      </p>
                      {!narrowed && view !== 'Por cobrar' && (
                        <button
                          className="text-btn"
                          disabled={settingsState !== 'listo'}
                          onClick={() => setImporting(true)}
                        >
                          Subir factura <ArrowRight size={14} />
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Factura / concepto</th>
                            <th>Emisión</th>
                            <th>Plataforma</th>
                            <th>Movimiento</th>
                            <th>Total</th>
                            <th></th>
                          </tr>
                        </thead>
                        <tbody>
                          {filtered.map((e) => (
                            <tr
                              key={e.id}
                              className={isCancelled(e) ? 'cancelled' : undefined}
                            >
                              <td>
                                <button
                                  className="row-link"
                                  onClick={() => setSelected(e.id)}
                                >
                                  <span
                                    className={
                                      'av ' + (e.direction === 'venta' ? 'in' : '')
                                    }
                                    aria-hidden="true"
                                  >
                                    {initials(partyName(e))}
                                  </span>
                                  <span>
                                    <b>
                                      <span className="party">
                                        {partyName(e)}
                                      </span>
                                      {cashWarning(e) && (
                                        <small
                                          className="chip warn cash-tag"
                                          title="Pagada en efectivo por más de $2,000: puede no ser deducible ni acreditable"
                                        >
                                          Efectivo
                                        </small>
                                      )}
                                      {isForeign(e) && (
                                        <small className="chip plain">
                                          Extranjero
                                        </small>
                                      )}
                                    </b>
                                    <small>
                                      {e.details.lines[0]?.description}
                                    </small>
                                    <small className="row-meta">
                                      {dateLabel(e.issued)} ·{' '}
                                      {e.direction === 'venta'
                                        ? 'Venta'
                                        : 'Compra'}
                                      {isCancelled(e)
                                        ? ' · Cancelada'
                                        : paidDate(e).date === null
                                          ? ' · ' + paymentLabel(e)
                                          : ''}
                                    </small>
                                  </span>
                                </button>
                              </td>
                              <td>{dateLabel(e.issued)}</td>
                              <td>
                                {e.details.platform}
                                {e.details.platform === REVIEW && (
                                  <small className="chip brand review-badge">
                                    Por revisar
                                  </small>
                                )}
                              </td>
                              <td>
                                <span className={'pill ' + e.direction}>
                                  {e.direction === 'compra' ? 'Compra' : 'Venta'}
                                </span>
                                <small
                                  className={'chip ' + paymentTone(e)}
                                >
                                  {isCancelled(e) ? 'Cancelada' : paymentLabel(e)}
                                </small>
                              </td>
                              <td
                                className={
                                  'amount' +
                                  (e.direction === 'venta' &&
                                  e.details.cfdiType !== 'E'
                                    ? ' in'
                                    : '')
                                }
                              >
                                {e.direction === 'venta' &&
                                e.details.cfdiType !== 'E'
                                  ? '+'
                                  : ''}
                                {money(
                                  units(e.details.total) *
                                    (e.details.cfdiType === 'E' ? -1n : 1n),
                                  e.details.currency,
                                )}
                              </td>
                              <td>
                                <button
                                  className="icon"
                                  aria-label={'Ver factura de ' + partyName(e)}
                                  onClick={() => setSelected(e.id)}
                                >
                                  <ChevronRight size={16} />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </div>
            )}
          </>
        )}
      </main>
      <TabBar {...nav} />
      {taxOpen && (
        <TaxReport
          rows={all}
          month={monthLabel(month)}
          close={() => setTaxOpen(false)}
          select={(e) => {
            setTaxOpen(false)
            setSelected(e.id)
          }}
          openCierre={
            settingsState === 'listo'
              ? () => {
                  setTaxOpen(false)
                  setCierreOpen(true)
                }
              : undefined
          }
        />
      )}
      {cierreOpen && (
        <CierrePanel
          month={month}
          settings={settings}
          close={() => setCierreOpen(false)}
          select={(e) => {
            setCierreOpen(false)
            setOutside(e)
            setSelected(e.id)
          }}
        />
      )}
      {importing && (
        <ImportDialog
          userId={user.$id}
          rfc={settings.rfc}
          platforms={settings.plataformas}
          lineas={settings.lineas}
          initial={
            view === 'Ventas' || view === 'Por cobrar' ? 'venta' : 'compra'
          }
          close={() => setImporting(false)}
          complemented={() => {
            refresh((n) => n + 1)
            refreshCierre()
          }}
          saved={(m) => {
            setImporting(false)
            setView('Libro mensual')
            setSearch('')
            setLineaFilter('todas')
            setMonth(m)
            refresh((n) => n + 1)
            refreshCierre()
            setNotice('Factura guardada en ' + monthLabel(m) + '.')
          }}
        />
      )}
      {selected && (
        <Detail
          key={selected.id}
          entry={selected}
          settings={settings}
          close={() => setSelected(null)}
          changed={(updated) => {
            setRows((previous) =>
              previous.map((row) => (row.id === updated.id ? updated : row)),
            )
            setOutside((o) => (o?.id === updated.id ? updated : o))
            refreshCierre()
            setNotice('Factura actualizada.')
          }}
          removed={() => {
            setRows((previous) => previous.filter((r) => r.id !== selected.id))
            setOutside(null)
            setSelected(null)
            refreshCierre()
            setNotice('Factura eliminada.')
          }}
        />
      )}
    </div>
  )
}
export default function App() {
  const [token, setToken] = useState(readRecovery)
  useEffect(() => {
    if (token) history.replaceState(null, '', location.pathname)
  }, [token])
  const [user, setUser] = useState<User | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [retry, setRetry] = useState(0)
  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    account
      .get()
      .then((u) => {
        if (active) setUser(u)
      })
      .catch((e) => {
        if (active && !sessionMissing(e)) setError(message(e))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [retry])
  if (token)
    return <Login done={setUser} token={token} clear={() => setToken(null)} />
  if (loading || error)
    return (
      <main className="loading">
        <Brand />
        {loading ? (
          <LoaderCircle className="spin" />
        ) : (
          <>
            <p role="alert">{error}</p>
            <button
              className="secondary"
              onClick={() => setRetry((n) => n + 1)}
            >
              Volver a intentar
            </button>
          </>
        )}
      </main>
    )
  return user ? (
    <Ledger
      key={user.$id}
      user={user}
      logout={() => {
        olvidarUsuario()
        setUser(null)
      }}
    />
  ) : (
    <Login done={setUser} token={null} clear={() => setToken(null)} />
  )
}
