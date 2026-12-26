import { neon } from "@neondatabase/serverless";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getDbUrl(): string {
  if (process.env.NEON_DATABASE_URL) return process.env.NEON_DATABASE_URL;
  const devVarsPath = path.resolve(__dirname, "..", ".dev.vars");
  if (fs.existsSync(devVarsPath)) {
    const lines = fs.readFileSync(devVarsPath, "utf-8").split("\n");
    for (const line of lines) {
      const match = line.match(/^NEON_DATABASE_URL=["']?(.*?)["']?$/);
      if (match) return match[1];
    }
  }
  throw new Error("NEON_DATABASE_URL not found");
}

async function verify() {
  const sql = neon(getDbUrl());

  console.log("=== Phase 4 Data Verification & Anomaly Demonstration ===\n");

  // 1. Overall counts
  const [counts] = await sql`
    SELECT
      COUNT(*) AS total_rows,
      COUNT(DISTINCT order_id) AS distinct_orders,
      COUNT(DISTINCT customer_id) AS distinct_customers,
      COUNT(DISTINCT product_id) AS distinct_products,
      SUM(line_total) AS total_revenue
    FROM staging.flat_sales;
  `;
  console.log("📊 Summary Counts:");
  console.log(`   Total Rows:          ${counts.total_rows}`);
  console.log(`   Distinct Orders:     ${counts.distinct_orders}`);
  console.log(`   Distinct Customers:  ${counts.distinct_customers}`);
  console.log(`   Distinct Products:   ${counts.distinct_products}`);
  console.log(`   Total Sales Volume:  $${Number(counts.total_revenue).toFixed(2)}\n`);

  // 2. 1NF Violation (Multi-value cells / non-atomic values)
  console.log("🔍 1. 1NF Violation (Non-Atomic Multi-Value Cells):");
  const multiValueRows = await sql`
    SELECT row_id, order_id, order_date, customer_name, product_id, product_name, line_total
    FROM staging.flat_sales
    WHERE product_id LIKE '%,%';
  `;
  for (const r of multiValueRows) {
    console.log(`   Row ${r.row_id} [${r.order_id}]: Products="${r.product_id}" | Names="${r.product_name}" | Total=$${r.line_total}`);
  }
  console.log();

  // 3. Repeated Customer Data (Redundancy / 2NF & 3NF violation)
  console.log("🔍 2. Customer Data Redundancy (Customer facts repeated on every order line):");
  const customerRepetition = await sql`
    SELECT customer_id, customer_name, customer_city, COUNT(*) as row_count
    FROM staging.flat_sales
    GROUP BY customer_id, customer_name, customer_city
    ORDER BY customer_id;
  `;
  for (const r of customerRepetition) {
    console.log(`   Customer ${r.customer_id} (${r.customer_name}) in ${r.customer_city}: repeated in ${r.row_count} row(s)`);
  }
  console.log();

  // 4. Update Anomaly: Inconsistent Customer City
  console.log("🔍 3. Update Anomaly (Customer Inconsistency):");
  const updateAnomalyCustomer = await sql`
    SELECT order_id, order_date, customer_id, customer_name, customer_city
    FROM staging.flat_sales
    WHERE customer_id = 'CUST-101'
    ORDER BY order_date;
  `;
  console.log("   Orders for CUST-101 (Apex Hardware):");
  for (const r of updateAnomalyCustomer) {
    console.log(`   - ${r.order_id} (${r.order_date}): City = "${r.customer_city}"`);
  }
  console.log("   ⚠️ Anomaly: Updating customer address in one row leaves contradictory data in others!\n");

  // 5. Update Anomaly: Inconsistent Product Price
  console.log("🔍 4. Update Anomaly (Product Catalog Price Inconsistency):");
  const updateAnomalyProduct = await sql`
    SELECT order_id, order_date, product_id, product_name, unit_price
    FROM staging.flat_sales
    WHERE product_id = 'PROD-202'
    ORDER BY order_date;
  `;
  console.log("   Orders for PROD-202 (Industrial Drill Bit Set):");
  for (const r of updateAnomalyProduct) {
    console.log(`   - ${r.order_id} (${r.order_date}): Unit Price = $${r.unit_price}`);
  }
  console.log("   ⚠️ Anomaly: Is PROD-202's current catalog price $45.00 or $48.00? Without a catalog table, prices clash.\n");

  // 6. Delete Anomaly
  console.log("🔍 5. Delete Anomaly (Loss of Entity Records):");
  const singleOrderCustomers = await sql`
    SELECT customer_id, customer_name, customer_email, customer_city, order_id
    FROM staging.flat_sales
    WHERE customer_id IN (
      SELECT customer_id FROM staging.flat_sales GROUP BY customer_id HAVING COUNT(*) = 1
    );
  `;
  for (const r of singleOrderCustomers) {
    console.log(`   - Customer: ${r.customer_name} (${r.customer_id}) exists ONLY in order ${r.order_id}`);
    console.log(`     If order ${r.order_id} is deleted, ${r.customer_name} is permanently wiped from the database!`);
  }

  const singleOrderProducts = await sql`
    SELECT product_id, product_name, product_category, order_id
    FROM staging.flat_sales
    WHERE product_id IN (
      SELECT product_id FROM staging.flat_sales WHERE product_id NOT LIKE '%,%' GROUP BY product_id HAVING COUNT(*) = 1
    );
  `;
  for (const r of singleOrderProducts) {
    console.log(`   - Product: ${r.product_name} (${r.product_id}) exists ONLY in order ${r.order_id}`);
    console.log(`     If order ${r.order_id} is deleted, product ${r.product_id} and its category disappear!\n`);
  }

  // 7. Insert Anomaly
  console.log("🔍 6. Insert Anomaly:");
  console.log("   - Cannot insert a new prospective customer who has not yet placed an order without dummy/NULL order records.");
  console.log("   - Cannot add a new product to the catalog without an order where someone bought it.\n");
}

verify().catch(console.error);
