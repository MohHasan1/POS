import { sql, type MigrateDownArgs, type MigrateUpArgs } from '@payloadcms/db-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  const { rows } = await db.run(sql`PRAGMA table_info('cash_ledger');`)
  if (!rows.some(({ name }) => name === 'shift_override')) {
    await db.run(sql`ALTER TABLE cash_ledger ADD COLUMN shift_override text;`)
  }
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  const { rows } = await db.run(sql`SELECT 1 FROM cash_ledger WHERE shift_override IS NOT NULL LIMIT 1;`)
  if (rows.length) throw new Error('Keep this migration to retain existing cash shift corrections.')
  await db.run(sql`ALTER TABLE cash_ledger DROP COLUMN shift_override;`)
}
