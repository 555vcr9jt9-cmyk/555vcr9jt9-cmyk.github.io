import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { apiUser, fail, json, readJson } from '@/lib/http'
import { getOwnedBook } from '@/lib/books'
import { query } from '@/lib/db'

const createSchema = z.object({
  bookId: z.string().uuid(),
  expiresInDays: z.number().int().min(0).max(365).optional(),
})

export async function GET() {
  try {
    const user = await apiUser()
    const { rows } = await query(
      `select s.id, s.token, s.book_id, s.expires_at, s.created_at, b.title
         from shares s join books b on b.id = s.book_id
        where s.user_id = $1
        order by s.created_at desc`,
      [user.id],
    )
    return json({ shares: rows })
  } catch (error) {
    return fail(error)
  }
}

export async function POST(request: Request) {
  try {
    const user = await apiUser()
    const input = createSchema.parse(await readJson(request))
    await getOwnedBook(user.id, input.bookId)
    const token = randomBytes(12).toString('base64url')
    const expiresAt = input.expiresInDays
      ? new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000)
      : null
    const { rows } = await query(
      `insert into shares(token, user_id, book_id, expires_at)
       values ($1, $2, $3, $4) returning *`,
      [token, user.id, input.bookId, expiresAt],
    )
    return json({ share: rows[0] }, 201)
  } catch (error) {
    if (error instanceof z.ZodError) return json({ error: error.issues[0]?.message ?? '資料格式錯誤' }, 400)
    return fail(error)
  }
}
