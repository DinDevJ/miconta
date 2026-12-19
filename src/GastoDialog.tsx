import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CamposMeses } from './AMeses'
import { borrarMovimiento, crearGastoManual, editarGastoManual, nuevoIdGasto } from './api'
import { guardarFinanzas, recargarFinanzas } from './colaFinanzas'
import { primerMesPropuesto } from './deuda'
import { CuentaBorrada, type Cuenta } from './finanzas'
import {
  conMsiDeGasto,
  DE_CONTADO,
  errorBorrarMeses,
  errorCompraMeses,
  msiDelMovimiento,
  planDeMsi,
  planError,
  textoPrimerCorte,
  type GastoParaMeses,
  type PlanMeses,
} from './gastoMeses'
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
import {
  bancoConComprasTarjeta,
  CATEGORIAS,
  categoriaDe,
  enMexico,
  gastoManualError,
  MAX_COMERCIO,
  MAX_NOTA,
  type Aviso,
} from './movimientos'
import { bancoTarjeta } from './tarjetas'

const opcion = (c: Cuenta) => c.nombre + (c.terminacion ? ' · ••' + c.terminacion : '')

// La fila del gasto quedó guardada (o borrada) y la compra a meses no: el
// diálogo ofrece reintentar SOLO la compra a meses con `reintento`, que repite
// lo pedido al guardar (no lo que diga el formulario después de recargar las
// cuentas). null si no hay reintento posible (la tarjeta se borró).
class FalloMeses extends Error {
  constructor(
    readonly aviso: Aviso | null,
    texto: string,
    readonly reintento: (() => Promise<Aviso | null>) | null,
  ) {
    super(texto)
  }
}

// La compra a meses que pide el formulario al guardar: en qué tarjeta y con
// qué plan; null = sin compra a meses.
type DestinoMeses = { tarjetaId: string; plan: PlanMeses; gasto: GastoParaMeses } | null

