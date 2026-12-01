import { z } from 'zod'
import { createSession, hashPassword, setSessionCookie } from '@/lib/auth'
import { query } from '@/lib/db'
import { fail, json, readJson } from '@/lib/http'

const schema = z.object({
  email: z.string().trim().email('請輸入有效電郵'),
  password: z.string().min(8, '密碼至少 8 位'),
  name: z.string().trim().max(40).optional(),
})

export async function POST(request: Request) {
  try {
    const input = schema.parse(await readJson(request))
    const { rows: existing } = await query('select id from users where email = $1', [input.email.toLowerCase()])
    if (existing.length > 0) return json({ error: '這個電郵已註冊' }, 409)

    const passwordHash = await hashPassword(input.password)
    const { rows } = await query<{ id: string }>(
      'insert into users(email, password_hash, name) values ($1, $2, $3) returning id',
      [input.email.toLowerCase(), passwordHash, input.name ?? ''],
    )
    const { token, expires } = await createSession(rows[0].id)
    await setSessionCookie(token, expires)
    return json({ user: { id: rows[0].id, email: input.email.toLowerCase(), name: input.name ?? '' } })
  } catch (error) {
    if (error instanceof z.ZodError) return json({ error: error.issues[0]?.message ?? '資料格式錯誤' }, 400)
    return fail(error)
  }
}
