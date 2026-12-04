import { sql, type MigrateDownArgs, type MigrateUpArgs } from '@payloadcms/db-sqlite'

const reviewColumns = {
  review_request_id: 'text',
  review_confirmed_at: 'text',
  review_expected_cash_minor: 'numeric',
  review_expected_bank_minor: 'numeric',
  review_actual_cash_minor: 'numeric',
  review_actual_bank_minor: 'numeric',
  review_note: 'text',
}

export async function up({ db }: MigrateUpArgs): Promise<void> {
  const { rows } = await db.run(sql`PRAGMA table_info('cash_closings');`)
  const existing = new Set(rows.map(({ name }) => name))
  for (const [column, type] of Object.entries(reviewColumns)) {
    if (!existing.has(column)) {
      await db.run(sql`ALTER TABLE cash_closings ADD COLUMN ${sql.identifier(column)} ${sql.raw(type)};`)
    }
  }
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  for (const column of Object.keys(reviewColumns)) {
    await db.run(sql`ALTER TABLE cash_closings DROP COLUMN ${sql.identifier(column)};`)
  }
}
