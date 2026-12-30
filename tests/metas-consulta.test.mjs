import assert from 'node:assert/strict'
import test from 'node:test'
import { consultarMetas, HERRAMIENTA_METAS, ventanaMetas } from '../server/metasConsulta.ts'
import { avanceMeta } from '../src/metasAvance.ts'
import { movimientosDe } from '../src/movimientos.ts'
import { estimados } from '../src/rendimiento.ts'
import { readSettings } from '../src/settings.ts'

// Datos falsos y genéricos: nada del dueño real.
const settings = readSettings({
  finanzas: {
    cuentas: [
      { id: 'cta1', nombre: 'Cuenta Demo', institucion: 'Banco Demo', tipo: 'cuenta', saldos: [{ mes: '2026-12', fecha: '2026-12-01', monto: '5000.00' }] },
      { id: 'ap1', nombre: 'Ahorro Demo', institucion: 'Banco Demo', tipo: 'apartado', madre: 'cta1', saldos: [{ mes: '2026-12', fecha: '2026-12-01', monto: '3000.00' }] },
      { id: 'tj1', nombre: 'Tarjeta Demo', institucion: 'Banco Demo', tipo: 'tarjeta', saldos: [] },
    ],
  },
})
const C = '2026-12-01T12:00:00.000Z'
const METAS = [
  { id: 'a', nombre: 'Laptop demo', tipo: 'compra', ambito: 'negocio', para: '2026-12', monto: '12000.00', apartadoId: 'ap1', creada: C },
  { id: 'b', nombre: 'Correr demo', tipo: 'habito', ambito: 'personal', para: '2026-12', veces: 8, hechas: 3, creada: C },
  { id: 'd', nombre: 'Peso demo', tipo: 'medida', ambito: 'personal', para: '2027', inicial: 90, objetivo: 80, unidad: 'kg', registros: [{ fecha: '2026-12-10', valor: 88 }], creada: C },
  { id: 'e', nombre: 'Ganar demo', tipo: 'ganancia', ambito: 'negocio', para: '2026-12', monto: '50000.00', creada: C },
  { id: 'f', nombre: 'Curso demo', tipo: 'compra', ambito: 'personal', logrado: { fecha: '2026-12-05', monto: '800.00' }, nota: 'Nota demo', enlace: 'https://example.com/x', creada: C },
  { id: 'g', nombre: 'Viejo demo', tipo: 'habito', ambito: 'personal', para: '2026-10', creada: C },
  { id: 'i', nombre: 'En tarjeta demo', tipo: 'compra', ambito: 'personal', para: '2027', monto: '100.00', apartadoId: 'tj1', creada: C },
  { id: 'h', nombre: 'Borrada demo', tipo: 'compra', ambito: 'personal', para: '2027', monto: '100.00', apartadoId: 'no-existe', creada: C },
]
const DATOS = { settings, facturas: [], acuses: [], avisos: [], hoy: '2026-12-16', ventana: { desde: '2025-12', hasta: '2026-12' } }
const plano = (r) => r.grupos.flatMap((g) => g.metas.map((m) => ({ ...m, grupo: g.grupo })))

test('metas: grupos en el orden de la vista, sin ids internos', () => {
  const r = consultarMetas(METAS, DATOS, {})
  assert.equal(r.hoy, '2026-12-16')
  assert.equal(r.cuantas, 8)
  assert.deepEqual(r.grupos.map((g) => g.grupo), ['Este mes', 'Más adelante', 'Logradas', 'Pasadas'])
  const texto = JSON.stringify(r)
  assert.ok(!texto.includes('"id"'))
  assert.ok(!texto.includes('apartadoId'))
  assert.ok(!texto.includes('ap1'))
})

test('metas: compra con apartado usa el saldo de Finanzas y dice cuánto falta', () => {
  const laptop = plano(consultarMetas(METAS, DATOS, {})).find((m) => m.nombre === 'Laptop demo')
  assert.equal(laptop.grupo, 'Este mes')
  assert.equal(laptop.tipo, 'Compra')
  assert.equal(laptop.ambito, 'Negocio')
  assert.equal(laptop.apartado, 'Ahorro Demo')
  assert.equal(laptop.saldo, 'capturado')
  assert.equal(laptop.porcentaje, 25)
  assert.match(laptop.avance, /Te faltan \$9,000\.00/)
  // El mismo avance que calcula la vista con el mismo contexto.
  const movs = movimientosDe([], settings.reglas, [])
  const ctx = { hoy: DATOS.hoy, finanzas: settings.finanzas, estimados: estimados(settings.finanzas, movs, DATOS.hoy, '2025-12'), rows: [], receipts: [], metas: METAS }
  assert.equal(laptop.avance, avanceMeta(METAS[0], ctx).texto)
})

