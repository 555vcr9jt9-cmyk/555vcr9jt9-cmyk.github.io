import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import pg from 'pg'

const { Client } = pg

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) {
  console.error('DATABASE_URL is required')
  process.exit(1)
}

const dir = path.join(process.cwd(), 'db', 'migrations')
const files = (await readdir(dir)).filter((name) => name.endsWith('.sql')).sort()

const client = new Client({ connectionString: databaseUrl })
await client.connect()
await client.query(`
  create table if not exists schema_migrations (
    name text primary key,
    applied_at timestamptz not null default now()
  )
`)

for (const file of files) {
  const { rows } = await client.query('select 1 from schema_migrations where name = $1', [file])
  if (rows.length > 0) {
    console.log(`skip ${file}`)
    continue
  }
  const sql = await readFile(path.join(dir, file), 'utf8')
  console.log(`apply ${file}`)
  await client.query('begin')
  try {
    await client.query(sql)
    await client.query('insert into schema_migrations(name) values ($1)', [file])
    await client.query('commit')
  } catch (error) {
    await client.query('rollback')
    console.error(`failed ${file}:`, error)
    process.exit(1)
  }
}

await client.end()
console.log('migrations complete')
