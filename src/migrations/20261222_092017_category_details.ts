import { sql, type MigrateDownArgs, type MigrateUpArgs } from '@payloadcms/db-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  const { rows } = await db.run(sql`PRAGMA table_info(product_categories);`)
  if (!rows.some(({ name }) => name === 'code')) {
    await db.run(sql`ALTER TABLE product_categories ADD COLUMN code text;`)
  }
  if (!rows.some(({ name }) => name === 'description')) {
    await db.run(sql`ALTER TABLE product_categories ADD COLUMN description text;`)
  }
  await db.run(sql`CREATE UNIQUE INDEX IF NOT EXISTS product_categories_code_idx ON product_categories (code);`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  const { rows } = await db.run(sql`SELECT 1 FROM product_categories WHERE code IS NOT NULL OR description IS NOT NULL LIMIT 1;`)
  if (rows.length) throw new Error('Keep this migration to preserve category details.')
  await db.run(sql`DROP INDEX IF EXISTS product_categories_code_idx;`)
  await db.run(sql`ALTER TABLE product_categories DROP COLUMN code;`)
  await db.run(sql`ALTER TABLE product_categories DROP COLUMN description;`)
}
