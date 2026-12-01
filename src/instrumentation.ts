export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  if (process.env.RUN_MIGRATIONS_ON_BOOT !== 'true') return
  try {
    const { runMigrations } = await import('./lib/migrate')
    await runMigrations()
    console.log('database migrations checked')
  } catch (error) {
    console.error('database migration failed', error)
    throw error
  }
}
