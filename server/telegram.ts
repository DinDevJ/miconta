// Bot de Telegram del consejero: lógica pura con dependencias inyectadas.
import { timingSafeEqual } from 'node:crypto'
import { movimientosDe } from '../src/movimientos.ts'
import { money } from '../src/model.ts'
import type { Turno } from './consejero.ts'
import { etiquetasPagoSat, panorama, type Datos, type PagoSat } from './panorama.ts'

export type FetchImpl = typeof fetch

const TROZO = 4000
// Las últimas 6 vueltas: 6 preguntas con su respuesta.
export const MAX_TURNOS = 12
export const MAX_HISTORIAL = 8 * 1024
const DISCULPA = 'Perdón, no pude procesar tu mensaje. Intenta de nuevo en un rato.'
const AYUDA = 'Escríbeme una pregunta sobre tus gastos, ingresos, tarjetas o impuestos. Comandos: /resumen, /tarjetas, /revisar.'

// Comparación en tiempo constante; longitudes distintas no son iguales.
export function secretoIgual(recibido: string | null | undefined, esperado: string): boolean {
  const a = Buffer.from(recibido ?? '')
  const b = Buffer.from(esperado)
  return a.length === b.length && timingSafeEqual(a, b)
}

// Variables de entorno obligatorias; devuelve la primera que falta.
export function faltante(env: Record<string, string | undefined>, nombres: string[]): string | null {
  return nombres.find((n) => !env[n]) ?? null
}

// Fecha de hoy en México (UTC-6 sin horario de verano), AAAA-MM-DD.
export function hoyMexico(ahora: Date = new Date()): string {
  return new Date(ahora.getTime() - 6 * 3600_000).toISOString().slice(0, 10)
}

// Errores para el registro: solo el mensaje, sin los secretos que se le pasen.
export function mensajeSeguro(e: unknown, secretos: (string | undefined)[] = []): string {
  let m = e instanceof Error ? e.message : 'error desconocido'
  for (const s of secretos) if (s && s.length >= 4) m = m.split(s).join('***')
  return m
}

// Últimas 6 vueltas (12 turnos) y, si aún pesan más de 8 KB de JSON, quita los más viejos.
export function recortarHistorial(h: Turno[]): Turno[] {
  let r = h.slice(-MAX_TURNOS)
  while (r.length > 0 && Buffer.byteLength(JSON.stringify(r)) > MAX_HISTORIAL) r = r.slice(1)
  return r
}

export function trozos(texto: string): string[] {
  const r: string[] = []
  let i = 0
  while (i < texto.length) {
    let fin = Math.min(i + TROZO, texto.length)
    // No partir un par sustituto (emoji): si el trozo acabaría en la mitad alta, termina una unidad antes.
    if (fin < texto.length) {
      const u = texto.charCodeAt(fin - 1)
      if (u >= 0xd800 && u <= 0xdbff) fin--
    }
    r.push(texto.slice(i, fin))
    i = fin
  }
  return r.length ? r : ['']
}

export async function enviarTelegram(
  token: string,
  chatId: string,
  texto: string,
  fetchImpl: FetchImpl = fetch,
): Promise<void> {
  for (const parte of trozos(texto)) {
    const res = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: parte }),
    })
    if (!res.ok) throw new Error(`Telegram rechazó el mensaje (HTTP ${res.status}).`)
  }
}

const MXN = (v: bigint) => money(v, 'MXN').replace(/ MXN$/, '')

// Un pago ya hecho no se presenta como deuda, ni uno provisional o incompleto como final.
export function textoPagoSat(s: PagoSat): string {
  if (s.pagado) return `Pago al SAT de ${s.mes}: pagado el ${s.pagadoEl}`
  if (s.total === null) return `Pago al SAT de ${s.mes}: sin calcular (vence ${s.vence})`
  return `Pago al SAT de ${s.mes}: ${s.total}${etiquetasPagoSat(s)} (vence ${s.vence})`
}

