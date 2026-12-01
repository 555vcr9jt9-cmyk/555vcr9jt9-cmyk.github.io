import { apiUser, fail, HttpError, json } from '@/lib/http'
import { getOwnedBook } from '@/lib/books'
import { query } from '@/lib/db'
import { parseMultipart } from '@/lib/multipart'
import { consumeUploads } from '@/lib/uploads'
import { ingestDocument } from '@/lib/ingest'
import { consumeQuota } from '@/lib/quota'

export const runtime = 'nodejs'
export const maxDuration = 300

const MAX_BYTES = 60 * 1024 * 1024

export async function POST(request: Request, { params }: { params: Promise<{ bookId: string }> }) {
  const { bookId } = await params
  try {
    const user = await apiUser()
    const book = await getOwnedBook(user.id, bookId)

    const body = await parseMultipart(request, { fileSize: MAX_BYTES, files: 6 })
    if (body.files.length === 0) throw new HttpError(400, '請選擇 PDF、圖片或文字檔')

    await consumeQuota(user.id, 'upload', bookId)
    await query("update books set status = 'parsing' where id = $1 and user_id = $2", [bookId, user.id])

    try {
      const parsed = await consumeUploads({ userId: user.id, bookId, files: body.files })
      const stats = await ingestDocument({
        userId: user.id,
        bookId,
        pages: parsed.pages,
        sourceType: parsed.sourceType,
        files: parsed.stored,
        replaceFiles: true,
      })

      return json({
        book: { id: book.id, title: book.title, status: 'ready' },
        ...stats,
      })
    } catch (error) {
      await query("update books set status = 'failed' where id = $1 and user_id = $2", [bookId, user.id])
      throw error
    }
  } catch (error) {
    return fail(error)
  }
}
