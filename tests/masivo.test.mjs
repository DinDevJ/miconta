import assert from 'node:assert/strict'
import test from 'node:test'
import { classify, importZip, orderZip, readMetadata, zipInvoice } from '../src/masivo.ts'

const header =
  'Uuid~RfcEmisor~NombreEmisor~RfcReceptor~NombreReceptor~RfcPac~FechaEmision~FechaCertificacionSat~Monto~EfectoComprobante~Estatus~FechaCancelacion'
const vigente =
  'aaaaaaaa-1111-2222-3333-444444444444~AAA010101AAA~Emisor~XAXX010101000~Público~SAT970701NN3~2026-10-01 09:00:00~2026-10-01 09:01:00~116.00~I~1~'
const cancelada =
  'BBBBBBBB-1111-2222-3333-444444444444~AAA010101AAA~Emisor~XAXX010101000~Público~SAT970701NN3~2026-10-02 09:00:00~2026-10-02 09:01:00~232.00~I~0~2026-11-03 10:00:00'
const expected = [
  { uuid: 'AAAAAAAA-1111-2222-3333-444444444444', cancelada: null },
  { uuid: 'BBBBBBBB-1111-2222-3333-444444444444', cancelada: '2026-11-03' },
]

test('readMetadata lee vigentes y canceladas por el encabezado', () => {
  assert.deepEqual(readMetadata([header, vigente, cancelada, ''].join('\n')), expected)
})

test('readMetadata acepta BOM y fin de línea \\r\\n', () => {
  const text = '﻿' + [header, vigente, cancelada].join('\r\n') + '\r\n'
  assert.deepEqual(readMetadata(text), expected)
})

test('readMetadata compara las columnas sin distinguir mayúsculas', () => {
  const text = ['UUID~ESTATUS~fechacancelacion', cancelada.split('~')[0] + '~0~2026-11-03 10:00:00'].join('\n')
  assert.deepEqual(readMetadata(text), [expected[1]])
})

test('readMetadata rechaza un encabezado sin Estatus', () => {
  const text = [header.replace('~Estatus', ''), vigente].join('\n')
  assert.throws(() => readMetadata(text), {
    message: 'No reconozco este archivo de metadatos',
  })
  assert.throws(() => readMetadata(''), {
    message: 'No reconozco este archivo de metadatos',
  })
})

const fiscal = (issuer, receiver) => ({
  uuid: 'X',
  issued: '2026-10-01',
  total: '1',
  currency: 'MXN',
  cfdiType: 'I',
  issuer: { name: '', rfc: issuer },
  receiver: { name: '', rfc: receiver },
  lines: [],
})

test('classify distingue venta, compra y ajena por el RFC', () => {
  const rfc = 'AAA010101AAA'
  assert.equal(classify(fiscal(rfc, 'BBB010101BBB'), rfc), 'venta')
  assert.equal(classify(fiscal('BBB010101BBB', rfc), rfc), 'compra')
  assert.equal(classify(fiscal('BBB010101BBB', 'CCC010101CCC'), rfc), null)
  assert.equal(classify(fiscal(' aaa010101aaa ', 'BBB010101BBB'), rfc), 'venta')
  assert.equal(classify(fiscal('BBB010101BBB', rfc), ' aaa010101aaa'), 'compra')
  assert.equal(classify(fiscal('', ''), ''), null)
})

test('orderZip pone los XML antes que los metadatos e ignora lo demás', () => {
  assert.deepEqual(
    orderZip([
      'meta/metadatos.TXT',
      'b.xml',
      'carpeta/',
      'carpeta/A.XML',
      '__MACOSX/._b.xml',
      '.DS_Store',
      'carpeta/._c.xml',
      'leeme.pdf',
    ]),
    { xml: ['b.xml', 'carpeta/A.XML'], txt: ['meta/metadatos.TXT'] },
  )
})

test('orderZip rechaza más de 2,000 XML', () => {
  const names = Array.from({ length: 2001 }, (_, i) => i + '.xml')
  assert.throws(() => orderZip(names), {
    message: 'El ZIP tiene demasiados archivos (máx. 2,000).',
  })
  assert.equal(orderZip(names.slice(1)).xml.length, 2000)
})

const RFC = 'AAA010101AAA'
const cfdi = (uuid, cfdiType, issuer, receiver, extra = {}) => ({
  ...fiscal(issuer, receiver),
  uuid,
  cfdiType,
  ...extra,
})

