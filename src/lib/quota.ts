import { HttpError } from './http'
import { query } from './db'

export function monthlyLimit(kind: 'ask' | 'upload') {
  const raw = kind === 'ask' ? process.env.QUOTA_ASK_MONTHLY : process.env.QUOTA_UPLOAD_MONTHLY
  return Number(raw ?? (kind === 'ask' ? '300' : '30'))
}

export async function consumeQuota(userId: string, kind: 'ask' | 'upload', ref?: string) {
  const limit = monthlyLimit(kind)
  const { rows } = await query<{ used: number }>(
    `select coalesce(sum(amount), 0)::int as used
       from quota_usage
      where user_id = $1 and kind = $2 and created_at >= date_trunc('month', now())`,
    [userId, kind],
  )
  if (rows[0].used >= limit) {
    throw new HttpError(429, `本月${kind === 'ask' ? '問答' : '上傳'}額度已用完（上限 ${limit} 次）`)
  }
  await query('insert into quota_usage(user_id, kind, ref) values ($1, $2, $3)', [userId, kind, ref ?? null])
}

export async function quotaSummary(userId: string) {
  const { rows } = await query<{ kind: string; used: number }>(
    `select kind, coalesce(sum(amount), 0)::int as used
       from quota_usage
      where user_id = $1 and created_at >= date_trunc('month', now())
      group by kind`,
    [userId],
  )
  const used = Object.fromEntries(rows.map((row) => [row.kind, row.used]))
  return {
    month: new Date().toISOString().slice(0, 7),
    ask: { used: used.ask ?? 0, limit: monthlyLimit('ask') },
    upload: { used: used.upload ?? 0, limit: monthlyLimit('upload') },
  }
}
