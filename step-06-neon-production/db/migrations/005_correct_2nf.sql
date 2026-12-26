-- =============================================================================
-- Migration 005: Correct 2NF Normalization
-- =============================================================================
-- Purpose: Replace the flawed 003_2nf_normalize.sql tables with corrected versions.
-- Key corrections:
--   1. order_lines_2nf preserves ALL 27 rows from flat_sales_1nf (no NULL filter)
--   2. unit_price moved from products_2nf to order_lines_2nf (transaction price)
--   3. products_2nf holds ONLY descriptive attributes (no price)
--   4. orders_2nf gains order_city to preserve exact city per transaction
--   5. customers_2nf: CUST-101 customer_city set to NULL (conflict resolution)
--   6. org_id preserved on all tables for multi-tenancy
--   7. 3NF will be rebuilt from these corrected 2NF tables in migration 006
-- =============================================================================
--
-- IMPACT OF DROP TABLE CASCADE:
--   - Drops staging.order_lines_2nf, staging.orders_2nf, staging.products_2nf, staging.customers_2nf
--   - CASCADE also drops: staging.order_lines_3nf, staging.orders_3nf, staging.products_3nf, staging.customers_3nf
--     (because 004_3nf_normalize.sql created FK references from 3NF → 2NF tables)
--   - This is INTENDED: migration 006 will recreate all 3NF tables fresh from corrected 2NF
--   - staging.flat_sales and staging.flat_sales_1nf are UNTOUCHED (no FKs reference them)
--   - migration_history table is UNTOUCHED
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- Step 1: Drop old 2NF tables (CASCADE drops dependent 3NF tables too)
-- -----------------------------------------------------------------------------
DROP TABLE IF EXISTS staging.order_lines_2nf CASCADE;
DROP TABLE IF EXISTS staging.orders_2nf CASCADE;
DROP TABLE IF EXISTS staging.products_2nf CASCADE;
DROP TABLE IF EXISTS staging.customers_2nf CASCADE;

