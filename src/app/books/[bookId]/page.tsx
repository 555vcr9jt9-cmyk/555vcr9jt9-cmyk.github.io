import { notFound } from 'next/navigation'
import { requirePageUser } from '@/lib/auth'
import { query } from '@/lib/db'
import {
  Reader,
  type ReaderChapter,
  type ReaderNote,
  type ReaderShare,
  type ReaderTemplate,
} from '@/components/Reader'

export const dynamic = 'force-dynamic'

export default async function BookPage({ params }: { params: Promise<{ bookId: string }> }) {
  const user = await requirePageUser()
  const { bookId } = await params

  const { rows: books } = await query<{ id: string; title: string; author: string | null }>(
    'select id, title, author from books where id = $1 and user_id = $2',
    [bookId, user.id],
  )
  if (!books[0]) notFound()
  const book = books[0]

  const [chapters, notes, templates, shares] = await Promise.all([
    query<ReaderChapter>(
      `select id, idx, title, content, page_start, page_end
         from chapters where book_id = $1 and user_id = $2 order by idx`,
      [bookId, user.id],
    ),
    query<ReaderNote>(
      `select n.id, n.chapter_id, n.quote, n.body, n.page, n.created_at::text as created_at,
              c.title as chapter_title
         from notes n left join chapters c on c.id = n.chapter_id
        where n.book_id = $1 and n.user_id = $2
        order by n.created_at desc`,
      [bookId, user.id],
    ),
    query<ReaderTemplate>(
      'select id, name, content from note_templates where user_id = $1 order by created_at asc',
      [user.id],
    ),
    query<ReaderShare>(
      `select id, token, expires_at::text as expires_at
         from shares where book_id = $1 and user_id = $2 order by created_at desc`,
      [bookId, user.id],
    ),
  ])

  return (
    <main>
      <Reader
        bookId={book.id}
        title={book.title}
        author={book.author}
        chapters={chapters.rows}
        notes={notes.rows}
        templates={templates.rows}
        shares={shares.rows}
      />
    </main>
  )
}
