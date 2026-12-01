'use client'

import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'

type Mode = 'file' | 'text'

export function UploadPanel() {
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const [mode, setMode] = useState<Mode>('file')
  const [title, setTitle] = useState('')
  const [author, setAuthor] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [text, setText] = useState('')
  const [dragging, setDragging] = useState(false)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  function addFiles(list: FileList | null) {
    if (!list) return
    setFiles((previous) => {
      const next = [...previous]
      for (const file of Array.from(list)) {
        if (!next.some((item) => item.name === file.name && item.size === file.size)) next.push(file)
      }
      return next
    })
  }

  function removeFile(index: number) {
    setFiles((previous) => previous.filter((_, item) => item !== index))
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setError(null)
    if (!title.trim()) {
      setError('請填寫書名')
      return
    }
    if (mode === 'file' && files.length === 0) {
      setError('請選擇至少要上傳一個檔案')
      return
    }
    if (mode === 'text' && !text.trim()) {
      setError('請貼上或輸入文字')
      return
    }

    setBusy(true)
    setProgress(mode === 'file' ? '正在上傳並解析檔案，大檔可能需要一分鐘…' : '正在切分章節與建立索引…')
    try {
      const form = new FormData()
      form.set('title', title.trim())
      if (author.trim()) form.set('author', author.trim())
      if (mode === 'text') form.set('text', text)
      for (const file of files) form.append('files', file)

      const response = await fetch('/api/upload', { method: 'POST', body: form })
      const data = (await response.json()) as {
        error?: string
        book?: { id: string }
        pages?: number
        paragraphs?: number
        chapters?: number
      }
      if (!response.ok || !data.book) throw new Error(data.error ?? '上傳失敗')

      setProgress(`完成：${data.pages ?? 0} 頁、${data.paragraphs ?? 0} 段、${data.chapters ?? 0} 章，正在開啟閱讀器…`)
      router.push(`/books/${data.book.id}`)
      router.refresh()
    } catch (err) {
      setProgress(null)
      setError(err instanceof Error ? err.message : '上傳失敗')
      setBusy(false)
    }
  }

  return (
    <section className="paper-card mb-8 rounded-lg p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">新增書籍</h2>
        <div className="flex rounded-md bg-paper-deep p-1 text-sm">
          {(['file', 'text'] as Mode[]).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => { setMode(item); setError(null) }}
              className={`rounded px-3 py-1.5 transition ${
                mode === item ? 'bg-white text-ink shadow-sm' : 'text-ink-soft hover:text-ink'
              }`}
            >
              {item === 'file' ? '上傳檔案' : '手動輸入'}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={submit} className="space-y-4">
        <div className="flex flex-wrap gap-3">
          <label className="min-w-56 flex-1">
            <span className="mb-1 block text-xs text-ink-soft">書名 *</span>
            <input
              required
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              className="w-full rounded border border-line bg-white px-3 py-2 outline-none focus:border-jade"
              placeholder="例如：針灸大成"
            />
          </label>
          <label className="min-w-40 flex-1">
            <span className="mb-1 block text-xs text-ink-soft">作者 / 版本</span>
            <input
              value={author}
              onChange={(event) => setAuthor(event.target.value)}
              className="w-full rounded border border-line bg-white px-3 py-2 outline-none focus:border-jade"
              placeholder="可留空"
            />
          </label>
        </div>

        {mode === 'file' ? (
          <div>
            <button
              type="button"
              onClick={() => input.current?.click()}
              onDragOver={(event) => { event.preventDefault(); setDragging(true) }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault()
                setDragging(false)
                addFiles(event.dataTransfer.files)
              }}
              className={`w-full rounded-lg border-2 border-dashed px-4 py-8 text-sm transition ${
                dragging ? 'border-jade bg-emerald-50/60 text-jade' : 'border-line bg-white/60 text-ink-soft hover:border-jade'
              }`}
            >
              點此選擇，或把檔案拖進來
              <span className="mt-2 block text-xs">
                PDF（保留頁碼與段落）／圖片（PaddleOCR 繁體辨識）／TXT、Markdown
              </span>
            </button>
            <input
              ref={input}
              type="file"
              multiple
              accept=".pdf,.png,.jpg,.jpeg,.webp,.bmp,.tif,.tiff,.txt,.md,.markdown,application/pdf,image/*,text/*"
              className="hidden"
              onChange={(event) => {
                addFiles(event.target.files)
                event.target.value = ''
              }}
            />

            {files.length > 0 && (
              <ul className="mt-3 space-y-2">
                {files.map((file, index) => (
                  <li key={`${file.name}-${index}`} className="flex items-center justify-between rounded border border-line bg-white px-3 py-2 text-sm">
                    <span className="truncate">
                      {file.name}
                      <span className="ml-2 text-xs text-ink-soft">{(file.size / 1024 / 1024).toFixed(2)} MB</span>
                    </span>
                    <button type="button" onClick={() => removeFile(index)} className="text-xs text-cinnabar hover:underline">
                      移除
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <label className="block">
            <span className="mb-1 block text-xs text-ink-soft">原文（空行分段；可用換頁符 \f 分頁）</span>
            <textarea
              value={text}
              onChange={(event) => setText(event.target.value)}
              rows={10}
              className="w-full rounded border border-line bg-white px-3 py-2 font-serif leading-7 outline-none focus:border-jade"
              placeholder="例如：第一章 總論&#10;&#10;黃帝問曰……&#10;&#10;按語：……"
            />
            <span className="mt-1 block text-xs text-ink-soft">目前 {text.trim().length} 字</span>
          </label>
        )}

        {error && <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {progress && <p className="rounded bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{progress}</p>}

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={busy}
            className="rounded bg-cinnabar px-4 py-2 text-white hover:bg-[#83301f] disabled:opacity-50"
          >
            {busy ? '處理中…' : '開始解析'}
          </button>
          <span className="text-xs text-ink-soft">
            圖片 OCR 需設定 OCR_MCP_URL；PDF 若無文字層會提示改用圖片或 OCR 服務。
          </span>
        </div>
      </form>
    </section>
  )
}
