import { sql, type MigrateDownArgs, type MigrateUpArgs } from '@payloadcms/db-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  if (!(await db.run(sql`PRAGMA table_info(expenses);`)).rows.some(({ name }) => name === 'charge_product_id')) {
    await db.run(sql`ALTER TABLE expenses ADD charge_product_id text REFERENCES products(id);`)
  }
  await db.run(sql`CREATE INDEX IF NOT EXISTS expenses_charge_product_idx ON expenses (charge_product_id);`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  const { rows } = await db.run(sql`SELECT 1 FROM expenses WHERE charge_product_id IS NOT NULL LIMIT 1;`)
  if (rows.length) throw new Error('Keep this migration to preserve product charges.')
  await db.run(sql`DROP INDEX IF EXISTS expenses_charge_product_idx;`)
  await db.run(sql`ALTER TABLE expenses DROP COLUMN charge_product_id;`)
}
