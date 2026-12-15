// Modo demo: un XML CFDI nuevo de una compra de hoy, para probar la
// importación sin tener archivos a la mano.
import { cfdiXml } from './cfdi'
import { facturaEjemplo } from './semilla'
import { today } from '../model'

export function xmlEjemplo(): File {
  const d = facturaEjemplo(today())
  return new File([cfdiXml(d)], d.uuid + '.xml', { type: 'application/xml' })
}
