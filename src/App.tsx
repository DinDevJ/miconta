import { useEffect, useState, type FormEvent } from 'react'
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Download,
  FileText,
  FolderOpen,
  LayoutGrid,
  LoaderCircle,
  LogOut,
  Plus,
  ReceiptText,
  Search,
  ShoppingBag,
  Wallet,
  X,
} from 'lucide-react'
import {
  account,
  download,
  listMonth,
  sessionMissing,
  setPayment,
  signIn,
} from './api'
import ImportDialog, { Modal } from './ImportDialog'
import {
  dateLabel,
  message,
  money,
  monthLabel,
  partyName,
  today,
  totals,
  units,
  type Attachment,
  type Entry,
} from './model'
import './style.css'

type User = Awaited<ReturnType<typeof account.get>>
const views = [
  { name: 'Libro mensual', icon: LayoutGrid },
  { name: 'Compras', icon: ShoppingBag },
  { name: 'Ventas', icon: ReceiptText },
  { name: 'Por cobrar', icon: CircleDollarSign },
] as const
type View = (typeof views)[number]['name']
function Brand() {
  return (
    <div className="brand">
      <span className="brandmark">
        <BookOpen size={22} />
      </span>
      miconta<span className="branddot">.</span>
    </div>
  )
}

function Login({ done }: { done: (user: User) => void }) {
  const [register, setRegister] = useState(false),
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
          register ? String(fields.get('name')).trim() : undefined,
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
      <section className="auth-art">
        <Brand />
        <div className="auth-title">
          <span className="rule-label">Libro de facturas</span>
          <h1>
            Tu contabilidad,
            <br />
            <em>mes a mes.</em>
          </h1>
          <p>
            Guarda tus comprobantes de compra y venta y lleva el control de lo
            que te deben.
          </p>
        </div>
        <div className="paper-scene" aria-hidden="true">
          <div className="paper back-paper"></div>
          <div className="paper front-paper">
            <div className="paper-top">
              <BookOpen size={24} />
              <span>miconta.</span>
            </div>
            <div className="paper-caption">Resumen mensual</div>
            {['Compras', 'Ventas', 'Por cobrar'].map((v, i) => (
              <div className="paper-line" key={v}>
                <span>{v}</span>
                <i style={{ width: 48 + i * 18 }} />
              </div>
            ))}
            <div className="paper-stamp">
              <Check size={23} />
            </div>
          </div>
        </div>
      </section>
      <section className="auth-form">
        <div>
          <h2>{register ? 'Crea tu cuenta' : 'Entra a tu cuenta'}</h2>
          <p>
            {register
              ? 'Tu libro de facturas es privado desde el primer día.'
              : 'Accede a tu libro mensual de facturas.'}
          </p>
          <form onSubmit={submit} key={String(register)}>
            {register && (
              <label>
                Nombre
                <input
                  name="name"
                  autoComplete="name"
                  required
                  maxLength={128}
                  pattern=".*\S.*"
                />
              </label>
            )}
            <label>
              Correo electrónico
              <input
                type="email"
                name="email"
                required
                autoComplete="email"
                placeholder="tu@correo.com"
              />
            </label>
            <label>
              Contraseña
              <input
                name="password"
                type="password"
                minLength={register ? 8 : 1}
                maxLength={256}
                required
                autoComplete={register ? 'new-password' : 'current-password'}
                placeholder={register ? 'Mínimo 8 caracteres' : 'Tu contraseña'}
              />
            </label>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <button className="primary wide" disabled={busy}>
              {busy ? <LoaderCircle className="spin" size={16} /> : null}
              {register ? 'Crear cuenta' : 'Iniciar sesión'}
              <ArrowRight size={16} />
            </button>
          </form>
          <p className="switch">
            {register ? '¿Ya tienes una cuenta?' : '¿Primera vez en miconta?'}{' '}
            <button
              className="text-btn"
              disabled={busy}
              onClick={() => {
                setRegister(!register)
                setError('')
              }}
            >
              {register ? 'Inicia sesión' : 'Crear cuenta'}
            </button>
          </p>
        </div>
      </section>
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
  close,
  changed,
}: {
  entry: Entry
  close: () => void
  changed: (entry: Entry) => void
}) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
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
  return (
    <Modal title="Detalle de factura" close={close} locked={busy}>
      <div className="detail-title">
        <span className={'pill ' + entry.direction}>
          {entry.direction === 'compra' ? 'Compra' : 'Venta'}
        </span>
        <h3>{partyName(entry)}</h3>
        <strong>
          {money(units(d.total) * (d.cfdiType === 'E' ? -1n : 1n), d.currency)}
        </strong>
      </div>
      <dl>
        {[
          ['Emisión', entry.issued],
          ['Documento', d.cfdiType === 'E' ? 'Nota de crédito' : 'Factura'],
          ['Plataforma', d.platform],
          ['Clasificación', d.category],
          ['Emisor', [d.issuer.name, d.issuer.rfc].filter(Boolean).join(' · ')],
          [
            'Receptor',
            [d.receiver.name, d.receiver.rfc].filter(Boolean).join(' · ') ||
              (d.general ? 'Público en general' : ''),
          ],
          ['Folio fiscal', d.uuid],
          [
            'Cobro',
            entry.payment === 'na'
              ? ''
              : entry.payment === 'cobrada'
                ? 'Cobrada'
                : 'Por cobrar',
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
      {entry.payment !== 'na' && (
        <div className="actions">
          <button
            disabled={busy}
            className="primary"
            onClick={() =>
              act(async () => {
                const payment =
                  entry.payment === 'abierta' ? 'cobrada' : 'abierta'
                await setPayment(entry.id, payment)
                changed({ ...entry, payment })
              })
            }
          >
            {entry.payment === 'abierta'
              ? 'Marcar como cobrada'
              : 'Volver a marcar por cobrar'}
          </button>
        </div>
      )}
    </Modal>
  )
}

function Ledger({ user, logout }: { user: User; logout: () => void }) {
  const [month, setMonth] = useState(today().slice(0, 7)),
    [view, setView] = useState<View>('Libro mensual')
  const [rows, setRows] = useState<Entry[]>([]),
    [loaded, setLoaded] = useState(''),
    [error, setError] = useState('')
  const [reload, refresh] = useState(0),
    [search, setSearch] = useState(''),
    [importing, setImporting] = useState(false),
    [selected, setSelected] = useState<Entry | null>(null)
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
  const all = ready ? rows : []
  const purchases = all.filter((e) => e.direction === 'compra'),
    sales = all.filter((e) => e.direction === 'venta'),
    outstanding = sales.filter((e) => e.payment === 'abierta')
  const group =
    view === 'Compras'
      ? purchases
      : view === 'Ventas'
        ? sales
        : view === 'Por cobrar'
          ? outstanding
          : all
  const query = search.trim().toLocaleLowerCase('es')
  const filtered = group.filter(
    (e) =>
      !query ||
      [
        partyName(e),
        e.details.platform,
        e.details.uuid,
        ...e.details.lines.map((l) => l.description),
      ].some((s) => s.toLocaleLowerCase('es').includes(query)),
  )
  function selectView(v: View) {
    setView(v)
    setSearch('')
    setNotice('')
  }
  function selectMonth(m: string) {
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) {
      setMonth(m)
      setNotice('')
    }
  }
  const cards = [
    { label: 'Compras', icon: ArrowDownLeft, list: purchases, color: 'ochre' },
    { label: 'Ventas', icon: ArrowUpRight, list: sales, color: 'mint' },
    { label: 'Por cobrar', icon: Wallet, list: outstanding, color: 'lilac' },
  ]
  return (
    <div className="shell">
      <aside>
        <Brand />
        <div className="space-name">
          <div className="space-icon">
            <BookOpen size={16} />
          </div>
          Mi contabilidad
        </div>
        <nav aria-label="Secciones">
          {views.map(({ name, icon: Icon }) => (
            <button
              key={name}
              aria-current={view === name ? 'page' : undefined}
              onClick={() => selectView(name)}
            >
              <Icon size={18} />
              {name}
            </button>
          ))}
        </nav>
        <div className="account">
          <span className="avatar">
            {(user.name || user.email).slice(0, 1).toUpperCase()}
          </span>
          <div>
            <b>{user.name || 'Mi cuenta'}</b>
            <small>{user.email}</small>
          </div>
          <button
            className="icon"
            aria-label="Cerrar sesión"
            title="Cerrar sesión"
            onClick={async () => {
              try {
                await account.deleteSession({ sessionId: 'current' })
                logout()
              } catch (e) {
                setAccountError(message(e))
              }
            }}
          >
            <LogOut size={17} />
          </button>
        </div>
        {accountError && <p className="error">{accountError}</p>}
      </aside>
      <main className="workspace">
        <header>
          <div className="crumb">
            <BookOpen size={15} /> Mi contabilidad <ChevronRight size={13} />{' '}
            <b>{view}</b>
          </div>
          <div className="toolbar">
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
          </div>
        </header>
        <div className="body">
          <div className="page-title">
            <div>
              <span className="rule-label">Contabilidad mensual</span>
              <h1>{view}</h1>
            </div>
            <button className="primary" onClick={() => setImporting(true)}>
              <Plus size={17} />
              Importar factura
            </button>
          </div>
          <div className="summary">
            {cards.map(({ label, icon: Icon, list, color }) => (
              <button
                key={label}
                className="summary-card"
                onClick={() => selectView(label as View)}
              >
                <div>
                  <span className={'metric-icon ' + color}>
                    <Icon size={18} />
                  </span>
                  <b>{label}</b>
                </div>
                <strong>
                  {ready ? totals(list).join(' / ') || '$0.00 MXN' : '—'}
                </strong>
                <small>
                  {ready
                    ? list.length +
                      ' ' +
                      (list.length === 1 ? 'comprobante' : 'comprobantes')
                    : 'Cargando'}
                </small>
              </button>
            ))}
          </div>
          {notice && (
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
          )}
          <section className="register">
            <div className="register-head">
              <div>
                <span className="rule-label">Registro</span>
                <h2>
                  {view === 'Libro mensual'
                    ? 'Facturas del mes'
                    : view === 'Por cobrar'
                      ? 'Cobros pendientes'
                      : view === 'Compras'
                        ? 'Facturas recibidas'
                        : 'Facturas emitidas'}
                </h2>
              </div>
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
                  {query
                    ? 'Sin coincidencias'
                    : view === 'Por cobrar'
                      ? 'No hay cobros pendientes'
                      : 'Sin facturas este mes'}
                </h3>
                <p>
                  {query
                    ? 'Prueba con un proveedor, un concepto o un folio.'
                    : view === 'Por cobrar'
                      ? 'Aquí aparecerán las ventas que marques por cobrar.'
                      : 'Importa un XML o PDF para registrar tu primera factura del periodo.'}
                </p>
                {!query && view !== 'Por cobrar' && (
                  <button
                    className="text-btn"
                    onClick={() => setImporting(true)}
                  >
                    Importar factura <ArrowRight size={14} />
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
                      <tr key={e.id}>
                        <td>
                          <button
                            className="row-link"
                            onClick={() => setSelected(e)}
                          >
                            <span className="doc-icon">
                              <FileText size={17} />
                            </span>
                            <span>
                              <b>{partyName(e)}</b>
                              <small>{e.details.lines[0]?.description}</small>
                            </span>
                          </button>
                        </td>
                        <td>{dateLabel(e.issued)}</td>
                        <td>{e.details.platform}</td>
                        <td>
                          <span className={'pill ' + e.direction}>
                            {e.direction === 'compra' ? 'Compra' : 'Venta'}
                          </span>
                          {e.payment !== 'na' && (
                            <small>
                              {e.payment === 'abierta'
                                ? 'Por cobrar'
                                : 'Cobrada'}
                            </small>
                          )}
                        </td>
                        <td className="amount">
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
                            onClick={() => setSelected(e)}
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
      </main>
      {importing && (
        <ImportDialog
          userId={user.$id}
          initial={
            view === 'Ventas' || view === 'Por cobrar' ? 'venta' : 'compra'
          }
          close={() => setImporting(false)}
          saved={(m) => {
            setImporting(false)
            setView('Libro mensual')
            setSearch('')
            setMonth(m)
            refresh((n) => n + 1)
            setNotice('Factura guardada en ' + monthLabel(m) + '.')
          }}
        />
      )}
      {selected && (
        <Detail
          entry={selected}
          close={() => setSelected(null)}
          changed={(updated) => {
            setRows((previous) =>
              previous.map((row) => (row.id === updated.id ? updated : row)),
            )
            setSelected(updated)
            setNotice('Estado de cobro actualizado.')
          }}
        />
      )}
    </div>
  )
}
export default function App() {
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
    <Ledger key={user.$id} user={user} logout={() => setUser(null)} />
  ) : (
    <Login done={setUser} />
  )
}
