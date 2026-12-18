import { logoBanco } from './logos'
import { BANCOS, type ClaveBanco } from './tarjetas'

// La insignia de un banco. Nu, BBVA, Mercado Pago y Banco del Bienestar llevan
// su logotipo (`logoBanco`) en una pastilla blanca con borde suave, para que el
// azul de BBVA y el morado de Nu se vean también en tema oscuro; el nombre del
// banco va en `title` y para lectores de pantalla (`banco-nombre`), y la imagen
// es decorativa (`alt=""`). Los demás bancos llevan su texto corto sobre su
// color (style.css, `[data-banco='…']`): se reconocen por color y por texto,
// nunca solo por color; si el texto es una abreviatura, el nombre completo va
// para lectores de pantalla. Sin banco reconocido no se dibuja nada.
//
// Fuentes de los logotipos (public/bancos, sin scripts; la CSP ya permite
// `img-src 'self'` y el service worker no cachea nada):
// - bbva.svg: Wikimedia Commons, «BBVA 2019.svg».
// - nu.svg: Wikimedia Commons, «Nubank logo 2021.svg».
// - mercadopago.svg: paquete npm `simple-icons` 16.41.0 (ícono «Mercado Pago»),
//   pintado con su azul #00B1EA.
// - bienestar.png: Wikimedia Commons, «Logo Banco del Bienestar.png», reducido
//   a 320 px de ancho.
export function InsigniaBanco({ banco }: { banco: ClaveBanco | null }) {
  if (!banco) return null
  const { insignia, nombre } = BANCOS[banco]
  const logo = logoBanco(banco)
  if (logo)
    return (
      <span className="banco-insignia banco-logo" data-banco={banco} title={nombre}>
        <img src={logo} alt="" decoding="async" />
        <span className="banco-nombre">{nombre}</span>
      </span>
    )
  return (
    <span className="banco-insignia" data-banco={banco} title={nombre}>
      {insignia === nombre ? (
        insignia
      ) : (
        <>
          <span aria-hidden="true">{insignia}</span>
          <span className="banco-nombre">{nombre}</span>
        </>
      )}
    </span>
  )
}
