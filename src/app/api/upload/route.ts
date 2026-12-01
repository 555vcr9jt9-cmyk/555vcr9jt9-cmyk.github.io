import { apiUser, fail, HttpError, json } from '@/lib/http'
import { query } from '@/lib/db'
import { parseMultipart } from '@/lib/multipart'
import { consumeUploads } from '@/lib/uploads'
import { ingestDocument } from '@/lib/ingest'
import { textToPages } from '@/lib/text'
import { consumeQuota } from '@/lib/quota'

export const runtime = 'nodejs'
export const maxDuration = 300

const MAX_BYTES = 60 * 1024 * 1024

export async function POST(request: Request) {
  try {
    const user = await apiUser()
    const body = await parseMultipart(request, { fileSize: MAX_BYTES, files: 6 })

    const title = (body.fields.title ?? '').trim()
    const author = (body.fields.author ?? '').trim()
    const manual = body.fields.text ?? ''
    if (!title) throw new HttpError(400, '請填寫書名')
    if (body.files.length === 0 && !manual.trim()) {
      throw new HttpError(400, '請選擇檔案或貼上文字')
    }

    const created = await query<{ id: string }>(
      `insert into books(user_id, title, author, status)
       values ($1, $2, $3, 'parsing')
       returning id`,
      [user.id, title, author || null],
    )
    const bookId = created.rows[0].id

    try {
      await consumeQuota(user.id, 'upload', bookId)

      const parsed = body.files.length > 0
        ? await consumeUploads({ userId: user.id, bookId, files: body.files })
        : { pages: [], stored: [], sourceType: 'text' as const }

      const manualPages = manual.trim() ? textToPages(manual) : []
      const offset = parsed.pages.length
      const pages = [
        ...parsed.pages,
        ...manualPages.map((page) => ({ page: offset + page.page, text: page.text })),
      ]
      if (pages.length === 0) throw new HttpError(422, '沒有可用的文字內容')

      const sourceType = parsed.pages.length > 0 && manualPages.length > 0 ? 'mixed' : parsed.sourceType
      const stats = await ingestDocument({
        userId: user.id,
        bookId,
        pages,
        sourceType,
        files: parsed.stored,
      })

      return json({
        book: { id: bookId, title, author: author || null, status: 'ready' },
        ...stats,
      }, 201)
    } catch (error) {
      await query("update books set status = 'failed' where id = $1 and user_id = $2", [bookId, user.id])
      throw error
    }
  } catch (error) {
    return fail(error)
  }
}
