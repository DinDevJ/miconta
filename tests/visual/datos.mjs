// Datos falsos para el arnés de capturas. No son datos reales.
export const usuario = {
  $id: 'usuario-demo',
  $createdAt: '2026-01-01T00:00:00.000+00:00',
  $updatedAt: '2026-01-01T00:00:00.000+00:00',
  name: 'Ana Demo',
  email: 'ana@example.com',
  emailVerification: true,
  status: true,
  labels: ['admin'],
  prefs: {},
  registration: '2026-01-01T00:00:00.000+00:00',
  passwordUpdate: '2026-01-01T00:00:00.000+00:00',
  phoneVerification: false,
  mfa: false,
  accessedAt: '2026-12-01T00:00:00.000+00:00',
}

const pad = (n) => String(n).padStart(2, '0')
export function mesesRecientes(n, hoy = new Date()) {
  const lista = []
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() - i, 1))
    lista.push(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`)
  }
  return lista.reverse()
}

// Líneas y cuentas genéricas: nada del dueño real.
export function preferencias(hoy = new Date()) {
  const [m1, m2, m3] = mesesRecientes(3, hoy)
  const saldos = (montos) => [m1, m2, m3].map((mes, i) => ({ mes, fecha: `${mes}-01`, monto: montos[i] }))
  return {
    rfc: 'XAXX010101000',
    regimen: '626',
    fechaAlta: '2026-05-01',
    lineas: ['Proyecto Demo', 'Infraestructura'],
    finanzas: {
      cuentas: [
        { id: 'cuenta-demo', nombre: 'Cuenta Demo', institucion: 'Banco Demo', tipo: 'cuenta', saldos: saldos(['18500.00', '21300.50', '24750.00']) },
        { id: 'cajita-demo', nombre: 'Fondo de emergencia', institucion: 'Banco Demo', tipo: 'apartado', madre: 'cuenta-demo', saldos: saldos(['5000.00', '5500.00', '6000.00']) },
        { id: 'impuestos-demo', nombre: 'Para el SAT', institucion: 'Banco Demo', tipo: 'apartado', impuestos: true, saldos: saldos(['2000.00', '2500.00', '3000.00']) },
      ],
    },
  }
}

let contador = 0
function fila(month, dia, direction, o) {
  contador++
  const issued = `${month}-${pad(dia)}`
  const uuid = `AAAAAAAA-0000-4000-8000-${String(contador).padStart(12, '0')}`
  const venta = direction === 'venta'
  const total = o.total ?? '1160.00'
  const iva = o.iva ?? (Number(total) - Number(total) / 1.16).toFixed(2)
  const details = {
    uuid,
    issued,
    total,
    currency: o.currency ?? 'MXN',
    cfdiType: o.cfdiType ?? 'I',
    issuer: venta
      ? { name: 'Ana Demo', rfc: 'XAXX010101000' }
      : { name: o.nombre ?? 'Proveedor Demo SA', rfc: 'PDE010101AB1' },
    receiver: venta
      ? { name: o.nombre ?? 'Cliente Demo SA', rfc: 'CDE010101AB1' }
      : { name: 'Ana Demo', rfc: 'XAXX010101000' },
    lines: [{ description: o.concepto ?? 'Servicio de desarrollo', code: '81111500', quantity: '1' }],
    platform: venta ? 'Desarrollo de software' : 'Amazon',
    category: '',
    general: false,
    attachments: [],
    vat: iva,
    vatWithheld: '0',
    isr: '0',
    paymentMethod: o.paymentMethod ?? 'PUE',
    ...(o.exchangeRate ? { exchangeRate: o.exchangeRate } : {}),
    ...(o.cancelada ? { cancelada: { fecha: issued } } : {}),
    ...(o.paidOn ? { paidOn: o.paidOn } : {}),
    ...(o.linea ? { linea: o.linea } : {}),
  }
  return {
    $id: uuid.replaceAll('-', '').slice(0, 36),
    $createdAt: `${issued}T12:00:00.000+00:00`,
    $updatedAt: `${issued}T12:00:00.000+00:00`,
    month,
    issued,
    direction,
    payment: o.payment ?? (venta ? 'cobrada' : 'na'),
    payload: JSON.stringify(details),
  }
}

// Gasto del extranjero con la forma que guarda la captura (foreignDetails):
// sin UUID ni RFC, sin impuestos, no acreditable, pagado en su fecha.
function extranjera(month, dia, o) {
  const issued = `${month}-${pad(dia)}`
  const details = {
    uuid: '',
    issued,
    total: o.total,
    currency: o.currency,
    cfdiType: 'I',
    issuer: { name: o.nombre, rfc: '' },
    receiver: { name: '', rfc: '' },
    lines: [{ description: o.concepto, code: '', quantity: '1' }],
    paymentMethod: 'PUE',
    vat: '0',
    vatWithheld: '0',
    isr: '0',
    platform: 'Otra',
    category: '',
    general: false,
    attachments: [],
    noAcreditable: true,
    extranjero: true,
    paidOn: issued,
    ...(o.exchangeRate ? { exchangeRate: o.exchangeRate } : {}),
    linea: 'Infraestructura',
  }
  return {
    $id: `extranjero-${month}-${pad(dia)}`,
    $createdAt: `${issued}T12:00:00.000+00:00`,
    $updatedAt: `${issued}T12:00:00.000+00:00`,
    month,
    issued,
    direction: 'compra',
    payment: 'cobrada',
    payload: JSON.stringify(details),
  }
}

// Con SIN_EXTRANJERO=1 no hay gastos del extranjero; todo lo demás es idéntico
// (van al final para no mover la numeración de los UUID).
export function filas(hoy = new Date(), { extranjeros = process.env.SIN_EXTRANJERO !== '1' } = {}) {
  contador = 0
  const meses = mesesRecientes(6, hoy)
  const rows = []
  meses.forEach((m, i) => {
    rows.push(fila(m, 3, 'venta', { total: String(11600 + i * 2320), paidOn: `${m}-05`, linea: 'Proyecto Demo' }))
    rows.push(fila(m, 9, 'venta', { total: '5800.00', nombre: 'Taller Los Pinos', paidOn: `${m}-12` }))
    rows.push(fila(m, 6, 'compra', { total: String(2900 + i * 580), nombre: 'Amazon México', linea: 'Infraestructura' }))
    rows.push(fila(m, 14, 'compra', { total: '1740.00', nombre: 'Syscom', concepto: 'Cable y conectores' }))
  })
  const actual = meses.at(-1)
  rows.push(fila(actual, 20, 'venta', { total: '23200.00', paymentMethod: 'PPD', payment: 'abierta', nombre: 'Constructora Norte' }))
  rows.push(fila(actual, 21, 'venta', { total: '3480.00', cancelada: true, nombre: 'Cliente cancelado' }))
  rows.push(fila(actual, 22, 'venta', { total: '1000.00', iva: '137.93', currency: 'USD', exchangeRate: '17.2500', paidOn: `${actual}-22`, nombre: 'Client Inc.' }))
  rows.push(fila(actual, 23, 'venta', { total: '800.00', iva: '110.34', currency: 'USD', paidOn: `${actual}-23`, nombre: 'Otro Client LLC' }))
  if (extranjeros) {
    rows.push(extranjera(actual, 10, { total: '48.00', currency: 'USD', exchangeRate: '17.9500', nombre: 'Cloud Servers Inc.', concepto: 'Servidores virtuales' }))
    rows.push(extranjera(meses.at(-3), 8, { total: '350.00', currency: 'MXN', nombre: 'Domains Ltd.', concepto: 'Renovación de dominio' }))
  }
  return rows
}

export function acuses(hoy = new Date()) {
  const mes = mesesRecientes(2, hoy)[0]
  return [
    {
      $id: 'acuse-demo-1',
      $createdAt: `${mes}-18T12:00:00.000+00:00`,
      $updatedAt: `${mes}-18T12:00:00.000+00:00`,
      month: mes,
      fileId: 'archivo-demo',
      filename: 'acuse-demo.pdf',
      amount: '1250',
      vat: '800',
      favor: '',
      isr: '450',
      captureLine: '0123456789ABCDEF0123',
      dueDate: `${mes}-17`,
      paid: true,
      paidOn: `${mes}-16`,
      folio: '123456789',
    },
  ]
}
