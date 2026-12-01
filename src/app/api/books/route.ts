import { z } from 'zod'
import { apiUser, fail, json, readJson } from '@/lib/http'
import { query } from '@/lib/db'

const createSchema = z.object({
  title: z.string().trim().min(1, '請輸入書名').max(120),
  author: z.string().trim().max(80).optional(),
  edition: z.string().trim().max(80).optional(),
})

export async function GET() {
  try {
    const user = await apiUser()
    const { rows } = await query(
      `select b.*,
              (select count(*) from chapters c where c.book_id = b.id)::int as chapter_count,
              (select count(*) from notes n where n.book_id = b.id and n.user_id = b.user_id)::int as note_count
         from books b
        where b.user_id = $1
        order by b.updated_at desc`,
      [user.id],
    )
    return json({ books: rows })
  } catch (error) {
    return fail(error)
  }
}

export async function POST(request: Request) {
  try {
    const user = await apiUser()
    const input = createSchema.parse(await readJson(request))
    const { rows } = await query(
      `insert into books(user_id, title, author, edition)
       values ($1, $2, $3, $4)
       returning *`,
      [user.id, input.title, input.author || null, input.edition || null],
    )
    return json({ book: rows[0] }, 201)
  } catch (error) {
    if (error instanceof z.ZodError) return json({ error: error.issues[0]?.message ?? '資料格式錯誤' }, 400)
    return fail(error)
  }
}
