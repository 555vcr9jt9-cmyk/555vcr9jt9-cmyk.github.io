import { ocrImageViaTesseract } from './ocr-tesseract'

export interface OcrPage {
  page: number
  text: string
}

export function ocrProvider(): 'mcp' | 'http' | 'tesseract' {
  const explicit = process.env.OCR_PROVIDER?.trim().toLowerCase()
  if (explicit === 'mcp' || explicit === 'http' || explicit === 'tesseract') return explicit
  if (process.env.OCR_MCP_URL) return 'mcp'
  if (process.env.OCR_HTTP_URL) return 'http'
  return 'tesseract'
}function mcpUrl() {
  return process.env.OCR_MCP_URL?.trim()
}

function ocrLanguage() {
  return process.env.OCR_LANG?.trim() || 'chinese_cht'
}

function ocrTextFromPayload(payload: unknown): string {
  if (typeof payload === 'string') return payload
  if (Array.isArray(payload)) {
    return payload
      .map((item) => (typeof item === 'string' ? item : ocrTextFromPayload(item)))
      .filter(Boolean)
      .join('\n')
  }
  if (!payload || typeof payload !== 'object') return ''
  const data = payload as Record<string, unknown>
  for (const key of ['text', 'content', 'result', 'ocr_text', 'markdown']) {
    const value = data[key]
    if (typeof value === 'string' && value.trim()) return value
    if (value && typeof value === 'object') {
      const nested = ocrTextFromPayload(value)
      if (nested.trim()) return nested
    }
  }
  if (Array.isArray(data.pages)) {
    return (data.pages as unknown[])
      .map((page) => ocrTextFromPayload(page))
      .filter(Boolean)
      .join('\n\n')
  }
  return ''
}

/** 解析 MCP 回應：可能是 application/json，也可能是 text/event-stream。 */
async function readMcpResponse(response: Response, expectedId: number) {
  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.includes('text/event-stream')) {
    const payload = (await response.json()) as Record<string, unknown>
    if (payload.error) throw new Error(`OCR MCP 錯誤：${JSON.stringify(payload.error)}`)
    return payload
  }

  const body = await response.text()
  const events = body.split(/\r?\n\r?\n/)
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const data = events[index]
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .join('\n')
    if (!data) continue
    try {
      const payload = JSON.parse(data) as Record<string, unknown>
      if (payload.error) throw new Error(`OCR MCP 錯誤：${JSON.stringify(payload.error)}`)
      if (payload.id === expectedId || payload.result) return payload
    } catch {
      // 略過心跳或非 JSON 事件
    }
  }
  throw new Error('OCR MCP 回應沒有可解析的結果')
}

async function mcpRequest(
  payload: Record<string, unknown>,
  sessionId?: string,
): Promise<{ payload: Record<string, unknown>; sessionId?: string }> {
  const url = mcpUrl()
  if (!url) throw new Error('未設定 OCR_MCP_URL')
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
  }
  if (sessionId) headers['mcp-session-id'] = sessionId
  if (process.env.OCR_MCP_TOKEN) headers.authorization = `Bearer ${process.env.OCR_MCP_TOKEN}`

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  })
  if (!response.ok) throw new Error(`OCR MCP 服務回應 ${response.status}`)
  const nextSession = response.headers.get('mcp-session-id') ?? sessionId

  if (response.status === 202 || response.headers.get('content-length') === '0') {
    return { payload: {}, sessionId: nextSession }
  }
  return {
    payload: await readMcpResponse(response, Number(payload.id ?? 0)),
    sessionId: nextSession,
  }
}

/** 以 Streamable HTTP 呼叫 PaddleOCR MCP 工具，回傳純文字。 */
export async function ocrImageViaMcp(buffer: Buffer, mime: string): Promise<string> {
  const protocolVersion = process.env.OCR_MCP_PROTOCOL?.trim() || '2024-11-05'
  const initialized = await mcpRequest({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion,
      capabilities: {},
      clientInfo: { name: 'shuge', version: '1.0.0' },
    },
  })

  await mcpRequest(
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    initialized.sessionId,
  )

  const field = process.env.OCR_MCP_ARG_FIELD?.trim() || 'image_base64'
  const tool = process.env.OCR_MCP_TOOL?.trim() || 'paddle_ocr'
  const called = await mcpRequest(
    {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: tool,
        arguments: {
          [field]: buffer.toString('base64'),
          mime_type: mime,
          language: ocrLanguage(),
        },
      },
    },
    initialized.sessionId,
  )

  const result = called.payload.result as Record<string, unknown> | undefined
  if (!result) throw new Error('OCR MCP 沒有回傳結果')
  if (result.isError) throw new Error(`OCR MCP 工具回報錯誤：${ocrTextFromPayload(result)}`)
  const text = ocrTextFromPayload(result)
  if (!text.trim()) throw new Error('OCR MCP 回傳的文字是空的')
  return text.trim()
}

/** 簡易 HTTP OCR：POST 圖片或 PDF，接受 pages/text 兩種回應。 */
async function ocrViaHttp(buffer: Buffer, mime: string): Promise<OcrPage[]> {
  const url = process.env.OCR_HTTP_URL
  if (!url) throw new Error('未設定 OCR_HTTP_URL')
  const headers: Record<string, string> = { 'content-type': mime }
  if (process.env.OCR_HTTP_TOKEN) headers.authorization = `Bearer ${process.env.OCR_HTTP_TOKEN}`
  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: new Uint8Array(buffer),
  })
  if (!response.ok) throw new Error(`OCR 服務回應 ${response.status}`)
  const data = (await response.json()) as { pages?: OcrPage[] } & Record<string, unknown>
  if (Array.isArray(data.pages)) {
    return data.pages
      .filter((page) => typeof page?.text === 'string')
      .map((page, index) => ({ page: page.page ?? index + 1, text: page.text }))
  }
  const text = ocrTextFromPayload(data)
  if (!text.trim()) throw new Error('OCR 服務回傳格式不正確')
  return [{ page: 1, text }]
}

/** 單張圖片 → 純文字（依 OCR_PROVIDER：MCP / HTTP / 內建 Tesseract）。 */
export async function ocrImage(buffer: Buffer, mime: string): Promise<string> {
  const provider = ocrProvider()
  if (provider === 'mcp') return ocrImageViaMcp(buffer, mime)
  if (provider === 'http') {
    const pages = await ocrViaHttp(buffer, mime)
    return pages.map((page) => page.text).join('\n\n')
  }
  return ocrImageViaTesseract(buffer)
}

/** 掃描版 PDF：需要 HTTP OCR 服務支援直接收 PDF；MCP 只處理圖片。 */
export async function ocrPdf(buffer: Buffer): Promise<OcrPage[]> {
  if (!process.env.OCR_HTTP_URL) {
    throw new Error('掃描版 PDF 請改用圖片上傳，或設定 OCR_HTTP_URL 由 OCR 服務處理整份 PDF')
  }
  return ocrViaHttp(buffer, 'application/pdf')
}
