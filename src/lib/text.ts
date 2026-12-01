export interface DocPage {
  page: number
  text: string
}

export interface ParagraphRef {
  /** 全書唯一的段落序號（由 1 起）。 */
  index: number
  /** 所在頁碼。 */
  page: number
  /** 該頁內的段落序號（由 1 起）。 */
  pageParagraph: number
  text: string
  start: number
  end: number
}

export interface ChapterDraft {
  title: string
  content: string
  pageStart: number | null
  pageEnd: number | null
  sourcePages: number[]
  startOffset: number
  endOffset: number
}

export interface ChunkDraft {
  content: string
  chapterIndex: number
  pageStart: number | null
  pageEnd: number | null
  paragraphStart: number | null
  paragraphEnd: number | null
}

export interface BuiltDocument {
  pages: DocPage[]
  paragraphs: ParagraphRef[]
  chapters: ChapterDraft[]
  chunks: ChunkDraft[]
  text: string
}

const HEADING = /^(?:#{1,6}\s+.+|第[一二三四五六七八九十百零〇兩两\d]+[章節节篇回卷].*)$/
const MD_PREFIX = /^#{1,6}\s+/

interface PageRange {
  page: number
  start: number
  end: number
}

function normalizeText(value: string) {
  return value.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim()
}

function pageParagraphs(text: string): string[] {
  const blocks = text.split(/\n\s*\n/).map((block) => block.trim()).filter(Boolean)
  if (blocks.length > 1) return blocks
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean)
  return lines.length > 1 ? lines : blocks
}

function rangesForChapters(fullText: string, ranges: PageRange[], start: number, end: number) {
  const pages = ranges
    .filter((range) => range.start < end && range.end > start)
    .map((range) => range.page)
  if (pages.length === 0) {
    const nearest = ranges.find((range) => range.start >= start) ?? ranges[ranges.length - 1]
    return nearest ? [nearest.page] : []
  }
  return pages
}

/** 將使用者貼上的文字依換頁符切成頁；沒有換頁符則視為單頁。 */
export function textToPages(text: string): DocPage[] {
  const normalized = normalizeText(text)
  if (!normalized) return []
  const parts = normalized.split('\f').map((part) => part.trim())
  const pages = parts.filter(Boolean)
  return (pages.length > 0 ? pages : [normalized]).map((content, index) => ({
    page: index + 1,
    text: content,
  }))
}

/**
 * 把逐頁文字整理成：頁 → 段落（保留頁碼與全書段落索引）→ 章節 → 可檢索片段。
 * 章節仍按「第 X 章／節」或 Markdown 標題切分，沒有標題時按長度分節。
 */
export function buildDocument(rawPages: DocPage[]): BuiltDocument {
  const pages: DocPage[] = []
  const paragraphs: ParagraphRef[] = []
  const ranges: PageRange[] = []
  let fullText = ''

  for (const page of rawPages) {
    const text = normalizeText(page.text)
    if (!text) continue
    if (fullText) fullText += '\n\n'
    const start = fullText.length
    fullText += text
    ranges.push({ page: page.page, start, end: fullText.length })
    pages.push({ page: page.page, text })
  }

  for (const range of ranges) {
    const text = fullText.slice(range.start, range.end)
    const blocks = pageParagraphs(text)
    let cursor = 0
    blocks.forEach((block, index) => {
      const offset = text.indexOf(block, cursor)
      const start = range.start + Math.max(0, offset)
      cursor = Math.max(0, offset) + block.length
      paragraphs.push({
        index: paragraphs.length + 1,
        page: range.page,
        pageParagraph: index + 1,
        text: block,
        start,
        end: start + block.length,
      })
    })
  }

  const chapters: ChapterDraft[] = []
  const lines = fullText.split('\n')
  const hasHeading = lines.some((line) => HEADING.test(line.trim()))

  const pushChapter = (title: string, start: number, end: number) => {
    const content = fullText.slice(start, end).trim()
    if (!content) return
    const sourcePages = rangesForChapters(fullText, ranges, start, end)
    chapters.push({
      title: title || '前言',
      content,
      pageStart: sourcePages[0] ?? null,
      pageEnd: sourcePages[sourcePages.length - 1] ?? null,
      sourcePages,
      startOffset: start,
      endOffset: end,
    })
  }

  if (hasHeading) {
    let title = ''
    let start = 0
    let bufferStart = 0
    let cursor = 0
    const flush = (end: number) => {
      if (fullText.slice(bufferStart, end).trim()) pushChapter(title, bufferStart, end)
    }
    for (const line of lines) {
      const lineStart = cursor
      cursor += line.length + 1
      if (HEADING.test(line.trim())) {
        flush(lineStart)
        title = line.trim().replace(MD_PREFIX, '').trim()
        start = cursor
        bufferStart = cursor
      }
    }
    if (start <= fullText.length) flush(fullText.length)
  } else {
    const max = 9000
    let start = 0
    let index = 0
    while (start < fullText.length) {
      let end = Math.min(fullText.length, start + max)
      if (end < fullText.length) {
        const brk = fullText.lastIndexOf('\n\n', end)
        if (brk > start + 3000) end = brk
      }
      const content = fullText.slice(start, end).trim()
      if (content) {
        const sourcePages = rangesForChapters(fullText, ranges, start, end)
        chapters.push({
          title: `第 ${index + 1} 節`,
          content,
          pageStart: sourcePages[0] ?? null,
          pageEnd: sourcePages[sourcePages.length - 1] ?? null,
          sourcePages,
          startOffset: start,
          endOffset: end,
        })
        index += 1
      }
      start = end
    }
  }

  const chunks: ChunkDraft[] = []
  chapters.forEach((chapter, chapterIndex) => {
    const selected = paragraphs.filter(
      (paragraph) => paragraph.start < chapter.endOffset && paragraph.end > chapter.startOffset,
    )
    let buffer: ParagraphRef[] = []
    let length = 0
    const flush = () => {
      if (buffer.length === 0) return
      chunks.push({
        content: buffer.map((paragraph) => paragraph.text).join('\n'),
        chapterIndex,
        pageStart: buffer[0].page,
        pageEnd: buffer[buffer.length - 1].page,
        paragraphStart: buffer[0].index,
        paragraphEnd: buffer[buffer.length - 1].index,
      })
      buffer = []
      length = 0
    }
    for (const paragraph of selected) {
      if (buffer.length > 0 && length + paragraph.text.length > 600) flush()
      buffer.push(paragraph)
      length += paragraph.text.length
    }
    flush()
  })

  return { pages, paragraphs, chapters, chunks, text: fullText }
}
