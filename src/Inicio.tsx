import { lazy, Suspense, useEffect, useState } from 'react'
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Check,
  ChevronRight,
  CircleDollarSign,
  Clock,
  Landmark,
  X,
} from 'lucide-react'
import { listSince, sessionMissing } from './api'
import { BotonAgregarGasto, useAgregarGasto } from './AgregarGasto'
import { refreshCierre } from './Cierre'
import { comprobantes, foreignNote } from './extranjero'
import {
  aCentavos,
  conLibro,
  flujoAcumulado,
  flujoLibre,
  flujoSerie,
  flujoTono,
} from './flujo'
import {
  dueLabel,
  favorSiguiente,
  formaPagoSat,
  recordatorioCeros,
  pendientesSat,
  fullDate,
  lastMonths,
  leftOutNote,
  monthSeries,
  orZero,
  paymentLabel,
  paymentTone,
  pesos,
  platformSplit,
  recent,
  setupSteps,
} from './inicio'
import {
  dateLabel,
  isCancelled,
  message,
  money,
  monthLabel,
  partyName,
  today,
  totals,
  units,
  type Entry,
} from './model'
import { esProvisional, moneyOr } from './saldo'
import type { Settings } from './settings'
import { initials, type View } from './Shell'
import { useFlujo } from './useFlujo'
import { useProximoPago } from './useProximoPago'
import { useMovimientosRecientes } from './useMovimientos'
import { TarjetasLista } from './Finanzas'
import { pagosAlDia, pagosParaElMes, proximosPagos } from './tarjetas'
import { pagosVisibles } from './sobres'
import { PorPagarMes } from './DeboCard'
import { MetasInicio } from './Metas'

const VentasCompras = lazy(() =>
  import('./Graficas').then((m) => ({ default: m.VentasCompras })),
)
const Plataformas = lazy(() =>
  import('./Graficas').then((m) => ({ default: m.Plataformas })),
)
const FlujoMeses = lazy(() =>
  import('./Graficas').then((m) => ({ default: m.FlujoMeses })),
)

const HIDE_KEY = 'miconta-ocultar-pasos'
function readHidden() {
  try {
    return localStorage.getItem(HIDE_KEY) === '1'
  } catch {
    return false
  }
}

const monthName = (m: string) => monthLabel(m).split(' de ')[0]
const mayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)
const comprobantesTexto = (rows: Entry[]) => {
  const n = comprobantes(rows)
  return n + ' ' + (n === 1 ? 'comprobante' : 'comprobantes')
}

