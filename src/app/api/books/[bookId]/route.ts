import { apiUser, fail, json } from '@/lib/http'
import { getOwnedBook } from '@/lib/books'
import { query } from '@/lib/db'
import { deleteObject } from '@/lib/storage'

export async function DELETE(_request: Request, { params }: { params: Promise<{ bookId: string }> }) {
  try {
    const user = await apiUser()
    const { bookId } = await params
    await getOwnedBook(user.id, bookId)
    const { rows } = await query<{ storage_key: string }>(
      'select storage_key from book_files where book_id = $1 and user_id = $2',
      [bookId, user.id],
    )
    await query('delete from books where id = $1 and user_id = $2', [bookId, user.id])
    for (const row of rows) {
      try {
        await deleteObject(row.storage_key)
      } catch (error) {
        console.error('刪除物件失敗', error)
      }
    }
    return json({ ok: true })
  } catch (error) {
    return fail(error)
  }
}
