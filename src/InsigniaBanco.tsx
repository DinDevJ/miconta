import { BANCOS, type ClaveBanco } from './tarjetas'

// La insignia de un banco: su texto corto sobre su color (style.css,
// `[data-banco='…']`). Se reconoce por color y por texto, nunca solo por color;
// si el texto es una abreviatura, el nombre completo va para lectores de
// pantalla. Sin banco reconocido no se dibuja nada.
export function InsigniaBanco({ banco }: { banco: ClaveBanco | null }) {
  if (!banco) return null
  const { insignia, nombre } = BANCOS[banco]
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
