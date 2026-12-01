// 將 seed/*.json（舊 Supabase 匯出）匯入 PostgreSQL
// 用法：DATABASE_URL=... IMPORT_USER_EMAIL=... IMPORT_USER_PASSWORD=... node scripts/import-export.mjs
import { readFile } from 'node:fs/promises'
import pg from 'pg'
import bcrypt from 'bcryptjs'

const { Client } = pg

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) {
  console.error('需要 DATABASE_URL')
  process.exit(1)
}
const email = (process.env.IMPORT_USER_EMAIL || 'admin@local').toLowerCase()
const password = process.env.IMPORT_USER_PASSWORD || 'change-me-now'

async function readSeed(name) {
  try {
    return JSON.parse(await readFile(`seed/${name}.json`, 'utf8'))
  } catch {
    return []
  }
}

const DIM = 384
function fnv1a(value) {
  let hash = 0x811c9dc5
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}
function localEmbedding(text) {
  const vector = new Array(DIM).fill(0)
  const clean = text.toLowerCase().replace(/\s+/g, '')
  for (let i = 0; i < clean.length; i += 1) {
    vector[fnv1a(clean[i]) % DIM] += 1
    if (i + 1 < clean.length) vector[fnv1a(clean.slice(i, i + 2)) % DIM] += 2
  }
  let norm = 0
  for (const value of vector) norm += value * value
  norm = Math.sqrt(norm)
  return norm === 0 ? vector : vector.map((value) => value / norm)
}
function splitChunks(content, size = 600, overlap = 80) {
  const text = content.replace(/\s+/g, ' ').trim()
  if (!text) return []
  if (text.length <= size) return [text]
  const chunks = []
  let cursor = 0
  while (cursor < text.length) {
    let end = Math.min(text.length, cursor + size)
    if (end < text.length) {
      const window = text.slice(Math.max(0, end - 60), end)
      const match = window.search(/[。！？；.!?;\n]/)
      if (match >= 0) end = Math.max(0, end - 60) + match + 1
    }
    const piece = text.slice(cursor, end).trim()
    if (piece) chunks.push(piece)
    if (end >= text.length) break
    cursor = Math.max(end - overlap, cursor + 1)
  }
  return chunks
}
function parsePage(value) {
  const match = String(value ?? '').match(/\d+/)
  return match ? Number(match[0]) : null
}

const books = await readSeed('books')
const pages = await readSeed('book_pages')
const cards = await readSeed('knowledge_cards')
const excerpts = await readSeed('source_excerpts')
const cardSources = await readSeed('card_sources')
const relations = await readSeed('card_relations')
const techniquePoints = await readSeed('technique_points')

const client = new Client({ connectionString: databaseUrl })
await client.connect()
const bookIds = new Set(books.map((book) => book.id))

