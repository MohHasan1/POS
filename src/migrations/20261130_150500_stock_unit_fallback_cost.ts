import { sql, type MigrateDownArgs, type MigrateUpArgs } from '@payloadcms/db-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  const { rows } = await db.run(sql`PRAGMA table_info('products_stock_units');`)
  if (!rows.some((row) => row.name === 'fallback_cost_minor')) {
    await db.run(sql`ALTER TABLE products_stock_units ADD COLUMN fallback_cost_minor numeric;`)
  }

  await db.run(sql`
    UPDATE products_stock_units AS unit
    SET fallback_cost_minor = unit.pieces * (
      SELECT product.unit_cost_minor FROM products AS product WHERE product.id = unit._parent_id
    )
    WHERE unit.fallback_cost_minor IS NULL
      AND EXISTS (
        SELECT 1 FROM products AS product
        WHERE product.id = unit._parent_id AND product.track_stock = 1 AND product.unit_cost_minor > 0
      );
  `)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.run(sql`ALTER TABLE products_stock_units DROP COLUMN fallback_cost_minor;`)
}
