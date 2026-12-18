import { Scale } from 'lucide-react'
import type { encabezado, DeudaTarjeta } from './deuda'
import { aCentavos } from './flujo'
import { money, today } from './model'
import { chipVencimiento, mensajeAvisos } from './sobres'
import { InsigniaBanco } from './InsigniaBanco'
import { bancoDe, proximosPagos } from './tarjetas'

// Los estimados traen millonésimas: se muestran al centavo.
const mxn = (v: bigint) => money(aCentavos(v), 'MXN')
const diaMes = (f: string) =>
  new Date(f + 'T12:00:00Z').toLocaleDateString('es-MX', { day: 'numeric', month: 'long', timeZone: 'UTC' })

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
  abrirPago,
}: {
  d: DeudaTarjeta
  pago?: { fechaLimite: string; dias: number }
  abrirMsi: (tarjetaId: string) => void
  abrirPago: (tarjetaId: string) => void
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
        {d.estado === 'desactualizado' && (
          <small className="help">No sé a qué tarjeta fue un pago reciente: actualiza su saldo</small>
        )}
        {d.sinAvisos && <small className="help">Sin avisos de compras de esta tarjeta</small>}
        {d.sinAjustesAnteriores && <small className="help">{SIN_AJUSTES}</small>}
        {d.posibleDebito && <small className="help">{POSIBLE_DEBITO}</small>}
        {pago && <span className="fin-line">Pagar antes del {diaMes(pago.fechaLimite)}</span>}
        {sinLigar && <small className="help">Liga el aviso de {sinLigar.concepto} para no contarla completa</small>}
        <span className="debo-acciones">
          <button className="secondary" onClick={() => abrirMsi(d.tarjeta.id)}>
            Compras a meses ({d.tarjeta.msi?.length ?? 0})
          </button>
          {/* Sin corte y límite no hay periodo por pagar (ni "Pagar ~$X"). */}
          {pago && (
            <button
              className="secondary"
              aria-label={'Anotar lo de mi próximo pago de ' + d.tarjeta.nombre}
              onClick={() => abrirPago(d.tarjeta.id)}
            >
              Anotar lo de mi próximo pago
            </button>
          )}
        </span>
      </div>
      {chip && pago && <span className={'chip ' + (pago.dias < 0 ? 'bad' : 'warn')}>{chip}</span>}
    </li>
  )
}

// "Debo en total" arriba de Finanzas: la deuda de cada tarjeta (capturada o
// estimada con los avisos) y Tengo / Debo / Neto. Sin los avisos cargados no
// muestra cifras: cambiarían al llegar.
export function DeboCard({
  datos,
  carga,
  abrirMsi,
  abrirPago,
}: {
  datos: ReturnType<typeof encabezado>
  abrirMsi: (tarjetaId: string) => void
  abrirPago: (tarjetaId: string) => void
  carga: { state: 'cargando' | 'listo' | 'error'; error: string }
}) {
  const { state } = carga
  // La fecha de pago no depende de los avisos: solo de corte y límite.
  const pagos = new Map(
    proximosPagos(
      datos.tarjetas.map((d) => d.tarjeta),
      [],
      today(),
    ).map((p) => [p.tarjeta.id, p]),
  )
  return (
    <section className="card fin-card fin-wide debo" aria-labelledby="fin-debo">
      <h2 id="fin-debo">
        <Scale size={18} />
        Debo en total
      </h2>
      {state !== 'listo' ? (
        <p className={state === 'error' ? 'error' : 'quiet'} role={state === 'error' ? 'alert' : 'status'}>
          {mensajeAvisos(state, carga.error)}
        </p>
      ) : (
        <>
          <div className="fin-amount num">{mxn(datos.debo)}</div>
          {datos.tarjetas.length > 0 && (
            <ul className="tarjetas">
              {datos.tarjetas.map((d) => (
                <Fila
                  key={d.tarjeta.id}
                  d={d}
                  pago={pagos.get(d.tarjeta.id)}
                  abrirMsi={abrirMsi}
                  abrirPago={abrirPago}
                />
              ))}
            </ul>
          )}
          {datos.sinCaptura > 0 && (
            <p className="hint">
              {datos.sinCaptura === 1 ? '1 tarjeta' : datos.sinCaptura + ' tarjetas'} sin deuda capturada
            </p>
          )}
          <p className="debo-neto">
            <span>
              Tengo <b className="num">{mxn(datos.tengo)}</b>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Debo <b className="num">{mxn(datos.debo)}</b>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {/* `money` pone el signo − en el texto, no solo el color. */}
              Neto <b className={'num' + (datos.neto < 0n ? ' debo-negativo' : '')}>{mxn(datos.neto)}</b>
            </span>
          </p>
          {datos.incompleto && <p className="hint">Tengo incompleto: actualiza tus saldos</p>}
          {datos.sinAjustesAnteriores > 0 && (
            <p className="hint">
              {datos.sinAjustesAnteriores === 1
                ? '1 saldo es anterior a los avisos cargados'
                : datos.sinAjustesAnteriores + ' saldos son anteriores a los avisos cargados'}
              : estimado sin ajustes anteriores. Actualiza tus saldos.
            </p>
          )}
          {datos.generan30d > 0n && (
            <p className="fin-line">
              Tus cajitas te generan <b className="num">~{mxn(datos.generan30d)}</b> al mes
            </p>
          )}
        </>
      )}
    </section>
  )
}
