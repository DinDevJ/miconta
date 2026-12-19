// Alertas diarias del consejero: solo cifras de `panorama`, sin IA.
import { MXN, etiquetasPagoSat, panorama, type Datos } from './panorama.ts'
import { daysLeft } from '../src/inicio.ts'

const DIAS_AVISO = 3

const diasTexto = (d: number) => (d <= 0 ? 'hoy' : d === 1 ? 'mañana' : `en ${d} días`)

export function alertasDelDia(datos: Datos, hoy: string): string[] {
  const p = panorama({ ...datos, hoy }, hoy.slice(0, 7))
  const alertas: string[] = []
  // Una tarjeta en $0.00 (ya pagada o sin compras) no tiene nada que avisar.
  for (const t of p.tarjetas ?? [])
    if (t.dias <= DIAS_AVISO && t.monto !== MXN(0n))
      alertas.push(
        `Tarjeta ${t.nombre}: vence ${diasTexto(t.dias)} (${t.fechaLimite}), a pagar ${t.monto}${t.soloManual ? ' (solo lo anotado a mano)' : ''}.`,
      )
  // Un mes ya pagado (acuse con pago, fecha y folio) no tiene nada que avisar.
  const sat = p.pagoSat
  if (sat && sat.total !== null && !sat.pagado) {
    const dias = daysLeft(hoy, sat.vence)
    if (dias >= 0 && dias <= DIAS_AVISO)
      alertas.push(`Pago al SAT: vence ${diasTexto(dias)} (${sat.vence}), estimado ${sat.total}${etiquetasPagoSat(sat)}.`)
  }
  for (const s of p.sinAvisos)
    alertas.push(`${s.banco} no manda avisos desde el ${s.desde}. Revisa que las notificaciones sigan activas.`)
  if (p.liquidez?.tono === 'Falta dinero')
    alertas.push(`Liquidez negativa: te faltan ${p.liquidez.monto.replace(/[-−]/, '')} entre tus cuentas y lo que debes pagar.`)
  if (p.revisar > 0)
    alertas.push(p.revisar === 1 ? 'Tienes 1 movimiento por revisar.' : `Tienes ${p.revisar} movimientos por revisar.`)
  if (p.cajitasSinRegistrar > 0)
    alertas.push(
      p.cajitasSinRegistrar === 1
        ? 'Tienes 1 movimiento de cajita sin registrar.'
        : `Tienes ${p.cajitasSinRegistrar} movimientos de cajita sin registrar.`,
    )
  return alertas
}

export const MESES_AVISOS = 13

// Meses con avisos que se cargan: los últimos 13 (este y los 12 anteriores),
// para comparar contra el mismo mes del año pasado. Fuera de ellos las
// herramientas dicen que no hay datos cargados en vez de dar $0.
export function ventanaAvisos(hoy: string): { desde: string; hasta: string } {
  const y = +hoy.slice(0, 4)
  const m = +hoy.slice(5, 7) - MESES_AVISOS
  const d = new Date(Date.UTC(y, m, 1))
  return { desde: d.toISOString().slice(0, 7), hasta: hoy.slice(0, 7) }
}

export const mesAnterior = (hoy: string) =>
  new Date(Date.UTC(+hoy.slice(0, 4), +hoy.slice(5, 7) - 2, 1)).toISOString().slice(0, 7)

export type DepsDiario = {
  cargarDatos: (hoy: string) => Promise<Datos>
  informe: (datos: Datos, mes: string) => Promise<string>
  enviar: (texto: string) => Promise<void>
  /** Registra el error sin secretos (el dueño solo recibe una nota corta). */
  registrarError?: (e: unknown) => void
}

export const FALLO_DIARIO = 'El aviso diario de miconta falló y hoy no pude revisar tus alertas. Revisa los registros de Vercel.'
export const falloInforme = (mes: string) =>
  `No pude escribir el informe de ${mes}. Las alertas de hoy sí se revisaron; pídemelo por aquí más tarde.`

// Alertas del día y, el día 2, el informe del mes anterior. Sin nada que decir
// no manda nada. Las alertas salen antes del informe para que una falla de
// Claude no las pierda; cualquier falla se registra y se le avisa al dueño.
export async function correrDiario(hoy: string, deps: DepsDiario): Promise<string[]> {
  const enviados: string[] = []
  const enviar = async (t: string) => {
    await deps.enviar(t)
    enviados.push(t)
  }
  const nota = async (texto: string) => {
    try {
      await enviar(texto)
    } catch (e) {
      deps.registrarError?.(e)
    }
  }
  let datos: Datos
  try {
    datos = await deps.cargarDatos(hoy)
    const alertas = alertasDelDia(datos, hoy)
    if (alertas.length) await enviar(['Alertas de hoy', ...alertas.map((a) => `- ${a}`)].join('\n'))
  } catch (e) {
    deps.registrarError?.(e)
    await nota(FALLO_DIARIO)
    return enviados
  }
  if (hoy.slice(8, 10) === '02') {
    const mes = mesAnterior(hoy)
    let informe: string
    try {
      informe = await deps.informe(datos, mes)
    } catch (e) {
      deps.registrarError?.(e)
      await nota(falloInforme(mes))
      return enviados
    }
    try {
      await enviar(informe)
    } catch (e) {
      deps.registrarError?.(e)
    }
  }
  return enviados
}
