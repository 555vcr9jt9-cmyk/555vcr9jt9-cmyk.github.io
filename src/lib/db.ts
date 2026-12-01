import { Pool, type PoolClient, type QueryResultRow } from 'pg'

const globalForDb = globalThis as unknown as { kbPool?: Pool }

export const pool = globalForDb.kbPool ?? new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
})

if (process.env.NODE_ENV !== 'production') {
  globalForDb.kbPool = pool
}

export function query<T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []) {
  return pool.query<T>(text, params)
}

export async function tx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('begin')
    const result = await fn(client)
    await client.query('commit')
    return result
  } catch (error) {
    await client.query('rollback')
    throw error
  } finally {
    client.release()
  }
}
