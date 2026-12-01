import { notFound } from 'next/navigation'
import { query } from '@/lib/db'
import { Reader, type ReaderChapter } from '@/components/Reader'

export const dynamic = 'force-dynamic'

interface ShareBook {
  title: string
  author: string | null
  book_id: string
  expires_at: string | null
}

export default async function SharePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const { rows } = await query<ShareBook>(
    `select b.title, b.author, s.book_id, s.expires_at::text as expires_at
       from shares s join books b on b.id = s.book_id
      where s.token = $1`,
    [token],
  )
  const share = rows[0]
  if (!share) notFound()
  if (share.expires_at && new Date(share.expires_at).getTime() < Date.now()) notFound()

  const { rows: chapters } = await query<ReaderChapter>(
    `select id, idx, title, content, page_start, page_end
       from chapters where book_id = $1 order by idx`,
    [share.book_id],
  )

  return (
    <main>
      <div className="border-b border-line bg-paper-deep px-4 py-2 text-center text-xs text-ink-soft">
        唯讀分享 · 僅展示原文，不含私人筆記與提問
      </div>
      <Reader
        bookId={share.book_id}
        title={share.title}
        author={share.author}
        chapters={chapters}
        notes={[]}
        templates={[]}
        shares={[]}
        readOnly
      />
    </main>
  )
}
