// Modo demo: datos ficticios de una persona en RESICO (régimen 626) con unos
// 14 meses de actividad que terminan en el mes actual. Todos los nombres, RFC,
// UUID, folios y líneas de captura son inventados. Los acuses se calculan con
// las mismas funciones de la app (carryChain, isrClose), así que cuadran.
import type { Details, Direction, Entry, Line, Payment } from '../model'
import { carryChain, isrClose, roundPesos, type DeclaredReceipt } from '../cierre'
import { defaultDue } from '../inicio'

import { DEMO_EMAIL, DEMO_PASSWORD } from './modo'
export { DEMO_EMAIL, DEMO_PASSWORD }
export const DEMO_USER_ID = 'demo-mariana-torres'

export type FilaFactura = {
  $id: string
  $sequence: number
  $tableId: string
  $databaseId: string
  $createdAt: string
  $updatedAt: string
  $permissions: string[]
  month: string
  issued: string
  direction: Direction
  payment: Payment
  payload: string
}
export type FilaAcuse = {
  $id: string
  $sequence: number
  $tableId: string
  $databaseId: string
  $createdAt: string
  $updatedAt: string
  $permissions: string[]
  month: string
  fileId: string
  filename: string
  amount: string
  vat: string
  favor: string
  isr: string
  captureLine: string
  dueDate: string
  paid: boolean
  paidOn: string
  folio: string
}
// A stored file: uploaded bytes, or generated on download from its row.
export type Archivo = {
  name: string
  mime: string
  blob?: Blob
  factura?: string
  acuse?: string
}
export type Miembro = { $id: string; name: string; email: string }
export type Semilla = {
  prefs: Record<string, unknown>
  facturas: FilaFactura[]
  acuses: FilaAcuse[]
  archivos: Map<string, Archivo>
  miembros: Miembro[]
}

export const PERSONA = { name: 'Mariana Torres Velázquez', rfc: 'TOVM870412KJ3' }