try {
  await client.query('begin')

  const found = await client.query('select id from users where email = $1', [email])
  let userId = found.rows[0]?.id
  if (!userId) {
    const hash = await bcrypt.hash(password, 10)
    const inserted = await client.query(
      'insert into users(email, password_hash, name) values ($1, $2, $3) returning id',
      [email, hash, '匯入用戶'],
    )
    userId = inserted.rows[0].id
    console.log(`建立登入帳號：${email}`)
  } else {
    console.log(`使用既有帳號：${email}`)
  }

  for (const book of books) {
    await client.query(
      `insert into books(id, user_id, title, author, edition, page_count, toc, status, created_at, updated_at)
       values ($1, $2, $3, $4, $5, $6, $7, 'empty', coalesce($8, now()), coalesce($9, now()))
       on conflict (id) do update set
         user_id = excluded.user_id, title = excluded.title, author = excluded.author,
         edition = excluded.edition, page_count = excluded.page_count, toc = excluded.toc`,
      [
        book.id, userId, book.title, book.author ?? null, book.edition ?? null,
        book.page_count ?? null, book.toc ?? null, book.created_at ?? null, book.updated_at ?? null,
      ],
    )
  }
  console.log(`books: ${books.length}`)

  const groupedPages = new Map()
  for (const page of pages) {
    if (!groupedPages.has(page.book_id)) groupedPages.set(page.book_id, [])
    groupedPages.get(page.book_id).push(page)
  }

  let chapterCount = 0
  let chunkCount = 0
  const chapterByTitle = new Map()
  for (const [bookId, list] of groupedPages) {
    if (!bookIds.has(bookId)) continue
    const groups = new Map()
    for (const page of list.sort((a, b) => (a.page_no ?? 0) - (b.page_no ?? 0))) {
      const title = (page.chapter || '').trim() || '全文'
      if (!groups.has(title)) groups.set(title, [])
      groups.get(title).push(page)
    }
    const ordered = [...groups.entries()].sort(
      ([, a], [, b]) => (a[0]?.page_no ?? 0) - (b[0]?.page_no ?? 0),
    )

    await client.query('delete from chapters where book_id = $1', [bookId])
    let idx = 0
    for (const [title, group] of ordered) {
      const content = group.map((page) => page.text ?? '').filter(Boolean).join('\n\n')
      if (!content.trim()) continue
      const pageNumbers = group.map((page) => page.page_no).filter((value) => typeof value === 'number')
      const inserted = await client.query(
        `insert into chapters(book_id, user_id, idx, title, content, page_start, page_end)
         values ($1, $2, $3, $4, $5, $6, $7) returning id`,
        [
          bookId, userId, idx, title, content,
          pageNumbers.length ? Math.min(...pageNumbers) : null,
          pageNumbers.length ? Math.max(...pageNumbers) : null,
        ],
      )
      const chapterId = inserted.rows[0].id
      chapterByTitle.set(`${bookId}::${title}`, chapterId)
      const pieces = splitChunks(content)
      for (const [chunkIdx, piece] of pieces.entries()) {
        const vector = localEmbedding(piece)
        await client.query(
          `insert into chunks(book_id, user_id, chapter_id, idx, content, embedding)
           values ($1, $2, $3, $4, $5, $6::vector)`,
          [bookId, userId, chapterId, chunkIdx, piece, `[${vector.join(',')}]`],
        )
        chunkCount += 1
      }
      idx += 1
      chapterCount += 1
    }
    await client.query(
      `update books set status = 'ready' where id = $1 and exists (select 1 from chapters where book_id = $1)`,
      [bookId],
    )
  }
  console.log(`chapters: ${chapterCount}, chunks: ${chunkCount}`)

  for (const card of cards) {
    const attributes = card.attributes && typeof card.attributes === 'object' ? card.attributes : {}
    await client.query(
      `insert into knowledge_cards(id, user_id, card_type, name, aliases, body, attributes, chapter_path, created_at, updated_at)
       values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, coalesce($9, now()), coalesce($10, now()))
       on conflict (id) do update set
         user_id = excluded.user_id, card_type = excluded.card_type, name = excluded.name,
         aliases = excluded.aliases, body = excluded.body, attributes = excluded.attributes,
         chapter_path = excluded.chapter_path`,
      [
        card.id, userId, card.card_type, card.name, card.aliases ?? [], card.body ?? null,
        JSON.stringify(attributes), card.chapter_path ?? null,
        card.created_at ?? null, card.updated_at ?? null,
      ],
    )
  }
  console.log(`knowledge_cards: ${cards.length}`)

  let noteCount = 0
  for (const source of excerpts) {
    if (!bookIds.has(source.book_id)) continue
    const chapterKey = `${source.book_id}::${String(source.chapter ?? '').trim()}`
    const chapterId = chapterByTitle.get(chapterKey) ?? null
    await client.query(
      `insert into notes(id, user_id, book_id, chapter_id, quote, body, page, created_at, updated_at)
       values ($1, $2, $3, $4, $5, $6, $7, coalesce($8, now()), coalesce($9, now()))
       on conflict (id) do update set
         user_id = excluded.user_id, book_id = excluded.book_id, chapter_id = excluded.chapter_id,
         quote = excluded.quote, body = excluded.body, page = excluded.page`,
      [
        source.id, userId, source.book_id, chapterId,
        source.original_text ?? '', source.interpretation ?? '',
        parsePage(source.page), source.created_at ?? null, source.updated_at ?? null,
      ],
    )
    noteCount += 1
  }
  console.log(`notes (from source_excerpts): ${noteCount}`)

  let linkCount = 0
  for (const link of cardSources) {
    const result = await client.query(
      `insert into card_note_links(card_id, note_id, user_id)
       select $1, $2, $3
        where exists (select 1 from knowledge_cards where id = $1)
          and exists (select 1 from notes where id = $2)
       on conflict do nothing`,
      [link.card_id, link.source_id, userId],
    )
    linkCount += result.rowCount ?? 0
  }
  console.log(`card_note_links: ${linkCount}`)

  let relationCount = 0
  for (const relation of relations) {
    const result = await client.query(
      `insert into card_relations(id, user_id, from_card_id, relation_type, to_card_id, note, note_id, created_at)
       select $1, $2, $3, $4, $5, $6, $7, coalesce($8, now())
        where exists (select 1 from knowledge_cards where id = $3)
          and exists (select 1 from knowledge_cards where id = $5)
          and ($7::uuid is null or exists (select 1 from notes where id = $7))
       on conflict (id) do nothing`,
      [
        relation.id, userId, relation.from_card_id, relation.relation_type,
        relation.to_card_id, relation.note ?? null, relation.source_id ?? null,
        relation.created_at ?? null,
      ],
    )
    relationCount += result.rowCount ?? 0
  }
  console.log(`card_relations: ${relationCount}`)

  let pointCount = 0
  for (const point of techniquePoints) {
    const result = await client.query(
      `insert into technique_points(
         id, user_id, card_id, acupoint_name, side, seq, detail,
         is_required, addon_condition, original_text, note, created_at, updated_at)
       select $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, coalesce($12, now()), coalesce($13, now())
        where exists (select 1 from knowledge_cards where id = $3)
       on conflict (id) do nothing`,
      [
        point.id, userId, point.card_id, point.acupoint_name, point.side ?? 'both',
        point.seq ?? 1, point.detail ?? null, point.is_required ?? true,
        point.addon_condition ?? null, point.original_text ?? null, point.note ?? null,
        point.created_at ?? null, point.updated_at ?? null,
      ],
    )
    pointCount += result.rowCount ?? 0
  }
  console.log(`technique_points: ${pointCount}`)

  await client.query('commit')
  console.log('import complete')
} catch (error) {
  await client.query('rollback')
  console.error('import failed:', error)
  process.exitCode = 1
} finally {
  await client.end()
}
