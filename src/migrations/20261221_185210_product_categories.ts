import { sql, type MigrateDownArgs, type MigrateUpArgs } from '@payloadcms/db-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE IF NOT EXISTS product_categories (
    id text PRIMARY KEY NOT NULL,
    name text NOT NULL,
    identity text NOT NULL,
    archived integer DEFAULT false NOT NULL,
    updated_at text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    created_at text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );`)
  await db.run(sql`CREATE UNIQUE INDEX IF NOT EXISTS product_categories_identity_idx ON product_categories (identity);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS product_categories_updated_at_idx ON product_categories (updated_at);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS product_categories_created_at_idx ON product_categories (created_at);`)

  const products = await db.run(sql`PRAGMA table_info(products);`)
  if (!products.rows.some(({ name }) => name === 'category_id')) {
    await db.run(sql`ALTER TABLE products ADD COLUMN category_id text REFERENCES product_categories(id);`)
  }
  await db.run(sql`CREATE INDEX IF NOT EXISTS products_category_idx ON products (category_id);`)

  const locked = await db.run(sql`PRAGMA table_info(payload_locked_documents_rels);`)
  if (!locked.rows.some(({ name }) => name === 'product_categories_id')) {
    await db.run(sql`ALTER TABLE payload_locked_documents_rels ADD COLUMN product_categories_id text REFERENCES product_categories(id);`)
  }
  await db.run(sql`CREATE INDEX IF NOT EXISTS payload_locked_documents_rels_product_categories_id_idx ON payload_locked_documents_rels (product_categories_id);`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  const { rows } = await db.run(sql`SELECT 1 FROM product_categories LIMIT 1;`)
  if (rows.length) throw new Error('Keep this migration to preserve product categories.')
  await db.run(sql`DROP INDEX IF EXISTS products_category_idx;`)
  await db.run(sql`DROP INDEX IF EXISTS payload_locked_documents_rels_product_categories_id_idx;`)
  await db.run(sql`ALTER TABLE products DROP COLUMN category_id;`)
  await db.run(sql`ALTER TABLE payload_locked_documents_rels DROP COLUMN product_categories_id;`)
  await db.run(sql`DROP TABLE product_categories;`)
}