// A fake account: invoices saved by UUID, with the order of every step.
function fakeSteps(files, existing = []) {
  const rows = new Map(existing.map((u) => [u, { cancelada: null }]))
  const log = []
  let running = 0
  let peak = 0
  const steps = {
    async read(name) {
      running++
      peak = Math.max(peak, running)
      await new Promise((r) => setTimeout(r, 1))
      running--
      log.push('read ' + name)
      const f = files[name]
      if (f instanceof Error) throw f
      return f
    },
    async save(name, f, direction) {
      log.push('save ' + f.uuid + ' ' + direction)
      if (rows.has(f.uuid)) return 'existente'
      rows.set(f.uuid, { cancelada: null })
      return 'nueva'
    },
    async complement(name, f) {
      log.push('complement ' + f.uuid)
      const docs = f.payments.flatMap((p) => p.docs.map((d) => d.uuid))
      const apply = docs.filter((u) => rows.has(u))
      const missing = docs.filter((u) => !rows.has(u))
      if (!apply.length) throw new Error('Primero carga la factura ' + missing.join(', ') + '.')
      return { apply: apply.map((uuid) => ({ uuid, date: '2026-11-05' })), partial: [], missing, changed: [] }
    },
    async text(name) {
      log.push('text ' + name)
      return files[name]
    },
    async cancel(uuid, fecha) {
      log.push('cancel ' + uuid + ' ' + fecha)
      const row = rows.get(uuid)
      if (!row || row.cancelada) return false
      row.cancelada = fecha
      return true
    },
  }
  return { steps, log, rows, peak: () => peak }
}

// A ZIP with every case: own and foreign invoices, complements (one paying
// an invoice of the same ZIP), an unreadable XML and two metadata files.
const zipFiles = () => ({
  'a-pago.xml': cfdi('P1', 'P', 'BBB010101BBB', RFC, {
    payments: [{ date: '2026-11-05', docs: [{ uuid: 'F1', partial: false }, { uuid: 'F9', partial: false }] }],
  }),
  'b-pago.xml': cfdi('P2', 'P', 'BBB010101BBB', RFC, {
    payments: [{ date: '2026-11-05', docs: [{ uuid: 'F8', partial: false }] }],
  }),
  'z-factura.xml': cfdi('F1', 'I', 'BBB010101BBB', RFC),
  'venta.xml': cfdi('F2', 'I', RFC, 'CCC010101CCC'),
  'vieja.xml': cfdi('F3', 'E', 'BBB010101BBB', RFC),
  'ajena.xml': cfdi('F4', 'I', 'BBB010101BBB', 'CCC010101CCC'),
  'pago-ajeno.xml': cfdi('P3', 'P', 'BBB010101BBB', 'CCC010101CCC', { payments: [] }),
  'rota.xml': new Error('El XML supera 1 MB.'),
  'metadatos.txt': [header, 'f2~x~x~x~x~x~x~x~1~I~0~2026-11-03 10:00:00', 'F3~x~x~x~x~x~x~x~1~I~1~', 'F7~x~x~x~x~x~x~x~1~I~0~2026-11-04 10:00:00'].join('\r\n'),
  'otro.txt': 'Uuid~Monto\nF1~1',
})
async function runZip() {
  const files = zipFiles()
  const fake = fakeSteps(files, ['F3'])
  const progress = []
  const summary = await importZip(Object.keys(files), RFC, fake.steps, (d, t) => progress.push(d + '/' + t))
  const at = (entry) => fake.log.indexOf(entry)
  return { summary, fake, progress, at }
}

test('importZip cuenta nuevas, existentes, ajenas, complementos, canceladas y errores', async () => {
  const { summary } = await runZip()
  assert.deepEqual(summary, {
    nuevas: 2,
    existentes: 1,
    ajenas: 2,
    complementos: 1,
    canceladas: 1,
    cambios: [],
    errores: [
      { archivo: 'rota.xml', error: 'El XML supera 1 MB.' },
      { archivo: 'a-pago.xml', error: 'Falta cargar la factura F9.' },
      { archivo: 'b-pago.xml', error: 'Primero carga la factura F8.' },
      { archivo: 'otro.txt', error: 'No reconozco este archivo de metadatos' },
    ],
  })
})

test('importZip aplica el complemento después de guardar la factura del mismo ZIP', async () => {
  const { fake, at } = await runZip()
  assert.ok(at('save F1 compra') >= 0 && at('save F1 compra') < at('complement P1'))
  assert.ok(fake.log.filter((l) => l.startsWith('read')).every((l) => fake.log.indexOf(l) < at('complement P1')))
  assert.ok(!fake.log.includes('complement P3'))
})

test('importZip lee los metadatos al final y cancela la factura del mismo ZIP', async () => {
  const { fake, at } = await runZip()
  assert.ok(at('complement P2') < at('text metadatos.txt'))
  assert.equal(fake.rows.get('F2').cancelada, '2026-11-03')
  assert.ok(at('cancel F7 2026-11-04') > 0)
})

