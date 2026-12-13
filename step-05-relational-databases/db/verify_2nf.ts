import { neon } from '@neondatabase/serverless';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getDbUrl(): string {
  if (process.env.NEON_DATABASE_URL) return process.env.NEON_DATABASE_URL;
  const devVarsPath = path.resolve(__dirname, '..', '.dev.vars');
  if (fs.existsSync(devVarsPath)) {
    const lines = fs.readFileSync(devVarsPath, 'utf-8').split('\n');
    for (const line of lines) {
      const match = line.match(/^NEON_DATABASE_URL=["']?(.*?)["']?$/);
      if (match) return match[1];
    }
  }
  throw new Error('NEON_DATABASE_URL not found');
}

async function verify2NF() {
  const sql = neon(getDbUrl());

  console.log('=== 2NF VERIFICATION ===\n');

  // 1. Check table existence
  const tables = await sql`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'staging' AND table_name LIKE '%_2nf'
    ORDER BY table_name;
  `;
  console.log('1. 2NF Tables created:', tables.map(t => t.table_name).join(', '));
  console.log('   Expected 4 tables:', tables.length === 4 ? '✅' : '❌');

  // 2. Check row counts
  const counts = await sql`
    SELECT 'customers_2nf' AS table_name, COUNT(*) AS row_count FROM staging.customers_2nf
    UNION ALL
    SELECT 'products_2nf', COUNT(*) FROM staging.products_2nf
    UNION ALL
    SELECT 'orders_2nf', COUNT(*) FROM staging.orders_2nf
    UNION ALL
    SELECT 'order_lines_2nf', COUNT(*) FROM staging.order_lines_2nf;
  `;
  console.log('\n2. Row counts:');
  for (const r of counts) {
    console.log(`   ${r.table_name}: ${r.row_count}`);
  }

  // 3. Check customer data uniqueness and completeness
  const customers = await sql`SELECT * FROM staging.customers_2nf ORDER BY customer_id`;
  console.log(`\n3. Unique customers: ${customers.length} (Expected 6: CUST-101 to CUST-106)`);
  customers.forEach(c => console.log(`   ${c.customer_id}: ${c.customer_name} (${c.customer_email}, ${c.customer_city})`));

  // 4. Check product data uniqueness and completeness
  const products = await sql`SELECT * FROM staging.products_2nf ORDER BY product_id`;
  console.log(`\n4. Unique products: ${products.length} (Expected 7: PROD-201 to PROD-207)`);
  products.forEach(p => console.log(`   ${p.product_id}: ${p.product_name} [${p.product_category}] - $${p.unit_price}`));

  // 5. Check foreign key referential integrity
  // All orders must reference existing customers
  const orphanOrders = await sql`
    SELECT o.order_id, o.customer_id
    FROM staging.orders_2nf o
    LEFT JOIN staging.customers_2nf c ON o.customer_id = c.customer_id
    WHERE c.customer_id IS NULL;
  `;
  console.log('\n5. FK Check - Orphan orders (missing customer):', orphanOrders.length, orphanOrders.length === 0 ? '✅' : '❌');

  // All order lines must reference existing orders and products
  const orphanLines = await sql`
    SELECT ol.order_id, ol.product_id
    FROM staging.order_lines_2nf ol
    LEFT JOIN staging.orders_2nf o ON ol.order_id = o.order_id
    LEFT JOIN staging.products_2nf p ON ol.product_id = p.product_id
    WHERE o.order_id IS NULL OR p.product_id IS NULL;
  `;
  console.log('   FK Check - Orphan order lines (missing order or product):', orphanLines.length, orphanLines.length === 0 ? '✅' : '❌');

  // 6. Demonstrate partial dependency elimination:
  // Show that changing a customer's email only requires 1 row update in customers_2nf,
  // whereas in 1NF it would require updating multiple rows across all orders.
  const apexIn1nf = await sql`
    SELECT COUNT(*) as c FROM staging.flat_sales_1nf WHERE customer_id = 'CUST-101';
  `;
  const apexIn2nf = await sql`
    SELECT COUNT(*) as c FROM staging.customers_2nf WHERE customer_id = 'CUST-101';
  `;
  console.log('\n6. Partial Dependency Elimination (Update Anomaly Fixed):');
  console.log(`   Updating customer 'CUST-101' in 1NF requires updating: ${apexIn1nf[0].c} rows`);
  console.log(`   Updating customer 'CUST-101' in 2NF requires updating: ${apexIn2nf[0].c} row ✅`);

  // 7. Migration history check
  const mig = await sql`
    SELECT filename, checksum, applied_at::text
    FROM migration_history
    ORDER BY id;
  `;
  console.log('\n7. Applied migrations:');
  mig.forEach(m => console.log(`   ${m.filename} (${m.applied_at})`));
}

verify2NF().catch(console.error);