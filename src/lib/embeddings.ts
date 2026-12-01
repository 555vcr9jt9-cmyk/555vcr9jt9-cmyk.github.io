export const EMBEDDING_DIM = 384

function fnv1a(value: string) {
  let hash = 0x811c9dc5
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/**
 * 無外部 Key 時的本地嵌入：中文以單字＋雙字詞雜湊到固定維度。
 * 只用於離線開發；正式環境請設 EMBEDDING_BASE_URL / EMBEDDING_API_KEY 換成真實模型。
 */
export function localEmbedding(text: string): number[] {
  const vector = new Array<number>(EMBEDDING_DIM).fill(0)
  const clean = text.toLowerCase().replace(/\s+/g, '')
  if (!clean) return vector
  for (let i = 0; i < clean.length; i += 1) {
    vector[fnv1a(clean[i]) % EMBEDDING_DIM] += 1
    if (i + 1 < clean.length) {
      vector[fnv1a(clean.slice(i, i + 2)) % EMBEDDING_DIM] += 2
    }
  }
  let norm = 0
  for (const value of vector) norm += value * value
  norm = Math.sqrt(norm)
  if (norm === 0) return vector
  return vector.map((value) => value / norm)
}

async function remoteEmbedding(texts: string[]): Promise<number[][]> {
  const base = process.env.EMBEDDING_BASE_URL
  const key = process.env.EMBEDDING_API_KEY
  const model = process.env.EMBEDDING_MODEL
  if (!base || !key || !model) throw new Error('嵌入模型設定不完整')
  const response = await fetch(`${base.replace(/\/$/, '')}/embeddings`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, input: texts }),
  })
  if (!response.ok) throw new Error(`嵌入模型回應 ${response.status}`)
  const data = (await response.json()) as { data?: { embedding: number[] }[] }
  const vectors = (data.data ?? []).map((item) => item.embedding)
  if (vectors.length !== texts.length) throw new Error('嵌入模型回傳數量不符')
  for (const vector of vectors) {
    if (vector.length !== EMBEDDING_DIM) {
      throw new Error(`嵌入維度必須是 ${EMBEDDING_DIM}，目前是 ${vector.length}`)
    }
  }
  return vectors
}

export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return []
  if (process.env.EMBEDDING_BASE_URL && process.env.EMBEDDING_API_KEY) {
    return remoteEmbedding(texts)
  }
  return texts.map(localEmbedding)
}

export async function embedOne(text: string): Promise<number[]> {
  const [vector] = await embedTexts([text])
  return vector
}

export function cosine(a: number[], b: number[]) {
  let dot = 0
  let normA = 0
  let normB = 0
  const length = Math.min(a.length, b.length)
  for (let i = 0; i < length; i += 1) {
    dot += a[i] * b[i]
    normA += a[i] * a[i]
    normB += b[i] * b[i]
  }
  if (normA === 0 || normB === 0) return 0
  return dot / (Math.sqrt(normA) * Math.sqrt(normB))
}
