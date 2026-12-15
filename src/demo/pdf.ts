// Modo demo: un PDF mínimo de una página con texto, para los comprobantes y
// acuses ficticios que se descargan. Solo se usa con VITE_DEMO=1.
const pdfText = (s: string) =>
  Array.from(s, (ch) => {
    const c = ch.charCodeAt(0)
    if (ch === '(' || ch === ')' || ch === '\\') return '\\' + ch
    if (c < 32) return ' '
    if (c < 128) return ch
    if (c < 256) return '\\' + c.toString(8).padStart(3, '0')
    return '?'
  }).join('')

export function simplePdf(title: string, lines: string[]): Uint8Array {
  const body: string[] = [
    'BT',
    '/F2 16 Tf',
    '56 780 Td',
    `(${pdfText(title)}) Tj`,
    '/F1 10 Tf',
    '0 -14 Td',
    '(Documento de demostración con datos ficticios. Sin validez fiscal.) Tj'.replace(
      /[^\x00-\x7f]/g,
      (ch) => '\\' + ch.charCodeAt(0).toString(8).padStart(3, '0'),
    ),
    '0 -12 Td',
  ]
  for (const line of lines) body.push('0 -16 Td', `(${pdfText(line)}) Tj`)
  body.push('ET')
  const stream = body.join('\n')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ]
  let out = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((o, i) => {
    offsets.push(out.length)
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const xref = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const off of offsets) out += String(off).padStart(10, '0') + ' 00000 n \n'
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  // Every char is ASCII here, so string length equals byte length.
  return new TextEncoder().encode(out)
}
