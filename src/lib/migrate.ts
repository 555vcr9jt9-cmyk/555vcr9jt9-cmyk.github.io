import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { pool } from './db'

/**
 * 啟動時自動套用 db/migrations；Docker 部署可設 RUN_MIGRATIONS_ON_BOOT=true。
 * 單一實例 MVP 可接受；多副本時請改成獨立的 migration job。
 */
export async function runMigrations() {
  const dir = path.join(process.cwd(), 'db', 'migrations')
  const files = (await readdir(dir)).filter((name) => name.endsWith('.sql')).sort()
  await pool.query(`
    create table if not exists schema_migrations (
      name text primary key,
      applied_at timestamptz not null default now()
    )
  `)
  for (const file of files) {
    const { rows } = await pool.query('select 1 from schema_migrations where name = $1', [file])
    if (rows.length > 0) continue
    const sql = await readFile(path.join(dir, file), 'utf8')
    const client = await pool.connect()
    try {
      await client.query('begin')
      await client.query(sql)
      await client.query('insert into schema_migrations(name) values ($1)', [file])
      await client.query('commit')
      console.log(`migration applied: ${file}`)
    } catch (error) {
      await client.query('rollback')
      throw error
    } finally {
      client.release()
    }
  }
}
