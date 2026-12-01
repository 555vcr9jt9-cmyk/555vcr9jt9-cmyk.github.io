import { createHash } from 'node:crypto'
import { HttpError } from './http'
import { extractPdf, hasUsableTextLayer } from './pdf'
import { ocrImage, ocrPdf, ocrProvider } from './ocr'
import { putObject } from './storage'
import { textToPages, type DocPage } from './text'

export interface UploadFile {
  name: string
  mime: string
  buffer: Buffer
}

export interface StoredFile {
  storageKey: string
  mime: string
  size: number
  sha256: string
}

export type SourceType = 'pdf' | 'image' | 'text' | 'mixed'

const IMAGE_EXT = /\.(png|jpe?g|webp|bmp|tiff?)$/i
const TEXT_EXT = /\.(txt|md|markdown)$/i

function kindOf(file: UploadFile): 'pdf' | 'image' | 'text' | null {
  const name = file.name.toLowerCase()
  const mime = file.mime.toLowerCase()
  if (name.endsWith('.pdf') || mime === 'application/pdf') return 'pdf'
  if (IMAGE_EXT.test(name) || mime.startsWith('image/')) return 'image'
  if (TEXT_EXT.test(name) || mime.startsWith('text/')) return 'text'
  return null
}

function decodeText(buffer: Buffer) {
  const utf8 = buffer.toString('utf8').replace(/^\uFEFF/, '')
  const broken = (utf8.match(/\uFFFD/g) ?? []).length
  if (broken > Math.max(3, utf8.length * 0.01)) {
    try {
      return new TextDecoder('gb18030').decode(buffer)
    } catch {
      return utf8
    }
  }
  return utf8
}

function storageName(name: string) {
  return name.replace(/[^\w.\-\u4e00-\u9fa5]+/g, '_').slice(-80) || 'upload'
}

/**
 * 解析上傳檔案：PDF 保留每頁文字層頁碼，圖片走 PaddleOCR，TXT/MD 直接讀取。
 * 回傳的頁碼會依檔案順序連續編號，對應到 book_pages。
 */
export async function consumeUploads(input: {
  userId: string
  bookId: string
  files: UploadFile[]
  startPage?: number
}): Promise<{ pages: DocPage[]; stored: StoredFile[]; sourceType: SourceType }> {
  const pages: DocPage[] = []
  const stored: StoredFile[] = []
  let nextPage = input.startPage ?? 1
  let sawPdf = false
  let sawImage = false
  let sawText = false

  for (const [index, file] of input.files.entries()) {
    const kind = kindOf(file)
    if (!kind) {
      throw new HttpError(415, `不支援的檔案類型：${file.name}（支援 PDF、圖片、TXT、Markdown）`)
    }
    if (file.buffer.length === 0) throw new HttpError(400, `檔案是空的：${file.name}`)

    const mime = file.mime && file.mime !== 'application/octet-stream'
      ? file.mime
      : kind === 'pdf'
        ? 'application/pdf'
        : kind === 'image'
          ? 'application/octet-stream'
          : 'text/plain'

    const storageKey = `${input.userId}/${input.bookId}/${Date.now()}-${index}-${storageName(file.name)}`
    await putObject(storageKey, file.buffer, mime)
    stored.push({
      storageKey,
      mime,
      size: file.buffer.length,
      sha256: createHash('sha256').update(file.buffer).digest('hex'),
    })

    if (kind === 'pdf') {
      sawPdf = true
      const extract = await extractPdf(file.buffer)
      if (hasUsableTextLayer(extract)) {
        for (const page of extract.pages) {
          pages.push({ page: nextPage, text: page.text })
          nextPage += 1
        }
      } else if (ocrProvider() === 'http') {
        const ocrPages = await ocrPdf(file.buffer)
        for (const page of ocrPages) {
          pages.push({ page: nextPage, text: page.text })
          nextPage += 1
        }
      } else {
        throw new HttpError(422, '這份 PDF 沒有可讀文字層；請改用圖片上傳（內建 OCR 可直接辨識），或設定 OCR_HTTP_URL 處理整份 PDF')
      }
      continue
    }

    if (kind === 'image') {
      sawImage = true
      const text = await ocrImage(file.buffer, mime)
      pages.push({ page: nextPage, text })
      nextPage += 1
      continue
    }

    sawText = true
    for (const page of textToPages(decodeText(file.buffer))) {
      pages.push({ page: nextPage, text: page.text })
      nextPage += 1
    }
  }

  const sourceType: SourceType =
    (sawPdf ? 1 : 0) + (sawImage ? 1 : 0) + (sawText ? 1 : 0) > 1
      ? 'mixed'
      : sawPdf
        ? 'pdf'
        : sawImage
          ? 'image'
          : 'text'

  return { pages, stored, sourceType }
}
