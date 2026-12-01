import { cookies } from 'next/headers'
import { clearSessionCookie, SESSION_COOKIE } from '@/lib/auth'
import { query } from '@/lib/db'
import { fail, json } from '@/lib/http'

export async function POST() {
  try {
    const jar = await cookies()
    const token = jar.get(SESSION_COOKIE)?.value
    if (token) await query('delete from sessions where token = $1', [token])
    await clearSessionCookie()
    return json({ ok: true })
  } catch (error) {
    return fail(error)
  }
}
