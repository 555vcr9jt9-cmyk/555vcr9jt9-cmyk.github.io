// 從舊 Supabase 匯出公開資料表到 seed/*.json
// 用法：SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/export-supabase.mjs
import { mkdir, writeFile } from 'node:fs/promises'

const url = process.env.SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) {
  console.error('需要 SUPABASE_URL 與 SUPABASE_SERVICE_ROLE_KEY')
  process.exit(1)
}

const tables = [
  'books',
  'book_pages',
  'book_outline',
  'knowledge_cards',
  'source_excerpts',
  'card_sources',
  'card_relations',
  'technique_points',
]

await mkdir('seed', { recursive: true })

for (const table of tables) {
  const rows = []
  const size = 1000
  let from = 0
  for (;;) {
    const response = await fetch(`${url}/rest/v1/${table}?select=*`, {
      headers: {
        apikey: key,
        authorization: `Bearer ${key}`,
        Range: `${from}-${from + size - 1}`,
      },
    })
    if (!response.ok) {
      console.error(`${table}: HTTP ${response.status} ${await response.text()}`)
      process.exit(1)
    }
    const batch = await response.json()
    rows.push(...batch)
    if (batch.length < size) break
    from += size
  }
  await writeFile(`seed/${table}.json`, JSON.stringify(rows, null, 2))
  console.log(`${table}: ${rows.length}`)
}

console.log('export complete → seed/*.json')
