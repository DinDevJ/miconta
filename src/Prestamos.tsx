// «Te deben»: los préstamos que hace el dueño, en Finanzas. Una tarjeta por
// préstamo (lo que falta, el avance, el próximo pago, «Atrasado» o
// «Liquidado»), el diálogo para agregar o editar con la vista previa del pago y
// la tabla como la del papel con una casilla real por pago. La lógica es de
// `prestamos.ts`; el guardado va por la cola de `usePrestamos` y cada cambio se
// aplica al préstamo como está guardado ahora (otra pestaña puede haber marcado
// un pago). «Te deben» nunca entra en Tengo, Neto ni en nada fiscal.
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { HandCoins, Plus } from 'lucide-react'
import { marcarAvisoPrestamo, nuevoIdPrestamo } from './api'
import type { Cuenta } from './finanzas'
import { Modal } from './ImportDialog'
import { fullDate } from './inicio'
import { hoyEnMexico } from './metasVista'
import { message, money, units } from './model'
import { normalizarMonto } from './movimientos'
import {
  conPagoMarcado,
  diferenciaPago,
  estadoPrestamo,
  MAX_MESES_PRESTAMO,
  MAX_NOTA_PRESTAMO,
  MAX_PERSONA,
  prestamoError,
  sinPagoMarcado,
  tablaPagos,
  type DatosPrestamo,
  type FilaTabla,
  type PagoMarcado,
  type Prestamo,
} from './prestamos'
import { PrestamoBorrado, SIN_TABLA_PRESTAMOS } from './prestamosGuardado'
import type { GuardadoPrestamo } from './usePrestamos'

type Guardar = (g: GuardadoPrestamo) => Promise<Prestamo | null>

const mxn = (v: bigint) => money(v, 'MXN')
// En la tabla, como en el papel, sin « MXN» en cada celda (lo dice el encabezado).
const pesos = (v: bigint) => money(v, 'MXN').replace(/ MXN$/, '')
const fechaCorta = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const corta = (f: string) => fechaCorta.format(new Date(f + 'T12:00:00Z'))

// Millonésimas (siempre centavos exactos en la tabla) como texto decimal con
// 2 decimales, el formato que guarda `PagoMarcado.monto`.
function decimal(v: bigint): string {
  const c = v / 10_000n
  return `${c / 100n}.${String(c % 100n).padStart(2, '0')}`
}

