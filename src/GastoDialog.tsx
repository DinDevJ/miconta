import { useEffect, useRef, useState, type FormEvent } from 'react'
import { borrarMovimiento, crearGastoManual, editarGastoManual, nuevoIdGasto } from './api'
import type { Cuenta } from './finanzas'
import {
  antesDelPrimerCorte,
  AYUDA_ANTES_DEL_PRIMER_CORTE,
  formularioDeGasto,
  limiteDelGasto,
  siguienteGasto,
  textoAnotarOtro,
  type DatosGasto,
} from './gastoManual'
import { Modal } from './ImportDialog'
import { fullDate } from './inicio'
import { message, today } from './model'
import { bancoConComprasTarjeta, CATEGORIAS, categoriaDe, enMexico, MAX_COMERCIO, MAX_NOTA, type Aviso } from './movimientos'
import { bancoTarjeta } from './tarjetas'

const opcion = (c: Cuenta) => c.nombre + (c.terminacion ? ' · ••' + c.terminacion : '')

// «Agregar gasto»: anota a mano un gasto del que el banco no avisó (Mercado
// Pago no avisa sus compras con tarjeta, por ejemplo). Con `gasto`, es el
// detalle de uno ya anotado: se corrige o se elimina. `guardado` recibe la fila
// como quedó guardada (null si se eliminó). El id de la fila se pide una vez al
// abrir: un reintento o un doble clic no crean dos filas.
// Al agregar, «Guardar y anotar otro» guarda, avisa a `anotado` y deja el
// diálogo abierto con la misma cuenta y fecha y un id nuevo (solo tras guardar:
// un reintento tras un error sigue con el mismo id).
export function GastoDialog({
  cuentas,
  gasto,
  close,
  guardado,
  anotado,
}: {
  cuentas: Cuenta[]
  gasto?: Aviso
  close: () => void
  guardado: (a: Aviso | null) => void
  anotado?: (a: Aviso) => void
}) {
  const [id, setId] = useState(() => gasto?.id ?? nuevoIdGasto())
  const [hoy] = useState(() => enMexico(new Date().toISOString())?.fecha ?? today())
  const previo = gasto ? formularioDeGasto(gasto) : null
  const [d, setD] = useState<Required<DatosGasto>>(() =>
    previo
      ? { monto: previo.monto, comercio: previo.comercio, categoria: previo.categoria, cuentaId: previo.cuentaId, fecha: previo.fecha, nota: previo.nota }
      : // Un gasto con el payload dañado conserva su fecha, para no moverlo de mes al repararlo.
        { monto: '', comercio: '', categoria: '', cuentaId: '', fecha: gasto?.fecha || hoy, nota: '' },
  )
  // Al agregar, la categoría sigue al comercio hasta que el dueño la elige.
  const [categoriaElegida, setCategoriaElegida] = useState(!!gasto)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    // Los guardados con «Guardar y anotar otro» (el foco vuelve a Monto cada vez).
    [anotadosAqui, setAnotadosAqui] = useState<Aviso[]>([])
  const otros = anotadosAqui.length
  const ocupado = useRef(false)
  const montoRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (otros > 0) montoRef.current?.focus()
  }, [otros])
  const cambiar = (patch: Partial<DatosGasto>) => {
    setD((x) => {
      const nuevo = { ...x, ...patch }
      if (!categoriaElegida && patch.comercio !== undefined)
        nuevo.categoria = patch.comercio.trim() ? categoriaDe(patch.comercio) : ''
      return nuevo
    })
    setError('')
  }
  const tarjetas = cuentas.filter((c) => c.tipo === 'tarjeta')
  const deDebito = cuentas.filter((c) => c.tipo === 'cuenta')
  const borrada = d.cuentaId !== '' && !cuentas.some((c) => c.id === d.cuentaId)
  const elegida = cuentas.find((c) => c.id === d.cuentaId)
  const limite = elegida ? limiteDelGasto(elegida, d.fecha) : null
  const antes = elegida ? antesDelPrimerCorte(elegida, d.fecha) : false
  // Una tarjeta cuyo banco sí avisa las compras: anotarla también la contaría dos veces.
  const bancoElegido = elegida?.tipo === 'tarjeta' ? bancoTarjeta(elegida) : null
  const avisaCompras = bancoElegido !== null && bancoConComprasTarjeta(bancoElegido)

  // `otro`: tras guardar, el diálogo sigue abierto para el siguiente gasto.
  async function correr(accion: () => Promise<Aviso | null>, otro = false) {
    if (ocupado.current) return
    ocupado.current = true
    setBusy(true)
    setError('')
    try {
      const a = await accion()
      if (!otro || !a) return guardado(a)
      setAnotadosAqui((xs) => [...xs, a])
      setD(siguienteGasto)
      setCategoriaElegida(false)
      setId(nuevoIdGasto())
      setBusy(false)
      anotado?.(a)
    } catch (err) {
      setError(message(err))
      setBusy(false)
    } finally {
      ocupado.current = false
    }
  }
  function guardar(e: FormEvent, otro = false) {
    e.preventDefault()
    void correr(() => (gasto ? editarGastoManual(gasto, d, cuentas) : crearGastoManual(id, d, cuentas)), otro && !gasto)
  }
  function eliminar() {
    if (!gasto || !confirm('¿Eliminar este gasto anotado a mano? No se puede deshacer.')) return
    void correr(async () => {
      await borrarMovimiento(gasto.id)
      return null
    })
  }
  const capturado = previo?.capturado ? enMexico(previo.capturado) : null
  const estadoOtro = error ? '' : textoAnotarOtro(anotadosAqui)
  return (
    <Modal title={gasto ? 'Gasto anotado a mano' : 'Agregar gasto'} close={close} locked={busy}>
      {gasto && (
        <dl className="mov-datos">
          <dt>Anotado</dt>
          <dd>{capturado ? `${fullDate(capturado.fecha)}, ${capturado.hora}` : '—'}</dd>
        </dl>
      )}
      <form onSubmit={guardar}>
        <fieldset disabled={busy} className="fin-form">
          <p className="hint">
            Para un gasto del que tu banco no avisó. Cuenta como cualquier gasto: en el calendario, las categorías, los
            sobres y lo que debes de la tarjeta.
          </p>
          <label>
            Monto (MXN)
            <input
              ref={montoRef}
              inputMode="decimal"
              placeholder="1,250.00"
              autoComplete="off"
              value={d.monto}
              onChange={(e) => cambiar({ monto: e.target.value })}
            />
          </label>
          <label>
            Comercio o concepto
            <input
              maxLength={MAX_COMERCIO}
              placeholder="Mercado Libre"
              autoComplete="off"
              value={d.comercio}
              onChange={(e) => cambiar({ comercio: e.target.value })}
            />
          </label>
          <label>
            Pagaste con
            <select value={d.cuentaId} onChange={(e) => cambiar({ cuentaId: e.target.value })}>
              <option value="">Elige…</option>
              {borrada && (
                <option value={d.cuentaId} disabled>
                  Cuenta borrada
                </option>
              )}
              {tarjetas.length > 0 && (
                <optgroup label="Tarjetas">
                  {tarjetas.map((c) => (
                    <option key={c.id} value={c.id}>
                      {opcion(c)}
                    </option>
                  ))}
                </optgroup>
              )}
              {deDebito.length > 0 && (
                <optgroup label="Cuentas">
                  {deDebito.map((c) => (
                    <option key={c.id} value={c.id}>
                      {opcion(c)}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            {limite && limite >= hoy && <small className="help">Entra en lo que pagas el {fullDate(limite)}.</small>}
            {limite && limite < hoy && <small className="help">Era del pago del {fullDate(limite)}, que ya pasó.</small>}
            {avisaCompras && (
              <small className="help">Tu banco avisa estas compras: anótala solo si el aviso no llegó, o se contará dos veces.</small>
            )}
            {antes && <small className="help">{AYUDA_ANTES_DEL_PRIMER_CORTE}</small>}
            {borrada && <small className="help">Esa cuenta ya no está en Finanzas; elige otra o déjala así.</small>}
          </label>
          <div className="two">
            <label>
              Fecha
              <input type="date" max={hoy} value={d.fecha} onChange={(e) => cambiar({ fecha: e.target.value })} />
            </label>
            <label>
              Categoría
              <select
                value={d.categoria}
                onChange={(e) => {
                  setCategoriaElegida(true)
                  cambiar({ categoria: e.target.value })
                }}
              >
                <option value="">Sin categoría</option>
                {CATEGORIAS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            Nota (opcional)
            <input maxLength={MAX_NOTA} value={d.nota} onChange={(e) => cambiar({ nota: e.target.value })} />
          </label>
          {error && (
            <p role="alert" className="error field-error">
              {error}
            </p>
          )}
          {/* Siempre montado (vacío al inicio) para que el lector de pantalla
              anuncie cada «Gasto anotado …»; con un error no se muestra. */}
          {!gasto && (
            <p role="status" className={estadoOtro ? 'notice gasto-otro' : 'gasto-otro vacio'}>
              {estadoOtro}
            </p>
          )}
          <div className="actions">
            {gasto && (
              <button type="button" className="secondary danger" onClick={eliminar}>
                Eliminar gasto
              </button>
            )}
            {/* Lo ya anotado se queda: tras «anotar otro», cerrar no deshace nada. */}
            <button type="button" className="secondary" onClick={close}>
              {otros > 0 ? 'Cerrar' : 'Cancelar'}
            </button>
            {!gasto && (
              <button type="button" className="secondary" onClick={(e) => guardar(e, true)}>
                Guardar y anotar otro
              </button>
            )}
            <button type="submit" className="primary">
              Guardar
            </button>
          </div>
        </fieldset>
      </form>
    </Modal>
  )
}
