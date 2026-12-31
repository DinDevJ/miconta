// Consejero con Claude: herramientas de solo lectura sobre `Datos` y un lazo
// manual de herramientas. Toda cifra que ve Claude sale de código probado
// (panorama, movimientos, flujo); los montos van como texto con signo $.
import type Anthropic from '@anthropic-ai/sdk'
import { aCentavos, flujoLibre, flujoTono } from '../src/flujo.ts'
import {
  foreignTotals,
  isCancelled,
  isForeign,
  lineaLabel,
  money,
  totals,
  units,
  type Entry,
} from '../src/model.ts'
import {
  CATEGORIAS,
  movimientosDe,
  normalizarTexto,
  resumenMovimientos,
  TIPOS_ELEGIBLES,
  type Movimiento,
  type TipoMov,
} from '../src/movimientos.ts'
import { proximosPagos } from '../src/tarjetas.ts'
import { FUENTES, panorama, type Datos } from './panorama.ts'

const MODELO = 'claude-opus-5-5'
const MAX_VUELTAS = 8
const MAX_FILAS = 100

export const SISTEMA = `Eres el consejero financiero personal del dueño de miconta, una app de contabilidad para una persona en el RESICO en México. Hablas en español de México, directo y honesto: si la está regando, díselo con respeto, y si va bien, también.

Cifras:
- Toda cifra que digas debe venir de una herramienta. Consulta las herramientas antes de responder cualquier pregunta sobre su dinero, aunque creas saber la respuesta.
- Copia cada monto tal como lo da la herramienta, con signo de pesos y centavos (por ejemplo $1,234.50). No sumes, no restes, no promedies ni redondees por tu cuenta: si necesitas un total o una diferencia, usa la herramienta que ya lo trae (panorama trae totalTarjetas; movimientos trae suma; comparar trae la diferencia entre meses). Si ninguna lo trae, da las partes sin sumarlas.
- Si no hay datos para lo que te preguntan (por ejemplo, un mes sin movimientos ni facturas), dilo claramente y no inventes cifras ni supongas. En un mes sin movimientos no saques conclusiones de sus sobres ni de su liquidez.
- Las tarjetas por pagar, la deuda total, el pago al SAT, los sobres y la liquidez solo vienen en el panorama del mes en curso; en otro mes vienen en null: no los inventes ni uses los de hoy para ese mes.
- Las tarjetas por pagar traen estado: capturado es el pago que el dueño anotó de su estado de cuenta; estimado se calcula con sus avisos (o parte de lo que anotó). Si es estimado, dilo junto con la cifra. Si trae sinDatos, su monto no quiere decir que no deba nada: el banco no avisa compras y falta anotarlo. Si trae soloManual, el monto es solo lo que el dueño anotó a mano y puede faltar algo: dilo.
- Un movimiento con manual: true lo anotó el dueño a mano (su banco no avisó); cuenta como cualquier gasto.
- Si pagoSat dice pagado, ya está pagado: no digas que lo debe. Si dice provisional o incompleto, dilo junto con la cifra; no la presentes como final.
- Si deudaTotal viene en null, no hay deuda capturada: di que falta capturarla, no que no debe nada. Si un aviso dice que la deuda está incompleta, desactualizada o que hay tarjetas sin deuda capturada, dilo junto con la cifra; no la presentes como final.
- Si una herramienta responde "Sin datos cargados para ese mes" o no trae datos, di que no tienes datos de ese mes, sin citar ninguna cifra.
- "Este mes" es el mes de la fecha de hoy que te doy. Los meses van en formato AAAA-MM.

Criterios:
- Los traspasos entre cuentas propias y los pagos al SAT no son gastos; no los cuentes ni los critiques como gasto.
- Los movimientos de cajita mueven dinero entre su cuenta y sus cajitas: no son gastos ni ingresos.
- Un movimiento con prestamo (el nombre de una persona) es dinero que el dueño prestó a esa persona o un pago que esa persona le hizo al dueño de ese préstamo: es traspaso, no gasto ni ingreso.
- El efectivo cobrado sin factura debe ir en la factura global (LISR 113-G); si aparece, recuérdalo y recomienda confirmarlo con su contador. No des asesoría legal ni fiscal definitiva.
- Los movimientos "por revisar" no cuentan en las cifras hasta que el dueño los corrija; si hay, menciónalo.

Formato: respuestas cortas para Telegram, de máximo 1500 caracteres, en texto plano: sin tablas Markdown, sin encabezados y sin asteriscos para negritas. Puedes usar guiones para listas.`

// ---------------------------------------------------------------- herramientas

