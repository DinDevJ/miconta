import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ChevronRight, ExternalLink, Plus, Target } from 'lucide-react'
import { CHIP_ESTADO } from './DeboCard'
import { fechaValida, conRegistro, sumarVeces, type Ambito, type Meta } from './metas'
import { fasePeriodo, puedeSumar, totalesPorAmbito, type Avance, type CtxAvance } from './metasAvance'
import { MetaDialog } from './MetaDialog'
import {
  AMBITOS_TEXTO,
  chipDeAvance,
  describirMeta,
  etiquetaPara,
  filtrar,
  gruposDeMetas,
  hoyEnMexico,
  metasDeInicio,
  numeroTexto,
  ultimosRegistros,
  valorDeMedida,
  type Filtro,
} from './metasVista'
import { dateLabel, message, money, monthLabel } from './model'
import type { Settings } from './settings'
import { useAvanceMetas, useMetas, type Guardado } from './useMetas'

const mxn = (v: bigint) => money(v, 'MXN')
const FILTROS: { filtro: Filtro; texto: string }[] = [
  { filtro: 'todas', texto: 'Todas' },
  { filtro: 'personal', texto: 'Personal' },
  { filtro: 'negocio', texto: 'Negocio' },
]

// «Anotar medida»: un registro con la fecha de hoy en México (editable).
function AnotarMedida({
  meta,
  hoy,
  guardar,
  cerrar,
}: {
  meta: Meta
  hoy: string
  guardar: (g: Guardado) => Promise<Meta | null>
  cerrar: () => void
}) {
  const [fecha, setFecha] = useState(hoy),
    [valor, setValor] = useState(''),
    [busy, setBusy] = useState(false),
    // El campo del error (para aria-invalid y el foco); null si es de la red.
    [error, setError] = useState<{ texto: string; campo: 'valor' | 'fecha' | null } | null>(null)
  const valorRef = useRef<HTMLInputElement>(null),
    fechaRef = useRef<HTMLInputElement>(null)
  const errorId = 'meta-medida-error-' + meta.id
  function fallo(texto: string, campo: 'valor' | 'fecha') {
    setError({ texto, campo })
    ;(campo === 'valor' ? valorRef : fechaRef).current?.focus()
  }
  async function enviar(e: FormEvent) {
    e.preventDefault()
    const v = valorDeMedida(valor)
    if (v === null) return fallo('Escribe un número de 0 a 1,000,000, con hasta 2 decimales.', 'valor')
    if (!fechaValida(fecha) || fecha > hoy) return fallo('Elige una fecha de hoy o de antes.', 'fecha')
    setBusy(true)
    setError(null)
    try {
      await guardar({ tipo: 'editar', id: meta.id, cambio: (m) => conRegistro(m, { fecha, valor: v }) })
      cerrar()
    } catch (err) {
      setBusy(false)
      setError({ texto: message(err), campo: null })
    }
  }
  const delCampo = (campo: 'valor' | 'fecha') =>
    error?.campo === campo ? { 'aria-invalid': true, 'aria-describedby': errorId } : {}
  return (
    <form className="meta-medida" onSubmit={enviar} noValidate>
      <fieldset disabled={busy} className="meta-medida-campos">
        <label>
          Medida ({meta.unidad})
          <input
            ref={valorRef}
            autoFocus
            inputMode="decimal"
            autoComplete="off"
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            {...delCampo('valor')}
          />
        </label>
        <label>
          Fecha
          <input ref={fechaRef} type="date" max={hoy} value={fecha} onChange={(e) => setFecha(e.target.value)} {...delCampo('fecha')} />
        </label>
        <button type="submit" className="primary">
          Guardar medida
        </button>
        <button type="button" className="secondary" onClick={cerrar}>
          Cancelar
        </button>
      </fieldset>
      {error && (
        <p id={errorId} role="alert" className="error">
          {error.texto}
        </p>
      )}
    </form>
  )
}

