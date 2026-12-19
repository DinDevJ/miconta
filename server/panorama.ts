// Panorama del mes para el consejero: una foto de solo lectura armada con la
// misma lógica pura que usa la pantalla. Toda cifra sale de un cálculo sobre
// `Datos`; si no hay de dónde sacarla, es null o no aparece.
import type { Receipt } from '../src/api.ts'
import { pendientesCajita } from '../src/cajitas.ts'
import { encabezado } from '../src/deuda.ts'
import { aCentavos, flujoLibre, flujoTono } from '../src/flujo.ts'
import { antesDeAlta, daysLeft, defaultDue, dueMonth } from '../src/inicio.ts'
import type { Entry } from '../src/model.ts'
import { money } from '../src/model.ts'
import {
  movimientosDe,
  resumenMovimientos,
  ultimoAvisoPorBanco,
  type Aviso,
} from '../src/movimientos.ts'
import { esProvisional, pagoDelMes } from '../src/saldo.ts'
import type { Settings } from '../src/settings.ts'
import { sobresDelMes, type Tono } from '../src/sobres.ts'
import { proximosPagos } from '../src/tarjetas.ts'

export type Datos = {
  settings: Settings
  facturas: Entry[]
  acuses: Receipt[]
  avisos: Aviso[]
  hoy: string
  /** Meses (AAAA-MM) cuyos avisos se cargaron; sin ella, todos los de `avisos`. */
  ventana?: { desde: string; hasta: string }
}

export type PagoSat = {
  /** Mes que se paga (el mismo que muestra Inicio). */
  mes: string
  total: string | null
  vence: string
  /** Acuse del mes con pago, fecha y folio: ya no hay nada que pagar. */
  pagado: boolean
  pagadoEl: string | null
  /** El mes sigue en curso o su saldo a favor es provisional: la cifra puede cambiar. */
  provisional: boolean
  /** Faltan datos (IVA pendiente o tipo de cambio): el total no está completo. */
  incompleto: boolean
  notas: string[]
}

export type Panorama = {
  mes: string
  ingresos: string
  gastos: string
  porCategoria: { categoria: string; monto: string }[]
  topComercios: { comercio: string; monto: string; veces: number }[]
  flujoLibre: string | null
  // Tarjetas, pago al SAT, sobres, liquidez y deuda son de hoy: solo en el mes en curso.
  pagoSat: PagoSat | null
  /**
   * `estado` 'capturado': el monto es el pago que el dueño anotó de su estado de cuenta; 'estimado': calculado con avisos (o partiendo de lo anotado).
   * `sinDatos`: el banco no avisa compras y no hay nada anotado: el monto no es «ya pagado», falta el dato.
   * `soloManual`: el banco no avisa compras y el monto es solo lo que el dueño anotó a mano: puede faltar algo.
   */
  tarjetas:
    | {
        nombre: string
        monto: string
        fechaLimite: string
        dias: number
        estado: 'capturado' | 'estimado'
        sinDatos: boolean
        soloManual: boolean
      }[]
    | null
  sobres: { cuenta: string; debio: string; movido: string }[] | null
  liquidez: { monto: string; tono: Tono } | null
  /** la «Deuda total con compras a meses» de Finanzas (deuda capturada o estimada de las tarjetas). */
  deudaTotal: string | null
  revisar: number
  /** Avisos de cajita de Nu sin contestar (aparte de "por revisar"). */
  cajitasSinRegistrar: number
  sinAvisos: { banco: string; desde: string }[]
  avisos: string[]
  /** De dónde sale cada cifra: avisos bancarios y facturas pueden no coincidir. */
  fuentes: string
}

// Todo es MXN: el texto lleva el signo $ y no repite la moneda ('$5,000.00').
export const MXN = (v: bigint) => money(v, 'MXN').replace(/ MXN$/, '')
const TOP_COMERCIOS = 5
const DIAS_SIN_AVISOS = 3
const DIAS_ACTIVO = 30
export const FUENTES =
  'Ingresos, gastos, porCategoria y topComercios salen de los avisos bancarios del mes. flujoLibre sale de las facturas por fecha de pago: cobradas − pagadas a proveedores − gastos del extranjero − pagos al SAT. Pueden no coincidir (efectivo sin aviso, facturas cobradas en un banco sin avisos, anticipos) y eso no es un error.'
