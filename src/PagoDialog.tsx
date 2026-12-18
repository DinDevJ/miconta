import { useState, type FormEvent } from 'react'
import { conPagoCapturado, CuentaBorrada, sinPagoCapturado, type Cuenta, type Finanzas as Datos } from './finanzas'
import { Modal } from './ImportDialog'
import { fullDate } from './inicio'
import { message, today } from './model'
import { enMexico } from './movimientos'
import { ayudaAnotarPago, periodoPorPagar } from './tarjetas'

// «Anotar lo de mi próximo pago»: la cifra que da el banco para el periodo por
// pagar de la tarjeta (lo que lleva antes del corte, o el pago del estado de
// cuenta después). Se guarda por corte con `conPagoCapturado`.
export function PagoDialog({
  tarjeta,
  store,
  close,
  borrada,
}: {
  tarjeta: Cuenta
  store: (cambio: (f: Datos) => Datos) => Promise<void>
  close: () => void
  // Otra sesión borró la tarjeta.
  borrada: (aviso: string) => Promise<void>
}) {
  // Hoy en México, la misma fecha con la que se decide si se guarda la hora.
  const [ahora] = useState(() => new Date().toISOString())
  const hoy = enMexico(ahora)?.fecha ?? today()
  const periodo = periodoPorPagar(tarjeta, hoy)
  const corte = periodo.hasta.slice(0, 7)
  const anotado = tarjeta.pagosCapturados?.find((p) => p.corte === corte)
  const [monto, setMonto] = useState(anotado?.monto ?? '')
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')

  async function guardar(cambio: (f: Datos) => Datos) {
    setBusy(true)
    setError('')
    try {
      await store(cambio)
      close()
    } catch (err) {
      if (err instanceof CuentaBorrada) await borrada(err.message)
      else setError(message(err))
    } finally {
      setBusy(false)
    }
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    // La hora de captura es la de guardar, no la de abrir el diálogo.
    void guardar((f) => conPagoCapturado(f, tarjeta.id, { corte, fecha: hoy, monto }, new Date().toISOString()))
  }
  function quitar() {
    if (!window.confirm('¿Quitar lo anotado para este pago?')) return
    void guardar((f) => sinPagoCapturado(f, tarjeta.id, corte))
  }
  return (
    <Modal title={'Próximo pago · ' + tarjeta.nombre} close={close} locked={busy}>
      <form onSubmit={submit}>
        <fieldset disabled={busy} className="fin-form">
          <p className="fin-line">
            Tu pago del {fullDate(periodo.fechaLimite)} (corte del {fullDate(periodo.hasta)}).
          </p>
          <p className="hint">{ayudaAnotarPago(periodo, hoy)}</p>
          <label>
            Monto (MXN)
            <input
              inputMode="decimal"
              placeholder="2,500.00"
              value={monto}
              onChange={(e) => {
                setMonto(e.target.value)
                setError('')
              }}
            />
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
            <button type="button" className="secondary" onClick={close}>
              Cancelar
            </button>
            {anotado && (
              <button type="button" className="secondary" onClick={quitar}>
                Quitar lo anotado
              </button>
            )}
          </div>
        </fieldset>
      </form>
    </Modal>
  )
}