type Cliente = {
  name: string
  rfc: string
  platform: string
  lines: Line[]
  category: string
}
const PM: Cliente[] = [
  {
    name: 'Constructora Valle Azul SA de CV',
    rfc: 'CVA160318K25',
    platform: 'Instalación de redes',
    lines: [
      { description: 'Instalación de cableado estructurado categoría 6', code: '72151600', quantity: '1' },
      { description: 'Configuración de switches administrables', code: '81111800', quantity: '1' },
    ],
    category: 'Servicio',
  },
  {
    name: 'Hotel Posada Los Arcos SA de CV',
    rfc: 'HPA120905MN8',
    platform: 'Instalación de redes',
    lines: [
      { description: 'Instalación de sistema de videovigilancia CCTV', code: '72151600', quantity: '1' },
      { description: 'Cámara IP domo 4 MP', code: '46171610', quantity: '6' },
    ],
    category: 'Producto y servicio',
  },
  {
    name: 'Grupo Logístico Sierra Madre SA de CV',
    rfc: 'GLS171130R52',
    platform: 'Desarrollo de software',
    lines: [{ description: 'Desarrollo de módulo de rastreo de envíos', code: '81111500', quantity: '1' }],
    category: 'Servicio',
  },
  {
    name: 'Agroexportadora El Mirador SPR de RL',
    rfc: 'AEM150610BV3',
    platform: 'Desarrollo de software',
    lines: [
      { description: 'Sistema web de control de inventarios', code: '81111500', quantity: '1' },
      { description: 'Capacitación a usuarios (horas)', code: '86101700', quantity: '6' },
    ],
    category: 'Servicio',
  },
]
const POLIZAS: (Cliente & { base: number })[] = [
  {
    name: 'Clínica Dental Sonrisa Norte SC',
    rfc: 'CDS190722TQ4',
    platform: 'Soporte técnico',
    lines: [{ description: 'Póliza mensual de soporte técnico', code: '81112200', quantity: '1' }],
    category: 'Servicio',
    base: 650000,
  },
  {
    name: 'Escuela Montessori Jacarandas AC',
    rfc: 'EMJ080214HX1',
    platform: 'Soporte técnico',
    lines: [{ description: 'Mantenimiento preventivo a equipos de cómputo', code: '81112300', quantity: '1' }],
    category: 'Servicio',
    base: 420000,
  },
  {
    name: 'Despacho Contable Robles y Asociados SC',
    rfc: 'DCR110907LK2',
    platform: 'Soporte técnico',
    lines: [{ description: 'Administración de servidores y respaldos', code: '81112200', quantity: '1' }],
    category: 'Servicio',
    base: 380000,
  },
]
const PF: Cliente[] = [
  {
    name: 'Roberto Ibarra Luna',
    rfc: 'IALR780523PK1',
    platform: 'Soporte técnico',
    lines: [{ description: 'Configuración de red doméstica y respaldo de información', code: '81111800', quantity: '1' }],
    category: 'Servicio',
  },
  {
    name: 'Daniela Ochoa Pineda',
    rfc: 'OOPD900817S48',
    platform: 'Desarrollo de software',
    lines: [{ description: 'Diseño y desarrollo de sitio web informativo', code: '81111500', quantity: '1' }],
    category: 'Servicio',
  },
  {
    name: 'Fernando Gaxiola Ruiz',
    rfc: 'GARF851102LM6',
    platform: 'Venta de equipo',
    lines: [
      { description: 'Router inalámbrico doble banda', code: '43222609', quantity: '1' },
      { description: 'Instalación y configuración', code: '81111800', quantity: '1' },
    ],
    category: 'Producto y servicio',
  },
  {
    name: 'Lucía Benítez Carrasco',
    rfc: 'BECL920305GT7',
    platform: 'Soporte técnico',
    lines: [{ description: 'Reparación y limpieza de laptop', code: '81112300', quantity: '1' }],
    category: 'Servicio',
  },
]
const PUBLICO: Cliente = {
  name: 'PUBLICO EN GENERAL',
  rfc: 'XAXX010101000',
  platform: 'Venta de equipo',
  lines: [
    { description: 'Venta de accesorios de cómputo', code: '43211700', quantity: '1' },
  ],
  category: 'Producto',
}
const EXTRANJERO: Cliente = {
  name: 'Northwind Analytics LLC',
  rfc: 'XEXX010101000',
  platform: 'Desarrollo de software',
  lines: [{ description: 'Servicios de desarrollo de software (iguala mensual)', code: '81111500', quantity: '1' }],
  category: 'Servicio',
}

