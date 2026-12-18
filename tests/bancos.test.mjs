import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BANCOS, bancoDe, bancoDeFuente, bancoTarjeta } from '../src/tarjetas.ts'
import { bancoDeCuenta } from '../src/finanzas.ts'

// Color e insignia por banco: la clave sale de la institución (o del paquete
// de la app que mandó el aviso); la insignia lleva texto, nunca solo color.

test('bancoDe reconoce cada banco por sus nombres comunes, sin importar mayúsculas ni acentos', () => {
  const casos = {
    nu: ['Nu', 'nu', 'NU', 'Nu México', 'Nu Mexico', 'Nubank', 'Nu Bank', 'Nu Méx.'],
    bbva: ['BBVA', 'bbva', 'BBVA Bancomer', 'Bancomer', 'BBVA México'],
    mp: ['Mercado Pago', 'MercadoPago', 'mercado pago mx', 'MERCADO PAGO', 'Mercado Pago (MP)'],
    banamex: ['Banamex', 'Citibanamex', 'Citi Banamex', 'Banco Nacional de México', 'BANCO NACIONAL DE MEXICO'],
    santander: ['Santander', 'Banco Santander México', 'SANTANDER'],
    banorte: ['Banorte', 'Grupo Financiero Banorte', 'banorte'],
    hsbc: ['HSBC', 'hsbc México'],
    azteca: ['Banco Azteca', 'Azteca', 'BANCO AZTECA'],
    bienestar: ['Banco del Bienestar', 'Bienestar', 'banco del bienestar'],
    spin: ['Spin by OXXO', 'Spin', 'SPIN BY OXXO'],
    hey: ['Hey Banco', 'Hey', 'hey, banco'],
    stori: ['Stori', 'Stori Card', 'STORI'],
    klar: ['Klar', 'KLAR'],
    didi: ['Didi', 'DiDi Card', 'DIDI'],
    inbursa: ['Inbursa', 'Banco Inbursa'],
    scotiabank: ['Scotiabank', 'Scotia', 'scotiabank méxico'],
  }
  for (const [clave, nombres] of Object.entries(casos))
    for (const nombre of nombres) assert.equal(bancoDe(nombre), clave, nombre)
  for (const nombre of ['', 'Banco Demo', 'Nuevo Banco', 'Heyday', 'Spinning', 'Stories', 'Cuenta'])
    assert.equal(bancoDe(nombre), null, nombre)
})

test('bancoDe reconoce la insignia que muestra la app, siglas con puntos y nombres juntos', () => {
  const casos = {
    // «MP» es la insignia de Mercado Pago: si el dueño la teclea, es Mercado Pago.
    mp: ['MP', 'mp', 'M.P.', 'Tarjeta MP'],
    bbva: ['B.B.V.A.', 'BBVABancomer'],
    hsbc: ['H.S.B.C.', 'HSBCMexico'],
    hey: ['HeyBanco', 'heybanco'],
    azteca: ['bancoazteca', 'BancoAzteca'],
    bienestar: ['BancoDelBienestar', 'bancodelbienestar'],
    spin: ['SpinByOxxo', 'spinbyoxxo'],
  }
  for (const [clave, nombres] of Object.entries(casos))
    for (const nombre of nombres) assert.equal(bancoDe(nombre), clave, nombre)
  // «mp» solo como palabra completa.
  for (const nombre of ['Campo', 'Empresa', 'Tiempo']) assert.equal(bancoDe(nombre), null, nombre)
  const t = (institucion) => bancoTarjeta({ id: 'a', nombre: 'A', institucion, tipo: 'tarjeta', saldos: [] })
  assert.equal(t('MP'), 'Mercado Pago')
  assert.equal(t('B.B.V.A.'), 'BBVA')
})

test('bancoTarjeta reutiliza bancoDe y solo da los bancos con avisos', () => {
  const t = (institucion) => bancoTarjeta({ id: 'a', nombre: 'A', institucion, tipo: 'tarjeta', saldos: [] })
  assert.equal(t('Nubank'), 'Nu')
  assert.equal(t('Bancomer'), 'BBVA')
  assert.equal(t('MercadoPago'), 'Mercado Pago')
  assert.equal(t('Citibanamex'), 'Banamex')
  // Bancos con color pero sin lector de avisos: no son un `Banco` de movimientos.
  for (const nombre of ['Santander', 'Banorte', 'Hey Banco', 'Banco Demo']) assert.equal(t(nombre), null, nombre)
})

