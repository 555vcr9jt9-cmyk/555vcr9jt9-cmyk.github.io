import { query, tx } from './db'
import { embedTexts } from './embeddings'
import { HttpError } from './http'
import { deleteObject } from './storage'
import { buildDocument, type DocPage } from './text'
import type { SourceType, StoredFile } from './uploads'

export interface IngestOptions {
  userId: string
  bookId: string
  pages: DocPage[]
  sourceType: SourceType
  files?: StoredFile[]
  replaceFiles?: boolean
}

export interface IngestStats {
  pages: number
  paragraphs: number
  chapters: number
  chunks: number
}

/**
 * 把逐頁文字寫入 book_pages（含段落索引），再切章、切塊與向量化。
 * 頁碼與段落索引一路帶到 chunks，供問答引用。
 */
export async function ingestDocument(options: IngestOptions): Promise<IngestStats> {
  const doc = buildDocument(options.pages)
  if (doc.pages.length === 0) throw new HttpError(422, '沒有可用的文字內容')
  if (doc.chapters.length === 0) throw new HttpError(422, '沒有解析出章節內容')

  const vectors: number[][] = []
  for (let index = 0; index < doc.chunks.length; index += 32) {
    const batch = doc.chunks.slice(index, index + 32).map((chunk) => chunk.content)
    vectors.push(...await embedTexts(batch))
  }

  const oldFiles = options.replaceFiles
    ? (await query<{ storage_key: string }>(
        'select storage_key from book_files where book_id = $1 and user_id = $2',
        [options.bookId, options.userId],
      )).rows
    : []

  await tx(async (client) => {
    await client.query('delete from chunks where book_id = $1 and user_id = $2', [options.bookId, options.userId])
    await client.query('delete from chapters where book_id = $1 and user_id = $2', [options.bookId, options.userId])
    await client.query('delete from book_pages where book_id = $1 and user_id = $2', [options.bookId, options.userId])

    for (const page of doc.pages) {
      const paragraphs = doc.paragraphs
        .filter((paragraph) => paragraph.page === page.page)
        .map((paragraph) => ({ index: paragraph.pageParagraph, text: paragraph.text }))
      await client.query(
        `insert into book_pages(book_id, user_id, page, content, paragraphs)
         values ($1, $2, $3, $4, $5::jsonb)`,
        [options.bookId, options.userId, page.page, page.text, JSON.stringify(paragraphs)],
      )
    }

    const chapterIds: string[] = []
    for (const [index, chapter] of doc.chapters.entries()) {
      const inserted = await client.query<{ id: string }>(
        `insert into chapters(book_id, user_id, idx, title, content, page_start, page_end, source_pages)
         values ($1, $2, $3, $4, $5, $6, $7, $8)
         returning id`,
        [
          options.bookId,
          options.userId,
          index,
          chapter.title,
          chapter.content,
          chapter.pageStart,
          chapter.pageEnd,
          chapter.sourcePages,
        ],
      )
      chapterIds.push(inserted.rows[0].id)
    }

    for (const [index, chunk] of doc.chunks.entries()) {
      await client.query(
        `insert into chunks(
           book_id, user_id, chapter_id, idx, content, embedding,
           page_start, page_end, paragraph_start, paragraph_end
         ) values ($1, $2, $3, $4, $5, $6::vector, $7, $8, $9, $10)`,
        [
          options.bookId,
          options.userId,
          chapterIds[chunk.chapterIndex] ?? null,
          index,
          chunk.content,
          `[${vectors[index].join(',')}]`,
          chunk.pageStart,
          chunk.pageEnd,
          chunk.paragraphStart,
          chunk.paragraphEnd,
        ],
      )
    }

    if (options.replaceFiles) {
      await client.query('delete from book_files where book_id = $1 and user_id = $2', [options.bookId, options.userId])
    }
    for (const file of options.files ?? []) {
      await client.query(
        `insert into book_files(book_id, user_id, storage_key, mime, size, sha256)
         values ($1, $2, $3, $4, $5, $6)`,
        [options.bookId, options.userId, file.storageKey, file.mime, file.size, file.sha256],
      )
    }

    await client.query(
      `update books
          set status = 'ready', page_count = $3, paragraph_count = $4,
              source_type = $5, updated_at = now()
        where id = $1 and user_id = $2`,
      [
        options.bookId,
        options.userId,
        doc.pages.length,
        doc.paragraphs.length,
        options.sourceType,
      ],
    )
  })

  for (const file of oldFiles) {
    try {
      await deleteObject(file.storage_key)
    } catch (error) {
      console.error('刪除舊檔失敗', error)
    }
  }

  return {
    pages: doc.pages.length,
    paragraphs: doc.paragraphs.length,
    chapters: doc.chapters.length,
    chunks: doc.chunks.length,
  }
}