type Proveedor = { name: string; rfc: string; platform: string; lines: Line[]; category: string }
const prov = (name: string, rfc: string, platform: string, desc: string, code: string, category = 'Producto', quantity = '1'): Proveedor => ({
  name,
  rfc,
  platform,
  lines: [{ description: desc, code, quantity }],
  category,
})
const COWORKING = prov('Espacios Colmena SC', 'ECO140401JK2', 'Otra', 'Renta de escritorio en coworking', '80131500', 'Servicio')
const INTERNET = prov('Telecomunicaciones del Pacífico Norte SA de CV', 'TPN100515AB7', 'Otra', 'Servicio de internet 200 Mbps', '81161700', 'Servicio')
const NUBE = prov('Licencias y Nube Cumbre SA de CV', 'LNC180909UZ3', 'Otra', 'Suscripción mensual de software de diseño y respaldo en la nube', '81112500', 'Servicio')
const GASOLINA = prov('Servicio Gasolinero Los Fresnos SA de CV', 'SGF050720P61', 'Otra', 'Gasolina magna', '15101514', 'Producto', '32.5')
const ML = [
  prov('Distribuidora Electrónica del Bajío SA de CV', 'DEB090514T23', 'Mercado Libre', 'Bobina de cable UTP cat 6 305 m', '26121600'),
  prov('Accesorios Digitales Mirasol SA de CV', 'ADM200113QW5', 'Mercado Libre', 'Kit de herramientas para red y ponchadora', '27112800'),
  prov('Distribuidora Electrónica del Bajío SA de CV', 'DEB090514T23', 'Mercado Libre', 'Conectores RJ45 blindados (100 piezas)', '26121600'),
  prov('Accesorios Digitales Mirasol SA de CV', 'ADM200113QW5', 'Mercado Libre', 'Disco de estado sólido 1 TB', '43201800'),
]
const AMAZON = [
  prov('Importadora Global Nexo S de RL de CV', 'IGN161020HJ8', 'Amazon', 'Monitor 27 pulgadas QHD', '43211900'),
  prov('Importadora Global Nexo S de RL de CV', 'IGN161020HJ8', 'Amazon', 'Teclado mecánico y mouse inalámbrico', '43211700'),
  prov('Importadora Global Nexo S de RL de CV', 'IGN161020HJ8', 'Amazon', 'No break 1500 VA', '39121000'),
  prov('Importadora Global Nexo S de RL de CV', 'IGN161020HJ8', 'Amazon', 'Libros técnicos de redes', '55101500'),
]
const SYSCOM = [
  prov('Sistemas de Seguridad y Redes del Norte SA de CV', 'SSR030827DK4', 'Syscom', 'Grabador NVR 16 canales', '46171600'),
  prov('Sistemas de Seguridad y Redes del Norte SA de CV', 'SSR030827DK4', 'Syscom', 'Cámaras IP domo 4 MP', '46171610', 'Producto', '6'),
  prov('Sistemas de Seguridad y Redes del Norte SA de CV', 'SSR030827DK4', 'Syscom', 'Switch PoE 24 puertos administrable', '43222600'),
  prov('Sistemas de Seguridad y Redes del Norte SA de CV', 'SSR030827DK4', 'Syscom', 'Access point para exterior', '43222600', 'Producto', '3'),
]
const RESTAURANTE = prov('Restaurante La Cocina de Doña Chela SA de CV', 'RCD130606LP9', 'Otra', 'Consumo de alimentos', '90101500', 'Servicio')
const FERRETERIA = prov('Ferretería y Materiales El Roble SA de CV', 'FMR990301SE2', 'Otra', 'Canaleta, taquetes y material de instalación', '39131700')
const PAPELERIA = prov('Papelería y Cómputo Alameda SA de CV', 'PCA110223RS9', 'Otra', 'Tóner y papelería de oficina', '44103100')

