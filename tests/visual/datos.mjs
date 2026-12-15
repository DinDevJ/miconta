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

export const prefs = {
  rfc: 'XAXX010101000',
  regimen: '626',
  fechaAlta: '2026-05-01',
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

export function filas(hoy = new Date()) {
  contador = 0
  const meses = mesesRecientes(6, hoy)
  const rows = []
  meses.forEach((m, i) => {
    rows.push(fila(m, 3, 'venta', { total: String(11600 + i * 2320), paidOn: `${m}-05` }))
    rows.push(fila(m, 9, 'venta', { total: '5800.00', nombre: 'Taller Los Pinos', paidOn: `${m}-12` }))
    rows.push(fila(m, 6, 'compra', { total: String(2900 + i * 580), nombre: 'Amazon México' }))
    rows.push(fila(m, 14, 'compra', { total: '1740.00', nombre: 'Syscom', concepto: 'Cable y conectores' }))
  })
  const actual = meses.at(-1)
  rows.push(fila(actual, 20, 'venta', { total: '23200.00', paymentMethod: 'PPD', payment: 'abierta', nombre: 'Constructora Norte' }))
  rows.push(fila(actual, 21, 'venta', { total: '3480.00', cancelada: true, nombre: 'Cliente cancelado' }))
  rows.push(fila(actual, 22, 'venta', { total: '1000.00', iva: '137.93', currency: 'USD', exchangeRate: '17.2500', paidOn: `${actual}-22`, nombre: 'Client Inc.' }))
  rows.push(fila(actual, 23, 'venta', { total: '800.00', iva: '110.34', currency: 'USD', paidOn: `${actual}-23`, nombre: 'Otro Client LLC' }))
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