test('bancoDeFuente reconoce el paquete de la app o el correo del aviso', () => {
  assert.equal(bancoDeFuente('com.nu.production'), 'nu')
  assert.equal(bancoDeFuente('mx.nu.production'), 'nu')
  assert.equal(bancoDeFuente('com.mercadopago.wallet'), 'mp')
  assert.equal(bancoDeFuente('com.bbva.bbvacontigo'), 'bbva')
  assert.equal(bancoDeFuente('com.bancomer.mbanking'), 'bbva')
  assert.equal(bancoDeFuente('com.citibanamex.banamexmobile'), 'banamex')
  assert.equal(bancoDeFuente(' COM.NU.PRODUCTION '), 'nu')
  assert.equal(bancoDeFuente('avisos@nu.com.mx'), 'nu')
  assert.equal(bancoDeFuente('Avisos <alertas@bbva.mx>'), 'bbva')
  for (const fuente of ['com.otra.app', 'alguien@ejemplo.com', '']) assert.equal(bancoDeFuente(fuente), null, fuente)
})

test('bancoDeCuenta: un apartado sin institución toma el banco de su cuenta madre', () => {
  const cuentas = [
    { id: 'n', nombre: 'Nu Débito', institucion: 'Nu', tipo: 'cuenta', saldos: [] },
    { id: 'c', nombre: 'Cajita', institucion: '', tipo: 'apartado', madre: 'n', saldos: [] },
    { id: 'b', nombre: 'Ahorro', institucion: 'BBVA', tipo: 'apartado', madre: 'n', saldos: [] },
    { id: 's', nombre: 'Suelto', institucion: '', tipo: 'apartado', saldos: [] },
    { id: 'd', nombre: 'Demo', institucion: 'Banco Demo', tipo: 'cuenta', saldos: [] },
  ]
  const de = (id) => bancoDeCuenta(cuentas.find((c) => c.id === id), cuentas)
  assert.equal(de('n'), 'nu')
  assert.equal(de('c'), 'nu')
  assert.equal(de('b'), 'bbva') // su propia institución gana
  assert.equal(de('s'), null)
  assert.equal(de('d'), null)
})

test('insignias: texto corto de cada banco', () => {
  assert.deepEqual(
    Object.fromEntries(Object.entries(BANCOS).map(([k, b]) => [k, b.insignia])),
    {
      nu: 'Nu', bbva: 'BBVA', mp: 'MP', banamex: 'Banamex', santander: 'Santander', banorte: 'Banorte', hsbc: 'HSBC',
      azteca: 'Azteca', bienestar: 'Bienestar', spin: 'Spin', hey: 'Hey', stori: 'Stori', klar: 'Klar', didi: 'DiDi',
      inbursa: 'Inbursa', scotiabank: 'Scotia',
    },
  )
  // El nombre completo acompaña a la insignia para lectores de pantalla.
  assert.equal(BANCOS.mp.nombre, 'Mercado Pago')
  assert.equal(BANCOS.scotiabank.nombre, 'Scotiabank')
})

