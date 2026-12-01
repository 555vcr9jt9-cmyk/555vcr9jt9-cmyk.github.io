import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: '書閣',
  description: '以書籍原文為唯一依據的繁體中文閱讀與筆記工作台',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-Hant">
      <body>{children}</body>
    </html>
  )
}
