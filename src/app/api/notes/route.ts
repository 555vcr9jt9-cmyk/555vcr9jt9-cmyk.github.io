import { z } from 'zod'
import { apiUser, fail, HttpError, json, readJson } from '@/lib/http'
import { getOwnedBook } from '@/lib/books'
import { query } from '@/lib/db'

const createSchema = z.object({
  bookId: z.string().uuid(),
  chapterId: z.string().uuid().nullable().optional(),
  quote: z.string().max(4000).default(''),
  body: z.string().max(8000).default(''),
  page: z.number().int().min(0).nullable().optional(),
  templateId: z.string().uuid().nullable().optional(),
})

export async function GET(request: Request) {
  try {
    const user = await apiUser()
    const url = new URL(request.url)
    const bookId = url.searchParams.get('bookId')
    if (!bookId) throw new HttpError(400, '缺少 bookId')
    await getOwnedBook(user.id, bookId)
    const chapterId = url.searchParams.get('chapterId')
    const { rows } = await query(
      `select n.*, c.title as chapter_title
         from notes n left join chapters c on c.id = n.chapter_id
        where n.user_id = $1 and n.book_id = $2
          and ($3::uuid is null or n.chapter_id = $3)
        order by n.created_at desc
        limit 500`,
      [user.id, bookId, chapterId],
    )
    return json({ notes: rows })
  } catch (error) {
    return fail(error)
  }
}

export async function POST(request: Request) {
  try {
    const user = await apiUser()
    const input = createSchema.parse(await readJson(request))
    await getOwnedBook(user.id, input.bookId)
    if (!input.quote.trim() && !input.body.trim()) throw new HttpError(400, '筆記內容不可為空')

    let chapterId = input.chapterId ?? null
    if (chapterId) {
      const { rows } = await query(
        'select id from chapters where id = $1 and book_id = $2 and user_id = $3',
        [chapterId, input.bookId, user.id],
      )
      if (rows.length === 0) throw new HttpError(400, '章節不屬於這本書')
    } else {
      chapterId = null
    }

    const { rows } = await query(
      `insert into notes(user_id, book_id, chapter_id, template_id, quote, body, page)
       values ($1, $2, $3, $4, $5, $6, $7)
       returning *`,
      [user.id, input.bookId, chapterId, input.templateId ?? null, input.quote, input.body, input.page ?? null],
    )
    return json({ note: rows[0] }, 201)
  } catch (error) {
    if (error instanceof z.ZodError) return json({ error: error.issues[0]?.message ?? '資料格式錯誤' }, 400)
    return fail(error)
  }
}
