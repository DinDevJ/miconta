// Annual downloads: the Excel book (SheetJS) and the ZIP backup (jszip). Both
// libraries load on demand so they stay out of the initial bundle.
import { fileBytes, saveBlob, type Receipt } from './api'
import type { AnnualMonth, AnnualSummary } from './anual'
import {
  gastosRows,
  ingresosRows,
  resumenRows,
  zipPlan,
} from './exportar'
import { message, type Entry } from './model'

type Cell = string | number

export async function descargarExcel(
  year: string,
  months: AnnualMonth[],
  summary: AnnualSummary,
  entries: Entry[],
): Promise<void> {
  const XLSX = await import('xlsx')
  const book = XLSX.utils.book_new()
  const sheet = (rows: Cell[][], name: string) => {
    const ws = XLSX.utils.aoa_to_sheet(rows)
    const head = rows[0]
    // Amounts show with thousands separators and 2 decimals; the exchange
    // rate keeps its precision. The header row stays text.
    for (let r = 1; r < rows.length; r++)
      rows[r].forEach((v, c) => {
        if (typeof v !== 'number' || head[c] === 'Tipo cambio') return
        const cell = ws[XLSX.utils.encode_cell({ r, c })]
        if (cell) cell.z = '#,##0.00'
      })
    const widths: number[] = []
    for (const row of rows)
      row.forEach((v, c) => {
        widths[c] = Math.max(widths[c] ?? 8, Math.min(String(v).length + 2, 45))
      })
    ws['!cols'] = widths.map((wch) => ({ wch }))
    XLSX.utils.book_append_sheet(book, ws, name)
  }
  sheet(resumenRows(months, summary), 'Resumen_Anual')
  sheet(ingresosRows(entries, year), 'Ingresos_Emitidos')
  sheet(gastosRows(entries, year), 'Gastos_Recibidos')
  const bytes: ArrayBuffer = XLSX.write(book, { type: 'array', bookType: 'xlsx' })
  saveBlob(
    new Blob([bytes], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    `MiConta_Anual_${year}.xlsx`,
  )
}

// Downloads the files 4 at a time. A failed file is listed in errores.txt at
// the root instead of aborting the backup.
export async function descargarZip(
  year: string,
  entries: Entry[],
  receipts: Receipt[],
  progress: (done: number, total: number) => void,
): Promise<{ errores: number }> {
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  const plan = zipPlan(entries, receipts, year)
  const files = plan.filter((i) => i.fileId)
  for (const i of plan) if (i.text !== undefined) zip.file(i.path, i.text)
  const errors: string[] = []
  let done = 0
  let cursor = 0
  progress(0, files.length)
  const worker = async () => {
    while (cursor < files.length) {
      const item = files[cursor++]
      try {
        zip.file(item.path, await fileBytes(item.fileId!))
      } catch (e) {
        errors.push(`${item.path}: ${message(e)}`)
      }
      progress(++done, files.length)
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker))
  if (errors.length)
    zip.file(
      'errores.txt',
      'Archivos que no se pudieron descargar:\n' + errors.sort().join('\n') + '\n',
    )
  saveBlob(await zip.generateAsync({ type: 'blob' }), `MiConta_Respaldo_${year}.zip`)
  return { errores: errors.length }
}
