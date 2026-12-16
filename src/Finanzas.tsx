import { lazy, Suspense, useState, type FormEvent } from 'react'
import {
  Landmark,
  Pencil,
  PiggyBank,
  Plus,
  RefreshCw,
  Trash2,
  Wallet,
} from 'lucide-react'
import { loadSettings, saveFinanzas } from './api'
import { refreshCierre } from './Cierre'
import {
  agrupar,
  alcance,
  conCuenta,
  conSaldos,
  CuentaBorrada,
  desdePrimerSaldo,
  editarCuenta,
  evolucion,
  resumen,
  saldoCuentaError,
  sinCuenta,
  ultimoSaldo,
  type Cuenta,
  type DatosCuenta,
  type Finanzas as Datos,
} from './finanzas'
import { fullDate, lastMonths, pesos } from './inicio'
import { Modal } from './ImportDialog'
import { Movimientos } from './Movimientos'
import { message, money, monthLabel, today, units } from './model'
import { comparacionMotivo, esProvisional, moneyOr } from './saldo'
import type { Settings } from './settings'
import { useProximoPago } from './useProximoPago'

const Evolucion = lazy(() =>
  import('./Graficas').then((m) => ({ default: m.Evolucion })),
)

const mxn = (v: bigint) => money(v, 'MXN')
const monthName = (m: string) => monthLabel(m).split(' de ')[0]
const cuentas = (n: number) => n + ' ' + (n === 1 ? 'cuenta' : 'cuentas')

// Set aside for taxes against the next SAT payment, the same amount Inicio
// shows. No comparison while that amount is unknown or already paid.
function ImpuestosCard({ settings, impuestos }: { settings: Settings; impuestos: bigint }) {
  const { month, state, summary, ongoing, reason } = useProximoPago(settings)
  const marcadas = settings.finanzas.cuentas.some((c) => c.impuestos)
  const motivo = comparacionMotivo(summary, settings.regimen === '626', reason)
  // Without an account marked for taxes there is nothing to compare: only
  // the help to mark one.
  const comparacion =
    motivo || summary.paid || !marcadas ? null : alcance(impuestos, summary.total)
  return (
    <section className="card fin-card" aria-labelledby="fin-impuestos">
      <h2 id="fin-impuestos">
        <Landmark size={18} />
        Apartado para impuestos
      </h2>
      <div className="fin-amount num">{mxn(impuestos)}</div>
      <p className="fin-line">
        Próximo pago al SAT · {monthName(month)}:{' '}
        <b className="num">{motivo ? '—' : moneyOr(summary.total, '—')}</b>
      </p>
      {motivo ? (
        <p className="hint" role={state === 'error' ? 'alert' : undefined}>
          {motivo}
        </p>
      ) : (
        <div className="fin-chips">
          {summary.paid ? (
            <span className="chip good">Pagado el {fullDate(summary.paidOn)}</span>
          ) : (
            comparacion && (
              <span className={'chip ' + (comparacion.tono === 'bien' ? 'good' : 'bad')}>
                {comparacion.texto}
              </span>
            )
          )}
          {esProvisional(summary, ongoing) && (
            <span className="chip plain">provisional</span>
          )}
        </div>
      )}
      {state === 'error' && (
        <button className="secondary" onClick={refreshCierre}>
          Reintentar
        </button>
      )}
      {!marcadas && (
        <p className="hint">
          Marca como «Apartado para impuestos» la cuenta o el apartado donde
          guardas para el SAT.
        </p>
      )}
    </section>
  )
}

type Cambio = (f: Datos) => Datos

const nueva = (): DatosCuenta => ({ nombre: '', institucion: '', tipo: 'cuenta' })