// AAAA-MM del mes siguiente a la fecha AAAA-MM-DD (el primer pago por defecto).
function mesSiguiente(fecha: string): string {
  const [a, m] = fecha.split('-').map(Number)
  if (!a || !m) return ''
  return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`
}

const pagosTexto = (n: number) => (n === 1 ? '1 pago' : `${n} pagos`)

// Quita la marca de préstamo de un aviso (también desde Movimientos). Un aviso
// que ya no existe (se borró) no tiene marca que quitar.
export async function quitarMarcaAviso(avisoId: string): Promise<void> {
  try {
    await marcarAvisoPrestamo(avisoId, null)
  } catch (e) {
    if ((e as { code?: number }).code === 404) return
    throw e
  }
}

// La sección «Te deben» de Finanzas, justo después de `DeboCard`.
// `avisosCambiaron`: se quitó la marca de préstamo de algún aviso (desmarcar
// un pago ligado o eliminar el préstamo): Finanzas recarga sus avisos.
export function PrestamosCard({
  prestamos,
  estado,
  error,
  cuentas,
  guardar,
  hoy,
  recargar,
  avisosCambiaron,
}: {
  prestamos: Prestamo[]
  estado: 'cargando' | 'listo' | 'error'
  error: string
  cuentas: Cuenta[]
  guardar: Guardar
  hoy: string
  recargar?: () => void
  avisosCambiaron?: () => void
}) {
  // El diálogo abierto: agregar, editar o la tabla de un préstamo (por id,
  // para mostrar siempre lo último guardado).
  const [abierto, setAbierto] = useState<{ que: 'agregar' } | { que: 'editar' | 'tabla'; id: string } | null>(null)
  const elegido = abierto && abierto.que !== 'agregar' ? prestamos.find((p) => p.id === abierto.id) : undefined
  // El préstamo se borró (aquí o en otra sesión): el diálogo se cierra.
  useEffect(() => {
    if (abierto && abierto.que !== 'agregar' && !elegido) setAbierto(null)
  }, [abierto, elegido])
  const base = useId()
  return (
    <section className="card fin-wide prestamos" aria-labelledby="fin-prestamos">
      <div className="fin-head">
        <h2 id="fin-prestamos">
          <HandCoins size={18} />
          Te deben
        </h2>
        <button type="button" className="secondary" disabled={estado !== 'listo'} onClick={() => setAbierto({ que: 'agregar' })}>
          <Plus size={16} />
          Agregar préstamo
        </button>
      </div>
      {estado === 'cargando' ? (
        <p className="quiet" role="status">
          Cargando tus préstamos…
        </p>
      ) : estado === 'error' ? (
        <p className="error" role="alert">
          {error === SIN_TABLA_PRESTAMOS ? SIN_TABLA_PRESTAMOS : 'No pude cargar tus préstamos: ' + error}
          {recargar && error !== SIN_TABLA_PRESTAMOS && (
            <>
              {' '}
              <button type="button" className="secondary" onClick={recargar}>
                Reintentar
              </button>
            </>
          )}
        </p>
      ) : prestamos.length === 0 ? (
        <p className="quiet">Anota aquí el dinero que prestas para llevar sus pagos.</p>
      ) : (
        <ul className="prestamos-lista">
          {prestamos.map((p) => (
            <TarjetaPrestamo
              key={p.id}
              prestamo={p}
              hoy={hoy}
              nombreId={`${base}-${p.id}`}
              verTabla={() => setAbierto({ que: 'tabla', id: p.id })}
            />
          ))}
        </ul>
      )}
      {abierto?.que === 'agregar' && (
        <PrestamoDialog cuentas={cuentas} hoy={hoy} guardar={guardar} close={() => setAbierto(null)} listo={() => setAbierto(null)} />
      )}
      {abierto?.que === 'editar' && elegido && (
        <PrestamoDialog
          prestamo={elegido}
          cuentas={cuentas}
          hoy={hoy}
          guardar={guardar}
          close={() => setAbierto({ que: 'tabla', id: elegido.id })}
          listo={(p) => setAbierto(p ? { que: 'tabla', id: p.id } : null)}
          avisosCambiaron={avisosCambiaron}
        />
      )}
      {abierto?.que === 'tabla' && elegido && (
        <TablaPrestamoDialog
          prestamo={elegido}
          hoy={hoy}
          guardar={guardar}
          close={() => setAbierto(null)}
          editar={() => setAbierto({ que: 'editar', id: elegido.id })}
          avisosCambiaron={avisosCambiaron}
        />
      )}
    </section>
  )
}

function TarjetaPrestamo({
  prestamo: p,
  hoy,
  nombreId,
  verTabla,
}: {
  prestamo: Prestamo
  hoy: string
  nombreId: string
  verTabla: () => void
}) {
  const e = estadoPrestamo(p, hoy)
  const atrasados = e.atrasados.length
  return (
    <li className="prestamo-tarjeta">
      <div className="prestamo-cabeza">
        <b id={nombreId} className="prestamo-persona">
          {p.persona}
        </b>
        {e.liquidado ? (
          <span className="chip good">Liquidado</span>
        ) : atrasados > 0 ? (
          <span className="prestamo-atraso">
            <span className="chip bad">Atrasado</span>
            {atrasados > 1 && <span className="prestamo-atrasados">{atrasados} pagos atrasados</span>}
          </span>
        ) : null}
      </div>
      <p className="prestamo-debe">
        Te deben <b className="num">{mxn(e.teDeben)}</b>
      </p>
      <div className="meta-barra">
        <progress max={100} value={e.porcentaje} aria-labelledby={nombreId} />
        <span className="prestamo-pagado num">
          Pagado {mxn(e.pagado)} ({e.porcentaje}%)
        </span>
      </div>
      {e.proximo && (
        <p className="prestamo-proximo">
          Próximo pago: {fullDate(e.proximo.fecha)} · <span className="num">{mxn(e.proximo.pago)}</span>
        </p>
      )}
      <div>
        <button type="button" className="secondary" aria-describedby={nombreId} onClick={verTabla}>
          Ver tabla
        </button>
      </div>
    </li>
  )
}

type FormPrestamo = {
  persona: string
  monto: string
  entregado: string
  tasa: string
  meses: string
  dia: string
  primerPago: string
  // El primer pago sigue a la fecha (el mes siguiente) hasta que se cambia a mano.
  primerPagoTocado: boolean
  cuentaId: string
  nota: string
}

function formularioDe(p: Prestamo | undefined, hoy: string): FormPrestamo {
  if (!p)
    return {
      persona: '',
      monto: '',
      entregado: hoy,
      tasa: '',
      meses: '12',
      dia: 'ultimo',
      primerPago: mesSiguiente(hoy),
      primerPagoTocado: false,
      cuentaId: '',
      nota: '',
    }
  return {
    persona: p.persona,
    monto: p.monto,
    entregado: p.entregado,
    tasa: p.tasa,
    meses: String(p.meses),
    dia: String(p.dia),
    primerPago: p.primerPago,
    primerPagoTocado: true,
    cuentaId: p.cuentaId ?? '',
    nota: p.nota ?? '',
  }
}

// Los datos del formulario (sin pagos ni la salida ligada, que no se editan aquí).
function datosDe(f: FormPrestamo): DatosPrestamo {
  const meses = f.meses.trim()
  return {
    persona: f.persona.trim(),
    monto: normalizarMonto(f.monto),
    entregado: f.entregado,
    tasa: f.tasa.trim(),
    meses: /^\d{1,4}$/.test(meses) ? Number(meses) : NaN,
    dia: f.dia === 'ultimo' ? 'ultimo' : Number(f.dia),
    primerPago: f.primerPago,
    cuentaId: f.cuentaId || undefined,
    nota: f.nota.trim() || undefined,
  }
}

// «12 pagos de $X · total $T · intereses $I» de la tabla de `d` (ya validado).
function vistaPrevia(d: DatosPrestamo): string {
  const t = tablaPagos(d)
  if (t.length === 0) return ''
  const total = t.reduce((s, x) => s + x.pago, 0n)
  const intereses = t.reduce((s, x) => s + x.interes, 0n)
  return `${pagosTexto(t.length)} de ${mxn(t[0].pago)} · total ${mxn(total)} · intereses ${mxn(intereses)}`
}

// «Agregar préstamo» / «Editar préstamo». El id de uno nuevo se pide una vez
// al abrir y se reutiliza en cada reintento (un doble clic o una respuesta
// perdida no crean dos filas). Al editar, los pagos marcados y la salida
// ligada vienen de lo guardado ahora. `listo` recibe el préstamo guardado
// (null si se eliminó).
export function PrestamoDialog({
  prestamo,
  cuentas,
  hoy,
  guardar,
  close,
  listo,
  avisosCambiaron,
}: {
  prestamo?: Prestamo
  cuentas: Cuenta[]
  hoy: string
  guardar: Guardar
  close: () => void
  listo: (p: Prestamo | null) => void
  avisosCambiaron?: () => void
}) {
  const [id] = useState(() => prestamo?.id ?? nuevoIdPrestamo())
  const [f, setF] = useState<FormPrestamo>(() => formularioDe(prestamo, hoy))
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const base = useId()
  const idDe = (c: string) => `${base}-${c}`

  const cambiar = (p: Partial<FormPrestamo>) => {
    setF((x) => {
      const y = { ...x, ...p }
      if (p.entregado !== undefined && !y.primerPagoTocado) y.primerPago = mesSiguiente(p.entregado) || y.primerPago
      return y
    })
    setError('')
  }
  const datos = datosDe(f)
  // Al editar, una cuenta de origen que no cambió no se revisa (si se borró de
  // Finanzas se conserva); los pagos marcados sí, para no perderlos al bajar el plazo.
  const paraValidar: DatosPrestamo = prestamo
    ? { ...datos, pagos: prestamo.pagos, cuentaId: datos.cuentaId === prestamo.cuentaId ? undefined : datos.cuentaId }
    : datos
  const invalido = prestamoError(paraValidar, cuentas)
  const previa = invalido ? '' : vistaPrevia(datos)

  async function correr(g: GuardadoPrestamo) {
    setBusy(true)
    setError('')
    try {
      const r = await guardar(g)
      listo(r)
    } catch (e) {
      setBusy(false)
      setError(message(e))
    }
  }
  function enviar(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (invalido) return setError(invalido)
    void correr(
      prestamo
        ? {
            tipo: 'editar',
            id,
            // Lo guardado conserva sus pagos marcados y su salida ligada.
            cambio: (g) => ({ ...g, ...datos, id: g.id, creada: g.creada, pagos: g.pagos, salidaId: g.salidaId }),
          }
        : { tipo: 'crear', id, datos },
    )
  }
  async function eliminar() {
    if (!prestamo || !confirm('¿Eliminar este préstamo y su tabla? No se puede deshacer.')) return
    setBusy(true)
    setError('')
    // Los avisos ligados salen de lo guardado ahora (leído por la misma cola,
    // sin escribir nada), no de la copia de esta pestaña: otra sesión pudo
    // ligar o desligar alguno. Si ya no existe, se borró en otra sesión: solo
    // se cierra (la lista ya lo quitó) y se recargan los avisos.
    let guardado: Prestamo
    try {
      const r = await guardar({ tipo: 'leer', id })
      if (!r) throw new PrestamoBorrado()
      guardado = r
    } catch (e) {
      if (e instanceof PrestamoBorrado) {
        avisosCambiaron?.()
        listo(null)
        return
      }
      setBusy(false)
      setError(message(e))
      return
    }
    // Primero se quita la marca de sus avisos; si alguno falla, no se borra.
    const avisos = [guardado.salidaId, ...guardado.pagos.map((x) => x.movimientoId)].filter(
      (x): x is string => !!x,
    )
    try {
      for (const a of avisos) await quitarMarcaAviso(a)
    } catch (e) {
      setBusy(false)
      setError('No pude quitar la marca de préstamo de sus avisos; no lo eliminé: ' + message(e))
      if (avisos.length) avisosCambiaron?.()
      return
    }
    if (avisos.length) avisosCambiaron?.()
    await correr({ tipo: 'borrar', id })
  }

  const elegibles = cuentas.filter((c) => c.tipo !== 'tarjeta')
  const cuentaBorrada = f.cuentaId !== '' && !elegibles.some((c) => c.id === f.cuentaId)
  return (
    <Modal title={prestamo ? 'Editar préstamo' : 'Agregar préstamo'} close={close} locked={busy}>
      <form onSubmit={enviar} noValidate>
        <fieldset disabled={busy} className="fin-form prestamo-form">
          <label>
            ¿A quién?
            <input
              id={idDe('persona')}
              maxLength={MAX_PERSONA}
              autoComplete="off"
              value={f.persona}
              onChange={(e) => cambiar({ persona: e.target.value })}
            />
          </label>
          <div className="two">
            <label>
              Monto
              <input
                id={idDe('monto')}
                inputMode="decimal"
                autoComplete="off"
                placeholder="10,000.00"
                value={f.monto}
                onChange={(e) => cambiar({ monto: e.target.value })}
              />
            </label>
            <label>
              Fecha en que prestaste
              <input
                id={idDe('entregado')}
                type="date"
                value={f.entregado}
                onChange={(e) => cambiar({ entregado: e.target.value })}
              />
            </label>
          </div>
          <div className="two">
            <label>
              Tasa anual (%)
              <input
                id={idDe('tasa')}
                inputMode="decimal"
                autoComplete="off"
                placeholder="12"
                value={f.tasa}
                onChange={(e) => cambiar({ tasa: e.target.value })}
              />
              <small className="help">0 si no cobras intereses.</small>
            </label>
            <label>
              Plazo (meses)
              <input
                id={idDe('meses')}
                inputMode="numeric"
                autoComplete="off"
                maxLength={3}
                placeholder="12"
                value={f.meses}
                onChange={(e) => cambiar({ meses: e.target.value })}
              />
              <small className="help">De 1 a {MAX_MESES_PRESTAMO}.</small>
            </label>
          </div>
          <div className="two">
            <label>
              Día de pago
              <select id={idDe('dia')} value={f.dia} onChange={(e) => cambiar({ dia: e.target.value })}>
                <option value="ultimo">Último día del mes</option>
                {Array.from({ length: 28 }, (_, i) => (
                  <option key={i + 1} value={String(i + 1)}>
                    {i + 1}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Primer pago
              <input
                id={idDe('primerPago')}
                type="month"
                value={f.primerPago}
                onChange={(e) => cambiar({ primerPago: e.target.value, primerPagoTocado: true })}
              />
            </label>
          </div>
          <label>
            Salió de (opcional)
            <select id={idDe('cuenta')} value={f.cuentaId} onChange={(e) => cambiar({ cuentaId: e.target.value })}>
              <option value="">Sin cuenta</option>
              {cuentaBorrada && (
                <option value={f.cuentaId} disabled>
                  Cuenta borrada
                </option>
              )}
              {elegibles.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </label>
          <label>
            Nota (opcional)
            <textarea
              id={idDe('nota')}
              rows={2}
              maxLength={MAX_NOTA_PRESTAMO}
              value={f.nota}
              onChange={(e) => cambiar({ nota: e.target.value })}
            />
          </label>
          {/* Siempre montada para que se anuncie al llenarse. */}
          <p aria-live="polite" className={previa ? 'prestamo-previa num' : 'region-vacia'}>
            {previa}
          </p>
          {error && (
            <p role="alert" className="error field-error">
              {error}
            </p>
          )}
          <div className="actions">
            {prestamo && (
              <button type="button" className="secondary danger" onClick={() => void eliminar()}>
                Eliminar préstamo
              </button>
            )}
            <button type="button" className="secondary" onClick={close}>
              Cancelar
            </button>
            <button type="submit" className="primary">
              Guardar
            </button>
          </div>
        </fieldset>
      </form>
    </Modal>
  )
}

// La tabla como la del papel: No., Fecha de pago, Monto del mes, Interés,
// Saldo restante y una casilla «Pagado» por fila. Marcar pone la fecha de hoy
// (México) y el pago de la fila; «Cambiar» corrige la fecha y el monto que de
// verdad llegó. Desmarcar un pago ligado a un aviso quita antes la marca del aviso.
export function TablaPrestamoDialog({
  prestamo: p,
  hoy,
  guardar,
  close,
  editar,
  avisosCambiaron,
}: {
  prestamo: Prestamo
  hoy: string
  guardar: Guardar
  close: () => void
  editar: () => void
  avisosCambiaron?: () => void
}) {
  const tabla = tablaPagos(p)
  const e = estadoPrestamo(p, hoy)
  const marcados = new Map(p.pagos.map((x) => [x.no, x]))
  const atrasados = new Set(e.atrasados.map((f) => f.no))
  // La casilla que se está guardando y lo que se ve en ella mientras tanto.
  const [guardando, setGuardando] = useState<{ no: number; marcado: boolean } | null>(null)
  const [error, setError] = useState('')
  // El pago cuyo mini formulario está abierto.
  const [cambiando, setCambiando] = useState<number | null>(null)
  // Al terminar de guardar, el foco regresa a la casilla (deshabilitada
  // mientras guardaba, la perdió).
  const [foco, setFoco] = useState<number | null>(null)
  const base = useId()
  const casillaId = (no: number) => `${base}-pago-${no}`
  useEffect(() => {
    if (foco === null || guardando) return
    document.getElementById(casillaId(foco))?.focus()
    setFoco(null)
  }, [foco, guardando])

  async function casilla(fila: FilaTabla, marcar: boolean) {
    if (guardando) return
    setGuardando({ no: fila.no, marcado: marcar })
    setError('')
    try {
      if (marcar) {
        const pago: PagoMarcado = { no: fila.no, fecha: hoyEnMexico(), monto: decimal(fila.pago) }
        // Si otra sesión ya lo marcó, se queda como está (con su aviso ligado).
        await guardar({
          tipo: 'editar',
          id: p.id,
          cambio: (g) => (g.pagos.some((x) => x.no === fila.no) ? g : conPagoMarcado(g, pago)),
        })
      } else {
        const ligado = marcados.get(fila.no)?.movimientoId
        if (ligado) {
          await quitarMarcaAviso(ligado)
          avisosCambiaron?.()
        }
        if (cambiando === fila.no) setCambiando(null)
        await guardar({ tipo: 'editar', id: p.id, cambio: (g) => sinPagoMarcado(g, fila.no) })
      }
    } catch (err) {
      setError(message(err))
    } finally {
      setGuardando(null)
      setFoco(fila.no)
    }
  }

  return (
    <Modal title={`Préstamo a ${p.persona}`} close={close} locked={guardando !== null}>
      <div className="prestamo-tabla">
        <p className="prestamo-condiciones num">
          {mxn(units(p.monto))} el {fullDate(p.entregado)} · {p.tasa}% anual · {pagosTexto(p.meses)}
        </p>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="table-wrap">
          <table>
            <caption className="hint">Montos en pesos (MXN).</caption>
            <thead>
              <tr>
                <th scope="col">No.</th>
                <th scope="col">Fecha de pago</th>
                <th scope="col">Monto del mes</th>
                <th scope="col">Interés</th>
                <th scope="col">Saldo restante</th>
                <th scope="col">Pagado</th>
              </tr>
            </thead>
            <tbody>
              {tabla.map((fila) => {
                const marcado = marcados.get(fila.no)
                const visto = guardando?.no === fila.no ? guardando.marcado : !!marcado
                const diferencia = marcado ? diferenciaPago(fila, marcado) : null
                return (
                  <FilaPago
                    key={fila.no}
                    fila={fila}
                    marcado={marcado}
                    visto={visto}
                    atrasado={atrasados.has(fila.no) && !visto}
                    diferencia={diferencia}
                    casillaId={casillaId(fila.no)}
                    deshabilitada={guardando !== null}
                    alCambiar={(m) => void casilla(fila, m)}
                    cambiando={cambiando === fila.no}
                    abrirCambio={() => setCambiando(fila.no)}
                    cerrarCambio={() => setCambiando(null)}
                    prestamoId={p.id}
                    guardar={guardar}
                  />
                )
              })}
            </tbody>
            <tfoot>
              <tr className="total-row">
                <td colSpan={2}>Total</td>
                <td className="num" data-label="Monto del mes">
                  {pesos(e.total)}
                </td>
                <td className="num" data-label="Interés">
                  {pesos(e.intereses)}
                </td>
                <td colSpan={2} className="prestamo-vacia" />
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="prestamo-debe">
          Te deben <b className="num">{mxn(e.teDeben)}</b> · Pagado {mxn(e.pagado)} ({e.porcentaje}%)
        </p>
        {e.interesesPorAno.length > 0 && (
          <div className="prestamo-intereses">
            <ul>
              {e.interesesPorAno.map((x) => (
                <li key={x.ano} className="num">
                  Intereses cobrados en {x.ano}: {mxn(x.monto)}
                </li>
              ))}
            </ul>
            <p className="hint">Para tu contador.</p>
          </div>
        )}
        <div className="actions">
          <button type="button" className="secondary" disabled={guardando !== null} onClick={editar}>
            Editar préstamo
          </button>
          <button type="button" className="primary" disabled={guardando !== null} onClick={close}>
            Cerrar
          </button>
        </div>
      </div>
    </Modal>
  )
}

function FilaPago({
  fila,
  marcado,
  visto,
  atrasado,
  diferencia,
  casillaId,
  deshabilitada,
  alCambiar,
  cambiando,
  abrirCambio,
  cerrarCambio,
  prestamoId,
  guardar,
}: {
  fila: FilaTabla
  marcado: PagoMarcado | undefined
  visto: boolean
  atrasado: boolean
  diferencia: string | null
  casillaId: string
  deshabilitada: boolean
  alCambiar: (marcar: boolean) => void
  cambiando: boolean
  abrirCambio: () => void
  cerrarCambio: () => void
  prestamoId: string
  guardar: Guardar
}) {
  const cambiarRef = useRef<HTMLButtonElement>(null)
  // Al cerrar el mini formulario, el foco vuelve a «Cambiar».
  const [volver, setVolver] = useState(false)
  useEffect(() => {
    if (volver && !cambiando) {
      cambiarRef.current?.focus()
      setVolver(false)
    }
  }, [volver, cambiando])
  return (
    <>
      <tr className={visto ? 'prestamo-pagada' : undefined}>
        <td className="num prestamo-no">{fila.no}</td>
        <td className="prestamo-fecha">
          {/* En celular la tabla va en tarjetas y la columna No. se oculta a la vista. */}
          <span className="prestamo-no-movil" aria-hidden="true">
            Pago {fila.no} ·{' '}
          </span>
          {corta(fila.fecha)}
          {atrasado && (
            <>
              {' '}
              <span className="chip bad">Atrasado</span>
            </>
          )}
        </td>
        <td className="num" data-label="Monto del mes">
          {pesos(fila.pago)}
        </td>
        <td className="num" data-label="Interés">
          {pesos(fila.interes)}
        </td>
        <td className="num" data-label="Saldo restante">
          {pesos(fila.saldo)}
        </td>
        <td className={'prestamo-pagado-celda' + (visto ? ' marcada' : '')}>
          <label className="meta-casilla" htmlFor={casillaId}>
            <input
              id={casillaId}
              type="checkbox"
              checked={visto}
              disabled={deshabilitada}
              onChange={(e) => alCambiar(e.target.checked)}
            />
            <span className="region-vacia">Pago {fila.no} pagado</span>
          </label>
          {marcado && (
            <>
              <small>Pagado el {fullDate(marcado.fecha)}</small>
              {diferencia && <small className="prestamo-diferencia">{diferencia}</small>}
              {!cambiando && (
                <button
                  ref={cambiarRef}
                  type="button"
                  className="secondary prestamo-cambiar"
                  disabled={deshabilitada}
                  aria-label={`Cambiar el pago ${fila.no}`}
                  onClick={abrirCambio}
                >
                  Cambiar
                </button>
              )}
            </>
          )}
        </td>
      </tr>
      {cambiando && marcado && (
        <tr className="prestamo-cambio">
          <td colSpan={6}>
            <CambioPago
              no={fila.no}
              marcado={marcado}
              prestamoId={prestamoId}
              guardar={guardar}
              cerrar={() => {
                setVolver(true)
                cerrarCambio()
              }}
            />
          </td>
        </tr>
      )}
    </>
  )
}

// El mini formulario de «Cambiar»: la fecha y el monto que de verdad llegaron.
function CambioPago({
  no,
  marcado,
  prestamoId,
  guardar,
  cerrar,
}: {
  no: number
  marcado: PagoMarcado
  prestamoId: string
  guardar: Guardar
  cerrar: () => void
}) {
  const [fecha, setFecha] = useState(marcado.fecha)
  const [monto, setMonto] = useState(marcado.monto)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const primero = useRef<HTMLInputElement>(null)
  useEffect(() => primero.current?.focus(), [])
  const base = useId()
  async function enviar(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    const nuevo = { fecha, monto: normalizarMonto(monto) }
    try {
      await guardar({
        tipo: 'editar',
        id: prestamoId,
        cambio: (g) => {
          const previo = g.pagos.find((x) => x.no === no)
          if (!previo) throw new Error('Ese pago ya no está marcado; quizá se desmarcó en otra sesión.')
          return conPagoMarcado(g, { ...previo, ...nuevo })
        },
      })
      cerrar()
    } catch (err) {
      setBusy(false)
      setError(message(err))
    }
  }
  return (
    <form onSubmit={enviar} noValidate aria-label={`Cambiar el pago ${no}`}>
      <fieldset disabled={busy} className="prestamo-cambio-form">
        <label htmlFor={`${base}-fecha`}>
          Fecha
          <input ref={primero} id={`${base}-fecha`} type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        </label>
        <label htmlFor={`${base}-monto`}>
          Monto
          <input
            id={`${base}-monto`}
            inputMode="decimal"
            autoComplete="off"
            value={monto}
            onChange={(e) => setMonto(e.target.value)}
          />
        </label>
        <div className="prestamo-cambio-acciones">
          <button type="button" className="secondary" onClick={cerrar}>
            Cancelar
          </button>
          <button type="submit" className="primary">
            Guardar
          </button>
        </div>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </fieldset>
    </form>
  )
}
