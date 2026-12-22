import { sql, type MigrateUpArgs, type MigrateDownArgs } from '@payloadcms/db-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  const { rows } = await db.run(sql`PRAGMA table_info(stock_movements);`)
  if (!rows.some(({ name }) => name === 'history_deleted_at')) {
    await db.run(sql`ALTER TABLE stock_movements ADD COLUMN history_deleted_at text;`)
  }
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  const { rows } = await db.run(sql`SELECT 1 FROM stock_movements WHERE history_deleted_at IS NOT NULL LIMIT 1;`)
  if (rows.length) throw new Error('Keep this migration to preserve deleted count history preferences.')
  await db.run(sql`ALTER TABLE stock_movements DROP COLUMN history_deleted_at;`)
}
