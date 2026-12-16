import { test } from 'node:test'
import assert from 'node:assert/strict'
import { montos, montosAjenos } from '../scripts/montos.mjs'

test('montos lee cifras con signo o con la palabra pesos/MXN y las normaliza', () => {
  assert.deepEqual(
    [...montos('Gastaste $1,234.5 en Walmart, $99 en OXXO, 2,000 pesos en efectivo y 15.25 MXN.')],
    ['1234.50', '99.00', '2000.00', '15.25'],
  )
})

test('un cero no es una cifra: $0, $0.00, $ 0 y 0 pesos no cuentan', () => {
  const t = 'Eso no quiere decir que hayas gastado $0. Ni $0.00, ni $ 0, ni 0 pesos, ni $0,000.00.'
  assert.deepEqual([...montos(t)], [])
  assert.deepEqual(montosAjenos(t, []), [])
})

test('todo monto distinto de cero debe salir de las herramientas', () => {
  const salidas = ['{"gastos":"$961.50","porCategoria":[{"monto":"$350.50"}]}']
  assert.deepEqual(montosAjenos('Gastaste $961.50; lo mayor fue $350.50.', salidas), [])
  assert.deepEqual(montosAjenos('Gastaste $961.50 y te sobran $0.01, no $0.', salidas), ['0.01'])
  assert.deepEqual(montosAjenos('Unos $1,000 pesos de más.', salidas), ['1000.00'])
})