// «Agregar gasto»: anota a mano un gasto del que el banco no avisó (Mercado
// Pago no avisa sus compras con tarjeta, por ejemplo). Con `gasto`, es el
// detalle de uno ya anotado: se corrige o se elimina. `guardado` recibe la fila
// como quedó guardada (null si se eliminó). El id de la fila se pide una vez al
// abrir: un reintento o un doble clic no crean dos filas.
// Al agregar, «Guardar y anotar otro» guarda, avisa a `anotado` y deja el
// diálogo abierto con la misma cuenta y fecha, «De contado» y un id nuevo
// (solo tras guardar: un reintento tras un error sigue con el mismo id).
//
// «¿A meses?» (solo con tarjeta): al guardar se escriben la fila del gasto y,
// detrás, su compra a meses YA LIGADA (`conMsiDeGasto`, upsert por el id del
// gasto) por la cola compartida de Finanzas (`guardarFinanzas`): fila → prefs.
// Si la segunda falla, el gasto ya quedó: se dice y se ofrece reintentar solo
// la compra a meses. Al editar, la compra ligada se precarga y se actualiza,
// se mueve de tarjeta o se quita (con confirmación); al eliminar el gasto, se
// borra también.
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
  // La compra a meses ya ligada a este gasto (al editar), en cualquier tarjeta.
  const ligada = gasto ? msiDelMovimiento(cuentas, gasto.id) : null
  const [plan, setPlan] = useState<PlanMeses>(() => (ligada ? planDeMsi(ligada.msi) : DE_CONTADO)),
    // «Quité "a meses"» al pasar de una tarjeta a una cuenta de débito.
    [quitado, setQuitado] = useState(false),
    // La fila quedó guardada (o borrada) y la compra a meses no.
    [pendiente, setPendiente] = useState<{
      aviso: Aviso | null
      otro: boolean
      borrado: boolean
      reintento: (() => Promise<Aviso | null>) | null
    } | null>(null)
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
    if (patch.cuentaId !== undefined) {
      // Una cuenta de débito no tiene compras a meses: se quita y se avisa.
      const nueva = cuentas.find((c) => c.id === patch.cuentaId)
      if (nueva?.tipo === 'tarjeta') setQuitado(false)
      else if (plan.tipo !== 'contado') {
        setPlan(DE_CONTADO)
        setQuitado(true)
      }
    }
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
  const tarjeta = elegida?.tipo === 'tarjeta' ? elegida : null
  const aMeses = tarjeta !== null && plan.tipo !== 'contado'
  // El primer mes guardado se conserva si la tarjeta y el corte de la fecha no cambian.
  const primerMesGuardado =
    ligada && tarjeta && ligada.tarjeta.id === tarjeta.id &&
    primerMesPropuesto(tarjeta, ligada.msi.fecha) === primerMesPropuesto(tarjeta, d.fecha)
      ? ligada.msi.primerMes
      : undefined

  // La compra a meses del gasto `a` guardado: se crea, actualiza, mueve
  // (`destino`) o quita (null, si `habiaLigada`) por la cola de Finanzas. Si
  // falla, `FalloMeses` (la fila ya quedó) con un reintento de lo mismo, salvo
  // si la tarjeta se borró: entonces no hay reintento que sirva.
  async function guardarMeses(a: Aviso, destino: DestinoMeses, habiaLigada: boolean): Promise<Aviso> {
    if (!destino && !habiaLigada) return a
    try {
      await guardarFinanzas((f) => conMsiDeGasto(f, a.id, destino, crypto.randomUUID()))
      return a
    } catch (err) {
      const borrada = err instanceof CuentaBorrada
      // La tarjeta se borró en otra sesión: se recarga la lista.
      if (borrada) await recargarFinanzas().catch(() => undefined)
      throw new FalloMeses(a, errorCompraMeses(err), borrada ? null : () => guardarMeses(a, destino, habiaLigada))
    }
  }

  // `otro`: tras guardar, el diálogo sigue abierto para el siguiente gasto.
  async function correr(accion: () => Promise<Aviso | null>, otro = false) {
    if (ocupado.current) return
    ocupado.current = true
    setBusy(true)
    setError('')
    try {
      const a = await accion()
      setPendiente(null)
      if (!otro || !a) return guardado(a)
      setAnotadosAqui((xs) => [...xs, a])
      setD(siguienteGasto)
      setCategoriaElegida(false)
      // Cada gasto nuevo empieza «De contado».
      setPlan(DE_CONTADO)
      setQuitado(false)
      setId(nuevoIdGasto())
      setBusy(false)
      anotado?.(a)
    } catch (err) {
      if (err instanceof FalloMeses) setPendiente({ aviso: err.aviso, otro, borrado: err.aviso === null, reintento: err.reintento })
      setError(message(err))
      setBusy(false)
    } finally {
      ocupado.current = false
    }
  }
  function guardar(e: FormEvent, otro = false) {
    e.preventDefault()
    // La compra a meses se revisa antes de escribir nada (después de los datos del gasto).
    const invalido = aMeses ? (gastoManualError({ ...d, hoy }) ?? planError(plan, d, tarjeta)) : null
    if (invalido) return setError(invalido)
    // Dejar de ser a meses borra la compra ligada: se confirma.
    if (ligada && !aMeses && !confirm(`Este gasto dejará de ser a meses: se borra su compra a meses de ${ligada.tarjeta.nombre}. ¿Seguir?`))
      return
    // Lo que se pide se fija aquí: un reintento repite esto aunque las cuentas cambien.
    const destino: DestinoMeses = aMeses
      ? { tarjetaId: tarjeta.id, plan, gasto: { monto: d.monto, comercio: d.comercio, fecha: d.fecha } }
      : null
    const habiaLigada = ligada !== null
    void correr(async () => {
      const a = gasto ? await editarGastoManual(gasto, d, cuentas) : await crearGastoManual(id, d, cuentas)
      return guardarMeses(a, destino, habiaLigada)
    }, otro && !gasto)
  }
  // Solo la compra a meses (la fila ya quedó guardada o borrada): no crea otra fila.
  function reintentarMeses() {
    if (!pendiente?.reintento) return
    void correr(pendiente.reintento, pendiente.otro)
  }
  // Quita la compra a meses ligada al gasto borrado, mire o no esta pestaña
  // (lo guardado puede tener una que otra sesión agregó). Sin ninguna, no escribe.
  async function quitarMeses(gastoId: string): Promise<null> {
    try {
      await guardarFinanzas((f) => conMsiDeGasto(f, gastoId, null, ''), { soloSiCambia: true })
      return null
    } catch (err) {
      throw new FalloMeses(null, errorBorrarMeses(err), () => quitarMeses(gastoId))
    }
  }
  function eliminar() {
    const texto = ligada
      ? `¿Eliminar este gasto anotado a mano? También se borra su compra a meses de ${ligada.tarjeta.nombre}. No se puede deshacer.`
      : '¿Eliminar este gasto anotado a mano? No se puede deshacer.'
    if (!gasto || !confirm(texto)) return
    void correr(async () => {
      await borrarMovimiento(gasto.id)
      return quitarMeses(gasto.id)
    })
  }
  // Con la fila ya guardada (o borrada), cerrar avisa a la página como guardado.
  const cerrar = () => (pendiente ? guardado(pendiente.aviso) : close())
  const capturado = previo?.capturado ? enMexico(previo.capturado) : null
  const estadoOtro = error ? '' : textoAnotarOtro(anotadosAqui)
  return (
    <Modal title={gasto ? 'Gasto anotado a mano' : 'Agregar gasto'} close={cerrar} locked={busy}>
      {gasto && (
        <dl className="mov-datos">
          <dt>Anotado</dt>
          <dd>{capturado ? `${fullDate(capturado.fecha)}, ${capturado.hora}` : '—'}</dd>
        </dl>
      )}
      <form onSubmit={guardar}>
        <fieldset disabled={busy || !!pendiente} className="fin-form">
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
          {tarjeta && (
            <div className="gasto-meses">
              <CamposMeses
                id={'gasto-' + id}
                leyenda="¿A meses?"
                plan={plan}
                cambiar={(p) => {
                  setPlan((x) => ({ ...x, ...p }))
                  setError('')
                }}
                monto={d.monto}
                conContado
              />
              {aMeses && <p className="hint">{textoPrimerCorte(tarjeta, d.fecha, primerMesGuardado)}</p>}
              {ligada && !aMeses && (
                <p className="hint">Al guardar se borra su compra a meses de {ligada.tarjeta.nombre}.</p>
              )}
            </div>
          )}
          {/* Siempre montado (vacío al inicio) para que se anuncie al llenarse. */}
          <p role="status" className={quitado ? 'notice meses-quitado' : 'meses-quitado region-vacia'}>
            {quitado ? 'Quité «a meses»: solo se puede con una tarjeta de crédito.' : ''}
          </p>
          <label>
            Nota (opcional)
            <input maxLength={MAX_NOTA} value={d.nota} onChange={(e) => cambiar({ nota: e.target.value })} />
          </label>
          {error && !pendiente && (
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
          {!pendiente && (
            <div className="actions">
              {gasto && (
                <button type="button" className="secondary danger" onClick={eliminar}>
                  Eliminar gasto
                </button>
              )}
              {/* Lo ya anotado se queda: tras «anotar otro», cerrar no deshace nada. */}
              <button type="button" className="secondary" onClick={cerrar}>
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
          )}
        </fieldset>
        {/* La fila ya quedó guardada (o borrada) y la compra a meses no: el
            formulario se congela y solo se reintenta la compra a meses. */}
        {pendiente && (
          <div className="actions gasto-pendiente">
            <p role="alert" className="error">
              {error}
            </p>
            <button type="button" className="secondary" disabled={busy} onClick={cerrar}>
              Cerrar
            </button>
            {pendiente.reintento && (
              <button type="button" className="primary" disabled={busy} onClick={reintentarMeses}>
                {pendiente.borrado ? 'Reintentar borrar la compra a meses' : 'Reintentar la compra a meses'}
              </button>
            )}
          </div>
        )}
      </form>
    </Modal>
  )
}