const MES = { type: 'string', description: 'Mes en formato AAAA-MM, por ejemplo 2026-12.' } as const
const TIPOS: TipoMov[] = [...TIPOS_ELEGIBLES, 'cajita']

export const HERRAMIENTAS: Anthropic.Beta.BetaTool[] = [
  {
    name: 'panorama',
    description:
      'Foto del mes: ingresos y gastos de los avisos bancarios, gastos por categoría, comercios con más gasto, flujo libre, movimientos por revisar, bancos sin avisos y avisos. ' +
      FUENTES +
      ' Solo en el mes en curso trae además, con cifras de hoy, el próximo pago al SAT (con su fecha y si ya está pagado, es provisional o le faltan datos), las tarjetas por pagar con fecha límite y su total, la deuda total de las tarjetas (deudaTotal), los sobres y la liquidez; en otro mes esos campos vienen en null. Úsala primero para casi cualquier pregunta.',
    input_schema: {
      type: 'object',
      properties: { mes: MES },
      required: ['mes'],
      additionalProperties: false,
    },
  },
  {
    name: 'movimientos',
    description: `Movimientos bancarios del mes, del más reciente al más antiguo, con filtros opcionales (máximo ${MAX_FILAS} filas). Trae cuántos se encontraron y la suma por tipo de todos los encontrados.`,
    input_schema: {
      type: 'object',
      properties: {
        mes: MES,
        tipo: { type: 'string', enum: TIPOS, description: 'Tipo de movimiento.' },
        categoria: { type: 'string', description: `Categoría de gasto: ${CATEGORIAS.join(', ')}.` },
        texto: { type: 'string', description: 'Texto a buscar en el comercio o en el aviso.' },
      },
      required: ['mes'],
      additionalProperties: false,
    },
  },
  {
    name: 'facturas',
    description:
      'Facturas (CFDI) emitidas en el mes: totales de ventas y compras por moneda (sin canceladas ni gastos del extranjero) y una fila por factura con fecha, tipo, total, IVA y estado de pago. No incluye RFC ni nombres.',
    input_schema: {
      type: 'object',
      properties: { mes: MES },
      required: ['mes'],
      additionalProperties: false,
    },
  },
  {
    name: 'comparar',
    description:
      'Compara dos meses: ingresos, gastos, flujo libre y gastos por categoría de cada uno, y la diferencia ya calculada (mesB − mesA). Como en panorama, ingresos y gastos salen de los avisos bancarios y el flujo libre de las facturas.',
    input_schema: {
      type: 'object',
      properties: { mesA: MES, mesB: MES },
      required: ['mesA', 'mesB'],
      additionalProperties: false,
    },
  },
]

// Pesos sin repetir la moneda, como el panorama ('$5,000.00').
const MXN = (v: bigint) => money(v, 'MXN').replace(/ MXN$/, '')
const enMoneda = (v: bigint, moneda: string) => (moneda === 'MXN' ? MXN(v) : money(v, moneda))
const mesValido = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v)
const texto = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

type Entrada = Record<string, unknown>

function herramientaMovimientos(movs: Movimiento[], input: Entrada, mes: string) {
  const tipo = texto(input.tipo)
  if (tipo && !TIPOS.includes(tipo as TipoMov)) return { error: 'Tipo inválido' }
  const categoria = normalizarTexto(texto(input.categoria))
  const buscar = normalizarTexto(texto(input.texto))
  const encontrados = movs.filter(
    (m) =>
      m.fecha.slice(0, 7) === mes &&
      (!tipo || m.tipo === tipo) &&
      (!categoria || normalizarTexto(m.categoria) === categoria) &&
      (!buscar || normalizarTexto(`${m.comercio} ${m.texto}`).includes(buscar)),
  )
  // La cajita mueve dinero entre cuentas propias: no se suma como gasto ni ingreso.
  const sumas = new Map<TipoMov, bigint>()
  for (const m of encontrados)
    if (m.monto !== null && m.tipo !== 'cajita') sumas.set(m.tipo, (sumas.get(m.tipo) ?? 0n) + m.monto)
  return {
    mes,
    encontrados: encontrados.length,
    recortado: encontrados.length > MAX_FILAS,
    suma: Object.fromEntries([...sumas].map(([t, v]) => [t, MXN(v)])),
    filas: encontrados.slice(0, MAX_FILAS).map((m) => ({
      fecha: m.fecha,
      banco: m.banco,
      tipo: m.tipo,
      monto: m.monto === null ? null : MXN(m.monto),
      comercio: m.comercio,
      categoria: m.categoria,
      ...(m.direccion ? { direccion: m.direccion } : {}),
      // Anotado a mano por el dueño (no llegó aviso del banco).
      ...(m.manual ? { manual: true } : {}),
      // Ligado a un préstamo que hizo el dueño (la persona): no es gasto ni ingreso.
      ...(m.prestamo ? { prestamo: m.prestamo } : {}),
    })),
  }
}

