import assert from 'node:assert/strict'
import test from 'node:test'
import {
  complementName,
  planComplement,
  withComplement,
} from '../src/complemento.ts'

const A = 'AAAAAAAA-1111-4111-8111-111111111111'
const B = 'BBBBBBBB-2222-4222-8222-222222222222'
const complement = (payments) => ({
  uuid: 'C0FFEE12-3333-4333-8333-333333333333',
  issued: '2026-11-06',
  total: '0',
  currency: 'XXX',
  cfdiType: 'P',
  issuer: { name: '', rfc: '' },
  receiver: { name: '', rfc: '' },
  lines: [],
  payments,
})

test('dos documentos, uno existente: aplica uno y reporta el otro', () => {
  const plan = planComplement(
    complement([
      {
        date: '2026-11-05',
        docs: [
          { uuid: A, partial: false },
          { uuid: B, partial: false },
        ],
      },
    ]),
    new Set([A]),
  )
  assert.deepEqual(plan.apply, [{ uuid: A, date: '2026-11-05' }])
  assert.deepEqual(plan.missing, [B])
  assert.deepEqual(plan.partial, [])
  assert.deepEqual(plan.changed, [])
})

test('un documento parcial existente no se marca pagado', () => {
  const plan = planComplement(
    complement([{ date: '2026-11-05', docs: [{ uuid: A, partial: true }] }]),
    new Set([A]),
  )
  assert.deepEqual(plan.apply, [])
  assert.deepEqual(plan.partial, [A])
  assert.deepEqual(plan.missing, [])
})

test('un parcial que no existe cuenta como faltante', () => {
  const plan = planComplement(
    complement([{ date: '2026-11-05', docs: [{ uuid: A, partial: true }] }]),
    new Set(),
  )
  assert.deepEqual(plan.partial, [])
  assert.deepEqual(plan.missing, [A])
})

test('mismo UUID en dos pagos: gana la fecha más reciente', () => {
  const plan = planComplement(
    complement([
      { date: '2026-11-05', docs: [{ uuid: A, partial: false }] },
      { date: '2026-10-01', docs: [{ uuid: A, partial: false }] },
    ]),
    new Set([A]),
  )
  assert.deepEqual(plan.apply, [{ uuid: A, date: '2026-11-05' }])
})

test('misma fecha en dos pagos y uno parcial: gana el parcial, como en Go', () => {
  const plan = planComplement(
    complement([
      { date: '2026-11-05', docs: [{ uuid: A, partial: false }] },
      { date: '2026-11-05', docs: [{ uuid: A, partial: true }] },
    ]),
    new Set([A]),
  )
  assert.deepEqual(plan.apply, [])
  assert.deepEqual(plan.partial, [A])
})

test('los UUID en minúsculas se comparan en mayúsculas', () => {
  const plan = planComplement(
    complement([
      { date: '2026-11-05', docs: [{ uuid: A.toLowerCase(), partial: false }] },
    ]),
    new Set([A]),
  )
  assert.deepEqual(plan.apply, [{ uuid: A, date: '2026-11-05' }])
})

test('reporta las facturas que ya tenían otra fecha de pago', () => {
  const plan = planComplement(
    complement([
      {
        date: '2026-11-05',
        docs: [
          { uuid: A, partial: false },
          { uuid: B, partial: false },
        ],
      },
    ]),
    new Set([A, B]),
    new Map([
      [A, '2026-10-20'],
      [B, '2026-11-05'],
    ]),
  )
  assert.deepEqual(plan.changed, [
    { uuid: A, from: '2026-10-20', to: '2026-11-05' },
  ])
  assert.equal(plan.apply.length, 2)
})

test('el adjunto se llama como en la API de Go', () => {
  assert.equal(
    complementName('C0FFEE12-3333-4333-8333-333333333333'),
    'complemento-c0ffee12.xml',
  )
})

test('withComplement marca cobrada y no repite el adjunto', () => {
  const file = { type: 'XML', id: 'f2', name: 'complemento-c0ffee12.xml' }
  const stored = {
    uuid: A,
    paymentMethod: 'PPD',
    extra: 'se conserva',
    attachments: [{ type: 'XML', id: 'f1', name: 'factura.xml' }],
  }
  const once = withComplement(stored, '2026-11-05', file)
  assert.equal(once.paidOn, '2026-11-05')
  assert.equal(once.extra, 'se conserva')
  assert.deepEqual(once.attachments, [stored.attachments[0], file])
  const twice = withComplement(once, '2026-11-05', { ...file, id: 'f3' })
  assert.deepEqual(twice.attachments, [stored.attachments[0], file])
  assert.equal(stored.attachments.length, 1)
})