function PagoCard({
  settings,
  openCierre,
}: {
  settings: Settings
  openCierre: (month: string) => void
}) {
  const { month, state, receipt, summary, beforeAlta, ongoing, left, reason } =
    useProximoPago(settings)
  // Mientras calcula sigue la tarjeta grande con «Calculando…» (igual que
  // cuando carga la configuración): cambia de forma a lo más una vez.
  const resico = settings.regimen === '626'
  if (
    formaPagoSat({ reason, beforeAlta, left, resico, summary }) === 'alCorriente'
  ) {
    const favor = favorSiguiente(summary.parts)
    const provisional = esProvisional(summary, ongoing)
    const mes = mayuscula(monthName(month))
    const ceros = recordatorioCeros(month, receipt, {
      paid: summary.paid,
      declared: summary.declared,
      provisional,
      total: summary.total,
    })
    return (
      <section className="card sat-al-corriente" aria-labelledby="pago-titulo">
        <span className="sat-ok-ico" aria-hidden="true">
          <Check size={18} />
        </span>
        <div className="sat-ok-texto">
          <h2 id="pago-titulo">Estás al corriente con el SAT</h2>
          <p>
            {summary.paid ? (
              <>
                {mes} pagado el {fullDate(summary.paidOn)}
              </>
            ) : summary.declared && !provisional ? (
              <>{mes} declarado en ceros</>
            ) : (
              <>
                {mes}:{' '}
                <span className="num">{moneyOr(summary.total, '—')}</span> por pagar
                {provisional && ' por ahora'}
                {provisional && <span className="chip plain">provisional</span>}
              </>
            )}
          </p>
          {ceros && <p className="sat-ok-favor">{ceros}</p>}
          {favor && <p className="sat-ok-favor num">{favor}</p>}
          {pendientesSat(summary.parts).map((t) => (
            <p key={t} className="sat-ok-favor">
              {mayuscula(t)}
            </p>
          ))}
        </div>
        <button className="text-btn sat-ok-ver" onClick={() => openCierre(month)}>
          Ver cierre
          <ChevronRight size={14} />
        </button>
      </section>
    )
  }
  return (
    <section className="card hero-pago" aria-labelledby="pago-titulo">
      <h2 id="pago-titulo" className="hero-label">
        <Landmark size={18} />
        Tu próximo pago al SAT · {monthName(month)}
        {ongoing && <span className="hero-tag">en curso · provisional</span>}
      </h2>
      <div className="hero-amount num">
        {reason ? '—' : moneyOr(summary.total, '—')}
      </div>
      {!beforeAlta && (
        <span className="hero-due">
          {summary.paid ? (
            <>
              <Check size={14} />
              Pagado el {fullDate(summary.paidOn)}
            </>
          ) : (
            <>
              <Clock size={14} />
              Vence el {dueLabel(month, receipt)}
              {' · '}
              {left > 1
                ? 'faltan ' + left + ' días'
                : left === 1
                  ? 'falta 1 día'
                  : left === 0
                    ? 'vence hoy'
                    : 'venció hace ' + -left + (left === -1 ? ' día' : ' días')}
              {summary.paidIncomplete && (
                <>
                  {' · '}
                  Falta la fecha o el folio del pago
                </>
              )}
            </>
          )}
        </span>
      )}
      {reason ? (
        <p className="hero-note" role={state === 'error' ? 'alert' : undefined}>
          {reason}
        </p>
      ) : (
        <>
          <div className="hero-split">
            <div>
              <small>IVA</small>
              <strong className="num">{moneyOr(summary.vat, 'Pendiente')}</strong>
            </div>
            <div>
              <small>ISR RESICO</small>
              <strong className="num">{moneyOr(summary.isr, '—')}</strong>
            </div>
          </div>
          {summary.parts.length > 0 && (
            <p className="hero-note">{summary.parts.join(' · ')}</p>
          )}
        </>
      )}
      {state === 'error' && !beforeAlta ? (
        <button className="hero-btn" onClick={refreshCierre}>
          Reintentar
        </button>
      ) : (
        <button className="hero-btn" onClick={() => openCierre(month)}>
          Ver cierre
        </button>
      )}
    </section>
  )
}

// Cards to pay soon, from the phone notices; only when there is a card.
// `recarga` sube tras anotar un gasto desde Inicio: los avisos se vuelven a leer.
function TarjetasInicio({ settings, recarga }: { settings: Settings; recarga: number }) {
  const hay = settings.finanzas.cuentas.some(
    (c) => c.tipo === 'tarjeta' && c.corte !== undefined && c.limite !== undefined,
  )
  return hay ? <TarjetasPagos settings={settings} recarga={recarga} /> : null
}

function TarjetasPagos({ settings, recarga }: { settings: Settings; recarga: number }) {
  const hoy = today()
  const { state, error, movimientos, recargar } = useMovimientosRecientes(hoy.slice(0, 7), settings)
  useEffect(() => {
    if (recarga > 0) recargar()
    // Solo al cambiar la señal: `recargar` es una función nueva en cada render.
  }, [recarga])
  // Without every notice loaded there is no amount (never "~$0.00"): the
  // loading or error message comes from `PorPagarMes`.
  const cuentas = settings.finanzas.cuentas
  // Una tarjeta vencida sin pagar sigue con su pago vencido (`pagosAlDia`).
  const proximos = pagosAlDia(proximosPagos(cuentas, movimientos, hoy), cuentas, movimientos, hoy)
  const pagos = pagosVisibles(proximos, state)
  // «Por pagar en <mes>» cuenta el pago siguiente de una tarjeta ya pagada.
  const delMes = pagosVisibles(pagosParaElMes(proximos, cuentas, movimientos, hoy), state)
  return (
    <section className="card fin-card tarjetas-inicio" aria-labelledby="inicio-tarjetas">
      <h2 id="inicio-tarjetas">Tarjetas por pagar</h2>
      <PorPagarMes pagos={delMes} hoy={hoy} carga={{ state, error }} reintentar={recargar} />
      <TarjetasLista pagos={pagos} />
    </section>
  )
}

