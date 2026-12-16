// Panorama del mes para el consejero: una foto de solo lectura armada con la
// misma lógica pura que usa la pantalla. Toda cifra sale de un cálculo sobre
// `Datos`; si no hay de dónde sacarla, es null o no aparece.
import type { Receipt } from '../src/api.ts'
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
import { pagoDelMes } from '../src/saldo.ts'
import type { Settings } from '../src/settings.ts'
import { sobresDelMes, type Tono } from '../src/sobres.ts'
import { proximosPagos } from '../src/tarjetas.ts'

export type Datos = {
  settings: Settings
  facturas: Entry[]
  acuses: Receipt[]
  avisos: Aviso[]
  hoy: string
}

export type Panorama = {
  mes: string
  ingresos: string
  gastos: string
  porCategoria: { categoria: string; monto: string }[]
  topComercios: { comercio: string; monto: string; veces: number }[]
  flujoLibre: string | null
  pagoSat: { total: string | null; vence: string }
  tarjetas: { nombre: string; monto: string; fechaLimite: string; dias: number }[]
  sobres: { cuenta: string; debio: string; movido: string }[] | null
  liquidez: { monto: string; tono: Tono } | null
  revisar: number
  sinAvisos: { banco: string; desde: string }[]
  avisos: string[]
}

// Todo es MXN: el texto lleva el signo $ y no repite la moneda ('$5,000.00').
export const MXN = (v: bigint) => money(v, 'MXN').replace(/ MXN$/, '')
const TOP_COMERCIOS = 5
const DIAS_SIN_AVISOS = 3
const DIAS_ACTIVO = 30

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

  // El próximo pago al SAT es el mismo que muestra Inicio (por la fecha de hoy).
  const mesPago = dueMonth(d.hoy)
  const pago = pagoDelMes(d.facturas, d.acuses, d.settings, mesPago)
  const sinPago = d.settings.regimen !== '626' || antesDeAlta(mesPago, d.settings.fechaAlta)
  const total = sinPago ? null : pago.total
  const recibo = d.acuses.find((r) => r.month === mesPago)
  if (sinPago && d.settings.regimen !== '626')
    notas.push('Sin régimen RESICO (626) no se calcula el pago al SAT.')

  const tarjetas = proximosPagos(d.settings.finanzas.cuentas, movs, d.hoy).map((t) => ({
    nombre: t.tarjeta.nombre,
    monto: MXN(t.monto),
    fechaLimite: t.fechaLimite,
    dias: t.dias,
  }))

  const s = sobresDelMes({
    cuentas: d.settings.finanzas.cuentas,
    reparto: d.settings.finanzas.reparto,
    movs,
    mes,
    hoy: d.hoy,
    impuestos: total,
  })
  // No se sabe a qué cuenta fue cada traspaso: lo movido va aparte, sin identificar.
  const sobres = s.sinRegla
    ? null
    : [
        ...s.porCuenta.map((c) => ({ cuenta: c.nombre, debio: MXN(c.debioIr), movido: 'Sin identificar' })),
        { cuenta: 'Traspasos sin identificar', debio: '—', movido: MXN(s.sinIdentificar) },
      ]
  if (!s.sinRegla && s.impuestosSinCalcular) notas.push('El pago al SAT no está calculado: el reparto no lo descuenta.')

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
    pagoSat: {
      total: total === null ? null : MXN(total),
      vence: recibo?.dueDate || defaultDue(mesPago),
    },
    tarjetas,
    sobres,
    liquidez: s.liquidez ? { monto: MXN(s.liquidez.monto), tono: s.liquidez.tono } : null,
    revisar: resumen.revisar,
    sinAvisos,
    avisos: notas,
  }
}
