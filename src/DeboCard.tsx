import { useState } from 'react'
import { ChevronDown, Scale } from 'lucide-react'
import type { encabezado, DeudaTarjeta } from './deuda'
import type { textoNetoVsMesPasado } from './finanzas'
import { aCentavos } from './flujo'
import { money, today } from './model'
import { chipVencimiento, mensajeAvisos, pagosVisibles } from './sobres'
import { InsigniaBanco } from './InsigniaBanco'
import { bancoDe, porPagarPorMes, type proximosPagos } from './tarjetas'

// Los estimados traen millonésimas: se muestran al centavo.
const mxn = (v: bigint) => money(aCentavos(v), 'MXN')
const diaMes = (f: string) =>
  new Date(f + 'T12:00:00Z').toLocaleDateString('es-MX', { day: 'numeric', month: 'long', timeZone: 'UTC' })

// «enero» o, de otro año que hoy, «enero de 2027».
function nombreMes(mes: string, hoy: string): string {
  const nombre = new Date(mes + '-15T12:00:00Z').toLocaleDateString('es-MX', { month: 'long', timeZone: 'UTC' })
  return mes.slice(0, 4) === hoy.slice(0, 4) ? nombre : nombre + ' de ' + mes.slice(0, 4)
}

type PagoVisible = Omit<ReturnType<typeof proximosPagos>[number], 'monto' | 'avisos'> & {
  monto: bigint | null
  avisos: number | null
}

