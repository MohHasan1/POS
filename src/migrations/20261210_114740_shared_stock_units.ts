import { sql, type MigrateDownArgs, type MigrateUpArgs } from '@payloadcms/db-sqlite'
import { randomUUID } from 'node:crypto'

import { pieceDefinition, stockUnitDefinitionIdentity } from '@/lib/stock-unit-definitions'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE IF NOT EXISTS \`stock_unit_definitions\` (
    \`id\` text PRIMARY KEY NOT NULL,
    \`name\` text NOT NULL,
    \`pieces\` numeric NOT NULL,
    \`identity\` text NOT NULL,
    \`archived\` integer DEFAULT false NOT NULL,
    \`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    \`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX IF NOT EXISTS \`stock_unit_definitions_identity_idx\` ON \`stock_unit_definitions\` (\`identity\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`stock_unit_definitions_updated_at_idx\` ON \`stock_unit_definitions\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS \`stock_unit_definitions_created_at_idx\` ON \`stock_unit_definitions\` (\`created_at\`);`)
  const { rows: unitColumns } = await db.run(sql`PRAGMA table_info('products_stock_units');`)
  const columns = new Set(unitColumns.map(({ name }) => name))
  if (!columns.has('definition_id')) {
    await db.run(sql`ALTER TABLE products_stock_units ADD COLUMN definition_id text REFERENCES stock_unit_definitions(id);`)
  }
  if (!columns.has('custom_buying_price_minor')) {
    await db.run(sql`ALTER TABLE products_stock_units ADD COLUMN custom_buying_price_minor numeric;`)
  }
  if (!columns.has('use_custom_buying_price')) {
    await db.run(sql`ALTER TABLE products_stock_units ADD COLUMN use_custom_buying_price integer;`)
  }
  await db.run(sql`CREATE INDEX IF NOT EXISTS products_stock_units_definition_idx ON products_stock_units (definition_id);`)

  const { rows: lockedColumns } = await db.run(sql`PRAGMA table_info('payload_locked_documents_rels');`)
  if (!lockedColumns.some(({ name }) => name === 'stock_unit_definitions_id')) {
    await db.run(sql`ALTER TABLE payload_locked_documents_rels ADD COLUMN stock_unit_definitions_id text REFERENCES stock_unit_definitions(id);`)
  }
  await db.run(sql`CREATE INDEX IF NOT EXISTS payload_locked_documents_rels_stock_unit_definitions_id_idx ON payload_locked_documents_rels (stock_unit_definitions_id);`)

  const pieceIdentity = stockUnitDefinitionIdentity(pieceDefinition.name, pieceDefinition.pieces)
  await db.run(sql`
    INSERT INTO stock_unit_definitions (id, name, pieces, identity)
    VALUES (${pieceDefinition.id}, ${pieceDefinition.name}, ${pieceDefinition.pieces}, ${pieceIdentity})
    ON CONFLICT (identity) DO NOTHING;
  `)
  const { rows: definitions } = await db.run(sql`SELECT id, identity FROM stock_unit_definitions;`)
  const byIdentity = new Map(definitions.map(({ id, identity }) => [String(identity), String(id)]))
  const { rows: legacyUnits } = await db.run(sql`
    SELECT DISTINCT name, pieces FROM products_stock_units
    WHERE definition_id IS NULL
    ORDER BY name, pieces;
  `)
  for (const unit of legacyUnits) {
    const name = String(unit.name)
    const pieces = Number(unit.pieces)
    const identity = stockUnitDefinitionIdentity(name, pieces)
    let id = byIdentity.get(identity)
    if (!id) {
      id = randomUUID()
      await db.run(sql`
        INSERT INTO stock_unit_definitions (id, name, pieces, identity)
        VALUES (${id}, ${name.trim()}, ${pieces}, ${identity});
      `)
      byIdentity.set(identity, id)
    }
    await db.run(sql`
      UPDATE products_stock_units SET definition_id = ${id}
      WHERE definition_id IS NULL AND name = ${name} AND pieces = ${pieces};
    `)
  }
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  const { rows } = await db.run(sql`
    SELECT 1 FROM stock_unit_definitions WHERE id <> ${pieceDefinition.id}
    UNION ALL
    SELECT 1 FROM products_stock_units WHERE custom_buying_price_minor IS NOT NULL
    LIMIT 1;
  `)
  if (rows.length) throw new Error('Keep this migration to retain shared units and custom buying prices.')
  await db.run(sql`DROP INDEX payload_locked_documents_rels_stock_unit_definitions_id_idx;`)
  await db.run(sql`ALTER TABLE payload_locked_documents_rels DROP COLUMN stock_unit_definitions_id;`)
  await db.run(sql`DROP INDEX products_stock_units_definition_idx;`)
  await db.run(sql`ALTER TABLE products_stock_units DROP COLUMN definition_id;`)
  await db.run(sql`ALTER TABLE products_stock_units DROP COLUMN custom_buying_price_minor;`)
  await db.run(sql`ALTER TABLE products_stock_units DROP COLUMN use_custom_buying_price;`)
  await db.run(sql`DROP TABLE stock_unit_definitions;`)
}
