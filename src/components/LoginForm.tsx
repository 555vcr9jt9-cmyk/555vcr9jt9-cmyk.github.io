'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

type Mode = 'login' | 'register'

export function LoginForm() {
  const router = useRouter()
  const [mode, setMode] = useState<Mode>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const response = await fetch(`/api/auth/${mode === 'login' ? 'login' : 'register'}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password, name }),
      })
      const data = (await response.json()) as { error?: string }
      if (!response.ok) throw new Error(data.error ?? '操作失敗')
      router.push('/')
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失敗')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="w-full max-w-md">
      <div className="mb-8 text-center">
        <h1 className="text-3xl font-semibold tracking-[0.2em]">書閣</h1>
        <p className="mt-2 text-sm text-ink-soft">只依據本書原文閱讀、筆記與提問</p>
      </div>

      <div className="paper-card rounded-lg p-6">
        <div className="mb-5 flex rounded-md bg-paper-deep p-1 text-sm">
          {(['login', 'register'] as Mode[]).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => { setMode(item); setError(null) }}
              className={`flex-1 rounded px-3 py-2 transition ${
                mode === item ? 'bg-white text-ink shadow-sm' : 'text-ink-soft hover:text-ink'
              }`}
            >
              {item === 'login' ? '登入' : '註冊'}
            </button>
          ))}
        </div>

        <form onSubmit={submit} className="space-y-4">
          {mode === 'register' && (
            <label className="block">
              <span className="mb-1 block text-sm text-ink-soft">稱呼</span>
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="w-full rounded border border-line bg-white px-3 py-2 outline-none focus:border-jade"
                placeholder="可留空"
              />
            </label>
          )}
          <label className="block">
            <span className="mb-1 block text-sm text-ink-soft">電郵</span>
            <input
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="w-full rounded border border-line bg-white px-3 py-2 outline-none focus:border-jade"
              placeholder="you@example.com"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm text-ink-soft">密碼</span>
            <input
              type="password"
              required
              minLength={mode === 'register' ? 8 : 1}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="w-full rounded border border-line bg-white px-3 py-2 outline-none focus:border-jade"
              placeholder={mode === 'register' ? '至少 8 位' : '請輸入密碼'}
            />
          </label>
          {error && <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded bg-cinnabar px-4 py-2.5 text-white transition hover:bg-[#83301f] disabled:opacity-60"
          >
            {busy ? '處理中…' : mode === 'login' ? '登入' : '建立帳號'}
          </button>
        </form>
      </div>
    </div>
  )
}