// Lo que se paga de tarjetas en el mes más próximo con pagos, por el mes del
// corte (no la deuda total, que incluye las compras a meses que faltan) y, abajo, los pagos
// siguientes de cada tarjeta. Recibe los pagos de `pagosParaElMes` (una
// tarjeta ya pagada cuenta con su pago siguiente) ya pasados por `pagosVisibles`:
// mientras cargan los avisos o si fallaron, solo el mensaje, nunca una cifra a
// medias. Compartido por Finanzas e Inicio.
export function PorPagarMes({
  pagos,
  hoy,
  carga,
  reintentar,
  hayTarjetas = true,
}: {
  pagos: PagoVisible[]
  hoy: string
  hayTarjetas?: boolean
  carga: { state: 'cargando' | 'listo' | 'error'; error: string }
  reintentar?: () => void
}) {
  const estado = mensajeAvisos(carga.state, carga.error)
  if (estado !== null)
    return (
      <p className={carga.state === 'error' ? 'error' : 'quiet'} role={carga.state === 'error' ? 'alert' : 'status'}>
        {estado}
        {carga.state === 'error' && reintentar && (
          <>
            {' '}
            <button className="secondary" onClick={reintentar}>
              Reintentar
            </button>
          </>
        )}
      </p>
    )
  // Sin tarjetas con día de corte y de pago no hay pagos que calcular: no es
  // lo mismo que no deber nada.
  if (!hayTarjetas) return <p className="fin-line">No tienes tarjetas de crédito registradas.</p>
  if (pagos.length === 0)
    return <p className="fin-line">Agrega el día de corte y de pago de tus tarjetas para ver lo que pagas en el mes.</p>
  const r = porPagarPorMes(pagos, hoy)
  if (r === null) return <p className="fin-line">No tienes pagos de tarjeta pendientes.</p>
  const estadoMes = r.aproximado ? 'estimado' : 'capturado'
  // Solo tarjetas sin monto en el mes: no hay cifra que dar, nunca «$0.00».
  const conCifra = r.pagos.some((p) => !p.sinDatos)
  return (
    <div className="por-pagar">
      <p className="por-pagar-titulo">Por pagar en {nombreMes(r.mes, hoy)}</p>
      <div className="por-pagar-cifra">
        {conCifra ? (
          <>
            <span className="fin-amount num">
              {r.aproximado ? '~' : ''}
              {mxn(r.total)}
            </span>
            <span className={'chip ' + CHIP_ESTADO[estadoMes]}>{estadoMes}</span>
          </>
        ) : (
          <span className="fin-line">Sin monto todavía</span>
        )}
        {r.incompleto && conCifra && <span className="chip warn">Incompleto</span>}
        {r.vencido && <span className="chip bad">Vencido</span>}
      </div>
      <ul className="por-pagar-lista">
        {r.pagos.map((p) => (
          <li key={p.tarjeta.id}>
            {p.tarjeta.nombre} · corte {diaMes(p.fechaCorte)} ·{' '}
            {p.dias < 0 ? 'venció el ' + diaMes(p.fechaLimite) : 'límite ' + diaMes(p.fechaLimite)}
            {p.sinDatos && ' · sin monto'}
            {p.soloManual && ' · solo lo anotado a mano'}
          </li>
        ))}
      </ul>
      <p className="hint">
        Las tarjetas con corte en {nombreMes(r.mes, hoy)}, aunque su fecha límite caiga el mes siguiente.
      </p>
      {r.incompleto && <p className="hint">{SIN_MONTO}</p>}
      {r.soloManual && <p className="hint">{INCLUYE_MANUAL}</p>}
      {r.despues.length > 0 && (
        <>
          <p className="por-pagar-despues">Después:</p>
          <ul className="por-pagar-lista">
            {r.despues.map((p) => (
              <li key={p.tarjeta.id}>
                {p.tarjeta.nombre}{' '}
                {p.sinDatos ? (
                  'sin monto'
                ) : (
                  <b className="num">
                    {p.estado === 'capturado' ? '' : '~'}
                    {mxn(p.monto ?? 0n)}
                  </b>
                )}{' '}
                {p.soloManual && '(solo lo anotado a mano) '}· corte {diaMes(p.fechaCorte)}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

// Una tarjeta cuyo banco no avisa de compras con tarjeta y sin nada anotado
// para su corte (`sinDatos`): su pago no se sabe, no es $0.
export const SIN_MONTO =
  'Sin monto: tu banco no me avisa de las compras con esa tarjeta. Usa «Anotar lo de mi próximo pago» en Finanzas para completar la cifra, o anota cada compra con «Agregar gasto», arriba en Inicio o en Finanzas.'

// Una tarjeta así con gastos anotados a mano y nada anotado para su corte
// (`soloManual`): su cifra es solo lo anotado a mano.
export const SOLO_MANUAL = 'Solo lo que anotaste a mano; puede faltar algo.'

// La nota del total del mes cuando incluye una tarjeta `soloManual`.
export const INCLUYE_MANUAL = 'Incluye compras anotadas a mano; puede faltar algo.'

// Tras «Pagar ~$X»: «antes del 18 de enero» o, ya vencido, «(venció el 18 de enero)».
export const cuandoPagar = (p: { fechaLimite: string; dias: number }) =>
  p.dias < 0 ? '(venció el ' + diaMes(p.fechaLimite) + ')' : 'antes del ' + diaMes(p.fechaLimite)

// Sin monto: «Pagar antes del 18 de enero» o «Venció el 18 de enero».
export const fechaPago = (p: { fechaLimite: string; dias: number }) =>
  (p.dias < 0 ? 'Venció el ' : 'Pagar antes del ') + diaMes(p.fechaLimite)

// El chip de un saldo calculado: siempre con texto, nunca solo color.
export const CHIP_ESTADO = { capturado: 'plain', estimado: 'brand', desactualizado: 'warn' } as const

// La nota de un saldo anterior a los avisos cargados (unos 13 meses).
export const SIN_AJUSTES = 'Estimado sin ajustes anteriores: el saldo es anterior a los avisos cargados'

// El aviso de compra de Nu no dice si fue con débito o crédito.
const POSIBLE_DEBITO =
  'Si compraste con débito Nu, tu deuda puede salir de más: captura tu deuda para corregirla'

function Fila({
  d,
  pago,
  abrirMsi,
}: {
  d: DeudaTarjeta
  pago?: { fechaLimite: string; dias: number }
  abrirMsi: (tarjetaId: string) => void
}) {
  const chip = pago ? chipVencimiento(pago.dias) : null
  const sinLigar = d.sinLigar[0]
  return (
    <li>
      <div>
        <span className="banco-linea">
          <InsigniaBanco banco={bancoDe(d.tarjeta.institucion)} />
          <b>
            {d.tarjeta.nombre}
            {d.tarjeta.terminacion && <small> ·· {d.tarjeta.terminacion}</small>}
          </b>
        </span>
        {d.estado === 'sinCaptura' || d.monto === null ? (
          <span className="fin-line">Sin deuda capturada</span>
        ) : (
          <span className="fin-line debo-monto">
            <b className="num">{mxn(d.monto)}</b>
            <span className={'chip ' + CHIP_ESTADO[d.estado]}>{d.estado}</span>
          </span>
        )}
        {d.monto !== null && d.aMeses > 0n && (
          <small className="help">(de eso, {mxn(d.aMeses)} a meses por facturar)</small>
        )}
        {/* Las compras con intereses no entran en «de eso»: no se sabe si el
            banco mete los intereses futuros en su saldo. */}
        {d.conIntereses.faltan > 0n && (
          <small className="help">
            Faltan {mxn(d.conIntereses.faltan)} en mensualidades; de eso ~{mxn(d.conIntereses.intereses)} son
            intereses
          </small>
        )}
        {d.estado === 'desactualizado' && (
          <small className="help">No sé a qué tarjeta fue un pago reciente: actualiza su saldo</small>
        )}
        {d.sinAvisos && (
          <small className="help">
            {d.manuales > 0
              ? 'Tu banco no avisa las compras de esta tarjeta: solo suma lo que anotaste a mano'
              : 'Tu banco no avisa las compras de esta tarjeta: anótalas con «Agregar gasto», arriba en Inicio o en Finanzas'}
          </small>
        )}
        {d.sinAjustesAnteriores && <small className="help">{SIN_AJUSTES}</small>}
        {d.posibleDebito && <small className="help">{POSIBLE_DEBITO}</small>}
        {pago && <span className="fin-line">{fechaPago(pago)}</span>}
        {sinLigar && <small className="help">Liga el aviso de {sinLigar.concepto} para no contarla completa</small>}
        <span className="debo-acciones">
          <button className="secondary" onClick={() => abrirMsi(d.tarjeta.id)}>
            Compras a meses ({d.tarjeta.msi?.length ?? 0})
          </button>
        </span>
      </div>
      {chip && pago && <span className={'chip ' + (pago.dias < 0 ? 'bad' : 'warn')}>{chip}</span>}
    </li>
  )
}

// En Finanzas, debajo de los 3 KPI. A la izquierda lo que se paga de tarjetas
// en el mes más próximo (`PorPagarMes`) y la deuda total con compras a meses,
// que abre y cierra (cerrado al entrar) el desglose por tarjeta (capturada o
// estimada con los avisos). A la derecha (debajo en celular) Tengo / Debo /
// Neto y lo que generan las cajitas. Sin los avisos cargados no muestra
// cifras: cambiarían al llegar.
export function DeboCard({
  datos,
  pagos: proximos,
  porPagar,
  carga,
  abrirMsi,
  vsMesPasado,
  teDeben = 0n,
}: {
  datos: ReturnType<typeof encabezado>
  // Lo que te deben de tus préstamos («Te deben»): va aparte, nunca en Tengo
  // ni en Neto (ese dinero no ha regresado).
  teDeben?: bigint
  // «+$X vs el mes pasado» (`textoNetoVsMesPasado`), solo con saldos
  // capturados; null si no hay cuentas que comparar.
  vsMesPasado: ReturnType<typeof textoNetoVsMesPasado>
  // Los próximos pagos de las tarjetas con los mismos avisos (`sobres.tarjetas`
  // pasados por `pagosAlDia`): la fecha de pago de cada fila, o la vencida.
  pagos: ReturnType<typeof proximosPagos>
  // Los mismos pasados por `pagosParaElMes`, para «Por pagar en <mes>».
  porPagar: ReturnType<typeof proximosPagos>
  abrirMsi: (tarjetaId: string) => void
  carga: { state: 'cargando' | 'listo' | 'error'; error: string }
}) {
  const { state } = carga
  const [abierto, setAbierto] = useState(false)
  const pagos = new Map(proximos.map((p) => [p.tarjeta.id, p]))
  return (
    <section className="card fin-card fin-wide debo" aria-labelledby="fin-debo">
      <h2 id="fin-debo">
        <Scale size={18} />
        Tarjetas: por pagar y deuda
      </h2>
      {state !== 'listo' ? (
        <p className={state === 'error' ? 'error' : 'quiet'} role={state === 'error' ? 'alert' : 'status'}>
          {mensajeAvisos(state, carga.error)}
        </p>
      ) : (
        <div className="debo-cols">
          <div className="debo-izq">
            <PorPagarMes
              pagos={pagosVisibles(porPagar, state)}
              hoy={today()}
              carga={carga}
              hayTarjetas={datos.tarjetas.length > 0}
            />
            {datos.tarjetas.length > 0 ? (
              <>
                <button
                  type="button"
                  className="debo-total debo-toggle"
                  aria-expanded={abierto}
                  aria-controls="fin-debo-tarjetas"
                  onClick={() => setAbierto((a) => !a)}
                >
                  <span>
                    Deuda total con compras a meses: <b className="num">{mxn(datos.debo)}</b>
                  </span>
                  <ChevronDown size={18} className="debo-flecha" aria-hidden="true" />
                </button>
                <div id="fin-debo-tarjetas" className="debo-detalle" hidden={!abierto}>
                  <ul className="tarjetas">
                    {datos.tarjetas.map((d) => (
                      <Fila key={d.tarjeta.id} d={d} pago={pagos.get(d.tarjeta.id)} abrirMsi={abrirMsi} />
                    ))}
                  </ul>
                </div>
              </>
            ) : (
              <p className="fin-line debo-total">
                Deuda total con compras a meses: <b className="num">{mxn(datos.debo)}</b>
              </p>
            )}
          </div>
          <div className="debo-panel">
            <dl>
              <div>
                <dt>Tengo</dt>
                <dd className="debo-cifra num">{mxn(datos.tengo)}</dd>
                {datos.incompleto && <dd className="help">Tengo incompleto: actualiza tus saldos</dd>}
              </div>
              <div>
                <dt>Debo</dt>
                <dd className="debo-cifra num">{mxn(datos.debo)}</dd>
                {datos.sinCaptura > 0 && (
                  <dd className="help">
                    {datos.sinCaptura === 1 ? '1 tarjeta' : datos.sinCaptura + ' tarjetas'} sin deuda capturada
                  </dd>
                )}
              </div>
              <div>
                <dt>Neto</dt>
                {/* `money` pone el signo − en el texto, no solo el color. */}
                <dd className={'debo-cifra num' + (datos.neto < 0n ? ' debo-negativo' : '')}>{mxn(datos.neto)}</dd>
                {vsMesPasado && <dd className="debo-vs num">{vsMesPasado.cambio}</dd>}
                {vsMesPasado?.nota && <dd className="help">{vsMesPasado.nota}</dd>}
              </div>
              {teDeben > 0n && (
                <div>
                  <dt>Te deben</dt>
                  <dd className="debo-cifra num">{mxn(teDeben)}</dd>
                  <dd className="help">Préstamos; no entra en Tengo ni en Neto</dd>
                </div>
              )}
              {datos.generan30d > 0n && (
                <div>
                  <dt>Tus cajitas te generan</dt>
                  <dd className="debo-cifra">
                    <span className="num">~{mxn(datos.generan30d)}</span> <small>al mes</small>
                  </dd>
                </div>
              )}
            </dl>
            {datos.sinAjustesAnteriores > 0 && (
              <p className="hint">
                {datos.sinAjustesAnteriores === 1
                  ? '1 saldo es anterior a los avisos cargados'
                  : datos.sinAjustesAnteriores + ' saldos son anteriores a los avisos cargados'}
                : estimado sin ajustes anteriores. Actualiza tus saldos.
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
