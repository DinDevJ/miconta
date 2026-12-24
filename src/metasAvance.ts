// Avance de cada meta, su grupo en la vista y lo que falta por ámbito. Puro y
// probado (`tests/metas.test.mjs`): «hoy» es la fecha de México (AAAA-MM-DD);
// montos en millonésimas `bigint`. Las compras usan el saldo de su apartado
// según `estimados` (el mismo de Finanzas); las ganancias, el flujo libre o lo
// cobrado de `flujo.ts` (criterio de caja, no la utilidad fiscal).
import type { Receipt } from './api.ts'
import type { Finanzas } from './finanzas.ts'
import { flujoAcumulado, flujoLibre, type Flujo } from './flujo.ts'
import type { Ambito, Meta } from './metas.ts'
import { dateLabel, monthLabel, money, units, type Entry } from './model.ts'
import type { Estimado } from './rendimiento.ts'
import { notaExcluidas } from './tendencia.ts'

export type Avance = {
  estado: 'aun-no' | 'en-curso' | 'cumplida' | 'no-cumplida' | 'logrado' | 'sin-avance'
  texto: string
  // 0–100 (entero, hacia abajo) cuando hay con qué medir; si no, null.
  porcentaje: number | null
  // El estado del saldo del apartado de una compra.
  chip?: 'estimado' | 'desactualizado' | 'capturado'
  aviso?: string
}
export type CtxAvance = {
  hoy: string
  finanzas: Finanzas
  estimados: Map<string, Estimado>
  rows: Entry[]
  receipts: Receipt[]
  metas: Meta[]
}
// `por-calcular`: una ganancia de un periodo terminado mientras sus cifras
// cargan o si no se pudieron leer (aún no se sabe si es lograda o pasada).
export type Grupo = 'este-mes' | 'este-ano' | 'mas-adelante' | 'algun-dia' | 'por-calcular' | 'logradas' | 'pasadas'
export const GRUPOS: readonly Grupo[] = [
  'este-mes',
  'este-ano',
  'mas-adelante',
  'algun-dia',
  'por-calcular',
  'logradas',
  'pasadas',
]

const mxn = (v: bigint) => money(v, 'MXN')
const ordinal = (mes: string) => +mes.slice(0, 4) * 12 + +mes.slice(5, 7) - 1
// Primer y último mes (AAAA-MM) de un periodo 'AAAA-MM' o 'AAAA'.
export function periodoMeta(para: string): { inicio: string; fin: string } {
  return para.length === 4 ? { inicio: para + '-01', fin: para + '-12' } : { inicio: para, fin: para }
}
// Si el periodo aún no empieza, va en curso o ya terminó, según el mes de hoy.
export function fasePeriodo(para: string, hoy: string): 'futuro' | 'en-curso' | 'terminado' {
  const mes = hoy.slice(0, 7)
  const { inicio, fin } = periodoMeta(para)
  return inicio > mes ? 'futuro' : fin < mes ? 'terminado' : 'en-curso'
}
const pct = (parte: bigint, total: bigint): number =>
  total <= 0n || parte <= 0n ? 0 : parte >= total ? 100 : Number((parte * 100n) / total)

// Lo que hay que juntar al mes, del mes en curso al mes objetivo inclusive (una
// meta de año llega a diciembre), redondeado hacia arriba al centavo. Null si no
// falta nada o el periodo ya pasó.
export function alMesParaLlegar(faltan: bigint, mesActual: string, para: string): bigint | null {
  if (faltan <= 0n) return null
  const meses = ordinal(periodoMeta(para).fin) - ordinal(mesActual) + 1
  if (meses < 1) return null
  const centavo = 10000n
  const porMes = (faltan + BigInt(meses) - 1n) / BigInt(meses)
  return ((porMes + centavo - 1n) / centavo) * centavo
}

// Un hábito con veces suma (+1/−1) solo mientras su periodo va en curso.
export function puedeSumar(m: Meta, hoy: string): boolean {
  return m.tipo === 'habito' && m.veces !== undefined && !!m.para && fasePeriodo(m.para, hoy) === 'en-curso'
}