function CuentaDialog({
  finanzas,
  cuenta,
  store,
  close,
  borrada,
}: {
  finanzas: Datos
  cuenta: Cuenta | null
  store: (cambio: Cambio) => Promise<void>
  close: () => void
  // Another session deleted the account being edited.
  borrada: (aviso: string) => Promise<void>
}) {
  const [datos, setDatos] = useState<DatosCuenta>(() =>
    cuenta
      ? {
          nombre: cuenta.nombre,
          institucion: cuenta.institucion,
          tipo: cuenta.tipo,
          madre: cuenta.madre,
          impuestos: cuenta.impuestos,
        }
      : nueva(),
  )
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const madres = finanzas.cuentas.filter((c) => c.tipo === 'cuenta' && c.id !== cuenta?.id)
  const change = (patch: Partial<DatosCuenta>) => {
    setDatos((d) => ({ ...d, ...patch }))
    setError('')
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      // Validated against the stored data: errors come from these functions.
      const id = cuenta?.id ?? crypto.randomUUID()
      await store((f) => (cuenta ? editarCuenta(f, id, datos) : conCuenta(f, id, datos)))
      close()
    } catch (err) {
      if (err instanceof CuentaBorrada) return void (await borrada(err.message))
      setError(message(err))
      setBusy(false)
    }
  }
  return (
    <Modal title={cuenta ? 'Editar cuenta' : 'Agregar cuenta'} close={close} locked={busy}>
      <form onSubmit={submit}>
        <fieldset disabled={busy} className="fin-form">
          <label>
            Nombre
            <input
              maxLength={60}
              placeholder="Nu, BBVA nómina…"
              value={datos.nombre}
              onChange={(e) => change({ nombre: e.target.value })}
            />
          </label>
          <label>
            Institución (opcional)
            <input
              maxLength={60}
              value={datos.institucion}
              onChange={(e) => change({ institucion: e.target.value })}
            />
          </label>
          <div className="two">
            <label>
              Tipo
              <select
                value={datos.tipo}
                onChange={(e) => {
                  const tipo = e.target.value as DatosCuenta['tipo']
                  change({ tipo, madre: tipo === 'apartado' ? datos.madre : undefined })
                }}
              >
                <option value="cuenta">Cuenta</option>
                <option value="apartado">Apartado o cajita</option>
              </select>
            </label>
            {datos.tipo === 'apartado' && (
              <label>
                Cuenta madre (opcional)
                <select
                  value={datos.madre ?? ''}
                  onChange={(e) => change({ madre: e.target.value || undefined })}
                >
                  <option value="">Ninguna</option>
                  {madres.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.nombre}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <label className="check fin-check">
            <input
              type="checkbox"
              checked={!!datos.impuestos}
              onChange={(e) => change({ impuestos: e.target.checked || undefined })}
            />
            <span>
              Apartado para impuestos
              <small className="help">
                Lo que tienes aquí se compara con tu próximo pago al SAT.
              </small>
            </span>
          </label>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="actions">
            <button type="button" className="secondary" onClick={close}>
              Cancelar
            </button>
            <button className="primary">{cuenta ? 'Guardar cambios' : 'Agregar cuenta'}</button>
          </div>
        </fieldset>
      </form>
    </Modal>
  )
}

const APARTE =
  'Escribe el saldo disponible, sin contar tus cajitas o apartados; esos van aparte.'

function SaldosDialog({
  finanzas,
  store,
  close,
}: {
  finanzas: Datos
  store: (cambio: Cambio) => Promise<void>
  close: () => void
}) {
  const hoy = today()
  const [mes, setMes] = useState(hoy.slice(0, 7)),
    [montos, setMontos] = useState<Record<string, string>>({}),
    [errores, setErrores] = useState<Record<string, string>>({}),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const grupos = agrupar(finanzas.cuentas)
  const campoId = (c: Cuenta) => 'saldo-' + c.id
  async function submit(e: FormEvent) {
    e.preventDefault()
    // Each wrong amount is shown under its own field, naming the account,
    // and the first one gets the focus.
    const malos: Record<string, string> = {}
    for (const c of finanzas.cuentas) {
      const problema = saldoCuentaError(c.nombre, montos[c.id] ?? '')
      if (problema) malos[c.id] = problema
    }
    setErrores(malos)
    const primera = finanzas.cuentas.find((c) => malos[c.id])
    if (primera) {
      const input = document.getElementById(campoId(primera))
      input?.focus()
      input?.scrollIntoView({ block: 'center' })
      return
    }
    setBusy(true)
    setError('')
    try {
      await store((f) => conSaldos(f, mes, hoy, montos, hoy))
      close()
    } catch (err) {
      setError(message(err))
      setBusy(false)
    }
  }
  const campo = (c: Cuenta, madre: boolean) => {
    const ultimo = ultimoSaldo(c, mes)
    return (
      <label key={c.id}>
        <span>
          {c.nombre}
          {c.institucion && <small className="fin-inst"> · {c.institucion}</small>}
        </span>
        <input
          id={campoId(c)}
          inputMode="decimal"
          maxLength={24}
          placeholder={ultimo ? ultimo.monto : '0.00'}
          value={montos[c.id] ?? ''}
          aria-invalid={errores[c.id] ? true : undefined}
          aria-describedby={errores[c.id] ? campoId(c) + '-error' : undefined}
          onChange={(e) => {
            setMontos((m) => ({ ...m, [c.id]: e.target.value }))
            setErrores(({ [c.id]: _, ...resto }) => resto)
            setError('')
          }}
        />
        {errores[c.id] && (
          <small className="error field-error" id={campoId(c) + '-error'}>
            {errores[c.id]}
          </small>
        )}
        {madre && <small className="help">{APARTE}</small>}
        <small className="help">
          {ultimo
            ? 'Último: ' + mxn(units(ultimo.monto)) + ' de ' + monthLabel(ultimo.mes)
            : 'Sin saldo todavía'}
        </small>
      </label>
    )
  }
  return (
    <Modal title="Actualizar saldos" close={close} locked={busy}>
      <form onSubmit={submit}>
        <fieldset disabled={busy} className="fin-form">
          <p className="hint">
            Escribe el saldo que ves en la app de tu banco. Deja vacío lo que no
            cambió. Se guarda un saldo por cuenta por mes.
          </p>
          <label>
            Mes del saldo
            <input
              type="month"
              max={hoy.slice(0, 7)}
              value={mes}
              onChange={(e) => {
                setMes(e.target.value)
                setError('')
              }}
            />
          </label>
          {grupos.map(({ cuenta, apartados }) => (
            <div className="fin-grupo" key={cuenta.id}>
              {campo(cuenta, apartados.length > 0)}
              {apartados.map((a) => campo(a, false))}
            </div>
          ))}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="actions">
            <button type="button" className="secondary" onClick={close}>
              Cancelar
            </button>
            <button className="primary">Guardar saldos</button>
          </div>
        </fieldset>
      </form>
    </Modal>
  )
}

export function Finanzas({
  settings,
  saved,
}: {
  settings: Settings
  saved: (s: Settings) => void
}) {
  const finanzas = settings.finanzas
  const mes = today().slice(0, 7)
  const [editing, setEditing] = useState<Cuenta | 'nueva' | null>(null),
    [saldos, setSaldos] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const r = resumen(finanzas, mes)
  const serie = evolucion(finanzas, desdePrimerSaldo(finanzas, lastMonths(mes, 12)))
  // Each change is applied to the finanzas stored now (see `saveFinanzas`).
  async function store(cambio: Cambio) {
    saved(await saveFinanzas(cambio))
  }
  // The account was deleted in another session: close the form, reload the
  // list and say so.
  async function borrada(aviso: string) {
    setEditing(null)
    setError('')
    try {
      saved(await loadSettings())
      setError(aviso)
    } catch (e) {
      setError('Esta cuenta se borró en otra sesión. No pude actualizar la lista: ' + message(e))
    }
  }
  async function borrar(c: Cuenta, apartados: number) {
    if (
      !window.confirm(
        `¿Borrar ${c.nombre}? También se borra su historial de saldos.` +
          (apartados ? ' Sus apartados se quedan, sin cuenta madre.' : ''),
      )
    )
      return
    setBusy(true)
    setError('')
    try {
      await store((f) => sinCuenta(f, c.id))
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  const fila = (c: Cuenta, apartados: number) => {
    const ultimo = ultimoSaldo(c, mes)
    return (
      <div className="fin-row">
        <div className="fin-name">
          <b>{c.nombre}</b>
          <small>
            {c.institucion && c.institucion + ' · '}
            {ultimo
              ? monthLabel(ultimo.mes) + ', capturado el ' + fullDate(ultimo.fecha)
              : 'Sin saldo todavía'}
          </small>
          {(c.tipo === 'apartado' || c.impuestos) && (
            <span className="fin-chips">
              {c.tipo === 'apartado' && <span className="chip brand">Apartado</span>}
              {c.impuestos && <span className="chip good">Para impuestos</span>}
            </span>
          )}
        </div>
        <b className="fin-saldo num">{ultimo ? mxn(units(ultimo.monto)) : '—'}</b>
        <div className="fin-actions">
          <button
            className="icon"
            aria-label={'Editar ' + c.nombre}
            title="Editar"
            disabled={busy}
            onClick={() => setEditing(c)}
          >
            <Pencil size={16} />
          </button>
          <button
            className="icon"
            aria-label={'Borrar ' + c.nombre}
            title="Borrar"
            disabled={busy}
            onClick={() => void borrar(c, apartados)}
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>
    )
  }
  return (
    <div className="finanzas">
      <div className="page-title fin-title">
        <h1>Finanzas</h1>
        {finanzas.cuentas.length > 0 && (
          <button className="primary" disabled={busy} onClick={() => setSaldos(true)}>
            <RefreshCw size={16} />
            Actualizar saldos
          </button>
        )}
      </div>
      <p className="hint fin-ayuda">
        Escribe el saldo que ves en la app de tu banco. miconta no se conecta a
        tus bancos ni te pide tus claves. Solo pesos mexicanos por ahora.
      </p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {finanzas.cuentas.length === 0 ? (
        <section className="card empty">
          <span className="empty-icon">
            <Wallet size={30} />
          </span>
          <h3>Agrega tu primera cuenta</h3>
          <p>
            Tus cuentas de banco y tus apartados o cajitas, con el saldo que
            ves en cada una.
          </p>
          <button className="primary" onClick={() => setEditing('nueva')}>
            <Plus size={16} />
            Agregar cuenta
          </button>
        </section>
      ) : (
        <div className="fin-grid">
          <section className="card fin-card" aria-labelledby="fin-total">
            <h2 id="fin-total">
              <Wallet size={18} />
              Total
            </h2>
            <div className="fin-amount num">{mxn(r.total)}</div>
            <p className="fin-line">{monthLabel(mes)}</p>
            {r.sinSaldo > 0 && (
              <p className="hint">{cuentas(r.sinSaldo)} sin saldo todavía</p>
            )}
          </section>
          <section className="card fin-card" aria-labelledby="fin-apartados">
            <h2 id="fin-apartados">
              <PiggyBank size={18} />
              En apartados
            </h2>
            <div className="fin-amount num">{mxn(r.apartados)}</div>
            <p className="fin-line">Cajitas y apartados, ya incluidos en el total</p>
          </section>
          <ImpuestosCard settings={settings} impuestos={r.impuestos} />
          <section className="card fin-wide" aria-labelledby="fin-evolucion">
            <h2 id="fin-evolucion">Evolución del total</h2>
            <p className="sub">Hasta 12 meses; en un mes sin saldo se usa el último de cada cuenta</p>
            {serie.length ? (
              <Suspense fallback={<div className="g-skel tall" />}>
                <Evolucion data={serie.map((s) => ({ mes: s.mes, total: pesos(s.total) }))} />
              </Suspense>
            ) : (
              <p className="quiet">Aún no hay saldos. Usa «Actualizar saldos».</p>
            )}
          </section>
          <section className="card fin-wide" aria-labelledby="fin-cuentas">
            <div className="fin-head">
              <h2 id="fin-cuentas">Cuentas</h2>
              <button className="secondary" disabled={busy} onClick={() => setEditing('nueva')}>
                <Plus size={16} />
                Agregar cuenta
              </button>
            </div>
            <ul className="fin-list">
              {agrupar(finanzas.cuentas).map(({ cuenta, apartados }) => (
                <li key={cuenta.id}>
                  {fila(cuenta, apartados.length)}
                  {apartados.length > 0 && (
                    <ul className="fin-sub">
                      {apartados.map((a) => (
                        <li key={a.id}>{fila(a, 0)}</li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
      <Movimientos settings={settings} saved={saved} />
      {editing && (
        <CuentaDialog
          finanzas={finanzas}
          cuenta={editing === 'nueva' ? null : editing}
          store={store}
          close={() => setEditing(null)}
          borrada={borrada}
        />
      )}
      {saldos && (
        <SaldosDialog finanzas={finanzas} store={store} close={() => setSaldos(false)} />
      )}
    </div>
  )
}
