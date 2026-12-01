import { requirePageUser } from '@/lib/auth'
import { query } from '@/lib/db'
import { BookShelf, type ShelfBook } from '@/components/BookShelf'

export const dynamic = 'force-dynamic'

export default async function HomePage() {
  const user = await requirePageUser()
  const { rows } = await query<ShelfBook>(
    `select b.id, b.title, b.author, b.status, b.page_count, b.paragraph_count,
            b.updated_at::text as updated_at,
            (select count(*) from chapters c where c.book_id = b.id)::int as chapter_count,
            (select count(*) from notes n where n.book_id = b.id and n.user_id = b.user_id)::int as note_count
       from books b
      where b.user_id = $1
      order by b.updated_at desc`,
    [user.id],
  )

  return (
    <main className="min-h-screen">
      <BookShelf user={{ name: user.name, email: user.email }} books={rows} />
    </main>
  )
}
