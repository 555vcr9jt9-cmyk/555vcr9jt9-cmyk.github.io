import { query } from './db'
import { cosine, embedOne } from './embeddings'
import type { QueryResultRow } from 'pg'

export interface ContextChunk {
  id: number
  content: string
  chapterId: string | null
  chapterTitle: string
  pageStart: number | null
}

interface ChunkRow extends QueryResultRow {
  id: number
  content: string
  embedding: string
  chapter_id: string | null
  chapter_title: string | null
  page_start: number | null
}

function bigrams(text: string) {
  const clean = text.replace(/[\s\p{P}\p{S}]/gu, '')
  const grams = new Set<string>()
  for (let i = 0; i + 1 < clean.length; i += 1) grams.add(clean.slice(i, i + 2))
  return grams
}

function overlapScore(question: Set<string>, content: string) {
  if (question.size === 0) return 0
  const contentGrams = bigrams(content)
  let hit = 0
  for (const gram of question) if (contentGrams.has(gram)) hit += 1
  return hit / question.size
}

export async function retrieveContext(
  userId: string,
  bookId: string,
  question: string,
  limit = 6,
): Promise<ContextChunk[]> {
  const { rows } = await query<ChunkRow>(
    `select c.id, c.content, c.embedding::text as embedding,
            c.chapter_id, ch.title as chapter_title, ch.page_start
       from chunks c
       left join chapters ch on ch.id = c.chapter_id
      where c.user_id = $1 and c.book_id = $2
      limit 2000`,
    [userId, bookId],
  )
  if (rows.length === 0) return []

  const questionVector = await embedOne(question)
  const questionGrams = bigrams(question)

  const scored = rows.map((row) => {
    let vector: number[] = []
    try {
      vector = JSON.parse(row.embedding) as number[]
    } catch {
      vector = []
    }
    const similarity = vector.length === questionVector.length ? cosine(questionVector, vector) : 0
    const overlap = overlapScore(questionGrams, row.content)
    return {
      id: row.id,
      content: row.content,
      chapterId: row.chapter_id,
      chapterTitle: row.chapter_title ?? '',
      pageStart: row.page_start,
      score: similarity * 0.75 + overlap * 0.25,
      overlap,
    }
  })

  const minScore = Number(process.env.RAG_MIN_SCORE ?? '0.12')
  const top = scored
    .sort((a, b) => b.score - a.score)
    .filter((item) => item.score >= minScore)
    .slice(0, limit)

  if (top.length === 0) {
    const keywordOnly = scored
      .filter((item) => item.overlap > 0)
      .sort((a, b) => b.overlap - a.overlap)
      .slice(0, limit)
    if (keywordOnly.length === 0) return []
    return keywordOnly.map(({ score: _score, overlap: _overlap, ...chunk }) => chunk)
  }

  return top.map(({ score: _score, overlap: _overlap, ...chunk }) => chunk)
}