test('metas: hábito, medida, lograda, vencida y apartado borrado', () => {
  const p = plano(consultarMetas(METAS, DATOS, {}))
  const por = (n) => p.find((m) => m.nombre === n)
  assert.deepEqual([por('Correr demo').hechas, por('Correr demo').veces, por('Correr demo').avance], [3, 8, 'Vas 3 de 8'])
  assert.equal(por('Correr demo').estado, 'en curso')
  assert.deepEqual(por('Peso demo').ultimosRegistros, [{ fecha: '2026-12-10', valor: 88 }])
  assert.equal(por('Peso demo').grupo, 'Más adelante')
  assert.equal(por('Curso demo').grupo, 'Logradas')
  assert.equal(por('Curso demo').logradaEl, '2026-12-05')
  assert.equal(por('Curso demo').costo, '$800.00 MXN')
  assert.equal(por('Curso demo').nota, 'Nota demo')
  assert.equal(por('Curso demo').enlace, 'https://example.com/x')
  assert.equal(por('Viejo demo').grupo, 'Pasadas')
  assert.equal(por('Viejo demo').estado, 'Vencida')
  assert.equal(por('Borrada demo').apartado, 'Apartado borrado')
  assert.equal(por('Borrada demo').porcentaje, null)
  // Una tarjeta nunca es apartado: igual que en la vista, dice «Apartado borrado».
  assert.equal(por('En tarjeta demo').apartado, 'Apartado borrado')
  assert.match(por('En tarjeta demo').avance, /Apartado borrado/)
})

test('metas: ganancia de caja sin facturas va en $0; un ámbito filtra metas y totales', () => {
  const r = consultarMetas(METAS, DATOS, { ambito: 'negocio' })
  assert.equal(r.cuantas, 2)
  assert.ok(plano(r).every((m) => m.ambito === 'Negocio'))
  assert.match(plano(r).find((m) => m.nombre === 'Ganar demo').avance, /\$0\.00/)
  assert.deepEqual(Object.keys(r.totales), ['negocio'])
  assert.deepEqual(r.totales.negocio, { faltaComprasDelMes: '$9,000.00 MXN', faltaComprasDelAno: '$9,000.00 MXN' })
  const todas = consultarMetas(METAS, DATOS, {})
  // Personal: la única compra con precio es de 2027 → sin cifra para este año.
  assert.deepEqual(todas.totales.personal, { faltaComprasDelMes: null, faltaComprasDelAno: null })
})

test('metas: saldo estimado se marca junto al total; sin metas lo dice; ámbito inválido da error', () => {
  // Un saldo anterior a los avisos cargados es estimado.
  const viejo = readSettings({
    finanzas: { cuentas: [{ id: 'ap1', nombre: 'Ahorro Demo', institucion: 'Banco Demo', tipo: 'apartado', saldos: [{ mes: '2026-11', fecha: '2026-11-20', monto: '3000.00' }] }] },
  })
  const r = consultarMetas(METAS, { ...DATOS, settings: viejo, ventana: { desde: '2026-12', hasta: '2026-12' } }, {})
  assert.equal(r.totales.negocio.faltaComprasDelMes, '$9,000.00 MXN')
  assert.equal(r.totales.negocio.faltaComprasDelMesEstimado, true)
  assert.equal(r.totales.negocio.faltaComprasDelAnoEstimado, true)
  assert.equal(plano(r).find((m) => m.nombre === 'Laptop demo').saldo, 'estimado')
  const vacio = consultarMetas([], DATOS, { ambito: 'personal' })
  assert.equal(vacio.cuantas, 0)
  assert.deepEqual(vacio.grupos, [])
  assert.ok(vacio.notas.includes('Sin metas de este ámbito.'))
  assert.deepEqual(consultarMetas(METAS, DATOS, { ambito: 'otro' }), { error: 'Ámbito inválido' })
})

test('metas: la herramienta es de solo lectura con un esquema cerrado; ventana igual a Finanzas', () => {
  assert.equal(HERRAMIENTA_METAS.name, 'metas')
  assert.equal(HERRAMIENTA_METAS.input_schema.additionalProperties, false)
  assert.deepEqual(HERRAMIENTA_METAS.input_schema.properties.ambito.enum, ['personal', 'negocio'])
  const v = ventanaMetas('2026-12-16')
  assert.equal(v.hasta, '2026-12')
  assert.ok(v.desde <= '2025-12')
})
