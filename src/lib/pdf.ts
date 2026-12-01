export interface PdfParagraph {
  index: number
  text: string
}

export interface PdfPage {
  page: number
  text: string
  paragraphs: PdfParagraph[]
}

export interface PdfExtract {
  text: string
  pages: PdfPage[]
  pageCount: number
}

interface TextItemLike {
  str?: string
  transform?: number[]
  height?: number
}

interface PageDataLike {
  pageNumber?: number
  getTextContent: (options?: Record<string, unknown>) => Promise<{ items: TextItemLike[] }>
}

interface Row {
  y: number
  font: number
  items: { x: number; str: string }[]
}

/** 依 y 座標把文字項目併成行，再用行距判斷段落。 */
function pageToParagraphs(items: TextItemLike[]): string[] {
  const rows: Row[] = []
  for (const item of items) {
    const str = item.str ?? ''
    if (!str.trim()) continue
    const transform = item.transform ?? []
    const x = Number(transform[4] ?? 0)
    const y = Number(transform[5] ?? 0)
    const font = Number(item.height || Math.abs(transform[3] ?? 0) || 10)
    let row = rows.find((candidate) => Math.abs(candidate.y - y) <= Math.max(2, font * 0.4))
    if (!row) {
      row = { y, font, items: [] }
      rows.push(row)
    }
    row.items.push({ x, str })
  }

  rows.sort((a, b) => b.y - a.y)
  const paragraphs: string[] = []
  let buffer: string[] = []
  let previous: Row | null = null

  for (const row of rows) {
    const line = row.items
      .sort((a, b) => a.x - b.x)
      .map((item) => item.str)
      .join('')
      .replace(/\s+/g, ' ')
      .trim()
    if (!line) continue

    if (previous) {
      const gap = previous.y - row.y
      const limit = Math.max(12, previous.font * 1.8)
      if (gap > limit && buffer.length > 0) {
        paragraphs.push(buffer.join('\n'))
        buffer = []
      }
    }
    buffer.push(line)
    previous = row
  }
  if (buffer.length > 0) paragraphs.push(buffer.join('\n'))
  return paragraphs.filter((text) => text.trim().length > 0)
}

function fallbackParagraphs(text: string): string[] {
  const blocks = text.split(/\n\s*\n/).map((block) => block.trim()).filter(Boolean)
  if (blocks.length > 1) return blocks
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean)
  return lines.length > 1 ? lines : [text.trim()].filter(Boolean)
}

async function renderPage(pageData: PageDataLike) {
  const content = await pageData.getTextContent({ normalizeWhitespace: true, disableCombineTextItems: false })
  const paragraphs = pageToParagraphs(content.items)
  const normalized = paragraphs.length > 0 ? paragraphs : fallbackParagraphs(
    content.items.map((item) => item.str ?? '').join(''),
  )
  return {
    text: normalized.join('\n\n').trim(),
    paragraphs: normalized,
  }
}

/**
 * 只讀取 PDF 的文字層，逐頁回傳頁碼與段落；掃描件會得到接近空的文字，交由 OCR 適配層處理。
 */
export async function extractPdf(buffer: Buffer): Promise<PdfExtract> {
  const mod = await import('pdf-parse')
  const parse = (mod as unknown as {
    default: (
      data: Buffer,
      options?: { pagerender?: (pageData: PageDataLike) => Promise<string> },
    ) => Promise<{ text: string; numpages: number }>
  }).default

  const rendered = new Map<number, { text: string; paragraphs: string[] }>()
  let fallbackPage = 0

  const data = await parse(buffer, {
    pagerender: async (pageData) => {
      const result = await renderPage(pageData)
      const pageNumber = pageData.pageNumber ?? (fallbackPage += 1)
      rendered.set(pageNumber, result)
      return result.text
    },
  })

  const pageCount = data.numpages || rendered.size
  const pages: PdfPage[] = []
  for (let page = 1; page <= pageCount; page += 1) {
    const item = rendered.get(page)
    const paragraphs = item?.paragraphs ?? []
    pages.push({
      page,
      text: item?.text ?? '',
      paragraphs: paragraphs.map((text, index) => ({ index: index + 1, text })),
    })
  }

  return {
    text: pages.map((page) => page.text).join('\n\n').trim(),
    pages,
    pageCount,
  }
}

export function hasUsableTextLayer(extract: PdfExtract) {
  const chars = extract.text.replace(/\s/g, '').length
  return chars >= Math.max(80, extract.pageCount * 20)
}