-- -----------------------------------------------------------------------------
-- Step 2: Create corrected customers_2nf
--         PK: customer_id
--         CUST-101 customer_city = NULL (Chicago/Evanston conflict in source)
-- -----------------------------------------------------------------------------
CREATE TABLE staging.customers_2nf (
    org_id          TEXT NOT NULL,
    customer_id     TEXT PRIMARY KEY,
    customer_name   TEXT NOT NULL,
    customer_email  TEXT NOT NULL,
    customer_city   TEXT,  -- NULL for CUST-101 due to conflicting source cities
    created_at      TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE staging.customers_2nf IS 'Corrected 2NF: Customer dimension - customer_city is NULL for CUST-101 (conflict: Chicago/Evanston). Order-level city preserved in orders_2nf.order_city.';

-- -----------------------------------------------------------------------------
-- Step 3: Create corrected products_2nf
--         PK: product_id
--         NO unit_price column - transaction price lives in order_lines_2nf
-- -----------------------------------------------------------------------------
CREATE TABLE staging.products_2nf (
    org_id              TEXT NOT NULL,
    product_id          TEXT PRIMARY KEY,
    product_name        TEXT NOT NULL,
    product_category    TEXT NOT NULL,
    created_at          TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE staging.products_2nf IS 'Corrected 2NF: Product dimension - descriptive attributes only. unit_price removed. Historical transaction prices preserved in order_lines_2nf.unit_price.';

-- -----------------------------------------------------------------------------
-- Step 4: Create corrected orders_2nf
--         PK: order_id
--         FK: customer_id → customers_2nf
--         NEW: order_city preserves exact city from each source order row
-- -----------------------------------------------------------------------------
CREATE TABLE staging.orders_2nf (
    org_id          TEXT NOT NULL,
    order_id        TEXT PRIMARY KEY,
    order_date      DATE NOT NULL,
    customer_id     TEXT NOT NULL REFERENCES staging.customers_2nf(customer_id),
    order_city      TEXT,  -- Exact city from each source order (preserves Chicago/Evanston per order)
    created_at      TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE staging.orders_2nf IS 'Corrected 2NF: Order header - order_city preserves the exact city recorded on each transaction (e.g., ORD-2024-017 shows Evanston, ORD-2024-001 shows Chicago).';

-- -----------------------------------------------------------------------------
-- Step 5: Create corrected order_lines_2nf
--         PK: (order_id, product_id)
--         FK: order_id → orders_2nf, product_id → products_2nf
--         unit_price: transacted unit price (NULL for split rows ORD-008, ORD-015)
-- -----------------------------------------------------------------------------
CREATE TABLE staging.order_lines_2nf (
    org_id          TEXT NOT NULL,
    order_id        TEXT NOT NULL REFERENCES staging.orders_2nf(order_id),
    product_id      TEXT NOT NULL REFERENCES staging.products_2nf(product_id),
    unit_price      NUMERIC(10,2),   -- Transacted price per order line (historical)
    quantity        INTEGER,
    line_total      NUMERIC(12,2),
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (order_id, product_id)
);

COMMENT ON TABLE staging.order_lines_2nf IS 'Corrected 2NF: Order line facts - ALL 27 rows from flat_sales_1nf preserved. unit_price is the historical transacted price. Split rows (ORD-008, ORD-015) have NULL unit_price/quantity/line_total.';

-- -----------------------------------------------------------------------------
-- Step 6: Populate customers_2nf from flat_sales_1nf
--         CUST-101 gets customer_city = NULL (conflict resolution)
-- -----------------------------------------------------------------------------
INSERT INTO staging.customers_2nf (org_id, customer_id, customer_name, customer_email, customer_city)
SELECT DISTINCT ON (customer_id)
    org_id,
    customer_id,
    customer_name,
    customer_email,
    CASE
        WHEN customer_id = 'CUST-101' THEN NULL  -- Chicago/Evanston conflict → NULL
        ELSE customer_city
    END AS customer_city
FROM staging.flat_sales_1nf
WHERE customer_id IS NOT NULL
ORDER BY customer_id;

-- -----------------------------------------------------------------------------
-- Step 7: Populate products_2nf from flat_sales_1nf
--         Descriptive attributes only, deduplicated by product_id
-- -----------------------------------------------------------------------------
INSERT INTO staging.products_2nf (org_id, product_id, product_name, product_category)
SELECT DISTINCT ON (product_id)
    org_id,
    product_id,
    product_name,
    product_category
FROM staging.flat_sales_1nf
WHERE product_id IS NOT NULL
ORDER BY product_id;

-- -----------------------------------------------------------------------------
-- Step 8: Populate orders_2nf from flat_sales_1nf
--         DISTINCT ON order_id, preserving order_city per order
-- -----------------------------------------------------------------------------
INSERT INTO staging.orders_2nf (org_id, order_id, order_date, customer_id, order_city)
SELECT DISTINCT ON (order_id)
    org_id,
    order_id,
    order_date,
    customer_id,
    customer_city AS order_city  -- Preserve exact city from this order's source row
FROM staging.flat_sales_1nf
WHERE order_id IS NOT NULL
ORDER BY order_id;

-- -----------------------------------------------------------------------------
-- Step 9: Populate order_lines_2nf from flat_sales_1nf
--         ALL 27 rows - NO filtering on quantity/line_total
--         Split rows retain NULL unit_price, quantity, line_total
-- -----------------------------------------------------------------------------
INSERT INTO staging.order_lines_2nf (org_id, order_id, product_id, unit_price, quantity, line_total)
SELECT
    org_id,
    order_id,
    product_id,
    unit_price,
    quantity,
    line_total
FROM staging.flat_sales_1nf
ORDER BY order_id, product_id;

-- -----------------------------------------------------------------------------
-- Step 10: Verification - Show row counts for each corrected 2NF table
-- -----------------------------------------------------------------------------
SELECT 'customers_2nf' AS table_name, COUNT(*) AS row_count FROM staging.customers_2nf
UNION ALL
SELECT 'products_2nf', COUNT(*) FROM staging.products_2nf
UNION ALL
SELECT 'orders_2nf', COUNT(*) FROM staging.orders_2nf
UNION ALL
SELECT 'order_lines_2nf', COUNT(*) FROM staging.order_lines_2nf;

COMMIT;

-- =============================================================================
-- Corrected 2NF Summary:
-- =============================================================================
-- staging.customers_2nf:     6 rows (CUST-101 customer_city = NULL)
-- staging.products_2nf:      7 rows (descriptive only, no unit_price)
-- staging.orders_2nf:        22 rows (includes order_city per order)
-- staging.order_lines_2nf:   27 rows (ALL rows from flat_sales_1nf preserved)
--
-- 3NF tables (staging.*_3nf) were dropped by CASCADE above.
-- Migration 006_rebuild_3nf.sql will recreate them from these corrected 2NF tables.
-- =============================================================================