import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { receiptSuggestions } from './parseReceipt'

GlobalWorkerOptions.workerSrc = workerUrl
export async function readReceipt(file: File) {
  const task = getDocument({
    data: await file.arrayBuffer(),
    useSystemFonts: false,
  })
  try {
    const pdf = await task.promise
    const pages: string[] = []
    for (let i = 1; i <= pdf.numPages && i <= 20; i++) {
      const content = await (await pdf.getPage(i)).getTextContent()
      pages.push(
        content.items.map((item) => ('str' in item ? item.str : '')).join(' '),
      )
    }
    return receiptSuggestions(pages.join(' '))
  } finally {
    await task.destroy()
  }
}