function SetupCard({
  settings,
  openSettings,
}: {
  settings: Settings
  openSettings: () => void
}) {
  const [hidden, setHidden] = useState(readHidden)
  const steps = setupSteps(settings)
  const required = steps.filter((s) => !s.optional)
  if (hidden || required.every((s) => s.done)) return null
  const done = steps.filter((s) => s.done).length
  return (
    <section className="card setup" aria-labelledby="pasos-titulo">
      <div className="setup-head">
        <h2 id="pasos-titulo">Termina de configurar tu cuenta</h2>
        <button
          className="text-btn"
          onClick={() => {
            try {
              localStorage.setItem(HIDE_KEY, '1')
            } catch {
              // Sin almacenamiento se oculta solo en esta sesión.
            }
            setHidden(true)
          }}
        >
          <X size={14} />
          Ocultar
        </button>
      </div>
      <p className="sub">
        {done} de {steps.length} listos
      </p>
      <div className="setup-bar" aria-hidden="true">
        <i style={{ width: (done * 100) / steps.length + '%' }} />
      </div>
      <ol className="steps">
        {steps.map((s) => (
          <li key={s.id} className={s.done ? 'done' : undefined}>
            <button onClick={openSettings}>
              <span className="dot" aria-hidden="true">
                {s.done && <Check size={13} />}
              </span>
              <span>
                {s.label}
                {s.optional && <small className="chip brand">Opcional</small>}
              </span>
              <span className="go">
                {s.done ? 'Listo' : 'Completar'}
                <ChevronRight size={14} />
              </span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  )
}

const mxn = (v: bigint) => money(aCentavos(v), 'MXN')

// Money that stayed after paying suppliers, foreign services and the SAT,
// on a cash basis. The selected month's invoices come from the ledger.
function FlujoCard({
  month,
  rows,
  ready,
  error,
  reload,
}: {
  month: string
  rows: Entry[]
  ready: boolean
  error: string
  reload: number
}) {
  const flujo = useFlujo(month, reload)
  const months = lastMonths(month, 6)
  const data =
    ready && flujo.state === 'listo'
      ? (() => {
          const all = conLibro(flujo.rows, month, rows)
          return {
            mes: flujoLibre(all, flujo.receipts, month),
            acumulado: flujoAcumulado(all, flujo.receipts, month),
            serie: flujoSerie(all, flujo.receipts, months),
            enGrafica: months.reduce(
              (n, m) => n + flujoLibre(all, flujo.receipts, m).excluded,
              0,
            ),
          }
        })()
      : null
  const failed = flujo.state === 'error' ? flujo.error : error
  const tono = data ? flujoTono(data.mes) : null
  const desde = month.slice(5) === '01' ? 'enero' : 'enero a ' + monthName(month)
  return (
    <section className="card flujo-card" aria-labelledby="flujo-titulo">
      <div className="flujo-head">
        <h2 id="flujo-titulo">
          <Banknote size={18} />
          Flujo libre real
        </h2>
        {tono && (
          <span
            className={
              'chip ' + (tono === 'negativo' ? 'bad' : tono === 'positivo' ? 'good' : 'plain')
            }
          >
            {tono === 'negativo' ? 'Negativo' : tono === 'positivo' ? 'Positivo' : 'Sin movimientos'}
          </span>
        )}
      </div>
      <p className="sub">
        {monthLabel(month)} · lo que te quedó después de pagar, en MXN
      </p>
      {failed ? (
        <div className="g-error">
          <p role="alert">{failed}</p>
          {flujo.state === 'error' && (
            <button className="secondary" onClick={flujo.retry}>
              Reintentar
            </button>
          )}
        </div>
      ) : !data ? (
        <div className="g-skel tall" role="status" aria-label="Calculando flujo libre" />
      ) : (
        <div className="flujo-body">
          <div className="flujo-text">
            <div className="flujo-amount num">{mxn(data.mes.libre)}</div>
            <p className="flujo-calc num">
              Cobrado {mxn(data.mes.cobrado)} − Proveedores{' '}
              {mxn(data.mes.proveedores)} − Extranjero{' '}
              {mxn(data.mes.extranjeros)} − SAT{' '}
              {mxn(data.mes.sat)}
            </p>
            <p className="flujo-year">
              Acumulado de {desde} de {month.slice(0, 4)}:{' '}
              <b className="num">{mxn(data.acumulado.libre)}</b>
            </p>
            {[
              ...leftOutNote(data.mes.excluded, 0),
              ...(data.acumulado.excluded > data.mes.excluded
                ? leftOutNote(data.acumulado.excluded, 0).map(
                    (n) => n + ' en el acumulado',
                  )
                : []),
              ...(data.enGrafica > data.mes.excluded
                ? leftOutNote(data.enGrafica, 0).map((n) => n + ' en la gráfica')
                : []),
            ].map((n) => (
              <p className="hint" key={n}>
                {n}
              </p>
            ))}
          </div>
          <Suspense fallback={<div className="g-skel tall" />}>
            <FlujoMeses
              data={data.serie.map((s) => ({ mes: s.month, libre: pesos(s.libre) }))}
            />
          </Suspense>
        </div>
      )}
    </section>
  )
}

// Sales and purchases of the 5 previous months come from the server; the
// selected month uses the ledger's rows, so edits show right away.
function useSeries(month: string, rows: Entry[], ready: boolean, reload: number) {
  const months = lastMonths(month, 6)
  const [prev, setPrev] = useState<{ key: string; rows: Entry[] } | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const key = month + '|' + reload + '|' + retry
  useEffect(() => {
    let active = true
    setError('')
    listSince(months[0], months[4])
      .then((r) => active && setPrev({ key, rows: r }))
      .catch((e) => {
        if (active && !sessionMissing(e)) setError(message(e))
      })
    return () => {
      active = false
    }
  }, [key])
  const loaded = ready && prev?.key === key
  return {
    error,
    retry: () => setRetry((n) => n + 1),
    data: loaded ? monthSeries([...prev.rows, ...rows], months) : null,
  }
}

export function Inicio({
  name,
  month,
  rows,
  ready,
  error,
  reload,
  settings,
  settingsState,
  retrySettings,
  ventas,
  compras,
  porCobrar,
  select,
  selectView,
  openSettings,
  openCierre,
}: {
  name: string
  month: string
  rows: Entry[]
  ready: boolean
  error: string
  reload: number
  settings: Settings
  settingsState: 'cargando' | 'listo' | 'error'
  retrySettings: () => void
  ventas: Entry[]
  compras: Entry[]
  porCobrar: Entry[]
  select: (e: Entry) => void
  selectView: (v: View) => void
  openSettings: () => void
  openCierre: (month: string) => void
}) {
  const series = useSeries(month, rows, ready, reload)
  // «Agregar gasto» rápido (lo del día, sin ir a Finanzas): solo con la
  // configuración cargada y alguna tarjeta o cuenta. Al cerrar con algo
  // anotado, «Tarjetas por pagar» vuelve a leer los avisos.
  const [gastosAnotados, setGastosAnotados] = useState(0)
  const agregar = useAgregarGasto(settings.finanzas.cuentas, () => setGastosAnotados((n) => n + 1))
  const conGasto = settingsState === 'listo' && agregar.puede
  const platforms = ready ? platformSplit(rows) : null
  const stats: {
    label: View
    icon: typeof ArrowUpRight
    tone: string
    list: Entry[]
  }[] = [
    { label: 'Ventas', icon: ArrowUpRight, tone: 'ventas', list: ventas },
    { label: 'Compras', icon: ArrowDownLeft, tone: 'compras', list: compras },
    { label: 'Por cobrar', icon: CircleDollarSign, tone: 'cobrar', list: porCobrar },
  ]
  return (
    <div className="inicio">
      <div className="inicio-head">
        <p className="saludo">
          <b>Hola{name ? ', ' + name.split(/\s+/)[0] : ''}</b>
          Así va tu negocio en {monthLabel(month)}
        </p>
        {conGasto && <BotonAgregarGasto abrir={agregar.abrir} />}
      </div>
      {conGasto && agregar.aviso && (
        <p role="status" className="notice">
          {agregar.aviso.texto}
        </p>
      )}
      <div className="inicio-grid">
        {settingsState === 'listo' ? (
          <>
            <PagoCard settings={settings} openCierre={openCierre} />
            <SetupCard settings={settings} openSettings={openSettings} />
            <TarjetasInicio settings={settings} recarga={gastosAnotados} />
            {/* Debajo de la tarjeta del SAT: no la mueve ni la tapa. */}
            <MetasInicio settings={settings} verTodas={() => selectView('Metas')} />
          </>
        ) : (
          <section className="card hero-pago">
            <h2 className="hero-label">
              <Landmark size={18} />
              Tu próximo pago al SAT
            </h2>
            <div className="hero-amount num">—</div>
            {settingsState === 'cargando' ? (
              <p className="hero-note" role="status">
                Cargando configuración…
              </p>
            ) : (
              <>
                <p className="hero-note" role="alert">
                  No se pudo cargar la configuración.
                </p>
                <button className="hero-btn" onClick={retrySettings}>
                  Reintentar
                </button>
              </>
            )}
          </section>
        )}
        {stats.map(({ label, icon: Icon, tone, list }) => (
          <button
            key={label}
            className={'card stat ' + tone}
            onClick={() => selectView(label)}
          >
            <span className="stat-head">
              <span className="stat-ico" aria-hidden="true">
                <Icon size={18} />
              </span>
              {label}
            </span>
            <span className="stat-val num">
              {!ready
                ? '—'
                : orZero(totals(list)).map((v) => <span key={v}>{v}</span>)}
            </span>
            <span className="chip brand">
              {ready ? comprobantesTexto(list) : 'Cargando'}
            </span>
            {ready && label === 'Compras' && foreignNote(list) && (
              <span className="foreign-note">{foreignNote(list)}</span>
            )}
          </button>
        ))}
        <section className="card chart-card" aria-labelledby="vc-titulo">
          <h2 id="vc-titulo">Ventas y compras</h2>
          <p className="sub">Últimos 6 meses, montos sin IVA en MXN</p>
          {series.error || error ? (
            <div className="g-error">
              <p role="alert">{series.error || error}</p>
              {series.error && (
                <button className="secondary" onClick={series.retry}>
                  Volver a intentar
                </button>
              )}
            </div>
          ) : series.data ? (
            <>
              <Suspense fallback={<div className="g-skel tall" />}>
                <VentasCompras data={series.data.series} />
              </Suspense>
              {leftOutNote(series.data.excluded, series.data.pending).map((n) => (
                <p className="hint" key={n}>
                  {n}
                </p>
              ))}
            </>
          ) : (
            <div className="g-skel tall" role="status" aria-label="Cargando gráfica" />
          )}
        </section>
        <section className="card plat-card" aria-labelledby="plat-titulo">
          <h2 id="plat-titulo">Ventas por plataforma</h2>
          <p className="sub">{monthLabel(month)} · sin IVA en MXN</p>
          {!platforms ? (
            <div className="g-skel" />
          ) : (
            <>
              {platforms.platforms.length ? (
                <Suspense fallback={<div className="g-skel" />}>
                  <Plataformas data={platforms.platforms} />
                </Suspense>
              ) : (
                <p className="quiet">Sin ventas este mes.</p>
              )}
              {leftOutNote(platforms.excluded, platforms.pending).map((n) => (
                <p className="hint g-note" key={n}>
                  {n}
                </p>
              ))}
            </>
          )}
        </section>
        <FlujoCard
          month={month}
          rows={rows}
          ready={ready}
          error={error}
          reload={reload}
        />
        <section className="card recent-card" aria-labelledby="mov-titulo">
          <div className="recent-head">
            <h2 id="mov-titulo">Movimientos recientes</h2>
            <button className="text-btn" onClick={() => selectView('Libro mensual')}>
              Ver todas
              <ChevronRight size={14} />
            </button>
          </div>
          {!ready ? (
            <p className="quiet" role="status">
              Cargando facturas…
            </p>
          ) : rows.length === 0 ? (
            <p className="quiet">Sin facturas este mes.</p>
          ) : (
            <ul className="movs">
              {recent(rows, 5).map((e) => {
                const income =
                  e.direction === 'venta' && e.details.cfdiType !== 'E'
                return (
                  <li key={e.id} className={isCancelled(e) ? 'cancelled' : undefined}>
                    <button onClick={() => select(e)}>
                      <span
                        className={'av ' + (e.direction === 'venta' ? 'in' : '')}
                        aria-hidden="true"
                      >
                        {initials(partyName(e))}
                      </span>
                      <span className="mov-text">
                        <b className="party">{partyName(e)}</b>
                        <small>
                          {dateLabel(e.issued)} ·{' '}
                          {e.direction === 'venta' ? 'Venta' : 'Compra'}{' '}
                          <span className={'chip ' + paymentTone(e)}>
                            {isCancelled(e) ? 'Cancelada' : paymentLabel(e)}
                          </span>
                        </small>
                      </span>
                      <span className={'amount num' + (income ? ' in' : '')}>
                        {income ? '+' : ''}
                        {money(
                          units(e.details.total) *
                            (e.details.cfdiType === 'E' ? -1n : 1n),
                          e.details.currency,
                        )}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>
      {conGasto && agregar.dialogo}
    </div>
  )
}
