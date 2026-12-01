import { z } from 'zod'
import { apiUser, fail, HttpError, json, readJson } from '@/lib/http'
import { query } from '@/lib/db'

const patchSchema = z.object({
  quote: z.string().max(4000).optional(),
  body: z.string().max(8000).optional(),
  page: z.number().int().min(0).nullable().optional(),
})

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await apiUser()
    const { id } = await params
    const input = patchSchema.parse(await readJson(request))
    const { rows } = await query(
      `update notes
          set quote = coalesce($1, quote),
              body = coalesce($2, body),
              page = coalesce($3, page)
        where id = $4 and user_id = $5
        returning *`,
      [input.quote ?? null, input.body ?? null, input.page ?? null, id, user.id],
    )
    if (!rows[0]) throw new HttpError(404, '找不到這則筆記')
    return json({ note: rows[0] })
  } catch (error) {
    if (error instanceof z.ZodError) return json({ error: error.issues[0]?.message ?? '資料格式錯誤' }, 400)
    return fail(error)
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await apiUser()
    const { id } = await params
    const { rowCount } = await query('delete from notes where id = $1 and user_id = $2', [id, user.id])
    if (!rowCount) throw new HttpError(404, '找不到這則筆記')
    return json({ ok: true })
  } catch (error) {
    return fail(error)
  }
}