const vencio = (para: string) => `Venció en ${monthLabel(periodoMeta(para).fin)}`
const conVencio = (a: Avance, m: Meta, hoy: string): Avance =>
  m.para && fasePeriodo(m.para, hoy) === 'terminado'
    ? { ...a, estado: 'no-cumplida', texto: vencio(m.para) + ' · ' + a.texto }
    : a

function avanceCompra(m: Meta, ctx: CtxAvance): Avance {
  if (m.logrado) {
    const costo = m.logrado.monto ? ` por ${mxn(units(m.logrado.monto))}` : ''
    return { estado: 'logrado', texto: `Lo compraste el ${dateLabel(m.logrado.fecha)}${costo}`, porcentaje: null }
  }
  const precio = m.monto ? units(m.monto) : null
  const textoPrecio = precio === null ? 'Precio por definir' : `Precio: ${mxn(precio)}`
  if (!m.apartadoId) return conVencio({ estado: 'sin-avance', texto: textoPrecio, porcentaje: null }, m, ctx.hoy)
  const cuenta = ctx.finanzas.cuentas.find((c) => c.id === m.apartadoId)
  if (!cuenta || cuenta.tipo === 'tarjeta')
    return conVencio({ estado: 'sin-avance', texto: `${textoPrecio} · Apartado borrado`, porcentaje: null }, m, ctx.hoy)
  const otras = ctx.metas
    .filter((o) => o.id !== m.id && o.tipo === 'compra' && !o.logrado && o.apartadoId === m.apartadoId)
    .map((o) => o.nombre)
  const aviso = otras.length ? { aviso: 'Este apartado también es de: ' + otras.join(', ') } : {}
  const e = ctx.estimados.get(cuenta.id)
  if (!e)
    return conVencio(
      { estado: 'sin-avance', texto: `${textoPrecio} · «${cuenta.nombre}» aún no tiene saldo`, porcentaje: null, ...aviso },
      m,
      ctx.hoy,
    )
  const base = { chip: e.estado, ...aviso }
  if (precio === null)
    return conVencio(
      { estado: 'en-curso', texto: `Llevas ${mxn(e.monto)} en «${cuenta.nombre}» · precio por definir`, porcentaje: null, ...base },
      m,
      ctx.hoy,
    )
  const faltan = precio - e.monto
  if (faltan <= 0n)
    return conVencio(
      { estado: 'en-curso', texto: `Ya juntaste los ${mxn(precio)} en «${cuenta.nombre}»`, porcentaje: 100, ...base },
      m,
      ctx.hoy,
    )
  let texto = `Llevas ${mxn(e.monto)} de ${mxn(precio)} · Te faltan ${mxn(faltan)}`
  const mes = ctx.hoy.slice(0, 7)
  if (m.para && periodoMeta(m.para).fin > mes) {
    const alMes = alMesParaLlegar(faltan, mes, m.para)
    if (alMes !== null) texto += ` · ~${mxn(alMes)} al mes para llegar en ${monthLabel(periodoMeta(m.para).fin)}`
  }
  return conVencio({ estado: 'en-curso', texto, porcentaje: pct(e.monto, precio), ...base }, m, ctx.hoy)
}

function flujoDe(para: string, ctx: CtxAvance): Flujo {
  if (para.length === 7) return flujoLibre(ctx.rows, ctx.receipts, para)
  const mes = ctx.hoy.slice(0, 7)
  const fin = periodoMeta(para).fin
  return flujoAcumulado(ctx.rows, ctx.receipts, fin < mes ? fin : mes)
}

function avanceGanancia(m: Meta, ctx: CtxAvance): Avance {
  if (!m.para || !m.monto) return { estado: 'sin-avance', texto: 'Faltan el periodo o el objetivo', porcentaje: null }
  const objetivo = units(m.monto)
  const fase = fasePeriodo(m.para, ctx.hoy)
  if (fase === 'futuro') return { estado: 'aun-no', texto: `Aún no empieza · objetivo ${mxn(objetivo)}`, porcentaje: null }
  const f = flujoDe(m.para, ctx)
  const valor = m.medida === 'cobrado' ? f.cobrado : f.libre
  const nota = notaExcluidas(f.excluded, 'fuera del cálculo')
  const aviso = nota ? { aviso: nota } : {}
  const de = `${mxn(valor)} de ${mxn(objetivo)}`
  const porcentaje = pct(valor, objetivo)
  if (fase === 'en-curso') return { estado: 'en-curso', texto: `Vas en ${de}`, porcentaje, ...aviso }
  return valor >= objetivo
    ? { estado: 'cumplida', texto: `Cumplida · ${de}`, porcentaje, ...aviso }
    : { estado: 'no-cumplida', texto: `No se cumplió · ${de}`, porcentaje, ...aviso }
}

