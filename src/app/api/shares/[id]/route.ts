import { apiUser, fail, HttpError, json } from '@/lib/http'
import { query } from '@/lib/db'

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await apiUser()
    const { id } = await params
    const { rowCount } = await query('delete from shares where id = $1 and user_id = $2', [id, user.id])
    if (!rowCount) throw new HttpError(404, '找不到分享連結')
    return json({ ok: true })
  } catch (error) {
    return fail(error)
  }
}
