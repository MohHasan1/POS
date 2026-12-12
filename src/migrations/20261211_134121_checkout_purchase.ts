import { sql, type MigrateDownArgs, type MigrateUpArgs } from '@payloadcms/db-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  const { rows: items } = await db.run(sql`PRAGMA table_info('stock_purchases_items');`)
  if (!items.some(({ name }) => name === 'line_total_minor')) {
    await db.run(sql`ALTER TABLE stock_purchases_items ADD COLUMN line_total_minor numeric;`)
  }
  const { rows: purchases } = await db.run(sql`PRAGMA table_info('stock_purchases');`)
  if (!purchases.some(({ name }) => name === 'checkout_invoice_id')) {
    await db.run(sql`ALTER TABLE stock_purchases ADD COLUMN checkout_invoice_id text REFERENCES invoices(id) ON DELETE SET NULL;`)
  }
  await db.run(sql`CREATE UNIQUE INDEX IF NOT EXISTS stock_purchases_checkout_invoice_idx ON stock_purchases (checkout_invoice_id);`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  const { rows } = await db.run(sql`
    SELECT 1 FROM stock_purchases WHERE checkout_invoice_id IS NOT NULL
    UNION ALL
    SELECT 1 FROM stock_purchases_items WHERE line_total_minor IS NOT NULL
    LIMIT 1;
  `)
  if (rows.length) throw new Error('Keep this migration to retain the recorded checkout purchases and exact totals.')
  await db.run(sql`DROP INDEX stock_purchases_checkout_invoice_idx;`)
  await db.run(sql`ALTER TABLE stock_purchases DROP COLUMN checkout_invoice_id;`)
  await db.run(sql`ALTER TABLE stock_purchases_items DROP COLUMN line_total_minor;`)
}