function avanceHabito(m: Meta, ctx: CtxAvance): Avance {
  if (m.veces === undefined) {
    if (m.logrado) return { estado: 'logrado', texto: `Lo lograste el ${dateLabel(m.logrado.fecha)}`, porcentaje: null }
    return conVencio({ estado: 'sin-avance', texto: 'Pendiente', porcentaje: null }, m, ctx.hoy)
  }
  const hechas = m.hechas ?? 0
  const de = `${hechas} de ${m.veces}`
  const porcentaje = pct(BigInt(hechas), BigInt(m.veces))
  if (!m.para) return { estado: 'en-curso', texto: `Vas ${de}`, porcentaje }
  const fase = fasePeriodo(m.para, ctx.hoy)
  if (fase === 'futuro') return { estado: 'aun-no', texto: `Aún no empieza · ${m.veces} veces`, porcentaje: null }
  if (fase === 'en-curso') return { estado: 'en-curso', texto: `Vas ${de}`, porcentaje }
  return hechas >= m.veces
    ? { estado: 'cumplida', texto: `Cumplida · ${de}`, porcentaje }
    : { estado: 'no-cumplida', texto: `No se cumplió · ${de}`, porcentaje }
}

const numero = (centesimos: number) => (centesimos / 100).toLocaleString('es-MX', { maximumFractionDigits: 2 })

function avanceMedida(m: Meta, ctx: CtxAvance): Avance {
  if (m.inicial === undefined || m.objetivo === undefined || !m.unidad)
    return { estado: 'sin-avance', texto: 'Faltan el inicio, el objetivo o la unidad', porcentaje: null }
  // En centésimos enteros: los valores tienen hasta 2 decimales.
  const inicial = Math.round(m.inicial * 100)
  const objetivo = Math.round(m.objetivo * 100)
  // `metaError` lo rechaza, pero `readMeta` tolera una fila así: sin dirección
  // ni porcentaje que calcular.
  if (inicial === objetivo)
    return { estado: 'sin-avance', texto: 'El objetivo es igual a donde partes; edita la meta.', porcentaje: null }
  const baja = objetivo < inicial
  const alcanza = (v: number) => (baja ? v <= objetivo : v >= objetivo)
  const fase = m.para ? fasePeriodo(m.para, ctx.hoy) : 'en-curso'
  const fin = m.para ? periodoMeta(m.para).fin : null
  // Solo cuentan los registros hasta el fin del periodo, uno por día: el último
  // agregado ese día (corrige a los anteriores del mismo día). Por fecha.
  const porDia = new Map<string, { fecha: string; valor: number }>()
  ;(m.registros ?? []).forEach((r) => {
    if (fin === null || r.fecha.slice(0, 7) <= fin) porDia.set(r.fecha, { fecha: r.fecha, valor: Math.round(r.valor * 100) })
  })
  const registros = [...porDia.values()].sort((a, b) => a.fecha.localeCompare(b.fecha))
  const u = m.unidad
  const logro = registros.find((r) => alcanza(r.valor))
  if (logro)
    return { estado: 'cumplida', texto: `Llegaste a ${numero(logro.valor)} ${u} el ${dateLabel(logro.fecha)}`, porcentaje: 100 }
  const actual = registros.length ? registros[registros.length - 1].valor : inicial
  const avance = Math.floor(((inicial - actual) * 100) / (inicial - objetivo))
  const porcentaje = Math.max(0, Math.min(100, avance))
  const vas = `Vas en ${numero(actual)} ${u} · te faltan ${numero(Math.abs(actual - objetivo))} ${u}`
  if (fase === 'futuro') return { estado: 'aun-no', texto: `Aún no empieza · ${vas}`, porcentaje }
  if (fase === 'terminado')
    return { estado: 'no-cumplida', texto: `No se cumplió · llegaste a ${numero(actual)} ${u}`, porcentaje }
  return { estado: 'en-curso', texto: vas, porcentaje }
}