export const SOLO_MES_EN_CURSO = 'Las tarjetas, la deuda total, el pago al SAT y los sobres solo se calculan para el mes en curso.'

// '(provisional, faltan datos)' o '' para acompañar un total del SAT.
export function etiquetasPagoSat(p: PagoSat): string {
  const e = [...(p.provisional ? ['provisional'] : []), ...(p.incompleto ? ['faltan datos'] : [])]
  return e.length ? ` (${e.join(', ')})` : ''
}

function pagoSatDe(d: Datos): { pago: PagoSat; total: bigint | null; notas: string[] } {
  // El próximo pago al SAT es el mismo que muestra Inicio (por la fecha de hoy).
  const mesPago = dueMonth(d.hoy)
  const resumen = pagoDelMes(d.facturas, d.acuses, d.settings, mesPago)
  const sinPago = d.settings.regimen !== '626' || antesDeAlta(mesPago, d.settings.fechaAlta)
  const total = sinPago ? null : resumen.total
  const recibo = d.acuses.find((r) => r.month === mesPago)
  const notas =
    sinPago && d.settings.regimen !== '626' ? ['Sin régimen RESICO (626) no se calcula el pago al SAT.'] : []
  return {
    total,
    notas,
    pago: {
      mes: mesPago,
      total: total === null ? null : MXN(total),
      vence: recibo?.dueDate || defaultDue(mesPago),
      pagado: resumen.paid,
      pagadoEl: resumen.paid ? resumen.paidOn : null,
      provisional: !resumen.declared && esProvisional(resumen, mesPago === d.hoy.slice(0, 7)),
      incompleto: !resumen.declared && (resumen.vat === null || resumen.parts.includes('faltan datos')),
      notas: resumen.parts,
    },
  }
}

