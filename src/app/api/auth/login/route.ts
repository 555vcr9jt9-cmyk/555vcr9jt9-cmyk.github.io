import { z } from 'zod'
import { createSession, setSessionCookie, verifyPassword } from '@/lib/auth'
import { query } from '@/lib/db'
import { fail, json, readJson } from '@/lib/http'

const schema = z.object({
  email: z.string().trim().email('請輸入有效電郵'),
  password: z.string().min(1, '請輸入密碼'),
})

export async function POST(request: Request) {
  try {
    const input = schema.parse(await readJson(request))
    const { rows } = await query<{ id: string; email: string; name: string; password_hash: string }>(
      'select id, email, name, password_hash from users where email = $1',
      [input.email.toLowerCase()],
    )
    const user = rows[0]
    if (!user || !(await verifyPassword(input.password, user.password_hash))) {
      return json({ error: '電郵或密碼不正確' }, 401)
    }
    const { token, expires } = await createSession(user.id)
    await setSessionCookie(token, expires)
    return json({ user: { id: user.id, email: user.email, name: user.name } })
  } catch (error) {
    if (error instanceof z.ZodError) return json({ error: error.issues[0]?.message ?? '資料格式錯誤' }, 400)
    return fail(error)
  }
}
