import type { ContextChunk } from './retrieval'

export interface GroundedAnswer {
  answer: string
  citations: number[]
  model: string
  grounded: boolean
}

const REFUSAL = '本書原文中沒有找到足以回答這個問題的內容。'

const SYSTEM_PROMPT = `你是中醫古籍知識庫的閱讀助理，只能依據本次提供的書籍原文回答。
必須遵守：
1. 只使用提供的原文片段，不得引入外部知識、常識補充、推測或杜撰。
2. 原文沒有提到，就回答「本書原文中沒有找到足以回答這個問題的內容。」
3. 每個結論都要用 [片段編號] 標注引用；引用編號只能是提供過的片段編號。
4. 使用繁體中文，回答簡潔，不要編造書名、頁碼或條文。
輸出必須是 JSON：{"answer": string, "citations": number[]}`

function buildContext(contexts: ContextChunk[]) {
  return contexts
    .map((chunk, index) => `[${index + 1}] ${chunk.chapterTitle ? `《${chunk.chapterTitle}》` : ''}${chunk.content}`)
    .join('\n\n')
    .slice(0, 8000)
}

function mockAnswer(question: string, contexts: ContextChunk[]): GroundedAnswer {
  const grams = new Set(question.replace(/[\s\p{P}\p{S}]/gu, '').slice(0, 40))
  let best = contexts[0]
  let bestHit = -1
  for (const chunk of contexts) {
    let hit = 0
    for (const char of new Set(chunk.content)) if (grams.has(char)) hit += 1
    if (hit > bestHit) {
      bestHit = hit
      best = chunk
    }
  }
  const sentences = best.content.split(/(?<=[。！？；])/).slice(0, 2).join('')
  return {
    answer: `根據本書原文：${sentences || best.content.slice(0, 200)}`,
    citations: [best.id],
    model: 'mock',
    grounded: true,
  }
}

function parseJson(text: string) {
  const cleaned = text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
  try {
    return JSON.parse(cleaned) as { answer?: unknown; citations?: unknown }
  } catch {
    return null
  }
}

async function callOpenAi(question: string, contexts: ContextChunk[]): Promise<string> {
  const base = (process.env.LLM_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/$/, '')
  const key = process.env.LLM_API_KEY
  if (!key) throw new Error('缺少 LLM_API_KEY')
  const response = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: process.env.LLM_MODEL ?? 'gpt-4o-mini',
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: `原文片段：\n${buildContext(contexts)}\n\n問題：${question}` },
      ],
    }),
  })
  if (!response.ok) throw new Error(`LLM 回應 ${response.status}`)
  const data = (await response.json()) as { choices?: { message?: { content?: string } }[] }
  return data.choices?.[0]?.message?.content ?? ''
}

async function callAnthropic(question: string, contexts: ContextChunk[]): Promise<string> {
  const base = (process.env.LLM_BASE_URL ?? 'https://api.anthropic.com').replace(/\/$/, '')
  const key = process.env.LLM_API_KEY
  if (!key) throw new Error('缺少 LLM_API_KEY')
  const response = await fetch(`${base}/v1/messages`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: process.env.LLM_MODEL ?? 'claude-3-5-sonnet-latest',
      max_tokens: 800,
      temperature: 0,
      system: SYSTEM_PROMPT,
      messages: [{
        role: 'user',
        content: `原文片段：\n${buildContext(contexts)}\n\n問題：${question}`,
      }],
    }),
  })
  if (!response.ok) throw new Error(`LLM 回應 ${response.status}`)
  const data = (await response.json()) as { content?: { text?: string }[] }
  return data.content?.[0]?.text ?? ''
}

export async function answerFromBook(
  question: string,
  contexts: ContextChunk[],
): Promise<GroundedAnswer> {
  if (contexts.length === 0) {
    return { answer: REFUSAL, citations: [], model: 'none', grounded: false }
  }

  const provider = process.env.LLM_PROVIDER ?? 'mock'
  const model = provider === 'mock'
    ? 'mock'
    : `${provider}:${process.env.LLM_MODEL ?? ''}`

  if (provider === 'mock') return mockAnswer(question, contexts)

  let raw = ''
  try {
    raw = provider === 'anthropic'
      ? await callAnthropic(question, contexts)
      : await callOpenAi(question, contexts)
  } catch (error) {
    console.error('LLM 呼叫失敗，改用原文摘要回覆', error)
    return mockAnswer(question, contexts)
  }

  const parsed = parseJson(raw)
  const answer = typeof parsed?.answer === 'string' ? parsed.answer.trim() : ''
  const rawCitations = Array.isArray(parsed?.citations) ? parsed.citations : []
  const citations = rawCitations
    .map((value) => (typeof value === 'number' ? value : Number(value)))
    .filter((value) => Number.isInteger(value) && value >= 1 && value <= contexts.length)
    .map((value) => contexts[value - 1].id)

  if (!answer) {
    return { answer: REFUSAL, citations: [], model, grounded: false }
  }
  if (citations.length === 0) {
    // 沒有有效引用的回答一律視為可能幻讀，直接拒絕輸出。
    return { answer: REFUSAL, citations: [], model, grounded: false }
  }
  return { answer, citations: [...new Set(citations)], model, grounded: true }
}