// El avance de una meta: texto en español, porcentaje (o null) y estado. Un
// apartado que no existe o que es tarjeta dice «Apartado borrado» sin avance.
// Un periodo terminado da el resultado final (cumplida, no cumplida o vencida).
export function avanceMeta(m: Meta, ctx: CtxAvance): Avance {
  if (m.tipo === 'compra') return avanceCompra(m, ctx)
  if (m.tipo === 'ganancia') return avanceGanancia(m, ctx)
  if (m.tipo === 'habito') return avanceHabito(m, ctx)
  return avanceMedida(m, ctx)
}

// El grupo de la vista. Logradas: las palomeadas y las cumplidas (calculadas).
// Pasadas: las que terminaron sin cumplirse o vencieron sin lograrse.
// Por calcular: una ganancia terminada sin cifras (cargando o con error).
export function grupoMeta(m: Meta, a: Avance, hoy: string): Grupo {
  if (a.estado === 'logrado' || a.estado === 'cumplida') return 'logradas'
  if (a.estado === 'no-cumplida') return 'pasadas'
  if (!m.para) return 'algun-dia'
  const mes = hoy.slice(0, 7)
  if (periodoMeta(m.para).fin < mes)
    return a.estado === 'sin-avance' && m.tipo === 'ganancia' && !!m.monto ? 'por-calcular' : 'pasadas'
  if (m.para === mes) return 'este-mes'
  if (m.para.slice(0, 4) === hoy.slice(0, 4)) return 'este-ano'
  return 'mas-adelante'
}

// Lo que falta para las compras con precio no logradas de cada ámbito: `mes`,
// las del mes en curso; `ano`, las del año en curso (el año o cualquiera de sus
// meses). Se suman los precios y se restan los saldos de sus apartados, cada
// apartado una vez y como máximo la suma de los precios de sus metas en ese
// grupo; nunca menos de 0. `estimadoMes`/`estimadoAno`: si algún saldo usado en
// esa cifra no es capturado.
export function totalesPorAmbito(
  metas: Meta[],
  ctx: CtxAvance,
): Record<Ambito, { mes: bigint; ano: bigint; estimadoMes: boolean; estimadoAno: boolean }> {
  const mes = ctx.hoy.slice(0, 7)
  const ano = ctx.hoy.slice(0, 4)
  const apartado = (m: Meta): Estimado | null => {
    if (!m.apartadoId) return null
    const c = ctx.finanzas.cuentas.find((x) => x.id === m.apartadoId)
    if (!c || c.tipo === 'tarjeta') return null
    return ctx.estimados.get(c.id) ?? null
  }
  const total = (ambito: Ambito) => {
    const falta = (grupo: Meta[]): { falta: bigint; estimado: boolean } => {
      let suma = 0n
      let estimado = false
      const porApartado = new Map<string, { e: Estimado; precios: bigint }>()
      for (const m of grupo) {
        const precio = units(m.monto!)
        suma += precio
        const e = apartado(m)
        if (!e) continue
        const previo = porApartado.get(m.apartadoId!)
        porApartado.set(m.apartadoId!, { e, precios: (previo?.precios ?? 0n) + precio })
      }
      for (const { e, precios } of porApartado.values()) {
        suma -= e.monto < precios ? e.monto : precios
        if (e.estado !== 'capturado') estimado = true
      }
      return { falta: suma > 0n ? suma : 0n, estimado }
    }
    const compras = metas.filter(
      (m) => m.ambito === ambito && m.tipo === 'compra' && !m.logrado && !!m.monto && !!m.para,
    )
    const delAno = compras.filter((m) => m.para!.slice(0, 4) === ano)
    const delMes = delAno.filter((m) => m.para === mes)
    const m = falta(delMes)
    const a = falta(delAno)
    return { mes: m.falta, ano: a.falta, estimadoMes: m.estimado, estimadoAno: a.estimado }
  }
  return { personal: total('personal'), negocio: total('negocio') }
}