export function panorama(d: Datos, mes: string): Panorama {
  const movs = movimientosDe(d.avisos, d.settings.reglas, d.acuses)
  const resumen = resumenMovimientos(movs, mes)
  const notas: string[] = []

  const delMes = movs.filter((m) => m.fecha.slice(0, 7) === mes)
  if (delMes.length === 0) notas.push('No hay movimientos registrados en el mes.')
  if (resumen.revisar > 0)
    notas.push(
      resumen.revisar === 1 ? '1 movimiento por revisar.' : `${resumen.revisar} movimientos por revisar.`,
    )
  // Pendientes de hoy, como en Finanzas: no dependen del mes que se pide.
  const cajitasSinRegistrar = pendientesCajita(movs, d.settings.finanzas, d.hoy).length
  if (cajitasSinRegistrar > 0)
    notas.push(
      cajitasSinRegistrar === 1
        ? '1 movimiento de cajita sin registrar.'
        : `${cajitasSinRegistrar} movimientos de cajita sin registrar.`,
    )

  const comercios = new Map<string, { monto: bigint; veces: number }>()
  for (const m of delMes) {
    if (m.tipo !== 'gasto' || m.monto === null || !m.comercio) continue
    const c = comercios.get(m.comercio) ?? { monto: 0n, veces: 0 }
    c.monto += m.monto
    c.veces++
    comercios.set(m.comercio, c)
  }
  const topComercios = [...comercios]
    .map(([comercio, c]) => ({ comercio, ...c }))
    .sort((a, b) => (a.monto < b.monto ? 1 : a.monto > b.monto ? -1 : a.comercio.localeCompare(b.comercio)))
    .slice(0, TOP_COMERCIOS)
    .map((c) => ({ comercio: c.comercio, monto: MXN(c.monto), veces: c.veces }))

  const flujo = flujoLibre(d.facturas, d.acuses, mes)
  const hayFlujo = flujoTono(flujo) !== 'sin'
  if (flujo.excluded > 0)
    notas.push(
      `${flujo.excluded} ${flujo.excluded === 1 ? 'factura' : 'facturas'} sin tipo de cambio no ${flujo.excluded === 1 ? 'cuenta' : 'cuentan'} en el flujo libre.`,
    )

  // Tarjetas, pago al SAT, sobres, liquidez y deuda dependen de hoy: en otro mes
  // parecerían de ese mes, así que no se calculan.
  const enCurso = mes === d.hoy.slice(0, 7)
  let pagoSat: PagoSat | null = null
  let tarjetas: Panorama['tarjetas'] = null
  let sobres: Panorama['sobres'] = null
  let liquidez: Panorama['liquidez'] = null
  let deudaTotal: string | null = null
  if (!enCurso) notas.push(SOLO_MES_EN_CURSO)
  else {
    const sat = pagoSatDe(d)
    pagoSat = sat.pago
    notas.push(...sat.notas)
    tarjetas = proximosPagos(d.settings.finanzas.cuentas, movs, d.hoy).map((t) => ({
      nombre: t.tarjeta.nombre,
      monto: MXN(t.monto),
      fechaLimite: t.fechaLimite,
      dias: t.dias,
      estado: t.estado,
      sinDatos: t.sinDatos,
      soloManual: t.soloManual,
    }))
    for (const t of tarjetas) {
      if (t.soloManual) notas.push(`${t.nombre}: solo compras anotadas a mano; puede faltar algo.`)
      if (t.sinDatos) notas.push(`${t.nombre}: sin monto; el banco no avisa compras y no hay pago anotado.`)
    }
    // La misma cuenta que la «Deuda total con compras a meses» de Finanzas; un saldo anterior a los avisos
    // cargados no pudo sumar las compras de antes: se dice que está incompleta.
    const enc = encabezado(d.settings.finanzas, movs, d.hoy, d.ventana?.desde)
    // Sin ninguna deuda capturada no hay cifra: "$0.00" diría que no debe nada.
    if (enc.sinCaptura < enc.tarjetas.length) deudaTotal = MXN(enc.debo)
    if (enc.sinCaptura > 0)
      notas.push(
        enc.sinCaptura === 1
          ? '1 tarjeta sin deuda capturada: no entra en la deuda total.'
          : `${enc.sinCaptura} tarjetas sin deuda capturada: no entran en la deuda total.`,
      )
    for (const t of enc.tarjetas) {
      if (t.sinAjustesAnteriores)
        notas.push(`La deuda de ${t.tarjeta.nombre} está incompleta: su saldo es anterior a los avisos cargados.`)
      // Los pagos resueltos ya se restaron (`pagosDeTarjeta`). Solo un «Recibimos
      // tu pago» que no se pudo ligar a una sola tarjeta de su banco la deja
      // desactualizada (`deudaTarjeta`).
      if (t.estado === 'desactualizado')
        notas.push(
          `No sé a qué tarjeta fue un pago reciente: actualiza el saldo de ${t.tarjeta.nombre}; su deuda puede estar de más.`,
        )
    }
    const s = sobresDelMes({
      cuentas: d.settings.finanzas.cuentas,
      reparto: d.settings.finanzas.reparto,
      movs,
      mes,
      hoy: d.hoy,
      impuestos: sat.total,
    })
    // No se sabe a qué cuenta fue cada traspaso: lo movido va aparte, sin identificar.
    if (!s.sinRegla)
      sobres = [
        ...s.porCuenta.map((c) => ({ cuenta: c.nombre, debio: MXN(c.debioIr), movido: 'Sin identificar' })),
        { cuenta: 'Traspasos sin identificar', debio: '—', movido: MXN(s.sinIdentificar) },
      ]
    if (!s.sinRegla && s.impuestosSinCalcular) notas.push('El pago al SAT no está calculado: el reparto no lo descuenta.')
    if (s.liquidez) liquidez = { monto: MXN(s.liquidez.monto), tono: s.liquidez.tono }
  }

  const sinAvisos: Panorama['sinAvisos'] = []
  for (const [banco, fecha] of ultimoAvisoPorBanco(d.avisos)) {
    if (banco === 'Correo' || banco === 'Otro') continue
    const desde = fecha.slice(0, 10)
    const dias = daysLeft(desde, d.hoy)
    if (dias >= DIAS_SIN_AVISOS && dias <= DIAS_ACTIVO) sinAvisos.push({ banco, desde })
  }
  sinAvisos.sort((a, b) => a.banco.localeCompare(b.banco))

  return {
    mes,
    ingresos: MXN(resumen.ingresos),
    gastos: MXN(resumen.gastos),
    porCategoria: resumen.porCategoria.map((c) => ({ categoria: c.categoria, monto: MXN(c.monto) })),
    topComercios,
    flujoLibre: hayFlujo ? MXN(aCentavos(flujo.libre)) : null,
    pagoSat,
    tarjetas,
    sobres,
    liquidez,
    deudaTotal,
    revisar: resumen.revisar,
    cajitasSinRegistrar,
    sinAvisos,
    avisos: notas,
    fuentes: FUENTES,
  }
}
