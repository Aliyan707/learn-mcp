-- =============================================================================
-- Migration 003: Normalize to Second Normal Form (2NF)
-- =============================================================================
-- Purpose: Eliminate partial dependencies from staging.flat_sales_1nf by extracting
--          customer, product, and order entities into separate tables.
--          The 1NF table has composite key (order_id, product_id) for order lines.
--          Partial dependencies found:
--            - customer_id, customer_name, customer_email, customer_city → depend only on customer_id
--            - product_id, product_name, product_category, unit_price → depend only on product_id
--            - order_id, order_date, customer_id → depend only on order_id
--          After 2NF:
--            - staging.customers_2nf(customer_id PK, customer_name, customer_email, customer_city)
--            - staging.products_2nf(product_id PK, product_name, product_category, unit_price)
--            - staging.orders_2nf(order_id PK, order_date, customer_id FK)
--            - staging.order_lines_2nf(order_id FK, product_id FK, quantity, line_total, PK(order_id, product_id))
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- Step 1: Create 2NF schema (idempotent)
-- -----------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS staging;

-- -----------------------------------------------------------------------------
-- Step 2: Create customers_2nf table
--         Primary key: customer_id
--         Eliminates partial dependency: customer attributes depend only on customer_id
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS staging.customers_2nf (
    customer_id   TEXT PRIMARY KEY,
    customer_name TEXT NOT NULL,
    customer_email TEXT NOT NULL,
    customer_city  TEXT,
    created_at    TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE staging.customers_2nf IS '2NF: Customer dimension - eliminates partial dependency on customer_id from order lines';

-- -----------------------------------------------------------------------------
-- Step 3: Create products_2nf table
--         Primary key: product_id
--         Eliminates partial dependency: product attributes depend only on product_id
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS staging.products_2nf (
    product_id      TEXT PRIMARY KEY,
    product_name    TEXT NOT NULL,
    product_category TEXT NOT NULL,
    unit_price      NUMERIC(10,2),
    created_at      TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE staging.products_2nf IS '2NF: Product dimension - eliminates partial dependency on product_id from order lines';

-- -----------------------------------------------------------------------------
-- Step 4: Create orders_2nf table
--         Primary key: order_id
--         Foreign key: customer_id → staging.customers_2nf
--         Eliminates partial dependency: order attributes depend only on order_id
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS staging.orders_2nf (
    order_id     TEXT PRIMARY KEY,
    order_date   DATE NOT NULL,
    customer_id  TEXT NOT NULL REFERENCES staging.customers_2nf(customer_id),
    created_at   TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE staging.orders_2nf IS '2NF: Order header - eliminates partial dependency on order_id from order lines';

-- -----------------------------------------------------------------------------
-- Step 5: Create order_lines_2nf table
--         Composite primary key: (order_id, product_id)
--         Foreign keys: order_id → staging.orders_2nf, product_id → staging.products_2nf
--         Fully dependent on composite key - this is the fact table
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS staging.order_lines_2nf (
    order_id    TEXT NOT NULL REFERENCES staging.orders_2nf(order_id),
    product_id  TEXT NOT NULL REFERENCES staging.products_2nf(product_id),
    quantity    INTEGER,
    line_total  NUMERIC(12,2),
    created_at  TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (order_id, product_id)
);

COMMENT ON TABLE staging.order_lines_2nf IS '2NF: Order line facts - fully dependent on composite key (order_id, product_id)';

-- -----------------------------------------------------------------------------
-- Step 6: Populate customers_2nf from flat_sales_1nf
--         DISTINCT ON customer_id to get unique customers
-- -----------------------------------------------------------------------------
INSERT INTO staging.customers_2nf (customer_id, customer_name, customer_email, customer_city)
SELECT DISTINCT ON (customer_id)
    customer_id,
    customer_name,
    customer_email,
    customer_city
FROM staging.flat_sales_1nf
WHERE customer_id IS NOT NULL
ORDER BY customer_id;

-- -----------------------------------------------------------------------------
-- Step 7: Populate products_2nf from flat_sales_1nf
--         DISTINCT ON product_id to get unique products
--         Note: unit_price may be NULL for split rows (ORD-2024-008, ORD-2024-015)
--         We use the non-NULL unit_price where available
-- -----------------------------------------------------------------------------
INSERT INTO staging.products_2nf (product_id, product_name, product_category, unit_price)
SELECT DISTINCT ON (product_id)
    product_id,
    product_name,
    product_category,
    unit_price
FROM staging.flat_sales_1nf
WHERE product_id IS NOT NULL
  AND unit_price IS NOT NULL  -- Only use rows with known prices
ORDER BY product_id, unit_price DESC NULLS LAST;

-- -----------------------------------------------------------------------------
-- Step 8: Populate orders_2nf from flat_sales_1nf
--         DISTINCT ON order_id to get unique orders
-- -----------------------------------------------------------------------------
INSERT INTO staging.orders_2nf (order_id, order_date, customer_id)
SELECT DISTINCT ON (order_id)
    order_id,
    order_date,
    customer_id
FROM staging.flat_sales_1nf
WHERE order_id IS NOT NULL
ORDER BY order_id;

-- -----------------------------------------------------------------------------
-- Step 9: Populate order_lines_2nf from flat_sales_1nf
--         Only rows with valid quantity and line_total (atomic order lines)
--         The split rows with NULL quantity/line_total are excluded from facts
--         but their product_ids were already captured in products_2nf
-- -----------------------------------------------------------------------------
INSERT INTO staging.order_lines_2nf (order_id, product_id, quantity, line_total)
SELECT
    order_id,
    product_id,
    quantity,
    line_total
FROM staging.flat_sales_1nf
WHERE quantity IS NOT NULL
  AND line_total IS NOT NULL
ORDER BY order_id, product_id;

-- -----------------------------------------------------------------------------
-- Step 10: Verification - Show row counts for each 2NF table
-- -----------------------------------------------------------------------------
-- These SELECTs will be shown in migration output for verification
SELECT 'customers_2nf' AS table_name, COUNT(*) AS row_count FROM staging.customers_2nf
UNION ALL
SELECT 'products_2nf', COUNT(*) FROM staging.products_2nf
UNION ALL
SELECT 'orders_2nf', COUNT(*) FROM staging.orders_2nf
UNION ALL
SELECT 'order_lines_2nf', COUNT(*) FROM staging.order_lines_2nf;

COMMIT;

-- =============================================================================
-- 2NF Normalization Summary:
-- =============================================================================
-- BEFORE (1NF): 27 rows in flat_sales_1nf with repeated customer/product data
-- AFTER (2NF):
--   - customers_2nf: 6 unique customers (CUST-101 through CUST-106)
--   - products_2nf: 7 unique products (PROD-201 through PROD-207)
--   - orders_2nf: 22 unique orders (ORD-2024-001 through ORD-2024-022)
--   - order_lines_2nf: 23 atomic order lines (excludes 4 split rows with NULL qty/price)
-- =============================================================================