export function textoResumen(d: Datos): string {
  const p = panorama(d, d.hoy.slice(0, 7))
  const l = [`Resumen de ${p.mes}`, `Ingresos: ${p.ingresos}`, `Gastos: ${p.gastos}`]
  if (p.flujoLibre !== null) l.push(`Flujo libre: ${p.flujoLibre}`)
  if (p.pagoSat) l.push(textoPagoSat(p.pagoSat))
  if (p.liquidez) l.push(`Liquidez: ${p.liquidez.monto} (${p.liquidez.tono})`)
  // La misma cifra que la «Deuda total con compras a meses» de Finanzas; sin deuda capturada no hay renglón. Si está
  // incompleta, desactualizada o faltan tarjetas por capturar, la nota va en los avisos.
  if (p.deudaTotal !== null) l.push(`Debo en total: ${p.deudaTotal}`)
  if (p.porCategoria.length) l.push('Por categoría:', ...p.porCategoria.map((c) => `- ${c.categoria}: ${c.monto}`))
  // El panorama ya avisa «N movimientos por revisar.»: no se repite.
  l.push(...p.avisos)
  return l.join('\n')
}

export function textoTarjetas(d: Datos): string {
  const p = panorama(d, d.hoy.slice(0, 7))
  if (!p.tarjetas || p.tarjetas.length === 0) return 'No tienes tarjetas con corte y fecha límite configurados.'
  const monto = (t: NonNullable<typeof p.tarjetas>[number]) =>
    t.sinDatos ? 'sin monto (el banco no avisa compras)' : t.soloManual ? `${t.monto} (solo lo anotado a mano)` : t.monto
  return ['Próximos pagos de tarjeta', ...p.tarjetas.map((t) => `- ${t.nombre}: ${monto(t)}, vence ${t.fechaLimite} (${t.dias === 0 ? 'hoy' : `en ${t.dias} d`})`)].join('\n')
}

export function textoRevisar(d: Datos): string {
  const movs = movimientosDe(d.avisos, d.settings.reglas, d.acuses).filter((m) => m.tipo === 'revisar')
  if (movs.length === 0) return 'No tienes movimientos por revisar.'
  const l = [`Movimientos por revisar: ${movs.length}`]
  for (const m of movs.slice(0, 10))
    l.push(`- ${m.fecha.slice(0, 10)} ${m.banco}${m.comercio ? ' ' + m.comercio : ''}${m.monto === null ? '' : ' ' + MXN(m.monto)}`)
  if (movs.length > 10) l.push(`… y ${movs.length - 10} más. Corrígelos en miconta.`)
  return l.join('\n')
}

export type Update = { message?: { chat?: { id?: number | string }; text?: string } }
export type DepsTelegram = {
  hoy: string
  cargarDatos: (hoy: string) => Promise<Datos>
  responder: (pregunta: string, historial: Turno[], datos: Datos) => Promise<{ texto: string }>
  leerHistorial: () => Promise<Turno[]>
  guardarHistorial: (h: Turno[]) => Promise<void>
  enviar: (texto: string) => Promise<void>
  registrarError?: (e: unknown) => void
}

export async function manejarUpdate(
  update: Update,
  env: { chatId: string },
  deps: DepsTelegram,
): Promise<{ responder?: string }> {
  const m = update?.message
  const texto = typeof m?.text === 'string' ? m.text.trim() : ''
  if (!m || String(m.chat?.id ?? '') !== env.chatId || !texto) return {}
  try {
    let salida: string
    const comando = texto.startsWith('/') ? texto.split(/[\s@]/)[0].toLowerCase() : ''
    if (comando === '/start' || comando === '/ayuda') salida = AYUDA
    else if (comando === '/resumen') salida = textoResumen(await deps.cargarDatos(deps.hoy))
    else if (comando === '/tarjetas') salida = textoTarjetas(await deps.cargarDatos(deps.hoy))
    else if (comando === '/revisar') salida = textoRevisar(await deps.cargarDatos(deps.hoy))
    else {
      const datos = await deps.cargarDatos(deps.hoy)
      const historial = await deps.leerHistorial()
      salida = (await deps.responder(texto, historial, datos)).texto
      await deps.enviar(salida)
      // La respuesta ya salió: si el historial no se guarda solo se registra.
      try {
        await deps.guardarHistorial(
          recortarHistorial([...historial, { rol: 'usuario', texto }, { rol: 'consejero', texto: salida }]),
        )
      } catch (e) {
        deps.registrarError?.(e)
      }
      return { responder: salida }
    }
    await deps.enviar(salida)
    return { responder: salida }
  } catch (e) {
    deps.registrarError?.(e)
    try {
      await deps.enviar(DISCULPA)
    } catch (e2) {
      deps.registrarError?.(e2)
    }
    return { responder: DISCULPA }
  }
}
