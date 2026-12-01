'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import { UploadPanel } from './UploadPanel'

export interface ShelfBook {
  id: string
  title: string
  author: string | null
  status: string
  page_count: number | null
  paragraph_count: number | null
  chapter_count: number
  note_count: number
  updated_at: string
}

interface Props {
  user: { name: string; email: string }
  books: ShelfBook[]
}

const STATUS_LABEL: Record<string, string> = {
  empty: '待上傳',
  parsing: '解析中',
  ready: '可閱讀',
  failed: '解析失敗',
}

export function BookShelf({ user, books }: Props) {
  const router = useRouter()
  const fileInput = useRef<HTMLInputElement>(null)
  const [uploadBookId, setUploadBookId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function upload(file: File) {
    if (!uploadBookId) return
    setBusy(true)
    setError(null)
    setMessage(`正在上傳並解析《${books.find((book) => book.id === uploadBookId)?.title ?? ''}》…`)
    try {
      const form = new FormData()
      form.append('files', file)
      const response = await fetch(`/api/books/${uploadBookId}/upload`, { method: 'POST', body: form })
      const data = (await response.json()) as { error?: string; chapters?: number; pages?: number; paragraphs?: number }
      if (!response.ok) throw new Error(data.error ?? '解析失敗')
      setMessage(`解析完成：${data.pages ?? 0} 頁、${data.paragraphs ?? 0} 段、${data.chapters ?? 0} 章。`)
      router.refresh()
    } catch (err) {
      setMessage(null)
      setError(err instanceof Error ? err.message : '解析失敗')
    } finally {
      setBusy(false)
      setUploadBookId(null)
    }
  }

  async function removeBook(id: string, name: string) {
    if (!window.confirm(`刪除《${name}》及所有筆記？此操作不可復原。`)) return
    setBusy(true)
    try {
      const response = await fetch(`/api/books/${id}`, { method: 'DELETE' })
      if (!response.ok) throw new Error('刪除失敗')
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : '刪除失敗')
    } finally {
      setBusy(false)
    }
  }

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' })
    router.push('/login')
    router.refresh()
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-6 py-10">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
        <div>
          <p className="text-xs tracking-[0.35em] text-jade">書閣</p>
          <h1 className="mt-2 text-3xl font-semibold">我的書架</h1>
          <p className="mt-1 text-sm text-ink-soft">
            {user.name ? `${user.name}，` : ''}閱讀、筆記與提問都只依據書籍原文。
          </p>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <span className="text-ink-soft">{user.email}</span>
          <button type="button" onClick={logout} className="rounded border border-line px-3 py-1.5 hover:bg-paper-deep">
            登出
          </button>
        </div>
      </header>

      <UploadPanel />
      {(error || message) && (
        <div className="mb-6 space-y-2">
          {error && <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          {message && <p className="rounded bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{message}</p>}
        </div>
      )}

      <section>
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="text-lg font-semibold">書籍（{books.length}）</h2>
          <span className="text-xs text-ink-soft">PDF 保留頁碼與段落；圖片走 OCR；也支援 TXT / Markdown</span>
        </div>

        {books.length === 0 ? (
          <div className="paper-card rounded-lg px-6 py-12 text-center text-ink-soft">
            還沒有書。上傳 PDF／圖片或貼上文字，即可按章閱讀與提問。
          </div>
        ) : (
          <ul className="grid gap-4 md:grid-cols-2">
            {books.map((book) => (
              <li key={book.id} className="paper-card flex flex-col rounded-lg p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-xl font-semibold">{book.title}</h3>
                    <p className="mt-1 text-sm text-ink-soft">{book.author || '作者未填'}</p>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-1 text-xs ${
                      book.status === 'ready'
                        ? 'bg-emerald-50 text-emerald-800'
                        : book.status === 'failed'
                          ? 'bg-red-50 text-red-700'
                          : 'bg-paper-deep text-ink-soft'
                    }`}
                  >
                    {STATUS_LABEL[book.status] ?? book.status}
                  </span>
                </div>

                <p className="mt-3 text-sm text-ink-soft">
                  {book.chapter_count} 章 · {book.page_count ?? 0} 頁 · {book.paragraph_count ?? 0} 段 · {book.note_count} 則筆記
                </p>

                <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
                  <Link
                    href={`/books/${book.id}`}
                    className={`rounded px-3 py-1.5 text-white ${
                      book.status === 'ready' ? 'bg-jade hover:bg-[#285148]' : 'pointer-events-none bg-line text-ink-soft'
                    }`}
                  >
                    開始閱讀
                  </Link>
                  <button
                    type="button"
                    onClick={() => { setUploadBookId(book.id); fileInput.current?.click() }}
                    className="rounded border border-line px-3 py-1.5 hover:bg-paper-deep"
                  >
                    {book.chapter_count > 0 ? '重新上傳' : '上傳檔案'}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeBook(book.id, book.title)}
                    className="ml-auto text-xs text-cinnabar hover:underline"
                  >
                    刪除
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <input
        ref={fileInput}
        type="file"
        accept=".pdf,.png,.jpg,.jpeg,.webp,.bmp,.tif,.tiff,.txt,.md,.markdown,application/pdf,image/*,text/*"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void upload(file)
        }}
      />
    </div>
  )
}
