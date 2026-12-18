import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ANCHO_BORRAR,
  UMBRAL_ABRIR,
  esTactil,
  decidirGesto,
  posicion,
  abiertaAlSoltar,
  sePuedeDeslizar,
  clicTrasDeslizar,
  VENTANA_CLIC,
} from '../src/deslizar.ts'

test('medidas: se abre con 72 px y el botón mide 88 px', () => {
  assert.equal(UMBRAL_ABRIR, 72)
  assert.equal(ANCHO_BORRAR, 88)
})

test('esTactil: dedo o puntero grueso; con mouse no', () => {
  assert.equal(esTactil('touch', false), true)
  assert.equal(esTactil('pen', true), true)
  assert.equal(esTactil('mouse', false), false)
  // Un mouse en una pantalla táctil sigue siendo mouse.
  assert.equal(esTactil('mouse', true), false)
  assert.equal(esTactil('pen', false), false)
})

test('sePuedeDeslizar: solo los movimientos ignorados', () => {
  assert.equal(sePuedeDeslizar({ tipo: 'ignorado' }), true)
  for (const tipo of ['gasto', 'ingreso', 'traspaso', 'impuestos', 'revisar', 'cajita'])
    assert.equal(sePuedeDeslizar({ tipo }), false, tipo)
})

test('decidirGesto: espera ~10 px y gana el eje con más desplazamiento', () => {
  assert.equal(decidirGesto(0, 0), null)
  assert.equal(decidirGesto(-6, 3), null)
  assert.equal(decidirGesto(-9, -9), null)
  assert.equal(decidirGesto(-12, 4), 'horizontal')
  assert.equal(decidirGesto(12, -4), 'horizontal')
  assert.equal(decidirGesto(-6, 14), 'vertical')
  // Diagonal exacta: no se captura (el scroll sigue funcionando).
  assert.equal(decidirGesto(-12, 12), 'vertical')
})

test('posicion: sigue al dedo sin pasar de 0 ni del ancho del botón', () => {
  assert.equal(posicion(-40, false), -40)
  assert.equal(posicion(30, false), 0)
  assert.equal(posicion(-200, false), -ANCHO_BORRAR)
  // Abierta, parte del ancho del botón.
  assert.equal(posicion(0, true), -ANCHO_BORRAR)
  assert.equal(posicion(30, true), -ANCHO_BORRAR + 30)
  assert.equal(posicion(-30, true), -ANCHO_BORRAR)
  assert.equal(posicion(200, true), 0)
})

test('abiertaAlSoltar: cerrada se abre con ≥ 72 px a la izquierda; abierta se cierra hacia la derecha', () => {
  assert.equal(abiertaAlSoltar(-72, false), true)
  assert.equal(abiertaAlSoltar(-71, false), false)
  assert.equal(abiertaAlSoltar(-150, false), true)
  assert.equal(abiertaAlSoltar(40, false), false)
  assert.equal(abiertaAlSoltar(12, true), false)
  assert.equal(abiertaAlSoltar(-12, true), true)
})

test('clicTrasDeslizar: solo se traga el clic del dedo que sigue al deslizamiento', () => {
  // Sin deslizamiento previo, ningún clic se ignora.
  assert.equal(clicTrasDeslizar(null, 1000, 1), false)
  // El clic que el navegador manda justo al soltar el dedo se ignora.
  assert.equal(clicTrasDeslizar(1000, 1000, 1), true)
  assert.equal(clicTrasDeslizar(1000, 1000 + VENTANA_CLIC - 1, 1), true)
  // Pasado el gesto, la marca ya no cuenta (un deslizamiento sin clic no la deja pegada).
  assert.equal(clicTrasDeslizar(1000, 1000 + VENTANA_CLIC, 1), false)
  assert.equal(clicTrasDeslizar(1000, 60000, 1), false)
  // Enter/Espacio o el clic de un lector de pantalla (detail 0) nunca se ignoran.
  assert.equal(clicTrasDeslizar(1000, 1000, 0), false)
  assert.equal(clicTrasDeslizar(1000, 1010, 0), false)
})
