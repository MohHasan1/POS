import { sql, type MigrateDownArgs, type MigrateUpArgs } from '@payloadcms/db-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  const { rows: goalColumns } = await db.run(sql`PRAGMA table_info(savings_goals);`)
  if (!goalColumns.some(({ name }) => name === 'target_set_at')) {
    await db.run(sql`ALTER TABLE savings_goals ADD COLUMN target_set_at text;`)
  }
  const { rows: entryColumns } = await db.run(sql`PRAGMA table_info(savings_entries);`)
  if (!entryColumns.some(({ name }) => name === 'prior_savings')) {
    await db.run(sql`ALTER TABLE savings_entries ADD COLUMN prior_savings integer;`)
  }
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  const { rows } = await db.run(sql`
    SELECT 1 FROM savings_goals WHERE target_set_at IS NOT NULL
    UNION ALL SELECT 1 FROM savings_entries WHERE prior_savings = 1
    LIMIT 1;
  `)
  if (rows.length) throw new Error('Keep this migration to retain partial savings targets and prior savings.')
  await db.run(sql`ALTER TABLE savings_goals DROP COLUMN target_set_at;`)
  await db.run(sql`ALTER TABLE savings_entries DROP COLUMN prior_savings;`)
}
