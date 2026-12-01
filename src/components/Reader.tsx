'use client'

import Link from 'next/link'
import { useMemo, useRef, useState } from 'react'

export interface ReaderChapter {
  id: string
  idx: number
  title: string
  content: string
  page_start: number | null
  page_end: number | null
}

export interface ReaderNote {
  id: string
  chapter_id: string | null
  quote: string
  body: string
  page: number | null
  created_at: string
  chapter_title?: string | null
}

export interface ReaderTemplate {
  id: string
  name: string
  content: string
}

export interface ReaderShare {
  id: string
  token: string
  expires_at: string | null
}

interface Props {
  bookId: string
  title: string
  author: string | null
  chapters: ReaderChapter[]
  notes: ReaderNote[]
  templates: ReaderTemplate[]
  shares: ReaderShare[]
  readOnly?: boolean
}

interface Citation {
  id: number
  chapterId: string | null
  chapterTitle: string
  pageStart: number | null
  snippet: string
}

interface AskResult {
  answer: string
  grounded: boolean
  model: string
  citations: Citation[]
}

type Tab = 'notes' | 'ask' | 'share'

export function Reader({
  bookId,
  title,
  author,
  chapters,
  notes: initialNotes,
  templates,
  shares: initialShares,
  readOnly = false,
}: Props) {
  const articleRef = useRef<HTMLDivElement>(null)
  const [activeIdx, setActiveIdx] = useState(0)
  const [notes, setNotes] = useState<ReaderNote[]>(initialNotes)
  const [shares, setShares] = useState<ReaderShare[]>(initialShares)
  const [tab, setTab] = useState<Tab>('notes')
  const [floating, setFloating] = useState<{ x: number; y: number; text: string; page: number | null } | null>(null)
  const [composer, setComposer] = useState<{ quote: string; page: number | null } | null>(null)
  const [body, setBody] = useState('')
  const [templateId, setTemplateId] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [question, setQuestion] = useState('')
  const [asking, setAsking] = useState(false)
  const [answer, setAnswer] = useState<AskResult | null>(null)

  const active = chapters[activeIdx]
  const chapterNotes = useMemo(
    () => notes.filter((note) => !note.chapter_id || note.chapter_id === active?.id),
    [notes, active?.id],
  )

  function selectChapter(index: number) {
    setActiveIdx(index)
    setFloating(null)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function handleSelection() {
    if (readOnly) return
    const selection = window.getSelection()
    if (!selection || selection.rangeCount === 0) return
    const text = selection.toString().trim()
    if (!text) {
      setFloating(null)
      return
    }
    const range = selection.getRangeAt(0)
    const container = articleRef.current
    if (!container || !container.contains(range.commonAncestorContainer)) return
    const rect = range.getBoundingClientRect()
    setFloating({
      x: rect.left + rect.width / 2,
      y: rect.top - 12,
      text: text.slice(0, 2000),
      page: active?.page_start ?? null,
    })
  }

  function startComposer() {
    if (!floating) return
    setComposer({ quote: floating.text, page: floating.page })
    setBody('')
    setTemplateId('')
    setFloating(null)
    window.getSelection()?.removeAllRanges()
    setTab('notes')
  }

  function applyTemplate(id: string) {
    setTemplateId(id)
    const template = templates.find((item) => item.id === id)
    if (template && !body.trim()) setBody(template.content)
  }

  async function saveNote() {
    if (!composer) return
    if (!composer.quote.trim() && !body.trim()) {
      setError('請先選取原文或填寫筆記內容')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const response = await fetch('/api/notes', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          bookId,
          chapterId: active?.id ?? null,
          quote: composer.quote,
          body,
          page: composer.page,
          templateId: templateId || null,
        }),
      })
      const data = (await response.json()) as { error?: string; note?: ReaderNote }
      if (!response.ok) throw new Error(data.error ?? '儲存失敗')
      if (data.note) setNotes((prev) => [{ ...data.note!, chapter_title: active?.title ?? '' }, ...prev])
      setComposer(null)
      setBody('')
      setNotice('筆記已儲存')
    } catch (err) {
      setError(err instanceof Error ? err.message : '儲存失敗')
    } finally {
      setBusy(false)
    }
  }

  async function removeNote(id: string) {
    if (!window.confirm('刪除這則筆記？')) return
    const response = await fetch(`/api/notes/${id}`, { method: 'DELETE' })
    if (response.ok) setNotes((prev) => prev.filter((note) => note.id !== id))
  }

  async function ask() {
    if (question.trim().length < 2) return
    setAsking(true)
    setError(null)
    setAnswer(null)
    try {
      const response = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ bookId, question }),
      })
      const data = (await response.json()) as AskResult & { error?: string }
      if (!response.ok) throw new Error(data.error ?? '提問失敗')
      setAnswer(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : '提問失敗')
    } finally {
      setAsking(false)
    }
  }

  function jumpToCitation(citation: Citation) {
    const index = chapters.findIndex((chapter) => chapter.id === citation.chapterId)
    if (index >= 0) selectChapter(index)
  }

  async function createShare() {
    setBusy(true)
    setError(null)
    try {
      const response = await fetch('/api/shares', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ bookId, expiresInDays: 7 }),
      })
      const data = (await response.json()) as { error?: string; share?: ReaderShare }
      if (!response.ok || !data.share) throw new Error(data.error ?? '建立分享失敗')
      setShares((prev) => [data.share!, ...prev])
      const url = `${window.location.origin}/share/${data.share.token}`
      await navigator.clipboard?.writeText(url).catch(() => undefined)
      setNotice(`已建立 7 天有效分享：${url}（已嘗試複製）`)
    } catch (err) {
      setError(err instanceof Error ? err.message : '建立分享失敗')
    } finally {
      setBusy(false)
    }
  }

  async function removeShare(id: string) {
    const response = await fetch(`/api/shares/${id}`, { method: 'DELETE' })
    if (response.ok) setShares((prev) => prev.filter((share) => share.id !== id))
  }

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-line bg-paper/95 backdrop-blur">
        <div className="mx-auto flex w-full max-w-[1500px] flex-wrap items-center gap-3 px-4 py-3">
          <Link href="/" className="text-sm text-jade hover:underline">← 書架</Link>
          <div className="min-w-0">
            <h1 className="truncate text-lg font-semibold">{title}</h1>
            {author && <p className="text-xs text-ink-soft">{author}</p>}
          </div>
          <div className="ml-auto flex items-center gap-2">
            <select
              value={activeIdx}
              onChange={(event) => selectChapter(Number(event.target.value))}
              className="max-w-64 rounded border border-line bg-white px-2 py-1.5 text-sm"
              aria-label="選擇章節"
            >
              {chapters.map((chapter, index) => (
                <option key={chapter.id} value={index}>{chapter.title}</option>
              ))}
            </select>
            {!readOnly && (
              <button
                type="button"
                onClick={createShare}
                disabled={busy}
                className="rounded border border-line px-3 py-1.5 text-sm hover:bg-paper-deep"
              >
                分享
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto grid w-full max-w-[1500px] grid-cols-1 gap-6 px-4 py-6 lg:grid-cols-[minmax(0,1fr)_400px]">
        <article className="paper-card min-h-[70vh] rounded-lg px-6 py-8 md:px-10">
          <div className="mb-6 border-b border-line pb-4">
            <p className="text-xs tracking-[0.25em] text-jade">第 {activeIdx + 1} 章</p>
            <h2 className="mt-2 text-2xl font-semibold">{active?.title ?? ''}</h2>
            {active?.page_start && (
              <p className="mt-1 text-xs text-ink-soft">
                原書第 {active.page_start}{active.page_end && active.page_end !== active.page_start ? `–${active.page_end}` : ''} 頁
              </p>
            )}
          </div>

          <div
            ref={articleRef}
            onMouseUp={handleSelection}
            className="reading-body select-text"
          >
            {active?.content || '本章尚無內容。'}
          </div>

          <div className="mt-10 flex justify-between border-t border-line pt-4 text-sm">
            <button
              type="button"
              onClick={() => selectChapter(Math.max(0, activeIdx - 1))}
              disabled={activeIdx === 0}
              className="rounded border border-line px-3 py-1.5 disabled:opacity-40"
            >
              ← 上一章
            </button>
            <button
              type="button"
              onClick={() => selectChapter(Math.min(chapters.length - 1, activeIdx + 1))}
              disabled={activeIdx >= chapters.length - 1}
              className="rounded border border-line px-3 py-1.5 disabled:opacity-40"
            >
              下一章 →
            </button>
          </div>
        </article>

        <aside className="lg:sticky lg:top-[72px] lg:max-h-[calc(100vh-88px)] lg:overflow-y-auto">
          {readOnly ? (
            <div className="paper-card rounded-lg p-5">
              <h2 className="mb-3 text-sm font-semibold tracking-wide text-ink-soft">章節目錄</h2>
              <ol className="space-y-1 text-sm">
                {chapters.map((chapter, index) => (
                  <li key={chapter.id}>
                    <button
                      type="button"
                      onClick={() => selectChapter(index)}
                      className={`w-full rounded px-2 py-1.5 text-left hover:bg-paper-deep ${
                        index === activeIdx ? 'bg-paper-deep font-semibold' : ''
                      }`}
                    >
                      {chapter.title}
                    </button>
                  </li>
                ))}
              </ol>
              <p className="mt-4 border-t border-line pt-3 text-xs text-ink-soft">
                分享頁為唯讀模式，不顯示私人筆記。
              </p>
            </div>
          ) : (
            <div className="paper-card rounded-lg">
              <div className="flex border-b border-line text-sm">
                {([
                  ['notes', `筆記 ${notes.length}`],
                  ['ask', '提問'],
                  ['share', '分享'],
                ] as [Tab, string][]).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTab(key)}
                    className={`flex-1 px-3 py-3 transition ${
                      tab === key ? 'border-b-2 border-cinnabar font-semibold text-cinnabar' : 'text-ink-soft'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="p-4">
                {error && <p className="mb-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
                {notice && <p className="mb-3 rounded bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}

                {tab === 'notes' && (
                  <div className="space-y-4">
                    {composer ? (
                      <div className="rounded border border-line bg-paper p-3">
                        <div className="mb-2 flex items-center justify-between text-xs text-ink-soft">
                          <span>正在記錄劃線筆記</span>
                          <button type="button" onClick={() => setComposer(null)} className="hover:text-ink">取消</button>
                        </div>
                        <blockquote className="mb-2 border-l-2 border-cinnabar bg-white px-3 py-2 text-sm leading-7 text-ink-soft">
                          {composer.quote || '（未選取原文）'}
                        </blockquote>
                        {templates.length > 0 && (
                          <select
                            value={templateId}
                            onChange={(event) => applyTemplate(event.target.value)}
                            className="mb-2 w-full rounded border border-line bg-white px-2 py-1.5 text-sm"
                          >
                            <option value="">不使用模板</option>
                            {templates.map((template) => (
                              <option key={template.id} value={template.id}>{template.name}</option>
                            ))}
                          </select>
                        )}
                        <textarea
                          value={body}
                          onChange={(event) => setBody(event.target.value)}
                          rows={5}
                          placeholder="寫下理解、考證或臨床聯想…"
                          className="w-full rounded border border-line bg-white px-3 py-2 text-sm leading-7 outline-none focus:border-jade"
                        />
                        <button
                          type="button"
                          onClick={saveNote}
                          disabled={busy}
                          className="mt-2 w-full rounded bg-cinnabar px-3 py-2 text-sm text-white disabled:opacity-60"
                        >
                          {busy ? '儲存中…' : '儲存筆記'}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => { setComposer({ quote: '', page: active?.page_start ?? null }); setBody('') }}
                        className="w-full rounded border border-dashed border-line px-3 py-3 text-sm text-ink-soft hover:border-jade hover:text-jade"
                      >
                        + 在左側選取原文，或直接寫一則筆記
                      </button>
                    )}

                    <ul className="space-y-3">
                      {chapterNotes.map((note) => (
                        <li key={note.id} className="rounded border border-line bg-white p-3">
                          {note.quote && (
                            <blockquote className="mb-2 border-l-2 border-line pl-2 text-sm leading-7 text-ink-soft">
                              {note.quote}
                            </blockquote>
                          )}
                          {note.body && <p className="text-sm leading-7 whitespace-pre-wrap">{note.body}</p>}
                          <div className="mt-2 flex items-center justify-between text-xs text-ink-soft">
                            <span>
                              {note.chapter_title || '全書'}
                              {note.page ? ` · 第 ${note.page} 頁` : ''}
                            </span>
                            <button type="button" onClick={() => removeNote(note.id)} className="text-cinnabar hover:underline">
                              刪除
                            </button>
                          </div>
                        </li>
                      ))}
                      {chapterNotes.length === 0 && (
                        <li className="py-6 text-center text-sm text-ink-soft">本章還沒有筆記。</li>
                      )}
                    </ul>
                  </div>
                )}

                {tab === 'ask' && (
                  <div className="space-y-4">
                    <textarea
                      value={question}
                      onChange={(event) => setQuestion(event.target.value)}
                      rows={3}
                      placeholder="針對本書提問，例如：本篇如何描述足三里？"
                      className="w-full rounded border border-line bg-white px-3 py-2 text-sm leading-7 outline-none focus:border-jade"
                    />
                    <button
                      type="button"
                      onClick={ask}
                      disabled={asking || question.trim().length < 2}
                      className="w-full rounded bg-jade px-3 py-2 text-sm text-white disabled:opacity-50"
                    >
                      {asking ? '檢索原文中…' : '依本書原文回答'}
                    </button>
                    <p className="text-xs leading-6 text-ink-soft">
                      系統只檢索本書章節，不連網、不使用外部知識；找不到原文依據時會直接說明。
                    </p>

                    {answer && (
                      <div className="rounded border border-line bg-white p-3">
                        <div className="mb-2 flex items-center gap-2 text-xs">
                          <span className={`rounded-full px-2 py-0.5 ${
                            answer.grounded ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'
                          }`}>
                            {answer.grounded ? '已引用原文' : '未找到依據'}
                          </span>
                          <span className="text-ink-soft">{answer.model}</span>
                        </div>
                        <p className="text-sm leading-8 whitespace-pre-wrap">{answer.answer}</p>
                        {answer.citations.length > 0 && (
                          <ul className="mt-3 space-y-2 border-t border-line pt-3">
                            {answer.citations.map((citation, index) => (
                              <li key={citation.id}>
                                <button
                                  type="button"
                                  onClick={() => jumpToCitation(citation)}
                                  className="w-full rounded bg-paper px-2 py-2 text-left text-xs leading-6 hover:bg-paper-deep"
                                >
                                  [{index + 1}] {citation.chapterTitle}
                                  {citation.pageStart ? ` · 第 ${citation.pageStart} 頁` : ''}
                                  <span className="mt-1 block text-ink-soft">{citation.snippet}…</span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {tab === 'share' && (
                  <div className="space-y-3 text-sm">
                    <p className="text-xs leading-6 text-ink-soft">
                      分享連結為唯讀，只展示章節原文，不含筆記與提問記錄。
                    </p>
                    <button
                      type="button"
                      onClick={createShare}
                      disabled={busy}
                      className="w-full rounded bg-cinnabar px-3 py-2 text-white disabled:opacity-60"
                    >
                      建立 7 天分享連結
                    </button>
                    <ul className="space-y-2">
                      {shares.map((share) => (
                        <li key={share.id} className="rounded border border-line bg-white p-2 text-xs">
                          <p className="truncate">/share/{share.token}</p>
                          <div className="mt-1 flex justify-between text-ink-soft">
                            <span>{share.expires_at ? `有效至 ${new Date(share.expires_at).toLocaleDateString('zh-TW')}` : '永久有效'}</span>
                            <button type="button" onClick={() => removeShare(share.id)} className="text-cinnabar hover:underline">
                              撤銷
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          )}
        </aside>
      </div>

      {floating && !readOnly && (
        <button
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          onClick={startComposer}
          style={{ left: floating.x, top: floating.y }}
          className="fixed z-30 -translate-x-1/2 -translate-y-full rounded-full bg-ink px-3 py-1.5 text-xs text-paper shadow-lg"
        >
          存為筆記
        </button>
      )}
    </div>
  )
}
