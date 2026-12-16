// Alertas diarias del consejero: solo cifras de `panorama`, sin IA.
import { MXN, panorama, type Datos } from './panorama.ts'
import { daysLeft } from '../src/inicio.ts'

const DIAS_AVISO = 3

const diasTexto = (d: number) => (d <= 0 ? 'hoy' : d === 1 ? 'mañana' : `en ${d} días`)

export function alertasDelDia(datos: Datos, hoy: string): string[] {
  const p = panorama({ ...datos, hoy }, hoy.slice(0, 7))
  const alertas: string[] = []
  // Una tarjeta en $0.00 (ya pagada o sin compras) no tiene nada que avisar.
  for (const t of p.tarjetas)
    if (t.dias <= DIAS_AVISO && t.monto !== MXN(0n))
      alertas.push(`Tarjeta ${t.nombre}: vence ${diasTexto(t.dias)} (${t.fechaLimite}), a pagar ${t.monto}.`)
  const dias = daysLeft(hoy, p.pagoSat.vence)
  if (p.pagoSat.total !== null && dias >= 0 && dias <= DIAS_AVISO)
    alertas.push(`Pago al SAT: vence ${diasTexto(dias)} (${p.pagoSat.vence}), estimado ${p.pagoSat.total}.`)
  for (const s of p.sinAvisos)
    alertas.push(`${s.banco} no manda avisos desde el ${s.desde}. Revisa que las notificaciones sigan activas.`)
  if (p.liquidez?.tono === 'Falta dinero')
    alertas.push(`Liquidez negativa: te faltan ${p.liquidez.monto.replace(/[-−]/, '')} entre tus cuentas y lo que debes pagar.`)
  if (p.revisar > 0)
    alertas.push(p.revisar === 1 ? 'Tienes 1 movimiento por revisar.' : `Tienes ${p.revisar} movimientos por revisar.`)
  return alertas
}

// Meses con avisos que hacen falta: del mes de hace dos meses al actual
// (30 días de actividad previa y el mes anterior contra el de antes).
export function ventanaAvisos(hoy: string): { desde: string; hasta: string } {
  const y = +hoy.slice(0, 4)
  const m = +hoy.slice(5, 7) - 3
  const d = new Date(Date.UTC(y, m, 1))
  return { desde: d.toISOString().slice(0, 7), hasta: hoy.slice(0, 7) }
}

export const mesAnterior = (hoy: string) =>
  new Date(Date.UTC(+hoy.slice(0, 4), +hoy.slice(5, 7) - 2, 1)).toISOString().slice(0, 7)

export type DepsDiario = {
  cargarDatos: (hoy: string) => Promise<Datos>
  informe: (datos: Datos, mes: string) => Promise<string>
  enviar: (texto: string) => Promise<void>
}

// Alertas del día y, el día 2, el informe del mes anterior. Sin nada que decir no manda nada.
export async function correrDiario(hoy: string, deps: DepsDiario): Promise<string[]> {
  const datos = await deps.cargarDatos(hoy)
  const mensajes: string[] = []
  const alertas = alertasDelDia(datos, hoy)
  if (alertas.length) mensajes.push(['Alertas de hoy', ...alertas.map((a) => `- ${a}`)].join('\n'))
  if (hoy.slice(8, 10) === '02') mensajes.push(await deps.informe(datos, mesAnterior(hoy)))
  for (const m of mensajes) await deps.enviar(m)
  return mensajes
}
