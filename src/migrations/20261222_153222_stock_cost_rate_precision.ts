import { sql, type MigrateDownArgs, type MigrateUpArgs } from '@payloadcms/db-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  const units = await db.run(sql`PRAGMA table_info(products_stock_units);`)
  if (!units.rows.some(({ name }) => name === 'fallback_cost_subminor')) {
    await db.run(sql`ALTER TABLE products_stock_units ADD COLUMN fallback_cost_subminor numeric;`)
  }
  if (!units.rows.some(({ name }) => name === 'custom_buying_price_subminor')) {
    await db.run(sql`ALTER TABLE products_stock_units ADD COLUMN custom_buying_price_subminor numeric;`)
  }
  const corrections = await db.run(sql`PRAGMA table_info(stock_cost_corrections);`)
  if (!corrections.rows.some(({ name }) => name === 'unit_cost_subminor')) {
    await db.run(sql`ALTER TABLE stock_cost_corrections ADD COLUMN unit_cost_subminor numeric;`)
  }
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  const { rows } = await db.run(sql`SELECT 1 FROM products_stock_units
    WHERE fallback_cost_subminor IS NOT NULL OR custom_buying_price_subminor IS NOT NULL
    UNION ALL SELECT 1 FROM stock_cost_corrections WHERE unit_cost_subminor IS NOT NULL LIMIT 1;`)
  if (rows.length) throw new Error('Keep this migration to preserve precise stock buying costs.')
  await db.run(sql`ALTER TABLE products_stock_units DROP COLUMN fallback_cost_subminor;`)
  await db.run(sql`ALTER TABLE products_stock_units DROP COLUMN custom_buying_price_subminor;`)
  await db.run(sql`ALTER TABLE stock_cost_corrections DROP COLUMN unit_cost_subminor;`)
}
