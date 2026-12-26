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

async function verify() {
  const sql = neon(getDbUrl());

  // Check what tables exist in staging
  const tables = await sql`SELECT table_name FROM information_schema.tables WHERE table_schema = 'staging'`;
  console.log('Tables in staging:', tables);

  // Check flat_sales row count
  const flatSalesCount = await sql`SELECT COUNT(*) as c FROM staging.flat_sales`;
  console.log('flat_sales row count:', flatSalesCount[0].c);

  // Check if flat_sales_1nf exists
  const has1nf = tables.some(t => t.table_name === 'flat_sales_1nf');
  if (has1nf) {
    const flatSales1nfCount = await sql`SELECT COUNT(*) as c FROM staging.flat_sales_1nf`;
    console.log('flat_sales_1nf row count:', flatSales1nfCount[0].c);
  } else {
    console.log('flat_sales_1nf does not exist yet');
  }
}

verify().catch(console.error);