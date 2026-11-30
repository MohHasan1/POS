import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-sqlite'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.run(sql`CREATE TABLE \`products_stock_units\` (
    \`_order\` integer NOT NULL,
    \`_parent_id\` text NOT NULL,
    \`id\` text PRIMARY KEY NOT NULL,
    \`key\` text NOT NULL,
    \`name\` text NOT NULL,
    \`pieces\` numeric NOT NULL,
    \`buy\` integer DEFAULT false NOT NULL,
    \`sell\` integer DEFAULT false NOT NULL,
    \`price_minor\` numeric,
    \`external_code\` text,
    FOREIGN KEY (\`_parent_id\`) REFERENCES \`products\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`products_stock_units_order_idx\` ON \`products_stock_units\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`products_stock_units_parent_id_idx\` ON \`products_stock_units\` (\`_parent_id\`);`)
  await db.run(sql`CREATE UNIQUE INDEX \`products_stock_units_external_code_idx\` ON \`products_stock_units\` (\`external_code\`);`)
  await db.run(sql`CREATE TABLE \`stock_purchases_items\` (
    \`_order\` integer NOT NULL,
    \`_parent_id\` text NOT NULL,
    \`id\` text PRIMARY KEY NOT NULL,
    \`product_id\` text NOT NULL,
    \`product_name\` text NOT NULL,
    \`sku\` text,
    \`unit_key\` text NOT NULL,
    \`unit_name\` text NOT NULL,
    \`pieces_per_unit\` numeric NOT NULL,
    \`quantity\` numeric NOT NULL,
    \`unit_price_minor\` numeric NOT NULL,
    \`excluded_vat_minor\` numeric NOT NULL,
    FOREIGN KEY (\`product_id\`) REFERENCES \`products\`(\`id\`) ON UPDATE no action ON DELETE set null,
    FOREIGN KEY (\`_parent_id\`) REFERENCES \`stock_purchases\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`stock_purchases_items_order_idx\` ON \`stock_purchases_items\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`stock_purchases_items_parent_id_idx\` ON \`stock_purchases_items\` (\`_parent_id\`);`)
  await db.run(sql`CREATE INDEX \`stock_purchases_items_product_idx\` ON \`stock_purchases_items\` (\`product_id\`);`)
  await db.run(sql`CREATE TABLE \`stock_purchases\` (
    \`id\` text PRIMARY KEY NOT NULL,
    \`number\` text NOT NULL,
    \`posted_at\` text NOT NULL,
    \`supplier_id\` text,
    \`supplier_name\` text,
    \`supplier_date\` text,
    \`reference\` text,
    \`note\` text,
    \`country_code\` text NOT NULL,
    \`currency_code\` text NOT NULL,
    \`currency_minor_unit_digits\` numeric NOT NULL,
    \`time_zone\` text NOT NULL,
    \`total_minor\` numeric NOT NULL,
    \`excluded_vat_minor\` numeric NOT NULL,
    \`direct_payment_account\` text,
    \`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    \`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    FOREIGN KEY (\`supplier_id\`) REFERENCES \`money_people\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE UNIQUE INDEX \`stock_purchases_number_idx\` ON \`stock_purchases\` (\`number\`);`)
  await db.run(sql`CREATE INDEX \`stock_purchases_posted_at_idx\` ON \`stock_purchases\` (\`posted_at\`);`)
  await db.run(sql`CREATE INDEX \`stock_purchases_supplier_idx\` ON \`stock_purchases\` (\`supplier_id\`);`)
  await db.run(sql`CREATE INDEX \`stock_purchases_updated_at_idx\` ON \`stock_purchases\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`stock_purchases_created_at_idx\` ON \`stock_purchases\` (\`created_at\`);`)
  await db.run(sql`CREATE TABLE \`stock_movements_allocations\` (
    \`_order\` integer NOT NULL,
    \`_parent_id\` text NOT NULL,
    \`id\` text PRIMARY KEY NOT NULL,
    \`lot_id\` text NOT NULL,
    \`pieces\` numeric NOT NULL,
    \`cost_minor\` numeric NOT NULL,
    FOREIGN KEY (\`_parent_id\`) REFERENCES \`stock_movements\`(\`id\`) ON UPDATE no action ON DELETE cascade
  );
  `)
  await db.run(sql`CREATE INDEX \`stock_movements_allocations_order_idx\` ON \`stock_movements_allocations\` (\`_order\`);`)
  await db.run(sql`CREATE INDEX \`stock_movements_allocations_parent_id_idx\` ON \`stock_movements_allocations\` (\`_parent_id\`);`)
  await db.run(sql`CREATE TABLE \`stock_movements\` (
    \`id\` text PRIMARY KEY NOT NULL,
    \`product_id\` text NOT NULL,
    \`sequence\` numeric NOT NULL,
    \`kind\` text NOT NULL,
    \`posted_at\` text NOT NULL,
    \`quantity_pieces\` numeric NOT NULL,
    \`balance_pieces\` numeric NOT NULL,
    \`cost_minor\` numeric NOT NULL,
    \`remaining_pieces\` numeric NOT NULL,
    \`remaining_cost_minor\` numeric NOT NULL,
    \`estimated_pieces\` numeric,
    \`note\` text,
    \`person_id\` text,
    \`person_name\` text,
    \`purchase_id\` text,
    \`invoice_id\` text,
    \`updated_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    \`created_at\` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
    FOREIGN KEY (\`product_id\`) REFERENCES \`products\`(\`id\`) ON UPDATE no action ON DELETE set null,
    FOREIGN KEY (\`person_id\`) REFERENCES \`money_people\`(\`id\`) ON UPDATE no action ON DELETE set null,
    FOREIGN KEY (\`purchase_id\`) REFERENCES \`stock_purchases\`(\`id\`) ON UPDATE no action ON DELETE set null,
    FOREIGN KEY (\`invoice_id\`) REFERENCES \`invoices\`(\`id\`) ON UPDATE no action ON DELETE set null
  );
  `)
  await db.run(sql`CREATE INDEX \`stock_movements_product_idx\` ON \`stock_movements\` (\`product_id\`);`)
  await db.run(sql`CREATE INDEX \`stock_movements_posted_at_idx\` ON \`stock_movements\` (\`posted_at\`);`)
  await db.run(sql`CREATE INDEX \`stock_movements_remaining_pieces_idx\` ON \`stock_movements\` (\`remaining_pieces\`);`)
  await db.run(sql`CREATE INDEX \`stock_movements_person_idx\` ON \`stock_movements\` (\`person_id\`);`)
  await db.run(sql`CREATE INDEX \`stock_movements_purchase_idx\` ON \`stock_movements\` (\`purchase_id\`);`)
  await db.run(sql`CREATE INDEX \`stock_movements_invoice_idx\` ON \`stock_movements\` (\`invoice_id\`);`)
  await db.run(sql`CREATE INDEX \`stock_movements_updated_at_idx\` ON \`stock_movements\` (\`updated_at\`);`)
  await db.run(sql`CREATE INDEX \`stock_movements_created_at_idx\` ON \`stock_movements\` (\`created_at\`);`)
  await db.run(sql`CREATE UNIQUE INDEX \`product_sequence_idx\` ON \`stock_movements\` (\`product_id\`,\`sequence\`);`)
  await db.run(sql`ALTER TABLE \`products\` ADD \`track_stock\` integer DEFAULT false;`)
  await db.run(sql`ALTER TABLE \`products\` ADD \`stock_on_hand\` numeric;`)
  await db.run(sql`ALTER TABLE \`products\` ADD \`stock_revision\` numeric;`)
  await db.run(sql`ALTER TABLE \`products\` ADD \`last_stock_unit_cost_minor\` numeric;`)
  await db.run(sql`ALTER TABLE \`products\` ADD \`low_stock_threshold\` numeric;`)
  await db.run(sql`CREATE INDEX \`products_track_stock_idx\` ON \`products\` (\`track_stock\`);`)
  await db.run(sql`CREATE INDEX \`products_stock_on_hand_idx\` ON \`products\` (\`stock_on_hand\`);`)
  await db.run(sql`ALTER TABLE \`invoices_items\` ADD \`stock_unit_key\` text;`)
  await db.run(sql`ALTER TABLE \`invoices_items\` ADD \`stock_unit_name\` text;`)
  await db.run(sql`ALTER TABLE \`invoices_items\` ADD \`stock_pieces_per_unit\` numeric;`)
  await db.run(sql`ALTER TABLE \`invoices_items\` ADD \`stock_pieces\` numeric;`)
  await db.run(sql`ALTER TABLE \`invoices_items\` ADD \`stock_posted\` integer;`)
  await db.run(sql`ALTER TABLE \`invoices_items\` ADD \`stock_estimated\` integer;`)
  await db.run(sql`ALTER TABLE \`invoices\` ADD \`customer_person_id\` text REFERENCES money_people(id) ON UPDATE NO ACTION ON DELETE SET NULL;`)
  await db.run(sql`ALTER TABLE \`invoices\` ADD \`customer_snapshot_name\` text;`)
  await db.run(sql`CREATE INDEX \`invoices_customer_person_idx\` ON \`invoices\` (\`customer_person_id\`);`)
  await db.run(sql`ALTER TABLE \`money_accounts\` ADD \`stock_purchase_id\` text REFERENCES stock_purchases(id) ON UPDATE NO ACTION ON DELETE SET NULL;`)
  await db.run(sql`CREATE UNIQUE INDEX \`money_accounts_stock_purchase_idx\` ON \`money_accounts\` (\`stock_purchase_id\`);`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`stock_purchases_id\` text REFERENCES stock_purchases(id) ON UPDATE NO ACTION ON DELETE CASCADE;`)
  await db.run(sql`ALTER TABLE \`payload_locked_documents_rels\` ADD \`stock_movements_id\` text REFERENCES stock_movements(id) ON UPDATE NO ACTION ON DELETE CASCADE;`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_stock_purchases_id_idx\` ON \`payload_locked_documents_rels\` (\`stock_purchases_id\`);`)
  await db.run(sql`CREATE INDEX \`payload_locked_documents_rels_stock_movements_id_idx\` ON \`payload_locked_documents_rels\` (\`stock_movements_id\`);`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  const result = await db.run(sql`SELECT 1 FROM stock_movements
    UNION ALL SELECT 1 FROM stock_purchases
    UNION ALL SELECT 1 FROM products_stock_units
    UNION ALL SELECT 1 FROM invoices WHERE customer_person_id IS NOT NULL LIMIT 1`)
  if (result.rows.length) throw new Error('Restore a pre-upgrade backup to remove stock management after it has been used.')
  await db.run(sql`DROP INDEX payload_locked_documents_rels_stock_movements_id_idx;`)
  await db.run(sql`DROP INDEX payload_locked_documents_rels_stock_purchases_id_idx;`)
  await db.run(sql`DROP INDEX money_accounts_stock_purchase_idx;`)
  await db.run(sql`DROP INDEX invoices_customer_person_idx;`)
  await db.run(sql`DROP INDEX products_track_stock_idx;`)
  await db.run(sql`DROP INDEX products_stock_on_hand_idx;`)
  await db.run(sql`ALTER TABLE payload_locked_documents_rels DROP COLUMN stock_movements_id;`)
  await db.run(sql`ALTER TABLE payload_locked_documents_rels DROP COLUMN stock_purchases_id;`)
  await db.run(sql`ALTER TABLE money_accounts DROP COLUMN stock_purchase_id;`)
  await db.run(sql`ALTER TABLE invoices DROP COLUMN customer_person_id;`)
  await db.run(sql`ALTER TABLE invoices DROP COLUMN customer_snapshot_name;`)
  await db.run(sql`ALTER TABLE invoices_items DROP COLUMN stock_unit_key;`)
  await db.run(sql`ALTER TABLE invoices_items DROP COLUMN stock_unit_name;`)
  await db.run(sql`ALTER TABLE invoices_items DROP COLUMN stock_pieces_per_unit;`)
  await db.run(sql`ALTER TABLE invoices_items DROP COLUMN stock_pieces;`)
  await db.run(sql`ALTER TABLE invoices_items DROP COLUMN stock_posted;`)
  await db.run(sql`ALTER TABLE invoices_items DROP COLUMN stock_estimated;`)
  await db.run(sql`ALTER TABLE products DROP COLUMN track_stock;`)
  await db.run(sql`ALTER TABLE products DROP COLUMN stock_on_hand;`)
  await db.run(sql`ALTER TABLE products DROP COLUMN stock_revision;`)
  await db.run(sql`ALTER TABLE products DROP COLUMN last_stock_unit_cost_minor;`)
  await db.run(sql`ALTER TABLE products DROP COLUMN low_stock_threshold;`)
  await db.run(sql`DROP TABLE stock_movements_allocations;`)
  await db.run(sql`DROP TABLE stock_movements;`)
  await db.run(sql`DROP TABLE stock_purchases_items;`)
  await db.run(sql`DROP TABLE stock_purchases;`)
  await db.run(sql`DROP TABLE products_stock_units;`)
}
