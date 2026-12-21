import { sql, type MigrateDownArgs, type MigrateUpArgs } from '@payloadcms/db-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  const { rows } = await db.run(sql`PRAGMA table_info(products);`)
  if (!rows.some(({ name }) => name === 'internal_info')) {
    await db.run(sql`ALTER TABLE products ADD COLUMN internal_info text;`)
  }
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  const { rows } = await db.run(sql`SELECT 1 FROM products WHERE internal_info IS NOT NULL LIMIT 1;`)
  if (rows.length) throw new Error('Keep this migration to preserve internal product information.')
  await db.run(sql`ALTER TABLE products DROP COLUMN internal_info;`)
}