// A qué fila regresar el foco del teclado (la vista la guarda porque «Ya lo
// compré», «Deshacer» o una medida que llega al objetivo mueven la fila a otro
// grupo y React la monta de nuevo).
export type FocoMetas = { id: string | null; pedir(id: string): void; listo(): void }

// Una meta: nombre, chip de ámbito, monto, avance (barra con texto) y su chip,
// y sus acciones. `compacta` (Inicio) solo deja el +1 de un hábito con veces.
export function FilaMeta({
  meta: m,
  avance: a,
  hoy,
  guardar,
  editar,
  compacta = false,
  foco,
}: {
  meta: Meta
  avance: Avance
  hoy: string
  guardar: (g: Guardado) => Promise<Meta | null>
  editar?: (m: Meta) => void
  compacta?: boolean
  foco?: FocoMetas
}) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(0),
    [anotando, setAnotando] = useState(false)
  const fila = useRef<HTMLLIElement>(null)
  const { chip, texto } = chipDeAvance(m, a)
  const conFoco = foco?.id === m.id
  // Tras una acción que quita el botón enfocado: el foco va a la primera
  // acción disponible de la fila (en su grupo nuevo, si se movió).
  useEffect(() => {
    if (!conFoco || anotando) return
    fila.current?.querySelector<HTMLButtonElement>('.meta-acciones button:not(:disabled)')?.focus()
    foco?.listo()
  }, [conFoco, anotando, foco])
  async function hacer(g: Guardado, volverFoco = false) {
    setError('')
    setBusy((n) => n + 1)
    try {
      await guardar(g)
      if (volverFoco) foco?.pedir(m.id)
    } catch (err) {
      setError(message(err))
    } finally {
      setBusy((n) => n - 1)
    }
  }
  const sumar = (n: 1 | -1) => hacer({ tipo: 'editar', id: m.id, cambio: (x) => sumarVeces(x, n) })
  const lograr = () => hacer({ tipo: 'editar', id: m.id, cambio: (x) => ({ ...x, logrado: { fecha: hoy } }) }, true)
  const deshacer = () =>
    hacer(
      {
        tipo: 'editar',
        id: m.id,
        cambio: (x) => {
          const resto = { ...x }
          delete resto.logrado
          return resto
        },
      },
      true,
    )
  const sumable = puedeSumar(m, hoy)
  const palomeable = (m.tipo === 'compra' || (m.tipo === 'habito' && m.veces === undefined)) && !compacta
  const anotable = m.tipo === 'medida' && !compacta && (!m.para || fasePeriodo(m.para, hoy) !== 'terminado') && a.estado !== 'cumplida'
  const historial = m.tipo === 'medida' && !compacta ? ultimosRegistros(m) : []
  return (
    <li ref={fila} className="meta-fila" aria-busy={busy > 0 || undefined}>
      <div className="meta-cabeza">
        <b className="meta-nombre">{m.nombre}</b>
        <span className={'chip ' + (m.ambito === 'negocio' ? 'brand' : 'plain')}>{AMBITOS_TEXTO[m.ambito]}</span>
        {chip && <span className={'chip ' + chip.tono}>{chip.texto}</span>}
        {a.chip && <span className={'chip ' + CHIP_ESTADO[a.chip]}>{a.chip}</span>}
      </div>
      <p className="meta-sub">
        <span className="num">{describirMeta(m)}</span> · {etiquetaPara(m.para)}
      </p>
      {a.porcentaje !== null && (
        <div className="meta-barra">
          <progress max={100} value={a.porcentaje} aria-label={`Avance de ${m.nombre}: ${a.porcentaje}%`} />
          <span className="num" aria-hidden="true">
            {a.porcentaje}%
          </span>
        </div>
      )}
      {/* Una compra sin avance solo repetiría su precio, que ya va arriba. */}
      {!(m.tipo === 'compra' && /^Precio(: \S+ MXN| por definir)$/.test(texto)) && <p className="meta-avance num">{texto}</p>}
      {a.aviso && <small className="hint">{a.aviso}</small>}
      {!compacta && m.nota && <p className="meta-nota">{m.nota}</p>}
      {!compacta && m.enlace && (
        <a className="meta-enlace" href={m.enlace} rel="noopener noreferrer" target="_blank">
          Ver enlace <ExternalLink size={13} aria-hidden="true" />
          <span className="region-vacia"> (se abre en otra pestaña)</span>
        </a>
      )}
      {historial.length > 0 && (
        <details className="meta-historial">
          <summary>Historial de medidas</summary>
          <ul>
            {historial.map((r, i) => (
              <li key={r.fecha + '|' + i}>
                {dateLabel(r.fecha)} · <span className="num">{numeroTexto(r.valor)} {m.unidad}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {anotando ? (
        <AnotarMedida
          meta={m}
          hoy={hoy}
          guardar={guardar}
          cerrar={() => {
            setAnotando(false)
            foco?.pedir(m.id)
          }}
        />
      ) : (
        <div className="meta-acciones">
          {sumable && !compacta && (
            <button
              className="secondary meta-veces"
              aria-label={`Quitar una vez a ${m.nombre}`}
              disabled={(m.hechas ?? 0) <= 0}
              onClick={() => void sumar(-1)}
            >
              −1
            </button>
          )}
          {sumable && (
            <button className="secondary meta-veces" aria-label={`Sumar una vez a ${m.nombre}`} onClick={() => void sumar(1)}>
              +1
            </button>
          )}
          {/* También vencida: se pudo comprar o lograr tarde. */}
          {palomeable && !m.logrado && (
            <button className="secondary" onClick={() => void lograr()}>
              {m.tipo === 'compra' ? 'Ya lo compré' : 'Ya lo logré'}
            </button>
          )}
          {palomeable && m.logrado && (
            <button className="secondary" onClick={() => void deshacer()}>
              Deshacer
            </button>
          )}
          {anotable && (
            <button className="secondary" onClick={() => setAnotando(true)}>
              Anotar medida
            </button>
          )}
          {editar && (
            <button className="text-btn" aria-label={`Editar ${m.nombre}`} onClick={() => editar(m)}>
              Editar
            </button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </li>
  )
}

// Lo que falta para las compras con precio de cada ámbito (este mes y este año).
function Totales({
  metas,
  ctx,
  ambitos,
  estado,
}: {
  metas: Meta[]
  ctx: CtxAvance
  ambitos: Ambito[]
  estado: 'cargando' | 'listo' | 'error'
}) {
  const t = totalesPorAmbito(metas, ctx)
  const mes = ctx.hoy.slice(0, 7)
  const ano = ctx.hoy.slice(0, 4)
  return (
    <div className="metas-totales">
      {ambitos.map((amb) => {
        const compras = metas.filter(
          (m) => m.ambito === amb && m.tipo === 'compra' && !m.logrado && !!m.monto && m.para?.slice(0, 4) === ano,
        )
        const hayMes = compras.some((m) => m.para === mes)
        return (
          <section key={amb} className="card metas-total" aria-labelledby={'metas-total-' + amb}>
            <h2 id={'metas-total-' + amb}>{AMBITOS_TEXTO[amb]}</h2>
            {!compras.length ? (
              <p className="quiet">Sin compras con precio para {ano}.</p>
            ) : estado === 'cargando' ? (
              <p className="quiet" role="status">
                Calculando…
              </p>
            ) : estado === 'error' ? (
              <p className="quiet">Sin cifra: no pude leer los saldos de tus apartados.</p>
            ) : (
              <dl className="metas-total-dl">
                {hayMes && (
                  <>
                    <dt>Compras de {monthLabel(mes).split(' de ')[0]}</dt>
                    <dd className="num">
                      Te faltan {mxn(t[amb].mes)}
                      {t[amb].estimadoMes && <span className={'chip ' + CHIP_ESTADO.estimado}>estimado</span>}
                    </dd>
                  </>
                )}
                <dt>Compras de {ano}</dt>
                <dd className="num">
                  Te faltan {mxn(t[amb].ano)}
                  {t[amb].estimadoAno && <span className={'chip ' + CHIP_ESTADO.estimado}>estimado</span>}
                </dd>
              </dl>
            )}
          </section>
        )
      })}
    </div>
  )
}

export function Metas({ settings }: { settings: Settings }) {
  const [hoy] = useState(() => hoyEnMexico())
  const { estado, metas, error, recargar, guardar } = useMetas()
  const av = useAvanceMetas(metas, settings, hoy)
  const [filtro, setFiltro] = useState<Filtro>('todas')
  // null: cerrado; 'nueva': agregar; una meta: editarla.
  const [dialogo, setDialogo] = useState<Meta | 'nueva' | null>(null)
  const [aviso, setAviso] = useState('')
  const [focoId, setFocoId] = useState<string | null>(null)
  const foco = useMemo<FocoMetas>(() => ({ id: focoId, pedir: setFocoId, listo: () => setFocoId(null) }), [focoId])
  const visibles = filtrar(metas, filtro)
  const grupos = gruposDeMetas(visibles, av.avance, hoy)
  const ambitos: Ambito[] = filtro === 'todas' ? ['personal', 'negocio'] : [filtro]
  return (
    <div className="metas">
      <div className="page-title fin-title">
        <h1>Metas</h1>
        <div className="fin-title-acciones">
          <button
            className="primary"
            disabled={estado !== 'listo'}
            onClick={() => {
              setAviso('')
              setDialogo('nueva')
            }}
          >
            <Plus size={16} aria-hidden="true" /> Agregar meta
          </button>
        </div>
      </div>
      <p className="hint fin-ayuda">
        Lo que quieres lograr este mes, este año o algún día. Una compra avanza con el saldo del apartado donde ahorras y
        una ganancia con tu flujo libre (lo que entra menos lo que sale; no es la utilidad fiscal).
      </p>
      <div className="seg" role="group" aria-label="Filtrar metas">
        {FILTROS.map((x) => (
          <button key={x.filtro} aria-pressed={filtro === x.filtro} onClick={() => setFiltro(x.filtro)}>
            {x.texto}
          </button>
        ))}
      </div>
      {aviso && (
        <p role="status" className="notice">
          {aviso}
        </p>
      )}
      {estado === 'cargando' ? (
        <p className="quiet" role="status">
          Cargando metas…
        </p>
      ) : estado === 'error' ? (
        <div className="g-error">
          <p role="alert">{error}</p>
          <button className="secondary" onClick={recargar}>
            Reintentar
          </button>
        </div>
      ) : (
        <>
          {av.estado === 'error' && (
            <div className="g-error">
              <p role="alert">No pude calcular el avance de algunas metas: {av.error}</p>
              <button className="secondary" onClick={av.reintentar}>
                Reintentar
              </button>
            </div>
          )}
          {metas.length > 0 && <Totales metas={metas} ctx={av.ctx} ambitos={ambitos} estado={av.estadoTotales} />}
          {!metas.length ? (
            <section className="card metas-vacio">
              <Target size={22} aria-hidden="true" />
              <p>Aún no tienes metas. Anota una compra que planeas, cuánto quieres ganar, un hábito o un número al que quieres llegar.</p>
              <button className="primary" onClick={() => setDialogo('nueva')}>
                <Plus size={16} aria-hidden="true" /> Agrega tu primera meta
              </button>
            </section>
          ) : !visibles.length ? (
            <p className="quiet">No tienes metas {filtro === 'negocio' ? 'del negocio' : 'personales'}.</p>
          ) : (
            grupos.map((g) => (
              <section key={g.grupo} className="card metas-grupo" aria-labelledby={'metas-' + g.grupo}>
                <h2 id={'metas-' + g.grupo}>
                  {g.titulo} <span className="chip plain">{g.items.length}</span>
                </h2>
                <ul className="metas-lista">
                  {g.items.map(({ meta, avance }) => (
                    <FilaMeta
                      key={meta.id}
                      meta={meta}
                      avance={avance}
                      hoy={hoy}
                      guardar={guardar}
                      foco={foco}
                      editar={(m) => {
                        setAviso('')
                        setDialogo(m)
                      }}
                    />
                  ))}
                </ul>
              </section>
            ))
          )}
        </>
      )}
      {dialogo && (
        <MetaDialog
          meta={dialogo === 'nueva' ? undefined : dialogo}
          metas={metas}
          cuentas={settings.finanzas.cuentas}
          hoy={hoy}
          guardar={guardar}
          close={() => setDialogo(null)}
          listo={(m) => {
            setAviso(m ? (dialogo === 'nueva' ? `Agregaste la meta «${m.nombre}».` : `Guardé «${m.nombre}».`) : 'Eliminé la meta.')
            setDialogo(null)
          }}
        />
      )}
    </div>
  )
}

// Inicio: «Tus metas de <mes>», hasta 3 metas del mes en curso con su avance
// (un hábito con veces lleva su +1) y «Ver todas». Sin metas guardadas,
// «Agrega tu primera meta» abre el diálogo aquí mismo. Solo carga facturas o
// avisos si alguna meta del mes los usa.
export function MetasInicio({ settings, verTodas }: { settings: Settings; verTodas: () => void }) {
  const [hoy] = useState(() => hoyEnMexico())
  const mes = hoy.slice(0, 7)
  const { estado, metas, error, recargar, guardar } = useMetas()
  const delMes = useMemo(() => metas.filter((m) => m.para === mes), [metas, mes])
  const av = useAvanceMetas(delMes, settings, hoy, metas)
  const [agregando, setAgregando] = useState(false)
  const [aviso, setAviso] = useState('')
  const { items, total } = metasDeInicio(delMes, av.avance, hoy)
  const nombreMes = monthLabel(mes).split(' de ')[0]
  return (
    <>
      <section className="card metas-inicio" aria-labelledby="inicio-metas">
        <div className="recent-head">
          <h2 id="inicio-metas">
            <Target size={18} aria-hidden="true" />
            Tus metas de {nombreMes}
          </h2>
          <button className="text-btn" onClick={verTodas}>
            Ver todas
            <ChevronRight size={14} aria-hidden="true" />
          </button>
        </div>
        {aviso && (
          <p role="status" className="notice">
            {aviso}
          </p>
        )}
        {estado === 'cargando' ? (
          <p className="quiet" role="status">
            Cargando metas…
          </p>
        ) : estado === 'error' ? (
          <div className="g-error">
            <p role="alert">{error}</p>
            <button className="secondary" onClick={recargar}>
              Reintentar
            </button>
          </div>
        ) : !metas.length ? (
          <div className="metas-vacio">
            <p className="quiet">Anota una compra que planeas, cuánto quieres ganar, un hábito o un número al que quieres llegar.</p>
            <button
              className="primary"
              onClick={() => {
                setAviso('')
                setAgregando(true)
              }}
            >
              <Plus size={16} aria-hidden="true" /> Agrega tu primera meta
            </button>
          </div>
        ) : !items.length ? (
          <p className="quiet">No tienes metas pendientes para {nombreMes}.</p>
        ) : (
          <>
            <ul className="metas-lista">
              {items.map(({ meta, avance }) => (
                <FilaMeta key={meta.id} meta={meta} avance={avance} hoy={hoy} guardar={guardar} compacta />
              ))}
            </ul>
            {total > items.length && (
              <p className="hint">
                Y {total - items.length} más en {nombreMes}.
              </p>
            )}
          </>
        )}
      </section>
      {/* Fuera de la tarjeta: su título no toma el tamaño de los de Inicio. */}
      {agregando && (
        <MetaDialog
          metas={metas}
          cuentas={settings.finanzas.cuentas}
          hoy={hoy}
          guardar={guardar}
          close={() => setAgregando(false)}
          listo={(m) => {
            // Una meta de otro periodo no sale en la tarjeta: se dice dónde está.
            if (m) setAviso(`Agregaste la meta «${m.nombre}».` + (m.para === mes ? '' : ' La ves en «Ver todas».'))
            setAgregando(false)
          }}
        />
      )}
    </>
  )
}
