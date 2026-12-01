import { z } from 'zod'
import { apiUser, fail, json, readJson } from '@/lib/http'
import { query } from '@/lib/db'

const createSchema = z.object({
  name: z.string().trim().min(1).max(40),
  content: z.string().max(4000).default(''),
})

export async function GET() {
  try {
    const user = await apiUser()
    const { rows } = await query(
      'select * from note_templates where user_id = $1 order by created_at asc',
      [user.id],
    )
    return json({ templates: rows })
  } catch (error) {
    return fail(error)
  }
}

export async function POST(request: Request) {
  try {
    const user = await apiUser()
    const input = createSchema.parse(await readJson(request))
    const { rows } = await query(
      `insert into note_templates(user_id, name, content)
       values ($1, $2, $3)
       on conflict (user_id, name) do update set content = excluded.content
       returning *`,
      [user.id, input.name, input.content],
    )
    return json({ template: rows[0] }, 201)
  } catch (error) {
    if (error instanceof z.ZodError) return json({ error: error.issues[0]?.message ?? '資料格式錯誤' }, 400)
    return fail(error)
  }
}