test('importZip avanza archivo por archivo y lee de 3 en 3', async () => {
  const { fake, progress } = await runZip()
  assert.equal(progress[0], '0/10')
  assert.equal(progress.at(-1), '10/10')
  assert.equal(progress.length, 11)
  assert.ok(fake.peak() <= 3 && fake.peak() > 1)
})

test('importZip guarda una sola vez un UUID repetido en el ZIP', async () => {
  const files = {
    'emitidas/a.xml': cfdi('F1', 'I', RFC, 'CCC010101CCC'),
    'copia/a.xml': cfdi('f1', 'I', RFC, 'CCC010101CCC'),
  }
  const fake = fakeSteps(files)
  const summary = await importZip(Object.keys(files), RFC, fake.steps)
  assert.equal(summary.nuevas, 1)
  assert.equal(summary.existentes, 1)
  assert.equal(fake.log.filter((l) => l.startsWith('save')).length, 1)
})

test('orderZip acepta rutas que empiezan con ./', () => {
  assert.deepEqual(orderZip(['./a.xml', './.oculto.xml']), { xml: ['./a.xml'], txt: [] })
})

test('importZip no cuenta como cancelada una factura ya cancelada', async () => {
  const files = { 'm.txt': [header, cancelada].join('\n') }
  const fake = fakeSteps(files, ['BBBBBBBB-1111-2222-3333-444444444444'])
  const first = await importZip(['m.txt'], RFC, fake.steps)
  const second = await importZip(['m.txt'], RFC, fake.steps)
  assert.equal(first.canceladas, 1)
  assert.equal(second.canceladas, 0)
})

test('importZip rechaza el ZIP con demasiados XML sin procesar nada', async () => {
  const fake = fakeSteps({})
  const names = Array.from({ length: 2001 }, (_, i) => i + '.xml')
  await assert.rejects(importZip(names, RFC, fake.steps), {
    message: 'El ZIP tiene demasiados archivos (máx. 2,000).',
  })
  assert.deepEqual(fake.log, [])
})

test('zipInvoice marca público en general solo en ventas a XAXX010101000', () => {
  const venta = cfdi('F1', 'I', RFC, ' xaxx010101000 ', { paymentMethod: 'PUE' })
  const a = zipInvoice(venta, 'venta')
  assert.equal(a.details.general, true)
  assert.equal(a.payment, 'cobrada')
  assert.equal(a.details.paidOn, '2026-10-01')
  assert.equal(a.details.platform, 'Por revisar')
  assert.equal(a.details.category, 'Por revisar')
  assert.deepEqual(a.details.attachments, [])
  assert.equal(zipInvoice(cfdi('F2', 'I', RFC, 'CCC010101CCC'), 'venta').details.general, false)
  assert.equal(zipInvoice(cfdi('F3', 'I', 'XAXX010101000', RFC), 'compra').details.general, false)
})

test('zipInvoice deja abierta la PPD y quita el tipo de cambio en MXN', () => {
  const ppd = zipInvoice(cfdi('F1', 'I', 'BBB010101BBB', RFC, { paymentMethod: 'PPD', exchangeRate: '1' }), 'compra')
  assert.equal(ppd.payment, 'abierta')
  assert.equal(ppd.details.paidOn, undefined)
  assert.ok(!('exchangeRate' in ppd.details))
  assert.ok(!('payments' in ppd.details))
  const usd = zipInvoice(cfdi('F2', 'I', 'BBB010101BBB', RFC, { currency: 'USD', exchangeRate: '17.5' }), 'compra')
  assert.equal(usd.details.exchangeRate, '17.5')
})

test('importZip lista las fechas de pago que cambió un complemento', async () => {
  const files = {
    'pago.xml': cfdi('P1', 'P', 'BBB010101BBB', RFC, {
      payments: [{ date: '2026-11-05', docs: [{ uuid: 'F1', partial: false }] }],
    }),
  }
  const fake = fakeSteps(files, ['F1'])
  fake.steps.complement = async () => ({
    apply: [{ uuid: 'F1', date: '2026-11-05' }],
    partial: [],
    missing: [],
    changed: [{ uuid: 'F1', from: '2026-10-20', to: '2026-11-05' }],
  })
  const summary = await importZip(Object.keys(files), RFC, fake.steps)
  assert.equal(summary.complementos, 1)
  assert.deepEqual(summary.cambios, [{ uuid: 'F1', from: '2026-10-20', to: '2026-11-05' }])
  assert.deepEqual(summary.errores, [])
})