// Deterministic pseudo-random numbers so every visit sees the same data.
function mulberry32(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0')
const cents = (c: number) => (c < 0 ? '-' : '') + Math.floor(Math.abs(c) / 100) + '.' + pad(Math.abs(c) % 100)
function addMonths(month: string, delta: number) {
  const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + delta, 1))
  return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1)
}
function addDays(date: string, days: number) {
  const d = new Date(date + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export async function sha256Hex(text: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')
}
// Same row id as `invoiceRowId` in api.ts, so complements find the rows.
export const rowIdFor = async (uuid: string) =>
  (await sha256Hex(DEMO_USER_ID + '|' + uuid)).slice(0, 36)

export function plataformasDemo() {
  return {
    venta: ['Desarrollo de software', 'Instalación de redes', 'Soporte técnico', 'Venta de equipo'],
    compra: ['Mercado Libre', 'Amazon', 'Syscom', 'Otra'],
  }
}

export async function crearSemilla(hoy: string): Promise<Semilla> {
  const rand = mulberry32(20260415)
  const between = (a: number, b: number) => Math.round(a + rand() * (b - a))
  const pick = <T,>(list: T[]) => list[Math.floor(rand() * list.length)]
  const hex = (n: number) =>
    Array.from({ length: n }, () => '0123456789ABCDEF'[Math.floor(rand() * 16)]).join('')
  const newUuid = () => `${hex(8)}-${hex(4)}-4${hex(3)}-${'89AB'[Math.floor(rand() * 4)]}${hex(3)}-${hex(12)}`

  const current = hoy.slice(0, 7)
  const todayDay = Number(hoy.slice(8, 10))
  const months = Array.from({ length: 14 }, (_, i) => addMonths(current, i - 13))
  const opening = { mes: addMonths(months[0], -1), monto: '2850.00' }

  type Nueva = {
    direction: Direction
    party: { name: string; rfc: string }
    lines: Line[]
    platform: string
    category: string
    issued: string
    subtotal: number // cents
    vatRate?: number
    retiene?: boolean
    currency?: string
    exchangeRate?: string
    method?: 'PUE' | 'PPD'
    formaPago?: string
    paidAfter?: number // days after issue (PPD)
    type?: 'I' | 'E'
    general?: boolean
    cancelada?: string
    noAcreditable?: boolean
    pdf?: boolean
  }
  const nuevas: Nueva[] = []
  const day = (month: string, from: number, to: number) => {
    const max = month === current ? Math.max(1, todayDay) : 28
    const top = Math.min(to, max)
    return `${month}-${pad(between(Math.min(from, top), top))}`
  }
  const inMonth = (month: string, from: number) => month !== current || from <= todayDay

  months.forEach((m, i) => {
    const growth = 1 + i * 0.045
    // Monthly support contracts with companies (they withhold VAT and ISR).
    for (const p of POLIZAS)
      if (inMonth(m, 2))
        nuevas.push({
          direction: 'venta', party: p, lines: p.lines, platform: p.platform, category: p.category,
          issued: day(m, 2, 6), subtotal: Math.round(p.base * (i > 7 ? 1.08 : 1)), retiene: true,
          method: 'PUE', formaPago: '03',
        })
    // Projects for companies; the larger ones are PPD and paid later.
    const projects = i % 3 === 2 || i === months.length - 1 ? 2 : 1
    for (let k = 0; k < projects; k++) {
      if (!inMonth(m, 8)) continue
      const c = PM[(i + k * 2) % PM.length]
      // The last two months keep their PPD projects pending (por cobrar).
      const recent = i >= months.length - 2
      const ppd = (i + k) % 2 === 0 || recent
      nuevas.push({
        direction: 'venta', party: c, lines: c.lines, platform: c.platform, category: c.category,
        issued: day(m, 8, 24), subtotal: Math.round(between(1400000, 3600000) * growth), retiene: true,
        method: ppd ? 'PPD' : 'PUE', formaPago: ppd ? '99' : '03',
        paidAfter: ppd ? (recent ? between(45, 60) : between(12, 40)) : undefined,
      })
    }
    // Individuals (no withholding).
    const pfCount = between(2, 4)
    for (let k = 0; k < pfCount; k++) {
      const c = pick(PF)
      if (!inMonth(m, 4)) continue
      nuevas.push({
        direction: 'venta', party: c, lines: c.lines, platform: c.platform, category: c.category,
        issued: day(m, 4, 27), subtotal: Math.round(between(180000, 950000) * growth),
        method: 'PUE', formaPago: pick(['03', '04', '03']),
      })
    }
    // Over-the-counter sales: público en general.
    if (inMonth(m, 10))
      nuevas.push({
        direction: 'venta', party: PUBLICO, lines: PUBLICO.lines, platform: PUBLICO.platform,
        category: PUBLICO.category, issued: day(m, 25, 28), subtotal: between(160000, 420000),
        method: 'PUE', formaPago: '01', general: true,
      })
    // Foreign client billed in USD, VAT at 0 %.
    if (i % 3 === 1 && inMonth(m, 12))
      nuevas.push({
        direction: 'venta', party: EXTRANJERO, lines: EXTRANJERO.lines, platform: EXTRANJERO.platform,
        category: EXTRANJERO.category, issued: day(m, 12, 15), subtotal: between(1450, 2400) * 100,
        vatRate: 0, currency: 'USD', exchangeRate: (17.4 + rand() * 1.6).toFixed(2) + '00',
        method: 'PUE', formaPago: '03',
      })
    // Credit notes: a discount on a company project.
    if (i === 4 || i === 9)
      nuevas.push({
        direction: 'venta', party: PM[i % PM.length],
        lines: [{ description: 'Descuento por pronto pago', code: '84111506', quantity: '1' }],
        platform: PM[i % PM.length].platform, category: 'Servicio', issued: day(m, 26, 28),
        subtotal: between(80000, 160000), retiene: true, method: 'PUE', formaPago: '03', type: 'E',
      })
    // A cancelled sale, reissued the same day.
    if (i === 6) {
      const c = PF[1]
      const issued = day(m, 14, 14)
      nuevas.push({
        direction: 'venta', party: c, lines: c.lines, platform: c.platform, category: c.category,
        issued, subtotal: 620000, method: 'PUE', formaPago: '03', cancelada: addDays(issued, 1),
      })
      nuevas.push({
        direction: 'venta', party: c, lines: c.lines, platform: c.platform, category: c.category,
        issued, subtotal: 590000, method: 'PUE', formaPago: '03',
      })
    }

    // Purchases.
    const fixed: [Proveedor, number, string, number][] = [
      [COWORKING, 280000, '03', 1],
      [INTERNET, 51638, '04', 3],
      [NUBE, 76724, '04', 6],
    ]
    for (const [p, sub, forma, from] of fixed)
      if (inMonth(m, from))
        nuevas.push({
          direction: 'compra', party: p, lines: p.lines, platform: p.platform, category: p.category,
          issued: day(m, from, from + 1), subtotal: sub, method: 'PUE', formaPago: forma,
        })
    const gas = between(2, 3)
    for (let k = 0; k < gas; k++)
      if (inMonth(m, 5))
        nuevas.push({
          direction: 'compra', party: GASOLINA, lines: GASOLINA.lines, platform: 'Otra', category: 'Producto',
          issued: day(m, 5, 27), subtotal: between(55000, 120000), method: 'PUE', formaPago: '04',
        })
    const mlCount = between(2, 4)
    for (let k = 0; k < mlCount; k++)
      if (inMonth(m, 3)) {
        const p = pick(ML)
        nuevas.push({
          direction: 'compra', party: p, lines: p.lines, platform: p.platform, category: p.category,
          issued: day(m, 3, 26), subtotal: Math.round(between(60000, 520000) * growth), method: 'PUE', formaPago: '04',
        })
      }
    for (let k = rand() > 0.5 ? 2 : 1; k > 0 && inMonth(m, 6); k--) {
      const p = pick(AMAZON)
      nuevas.push({
        direction: 'compra', party: p, lines: p.lines, platform: p.platform, category: p.category,
        issued: day(m, 6, 24), subtotal: between(120000, 720000), method: 'PUE', formaPago: '04',
      })
    }
    if (inMonth(m, 7) && (i % 2 === 1 || i === months.length - 1)) {
      const p = SYSCOM[i % SYSCOM.length]
      const usd = i % 4 === 3
      const ppd = i === 5 || i === 11
      nuevas.push({
        direction: 'compra', party: p, lines: p.lines, platform: p.platform, category: p.category,
        issued: day(m, 7, 20),
        subtotal: usd ? between(12, 36) * 2500 : between(400000, 1500000),
        currency: usd ? 'USD' : 'MXN', exchangeRate: usd ? (17.6 + rand() * 1.3).toFixed(2) + '00' : undefined,
        method: ppd ? 'PPD' : 'PUE', formaPago: ppd ? '99' : '03', paidAfter: ppd ? between(8, 25) : undefined,
      })
    }
    if (inMonth(m, 10) && i % 4 === 0)
      nuevas.push({
        direction: 'compra', party: PAPELERIA, lines: PAPELERIA.lines, platform: 'Otra', category: 'Producto',
        issued: day(m, 10, 20), subtotal: between(60000, 180000), method: 'PUE', formaPago: '04',
      })
    if (i === 3 || i === 10)
      nuevas.push({
        direction: 'compra', party: RESTAURANTE, lines: RESTAURANTE.lines, platform: 'Otra', category: 'Servicio',
        issued: day(m, 18, 22), subtotal: between(90000, 140000), method: 'PUE', formaPago: '04', noAcreditable: true,
      })
    if (i === 8)
      nuevas.push({
        direction: 'compra', party: FERRETERIA, lines: FERRETERIA.lines, platform: 'Otra', category: 'Producto',
        issued: day(m, 11, 13), subtotal: 228448, method: 'PUE', formaPago: '01',
      })
    // Larger equipment purchases: the months with saldo a favor de IVA.
    if (i === 2 || i === 8)
      nuevas.push({
        direction: 'compra', party: AMAZON[0],
        lines: [{ description: 'Laptop estación de trabajo 32 GB RAM', code: '43211503', quantity: '1' }],
        platform: 'Amazon', category: 'Producto', issued: day(m, 9, 12),
        subtotal: i === 2 ? 4890000 : 5240000, method: 'PUE', formaPago: '04',
      })
    if (i === 7)
      nuevas.push({
        direction: 'compra', party: AMAZON[0],
        lines: [{ description: 'Devolución: monitor 27 pulgadas QHD', code: '43211900', quantity: '1' }],
        platform: 'Amazon', category: 'Producto', issued: day(m, 21, 23), subtotal: 389000,
        method: 'PUE', formaPago: '04', type: 'E',
      })
  })

  // Rows.
  const facturas: FilaFactura[] = []
  const entries: Entry[] = []
  const archivos = new Map<string, Archivo>()
  let seq = 0
  for (const n of nuevas) {
    const uuid = newUuid()
    const rowId = await rowIdFor(uuid)
    const S = n.subtotal
    const vat = Math.round(S * (n.vatRate ?? 0.16))
    const vw = n.retiene ? Math.round(S * 0.106667) : 0
    const isr = n.retiene ? Math.round(S * 0.0125) : 0
    const total = S + vat - vw - isr
    const sale = n.direction === 'venta'
    let paidOn: string | undefined
    let payment: Payment = 'cobrada'
    if (n.method === 'PPD') {
      const date = addDays(n.issued, n.paidAfter ?? 30)
      if (date < hoy) paidOn = date
      else payment = 'abierta'
    } else paidOn = n.issued
    const attachments: Details['attachments'] = [
      { type: 'XML', id: 'x' + rowId.slice(0, 19), name: uuid + '.xml' },
    ]
    archivos.set(attachments[0].id, { name: attachments[0].name, mime: 'application/xml', factura: rowId })
    if (n.pdf !== false && rand() > 0.15) {
      const pdf = { type: 'PDF' as const, id: 'p' + rowId.slice(0, 19), name: 'factura-' + uuid.slice(0, 8).toLowerCase() + '.pdf' }
      attachments.push(pdf)
      archivos.set(pdf.id, { name: pdf.name, mime: 'application/pdf', factura: rowId })
    }
    const details: Details = {
      uuid,
      issued: n.issued,
      total: cents(total),
      currency: n.currency ?? 'MXN',
      cfdiType: n.type ?? 'I',
      issuer: sale ? PERSONA : n.party,
      receiver: sale ? n.party : PERSONA,
      lines: n.lines,
      paymentMethod: n.method ?? 'PUE',
      ...(n.exchangeRate ? { exchangeRate: n.exchangeRate } : {}),
      ...(n.formaPago ? { formaPago: n.formaPago } : {}),
      vat: cents(vat),
      vatWithheld: cents(vw),
      isr: cents(isr),
      platform: n.platform,
      category: n.category,
      general: !!n.general,
      attachments,
      ...(paidOn ? { paidOn } : {}),
      ...(n.noAcreditable ? { noAcreditable: true } : {}),
      ...(n.cancelada ? { cancelada: { fecha: n.cancelada } } : {}),
    }
    const stamp = `${n.issued}T${pad(between(9, 19))}:${pad(between(0, 59))}:00.000+00:00`
    facturas.push({
      $id: rowId,
      $sequence: ++seq,
      $tableId: 'facturas',
      $databaseId: 'miconta',
      $createdAt: stamp,
      $updatedAt: stamp,
      $permissions: [],
      month: n.issued.slice(0, 7),
      issued: n.issued,
      direction: n.direction,
      payment,
      payload: JSON.stringify(details),
    })
    entries.push({ id: rowId, issued: n.issued, direction: n.direction, payment, details })
  }

  // SAT receipts for every month whose deadline already passed. The one
  // before the latest was filed but not paid yet.
  const acuses: FilaAcuse[] = []
  const declared = new Map<string, DeclaredReceipt>()
  const due = months.filter((m) => defaultDue(m) < hoy)
  for (const [k, m] of due.entries()) {
    const step = carryChain(entries, declared, opening, m).steps.at(-1)!
    const vatPay = roundPesos(step.payable)
    const favor = roundPesos(step.computedFavorOut)
    const isrPay = roundPesos(isrClose(entries, m).payable)
    const pesos = (v: bigint) => String(v / 1000000n)
    const receipt = { month: m, vat: pesos(vatPay), favor: pesos(favor) }
    declared.set(m, receipt)
    const dueDate = defaultDue(m)
    const unpaid = k === due.length - 1 && due.length > 3
    const id = 'acuse-' + m
    const fileId = 'a' + m.replace('-', '')
    const filename = `Acuse_Declaracion_${m.replace('-', '_')}.pdf`
    archivos.set(fileId, { name: filename, mime: 'application/pdf', acuse: id })
    const filed = addDays(dueDate, -between(1, 6))
    acuses.push({
      $id: id,
      $sequence: k + 1,
      $tableId: 'acuses',
      $databaseId: 'miconta',
      $createdAt: `${filed}T17:${pad(between(10, 59))}:00.000+00:00`,
      $updatedAt: `${filed}T17:30:00.000+00:00`,
      $permissions: [],
      month: m,
      fileId,
      filename,
      amount: pesos(vatPay + isrPay),
      vat: receipt.vat,
      favor: receipt.favor,
      isr: pesos(isrPay),
      captureLine: '04' + m.slice(2, 4) + m.slice(5, 7) + hex(4) + String(between(10000000, 99999999)) + hex(2),
      dueDate,
      paid: !unpaid,
      paidOn: unpaid ? '' : addDays(filed, between(0, 1)),
      folio: unpaid ? '' : String(between(1000000000, 1999999999)),
    })
  }

  const prefs: Record<string, unknown> = {
    rfc: PERSONA.rfc,
    regimen: '626',
    plataformas: plataformasDemo(),
    apiToken: { hash: await sha256Hex('token-de-demostracion'), creado: months[3] + '-08T16:20:00.000Z' },
    saldoInicial: opening,
    fechaAlta: months[0] + '-01',
    ingresosAdicionales: [
      {
        id: 'ingreso-demo-1',
        anio: current.slice(0, 4),
        tipo: 'Intereses',
        emisor: 'Banco Ficticio del Centro SA',
        rfc: 'BFC051212AB3',
        monto: '3184.27',
        isrRetenido: '52.10',
      },
    ],
  }
  const miembros: Miembro[] = [
    { $id: DEMO_USER_ID, name: PERSONA.name, email: DEMO_EMAIL },
    { $id: 'demo-luis-hernandez', name: 'Luis Hernández Ramos', email: 'luis.hernandez@example.com' },
    { $id: 'demo-sofia-medina', name: 'Sofía Medina Cruz', email: 'sofia.medina@example.com' },
    { $id: 'demo-jorge-alvarado', name: 'Jorge Alvarado Peña', email: 'jorge.alvarado@example.com' },
    { $id: 'demo-carmen-rios', name: 'Carmen Ríos Elizondo', email: 'carmen.rios@example.com' },
  ]
  return { prefs, facturas, acuses, archivos, miembros }
}

// A new purchase CFDI for the import dialog ("factura de ejemplo"): every
// call gives a different UUID, dated today.
export function facturaEjemplo(hoy: string): Details {
  const r = mulberry32(Date.now() % 2147483647)
  const hex = (n: number) =>
    Array.from({ length: n }, () => '0123456789ABCDEF'[Math.floor(r() * 16)]).join('')
  const p = SYSCOM[Math.floor(r() * SYSCOM.length)]
  const S = Math.round(250000 + r() * 900000)
  const vat = Math.round(S * 0.16)
  return {
    uuid: `${hex(8)}-${hex(4)}-4${hex(3)}-A${hex(3)}-${hex(12)}`,
    issued: hoy,
    total: cents(S + vat),
    currency: 'MXN',
    cfdiType: 'I',
    issuer: { name: p.name, rfc: p.rfc },
    receiver: PERSONA,
    lines: p.lines,
    paymentMethod: 'PUE',
    formaPago: '03',
    vat: cents(vat),
    vatWithheld: '0.00',
    isr: '0.00',
    platform: 'Syscom',
    category: 'Producto',
    general: false,
    attachments: [],
  }
}
