import { useState, type FormEvent } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import {
  conMsi,
  CuentaBorrada,
  msiError,
  normalizarMonto,
  sinMsi,
  type Cuenta,
  type Finanzas as Datos,
  type Msi,
} from './finanzas'
import { aCentavos } from './flujo'
import { Modal } from './ImportDialog'
import { avisosParaMsi, estadoMsi, primerMesPropuesto, ultimoCorte } from './deuda'
import { fechaLarga } from './inicio'
import { message, money, monthLabel, today } from './model'
import type { Movimiento } from './movimientos'

const mxn = (v: bigint) => money(aCentavos(v), 'MXN')

type DatosMsi = {
  concepto: string
  monto: string
  meses: string
  fecha: string
  primerMes: string
  movimientoId: string
  mensualidad: string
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

function FormularioMsi({
  tarjeta,
  finanzas,
  movimientos,
  msi,
  guardar,
  volver,
  busy,
  error,
  setError,
  close,
}: {
  tarjeta: Cuenta
  finanzas: Datos
  movimientos: Movimiento[]
  msi: Msi | null
  guardar: (cambio: (f: Datos) => Datos) => Promise<boolean>
  volver: () => void
  busy: boolean
  error: string
  setError: (e: string) => void
  close: () => void
}) {
  const [d, setD] = useState<DatosMsi>(() => ({
    concepto: msi?.concepto ?? '',
    monto: msi?.monto ?? '',
    meses: msi ? String(msi.meses) : '',
    fecha: msi?.fecha ?? today(),
    primerMes: msi?.primerMes ?? primerMesPropuesto(tarjeta, today()),
    movimientoId: msi?.movimientoId ?? '',
    mensualidad: msi?.mensualidad ?? '',
  }))
  const cambiar = (patch: Partial<DatosMsi>) => {
    setD((x) => ({ ...x, ...patch }))
    setError('')
  }
  // Los avisos ya ligados a otras compras no se ofrecen; el ligado a esta sí.
  const otros = new Set(
    (tarjeta.msi ?? []).flatMap((m) => (m.id !== msi?.id && m.movimientoId ? [m.movimientoId] : [])),
  )
  const candidatos = avisosParaMsi(tarjeta, finanzas.cuentas, movimientos, d.fecha, d.monto, otros)
  // El aviso ya ligado sigue visible aunque la fecha o el monto cambien.
  const ligado = movimientos.find((m) => m.id === d.movimientoId)
  const opciones = ligado && !candidatos.some((m) => m.id === ligado.id) ? [ligado, ...candidatos] : candidatos
  const datos = () => ({
    concepto: d.concepto,
    monto: d.monto,
    meses: Number(d.meses),
    fecha: d.fecha,
    primerMes: d.primerMes,
    ...(d.movimientoId ? { movimientoId: d.movimientoId } : {}),
    // Vacía: la app divide el monto entre los meses (al editar, se quita).
    ...(normalizarMonto(d.mensualidad) ? { mensualidad: normalizarMonto(d.mensualidad) } : {}),
  })
  async function submit(e: FormEvent) {
    e.preventDefault()
    const id = msi?.id ?? crypto.randomUUID()
    const invalido = msiError({ ...datos(), monto: normalizarMonto(d.monto) })
    if (invalido) return setError(invalido)
    if (await guardar((f) => conMsi(f, tarjeta.id, id, datos()))) volver()
  }
  return (
    <Modal title={msi ? 'Editar compra a meses' : 'Agregar compra a meses'} close={close} locked={busy}>
      <form onSubmit={submit}>
        <fieldset disabled={busy} className="fin-form">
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
            Monto total (MXN)
            <input
              inputMode="decimal"
              placeholder="12,000.00"
              value={d.monto}
              onChange={(e) => cambiar({ monto: e.target.value })}
            />
          </label>
          <label>
            Meses
            <input
              inputMode="numeric"
              placeholder="12"
              value={d.meses}
              onChange={(e) => cambiar({ meses: e.target.value })}
            />
          </label>
          <label>
            Mensualidad del banco (opcional)
            <input
              inputMode="decimal"
              placeholder="1,000.00"
              value={d.mensualidad}
              onChange={(e) => cambiar({ mensualidad: e.target.value })}
            />
            <small className="help">
              La que dice tu estado de cuenta en «Pago requerido». Si la dejas vacía, la app divide el monto entre
              los meses.
            </small>
          </label>
          <label>
            Fecha de compra
            <input
              type="date"
              value={d.fecha}
              onChange={(e) =>
                cambiar({
                  fecha: e.target.value,
                  primerMes: e.target.value ? primerMesPropuesto(tarjeta, e.target.value) : d.primerMes,
                })
              }
            />
          </label>
          <label>
            Primer mes de cobro
            <input type="month" value={d.primerMes} onChange={(e) => cambiar({ primerMes: e.target.value })} />
            <small className="help">El mes del corte que cobra la primera mensualidad.</small>
          </label>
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
