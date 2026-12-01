import type { QueryResultRow } from 'pg'
import { query } from './db'
import { HttpError } from './http'

export interface BookRow extends QueryResultRow {
  id: string
  user_id: string
  title: string
  author: string | null
  edition: string | null
  page_count: number | null
  status: string
  created_at: string
  updated_at: string
}

export async function getOwnedBook(userId: string, bookId: string): Promise<BookRow> {
  const { rows } = await query<BookRow>(
    'select * from books where id = $1 and user_id = $2',
    [bookId, userId],
  )
  if (!rows[0]) throw new HttpError(404, '找不到這本書')
  return rows[0]
}
