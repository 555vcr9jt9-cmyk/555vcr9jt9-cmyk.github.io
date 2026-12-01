import { z } from 'zod'
import { apiUser, fail, json, readJson } from '@/lib/http'
import { getOwnedBook } from '@/lib/books'
import { query } from '@/lib/db'
import { retrieveContext } from '@/lib/retrieval'
import { answerFromBook } from '@/lib/llm'
import { consumeQuota } from '@/lib/quota'

export const runtime = 'nodejs'
export const maxDuration = 120

const schema = z.object({
  bookId: z.string().uuid(),
  question: z.string().trim().min(2, '問題太短').max(500, '問題太長'),
})

export async function POST(request: Request) {
  try {
    const user = await apiUser()
    const input = schema.parse(await readJson(request))
    await getOwnedBook(user.id, input.bookId)
    await consumeQuota(user.id, 'ask', input.bookId)

    const contexts = await retrieveContext(user.id, input.bookId, input.question, 6)
    const result = await answerFromBook(input.question, contexts)
    const cited = contexts.filter((chunk) => result.citations.includes(chunk.id))

    await query(
      `insert into llm_runs(user_id, book_id, question, answer, citations, model, grounded)
       values ($1, $2, $3, $4, $5::jsonb, $6, $7)`,
      [
        user.id,
        input.bookId,
        input.question,
        result.answer,
        JSON.stringify(cited.map((chunk) => chunk.id)),
        result.model,
        result.grounded,
      ],
    )

    return json({
      answer: result.answer,
      grounded: result.grounded,
      model: result.model,
      citations: cited.map((chunk) => ({
        id: chunk.id,
        chapterId: chunk.chapterId,
        chapterTitle: chunk.chapterTitle,
        pageStart: chunk.pageStart,
        snippet: chunk.content.slice(0, 160),
      })),
    })
  } catch (error) {
    if (error instanceof z.ZodError) return json({ error: error.issues[0]?.message ?? '資料格式錯誤' }, 400)
    return fail(error)
  }
}