function herramientaFacturas(facturas: Entry[], mes: string) {
  const delMes = facturas
    .filter((e) => e.issued.slice(0, 7) === mes)
    .sort((a, b) => (a.issued < b.issued ? -1 : a.issued > b.issued ? 1 : 0))
  const cuentan = (e: Entry) => !isCancelled(e) && !isForeign(e)
  const ventas = delMes.filter((e) => e.direction === 'venta')
  const compras = delMes.filter((e) => e.direction === 'compra')
  return {
    mes,
    ventas: { facturas: ventas.filter(cuentan).length, total: totals(ventas) },
    compras: { facturas: compras.filter(cuentan).length, total: totals(compras) },
    canceladas: delMes.filter(isCancelled).length,
    extranjero: foreignTotals(compras),
    recortado: delMes.length > MAX_FILAS,
    // Sin emisor, receptor ni conceptos: nada de RFC ni nombres de personas.
    filas: delMes.slice(0, MAX_FILAS).map((e) => {
      const d = e.details
      return {
        fecha: e.issued,
        tipo: e.direction,
        documento: d.cfdiType === 'E' ? 'Nota de crédito' : 'Factura',
        total: enMoneda(units(d.total), d.currency),
        iva: d.vat ? enMoneda(units(d.vat), d.currency) : 'pendiente',
        pago: e.payment,
        cancelada: isCancelled(e),
        extranjero: isForeign(e),
        linea: lineaLabel(e),
      }
    }),
  }
}

function resumenDe(d: Datos, movs: Movimiento[], mes: string) {
  const r = resumenMovimientos(movs, mes)
  const f = flujoLibre(d.facturas, d.acuses, mes)
  const libre = flujoTono(f) === 'sin' ? null : aCentavos(f.libre)
  return { mes, r, libre }
}

function herramientaComparar(d: Datos, movs: Movimiento[], mesA: string, mesB: string) {
  const a = resumenDe(d, movs, mesA)
  const b = resumenDe(d, movs, mesB)
  const vista = (x: typeof a) => ({
    mes: x.mes,
    ingresos: MXN(x.r.ingresos),
    gastos: MXN(x.r.gastos),
    flujoLibre: x.libre === null ? null : MXN(x.libre),
    porCategoria: x.r.porCategoria.map((c) => ({ categoria: c.categoria, monto: MXN(c.monto) })),
  })
  const catA = new Map(a.r.porCategoria.map((c) => [c.categoria, c.monto]))
  const catB = new Map(b.r.porCategoria.map((c) => [c.categoria, c.monto]))
  const categorias = [...new Set([...catA.keys(), ...catB.keys()])].sort((x, y) => x.localeCompare(y))
  return {
    mesA: vista(a),
    mesB: vista(b),
    diferencia: {
      nota: 'mesB − mesA',
      ingresos: MXN(b.r.ingresos - a.r.ingresos),
      gastos: MXN(b.r.gastos - a.r.gastos),
      flujoLibre: a.libre === null || b.libre === null ? null : MXN(b.libre - a.libre),
      porCategoria: categorias.map((categoria) => {
        const x = catA.get(categoria) ?? 0n
        const y = catB.get(categoria) ?? 0n
        return { categoria, mesA: MXN(x), mesB: MXN(y), diferencia: MXN(y - x) }
      }),
    },
  }
}

export const SIN_DATOS_CARGADOS = Object.freeze({ error: 'Sin datos cargados para ese mes' })

// Los avisos solo se cargan de `datos.ventana`: fuera de ella un mes daría $0.
const cargado = (datos: Datos, mes: string) =>
  !datos.ventana || (mes >= datos.ventana.desde && mes <= datos.ventana.hasta)