// Contraste WCAG del texto de la insignia sobre su color (los colores de la
// insignia son los mismos en claro y en oscuro).
const luminancia = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const lin = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}
const contraste = (a, b) => {
  const [x, y] = [luminancia(a), luminancia(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

test('style.css define el color de cada banco y su texto contrasta al menos 4.5:1', () => {
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8')
  const colores = {
    nu: '#820ad1', bbva: '#1973b8', banamex: '#002d72', mp: '#00a6e2', santander: '#ec0000', banorte: '#eb0029',
    hsbc: '#db0011', azteca: '#00a650', bienestar: '#9f2241', spin: '#ffcd00', hey: '#111111', stori: '#00b2a9',
    klar: '#1a1a1a', didi: '#fc4c02', inbursa: '#0b3b8c', scotiabank: '#ec111a',
  }
  assert.deepEqual(Object.keys(colores).sort(), Object.keys(BANCOS).sort())
  for (const [clave, color] of Object.entries(colores)) {
    const regla = new RegExp(`\\[data-banco='${clave}'\\]\\s*\\{([^}]*)\\}`).exec(css)
    assert.ok(regla, `falta la regla de ${clave}`)
    const fondo = /--banco:\s*(#[0-9a-f]{6})/i.exec(regla[1])?.[1].toLowerCase()
    const tinta = /--banco-ink:\s*(#[0-9a-f]{6})/i.exec(regla[1])?.[1].toLowerCase()
    assert.equal(fondo, color, clave)
    assert.ok(tinta, `falta --banco-ink de ${clave}`)
    assert.ok(contraste(fondo, tinta) >= 4.5, `${clave}: ${contraste(fondo, tinta).toFixed(2)}`)
  }
})

// La franja de la cuenta (--banco-borde, o --banco si no hay) se distingue de
// la tarjeta y del fondo al menos 3:1 (WCAG 1.4.11) en claro y en oscuro, para
// reconocer el banco de un vistazo (la insignia sigue llevando el texto). BBVA
// es el azul clarito y Banamex el más oscuro en los dos temas.
const SUPERFICIES = { claro: ['#ffffff', '#f4f5f9'], oscuro: ['#141925', '#0b0e17'] }
const franjas = (css) => {
  const res = {}
  for (const clave of Object.keys(BANCOS)) {
    const regla = new RegExp(`\\[data-banco='${clave}'\\]\\s*\\{([^}]*)\\}`).exec(css)[1]
    const fondo = /--banco:\s*(#[0-9a-f]{6})/i.exec(regla)[1].toLowerCase()
    const borde = /--banco-borde:\s*light-dark\(\s*(#[0-9a-f]{6})\s*,\s*(#[0-9a-f]{6})\s*\)/i.exec(regla)
    res[clave] = borde
      ? { claro: borde[1].toLowerCase(), oscuro: borde[2].toLowerCase() }
      : { claro: fondo, oscuro: fondo }
  }
  return res
}

test('style.css: la franja de cada banco contrasta al menos 3:1 con la tarjeta y el fondo, en claro y en oscuro', () => {
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8')
  const f = franjas(css)
  for (const [clave, temas] of Object.entries(f))
    for (const [tema, superficies] of Object.entries(SUPERFICIES))
      for (const s of superficies)
        assert.ok(contraste(temas[tema], s) >= 3, `${clave} ${tema} sobre ${s}: ${contraste(temas[tema], s).toFixed(2)}`)
  for (const tema of Object.keys(SUPERFICIES))
    assert.ok(luminancia(f.bbva[tema]) > luminancia(f.banamex[tema]), `BBVA más claro que Banamex en ${tema}`)
})

test('style.css: sin light-dark() la franja usa el color del tema claro', () => {
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8')
  const f = franjas(css)
  const respaldo = /@supports not \(color: light-dark\(#000, #fff\)\) \{\s*(\[data-banco[\s\S]*?)\n\}/.exec(
    css.slice(css.indexOf("[data-banco='nu']")),
  )
  assert.ok(respaldo, 'falta el respaldo sin light-dark() de las franjas')
  for (const [clave, temas] of Object.entries(f)) {
    const regla = new RegExp(`\\[data-banco='${clave}'\\]\\s*\\{([^}]*)\\}`).exec(css)[1]
    if (!/light-dark/.test(regla)) continue
    // El respaldo de esta clave: su propio color claro, o var(--banco) si coincide con él.
    const fondo = /--banco:\s*(#[0-9a-f]{6})/i.exec(regla)[1].toLowerCase()
    const propio = new RegExp(`\\[data-banco='${clave}'\\][^{]*\\{\\s*--banco-borde:\\s*([^;]+);`).exec(respaldo[1])
    const enGrupo = new RegExp(`\\[data-banco='${clave}'\\][^{]*\\{\\s*--banco-borde:\\s*var\\(--banco\\)`).test(respaldo[1])
    assert.ok(propio, `${clave} sin respaldo`)
    const valor = propio[1].trim().toLowerCase()
    assert.ok(valor === temas.claro || (enGrupo && fondo === temas.claro), `${clave}: ${valor}`)
  }
})
