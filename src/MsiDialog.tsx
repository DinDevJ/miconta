import { useState, type FormEvent } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { CamposMeses } from './AMeses'
import { montoEditable } from './cajitas'
import {
  CuentaBorrada,
  guardarMsi,
  msiError,
  normalizarMonto,
  sinMsi,
  type Cuenta,
  type Finanzas as Datos,
  type Msi,
} from './finanzas'
import { aCentavos } from './flujo'
import { Modal } from './ImportDialog'
import { avisosParaMsi, costoMsi, estadoMsi, primerMesPropuesto, ultimoCorte } from './deuda'
import { MENSUALIDAD_OBLIGATORIA } from './finanzas'
import { mesesDelPlan, planDeMsi, type PlanMeses } from './gastoMeses'
import { fechaLarga } from './inicio'
import { message, money, monthLabel, today } from './model'
import type { Movimiento } from './movimientos'

const mxn = (v: bigint) => money(aCentavos(v), 'MXN')

type DatosMsi = {
  tarjetaId: string
  concepto: string
  monto: string
  fecha: string
  primerMes: string
  movimientoId: string
  // Sin o con intereses, meses y mensualidad (`CamposMeses`).
  plan: PlanMeses
}

// Compras a meses de una tarjeta: la lista con lo que falta y el formulario
// para agregar o editar una, ligándola al aviso de la compra.
export function MsiDialog({
  tarjeta,
  finanzas,
  movimientos,
  store,
  close,
  borrada,
}: {
  tarjeta: Cuenta
  finanzas: Datos
  movimientos: Movimiento[]
  store: (cambio: (f: Datos) => Datos) => Promise<void>
  close: () => void
  // Otra sesión borró la tarjeta.
  borrada: (aviso: string) => Promise<void>
}) {
  const [editando, setEditando] = useState<Msi | 'nueva' | null>(null)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const hoy = today()
  const corte = ultimoCorte(tarjeta, hoy)
  const lista = tarjeta.msi ?? []

  async function guardar(cambio: (f: Datos) => Datos): Promise<boolean> {
    setBusy(true)
    setError('')
    try {
      await store(cambio)
      return true
    } catch (err) {
      if (err instanceof CuentaBorrada) await borrada(err.message)
      else setError(message(err))
      return false
    } finally {
      setBusy(false)
    }
  }
  async function borrar(m: Msi) {
    if (!window.confirm('¿Borrar la compra a meses «' + m.concepto + '»?')) return
    await guardar((f) => sinMsi(f, tarjeta.id, m.id))
  }

  if (editando) {
    return (
      <FormularioMsi
        tarjeta={tarjeta}
        finanzas={finanzas}
        movimientos={movimientos}
        msi={editando === 'nueva' ? null : editando}
        guardar={guardar}
        volver={() => {
          setEditando(null)
          setError('')
        }}
        busy={busy}
        error={error}
        setError={setError}
        close={close}
      />
    )
  }
  return (
    <Modal title={'Compras a meses · ' + tarjeta.nombre} close={close} locked={busy}>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {lista.length === 0 ? (
        <p className="quiet">Sin compras a meses en esta tarjeta.</p>
      ) : (
        <ul className="msi-lista">
          {lista.map((m) => {
            const e = estadoMsi(m, corte)
            const costo = costoMsi(m)
            return (
              <li key={m.id}>
                <div>
                  <b>{m.concepto}</b>
                  <span className="fin-line">
                    <span className="num">{mxn(e.mensualidad)}</span> al mes ·{' '}
                    {e.restantes === 0
                      ? 'Terminó en ' + monthLabel(e.termina)
                      : 'faltan ' + e.restantes + ' · termina en ' + monthLabel(e.termina)}
                  </span>
                  {m.intereses ? (
                    <>
                      <small className="help">
                        Con intereses · total {mxn(costo.total)} · intereses {mxn(costo.intereses)}
                      </small>
                      {e.restantes > 0 && (
                        <small className="help">
                          Faltan {mxn(e.porFacturar)} en mensualidades; de eso ~{mxn(e.interesesPorPagar)} son intereses
                        </small>
                      )}
                    </>
                  ) : (
                    <>
                      <small className="help">Sin intereses · precio {mxn(costo.total)}</small>
                      {e.restantes > 0 && <small className="help">Faltan {mxn(e.porFacturar)} en mensualidades</small>}
                    </>
                  )}
                </div>
                <div className="fin-actions">
                  <button
                    className="icon"
                    aria-label={'Editar ' + m.concepto}
                    title="Editar"
                    disabled={busy}
                    onClick={() => setEditando(m)}
                  >
                    <Pencil size={16} />
                  </button>
                  <button
                    className="icon"
                    aria-label={'Borrar ' + m.concepto}
                    title="Borrar"
                    disabled={busy}
                    onClick={() => void borrar(m)}
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      <div className="actions">
        <button className="primary" disabled={busy} onClick={() => setEditando('nueva')}>
          <Plus size={16} />
          Agregar compra a meses
        </button>
        <button className="secondary" disabled={busy} onClick={close}>
          Cerrar
        </button>
      </div>
    </Modal>
  )
}

// El formulario de una compra a meses: sin o con intereses (mismas reglas que
// «Agregar gasto»). Desde la lista de una tarjeta liga el aviso de la compra
// con «Aviso de esta compra». Con `movimiento` («Fue a meses» en el detalle de
// un gasto) queda ligada a ese gasto y precargada con él; si hay `tarjetas`
// para elegir (ninguna o varias posibles), pide la tarjeta. Si el dueño cambia
// la tarjeta de una compra guardada, se mueve (conserva su id).
export function FormularioMsi({
  tarjeta,
  tarjetas,
  finanzas,
  movimientos,
  msi,
  movimiento,
  guardar,
  volver,
  busy,
  error,
  setError,
  close,
}: {
  tarjeta: Cuenta | null
  tarjetas?: Cuenta[]
  finanzas: Datos
  movimientos: Movimiento[]
  msi: Msi | null
  movimiento?: Movimiento
  guardar: (cambio: (f: Datos) => Datos) => Promise<boolean>
  volver: () => void
  busy: boolean
  error: string
  setError: (e: string) => void
  close: () => void
}) {
  const [d, setD] = useState<DatosMsi>(() => {
    const fecha = msi?.fecha ?? movimiento?.fecha ?? today()
    return {
      tarjetaId: tarjeta?.id ?? '',
      concepto: msi?.concepto ?? movimiento?.comercio.trim().slice(0, 60) ?? '',
      monto: msi?.monto ?? (movimiento?.monto != null ? montoEditable(movimiento.monto) : ''),
      fecha,
      primerMes: msi?.primerMes ?? (tarjeta ? primerMesPropuesto(tarjeta, fecha) : fecha.slice(0, 7)),
      movimientoId: msi?.movimientoId ?? movimiento?.id ?? '',
      plan: msi ? planDeMsi(msi) : { tipo: 'sin', meses: '', otro: '', mensualidad: '' },
    }
  })
  const [idNuevo] = useState(() => crypto.randomUUID())
  const elegida = (tarjetas ?? finanzas.cuentas).find((c) => c.id === d.tarjetaId) ?? null
  const cambiar = (patch: Partial<DatosMsi>) => {
    setD((x) => ({ ...x, ...patch }))
    setError('')
  }
  // Los avisos ya ligados a otras compras no se ofrecen; el ligado a esta sí.
  const otros = new Set(
    (elegida?.msi ?? []).flatMap((m) => (m.id !== msi?.id && m.movimientoId ? [m.movimientoId] : [])),
  )
  const candidatos = elegida && !movimiento ? avisosParaMsi(elegida, finanzas.cuentas, movimientos, d.fecha, d.monto, otros) : []
  // El aviso ya ligado sigue visible aunque la fecha o el monto cambien.
  const ligado = movimientos.find((m) => m.id === d.movimientoId)
  const opciones = ligado && !candidatos.some((m) => m.id === ligado.id) ? [ligado, ...candidatos] : candidatos
  const datos = (): Omit<Msi, 'id'> => {
    const mensualidad = normalizarMonto(d.plan.mensualidad)
    return {
      concepto: d.concepto,
      monto: d.monto,
      meses: mesesDelPlan(d.plan) ?? 0,
      fecha: d.fecha,
      primerMes: d.primerMes,
      ...(d.movimientoId ? { movimientoId: d.movimientoId } : {}),
      // Vacía: sin intereses, la app divide el monto entre los meses (al editar, se quita).
      ...(mensualidad ? { mensualidad } : {}),
      ...(d.plan.tipo === 'con' ? { intereses: true as const } : {}),
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!elegida) return setError('Elige la tarjeta de esta compra.')
    const invalido =
      d.plan.tipo === 'con' && !normalizarMonto(d.plan.mensualidad)
        ? MENSUALIDAD_OBLIGATORIA
        : msiError({ ...datos(), monto: normalizarMonto(d.monto) })
    if (invalido) return setError(invalido)
    // Sobre lo guardado y sin duplicar: si el dueño cambió la tarjeta, se
    // mueve; una compra ya ligada a este aviso (otra pestaña, un reintento) se
    // actualiza en lugar de agregar otra (`guardarMsi`). El id nuevo es el
    // mismo en cada intento de este formulario: reintentar no agrega otra.
    const cambio = (f: Datos) => guardarMsi(f, elegida.id, msi?.id ?? null, datos(), idNuevo)
    if (await guardar(cambio)) volver()
  }
  const opcionTarjeta = (c: Cuenta) => c.nombre + (c.terminacion ? ' · ••' + c.terminacion : '')
  return (
    <Modal title={msi ? 'Editar compra a meses' : 'Agregar compra a meses'} close={close} locked={busy}>
      <form onSubmit={submit}>
        <fieldset disabled={busy} className="fin-form">
          {movimiento && (
            <p className="hint">
              Ligada a: {fechaLarga(movimiento.fecha)} · {movimiento.comercio || 'Sin comercio'} ·{' '}
              {movimiento.monto === null ? '—' : mxn(movimiento.monto)}
            </p>
          )}
          {tarjetas && (
            <label>
              Tarjeta
              <select
                value={d.tarjetaId}
                onChange={(e) => {
                  const t = tarjetas.find((c) => c.id === e.target.value)
                  cambiar({ tarjetaId: e.target.value, ...(t && d.fecha ? { primerMes: primerMesPropuesto(t, d.fecha) } : {}) })
                }}
              >
                <option value="">Elige…</option>
                {tarjetas.map((c) => (
                  <option key={c.id} value={c.id}>
                    {opcionTarjeta(c)}
                  </option>
                ))}
              </select>
              {tarjetas.length > 1 && !tarjeta && (
                <small className="help">No sé con cuál de tus tarjetas fue: elígela.</small>
              )}
            </label>
          )}
          <label>
            Concepto
            <input
              maxLength={60}
              placeholder="Laptop, refrigerador…"
              value={d.concepto}
              onChange={(e) => cambiar({ concepto: e.target.value })}
            />
          </label>
          <label>
            Precio de la compra (MXN)
            <input
              inputMode="decimal"
              placeholder="12,000.00"
              value={d.monto}
              onChange={(e) => cambiar({ monto: e.target.value })}
            />
          </label>
          <CamposMeses
            id="msi"
            leyenda="Intereses"
            plan={d.plan}
            cambiar={(p) => cambiar({ plan: { ...d.plan, ...p } })}
            monto={d.monto}
            conContado={false}
          />
          <label>
            Fecha de compra
            <input
              type="date"
              value={d.fecha}
              onChange={(e) =>
                cambiar({
                  fecha: e.target.value,
                  primerMes: e.target.value && elegida ? primerMesPropuesto(elegida, e.target.value) : d.primerMes,
                })
              }
            />
          </label>
          <label>
            Primer mes de cobro
            <input type="month" value={d.primerMes} onChange={(e) => cambiar({ primerMes: e.target.value })} />
            <small className="help">El mes del corte que cobra la primera mensualidad.</small>
          </label>
          {!movimiento && (
            <label>
              Aviso de esta compra (opcional)
              <select value={d.movimientoId} onChange={(e) => cambiar({ movimientoId: e.target.value })}>
                <option value="">Sin ligar</option>
                {opciones.map((m) => (
                  <option key={m.id} value={m.id}>
                    {fechaLarga(m.fecha)} · {m.comercio || 'Sin comercio'} · {m.monto === null ? '—' : mxn(m.monto)}
                  </option>
                ))}
              </select>
              <small className="help">Liga el aviso para que no se cuente completo en lo que pagas este mes.</small>
            </label>
          )}
          {error && (
            <p role="alert" className="error field-error">
              {error}
            </p>
          )}
          <div className="actions">
            <button type="submit" className="primary">
              Guardar
            </button>
            <button type="button" className="secondary" onClick={volver}>
              Cancelar
            </button>
          </div>
        </fieldset>
      </form>
    </Modal>
  )
}
