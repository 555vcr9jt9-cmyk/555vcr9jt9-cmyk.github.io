import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  output: 'standalone',
  serverExternalPackages: ['pdf-parse', 'pg', 'tesseract.js'],
  outputFileTracingIncludes: {
    '/api/upload': ['./assets/ocr-data/**/*'],
    '/api/books/[bookId]/upload': ['./assets/ocr-data/**/*'],
  },
}

export default nextConfig