// Puro: misma entrada, misma salida. Un error se devuelve como `{ error }`.
export function ejecutarHerramienta(nombre: string, input: unknown, datos: Datos): unknown {
  const i: Entrada = input && typeof input === 'object' ? (input as Entrada) : {}
  const movs = () => movimientosDe(datos.avisos, datos.settings.reglas, datos.acuses)
  switch (nombre) {
    case 'panorama': {
      if (!mesValido(i.mes)) return { error: 'Mes inválido' }
      if (!cargado(datos, i.mes)) return SIN_DATOS_CARGADOS
      const p = panorama(datos, i.mes)
      // Solo el mes en curso trae tarjetas; el total sale de proximosPagos, no de sumar texto.
      const total =
        p.tarjetas === null
          ? null
          : MXN(proximosPagos(datos.settings.finanzas.cuentas, movs(), datos.hoy).reduce((s, t) => s + t.monto, 0n))
      return { ...p, totalTarjetas: total }
    }
    case 'movimientos':
      if (!mesValido(i.mes)) return { error: 'Mes inválido' }
      if (!cargado(datos, i.mes)) return SIN_DATOS_CARGADOS
      return herramientaMovimientos(movs(), i, i.mes)
    case 'facturas':
      if (!mesValido(i.mes)) return { error: 'Mes inválido' }
      return herramientaFacturas(datos.facturas, i.mes)
    case 'comparar':
      if (!mesValido(i.mesA) || !mesValido(i.mesB)) return { error: 'Mes inválido' }
      if (!cargado(datos, i.mesA) || !cargado(datos, i.mesB)) return SIN_DATOS_CARGADOS
      return herramientaComparar(datos, movs(), i.mesA, i.mesB)
    default:
      return { error: 'Herramienta desconocida' }
  }
}

// ---------------------------------------------------------------- lazo

export type Turno = { rol: 'usuario' | 'consejero'; texto: string }

const NO_TERMINE = 'No pude terminar el análisis; intenta una pregunta más concreta.'
const INCOMPLETA = 'La respuesta quedó incompleta; intenta una pregunta más concreta.'
const RECHAZO = 'No puedo ayudarte con eso. Intenta preguntarlo de otra forma, sobre tus gastos, ingresos, tarjetas o impuestos.'
const VACIA = 'No tengo una respuesta para eso; intenta preguntarlo de otra forma.'

const esError = (v: unknown) => !!v && typeof v === 'object' && 'error' in v

export async function responder(
  pregunta: string,
  historial: Turno[],
  datos: Datos,
  cliente: Anthropic,
): Promise<{ texto: string; herramientas: string[] }> {
  // La conversación tiene que empezar con el usuario.
  const inicio = historial.findIndex((t) => t.rol === 'usuario')
  const previos = inicio < 0 ? [] : historial.slice(inicio)
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    ...previos.map(
      (t): Anthropic.Beta.BetaMessageParam => ({
        role: t.rol === 'usuario' ? 'user' : 'assistant',
        content: t.texto,
      }),
    ),
    { role: 'user', content: pregunta },
  ]
  const herramientas: string[] = []
  for (let vuelta = 0; vuelta < MAX_VUELTAS; vuelta++) {
    const r = await cliente.beta.messages.create({
      model: MODELO,
      max_tokens: 16000,
      thinking: { type: 'adaptive' },
      output_config: { effort: 'medium' },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: [
        { type: 'text', text: SISTEMA },
        { type: 'text', text: `Hoy es ${datos.hoy}.` },
      ],
      tools: HERRAMIENTAS,
      messages,
    })
    if (r.stop_reason === 'refusal') return { texto: RECHAZO, herramientas }
    if (r.stop_reason === 'max_tokens') return { texto: INCOMPLETA, herramientas }
    const usos = r.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use')
    if (r.stop_reason !== 'tool_use' || usos.length === 0) {
      const t = r.content
        .flatMap((b) => (b.type === 'text' ? [b.text] : []))
        .join('')
        .trim()
      return { texto: t || VACIA, herramientas }
    }
    // El turno completo (con thinking) vuelve sin cambios.
    messages.push({ role: 'assistant', content: r.content })
    messages.push({
      role: 'user',
      content: usos.map((u): Anthropic.Beta.BetaToolResultBlockParam => {
        herramientas.push(u.name)
        const salida = ejecutarHerramienta(u.name, u.input, datos)
        return {
          type: 'tool_result',
          tool_use_id: u.id,
          content: JSON.stringify(salida),
          ...(esError(salida) ? { is_error: true } : {}),
        }
      }),
    })
  }
  return { texto: NO_TERMINE, herramientas }
}

export async function informeMensual(datos: Datos, mes: string, cliente: Anthropic): Promise<string> {
  const pregunta =
    `Escribe mi informe del mes ${mes}. Usa la herramienta panorama de ${mes} y compáralo con el mes anterior usando comparar. ` +
    'Dime cómo me fue, en qué se me fue el dinero, qué tengo por pagar (tarjetas y SAT) y uno o dos consejos concretos. Si no hay datos del mes, dilo.'
  return (await responder(pregunta, [], datos, cliente)).texto
}
