-- =============================================================================
-- Migration 006: Rebuild 3NF from Corrected 2NF
-- =============================================================================
-- Purpose: Recreate canonical 3NF tables as faithful copies of corrected 2NF tables.
-- The corrected 2NF schema (migration 005) has no transitive dependencies:
--   - customers_2nf: all attrs depend on customer_id
--   - products_2nf:  all attrs depend on product_id (no price = no transitive)
--   - orders_2nf:    all attrs depend on order_id
--   - order_lines_2nf: all attrs depend on (order_id, product_id)
-- Therefore, 3NF tables are structurally identical to corrected 2NF tables.
-- This migration recreates them fresh after migration 005's CASCADE drop.
-- =============================================================================
--
-- NOTE: Migration 005's CASCADE only dropped 3NF tables that had FKs pointing to
-- the 2NF tables. Migration 004's 3NF tables referenced each other (not 2NF),
-- so they survived. We drop them explicitly here before recreating.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- Step 0: Drop any existing 3NF tables (survived 005 CASCADE)
-- -----------------------------------------------------------------------------
DROP TABLE IF EXISTS staging.order_lines_3nf CASCADE;
DROP TABLE IF EXISTS staging.orders_3nf CASCADE;
DROP TABLE IF EXISTS staging.products_3nf CASCADE;
DROP TABLE IF EXISTS staging.customers_3nf CASCADE;

-- -----------------------------------------------------------------------------
-- Step 1: Create 3NF schema (idempotent)
-- -----------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS staging;

-- -----------------------------------------------------------------------------
-- Step 2: Create customers_3nf (identical structure to corrected customers_2nf)
-- -----------------------------------------------------------------------------
CREATE TABLE staging.customers_3nf (
    org_id          TEXT NOT NULL,
    customer_id     TEXT PRIMARY KEY,
    customer_name   TEXT NOT NULL,
    customer_email  TEXT NOT NULL,
    customer_city   TEXT,
    created_at      TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE staging.customers_3nf IS '3NF: Customer dimension - copied from corrected 2NF. CUST-101 customer_city = NULL (Chicago/Evanston conflict). Order-level city in orders_3nf.order_city.';

-- -----------------------------------------------------------------------------
-- Step 3: Create products_3nf (identical structure to corrected products_2nf)
--         Descriptive only - NO unit_price
-- -----------------------------------------------------------------------------
CREATE TABLE staging.products_3nf (
    org_id              TEXT NOT NULL,
    product_id          TEXT PRIMARY KEY,
    product_name        TEXT NOT NULL,
    product_category    TEXT NOT NULL,
    created_at          TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE staging.products_3nf IS '3NF: Product dimension - copied from corrected 2NF. Descriptive attributes only. Historical transaction prices in order_lines_3nf.unit_price.';

-- -----------------------------------------------------------------------------
-- Step 4: Create orders_3nf (identical structure to corrected orders_2nf)
--         Includes order_city to preserve per-transaction city
-- -----------------------------------------------------------------------------
CREATE TABLE staging.orders_3nf (
    org_id          TEXT NOT NULL,
    order_id        TEXT PRIMARY KEY,
    order_date      DATE NOT NULL,
    customer_id     TEXT NOT NULL REFERENCES staging.customers_3nf(customer_id),
    order_city      TEXT,
    created_at      TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE staging.orders_3nf IS '3NF: Order header - copied from corrected 2NF. order_city preserves exact city from each transaction.';

-- -----------------------------------------------------------------------------
-- Step 5: Create order_lines_3nf (identical structure to corrected order_lines_2nf)
--         unit_price = historical transacted price per order line
--         ALL 27 rows preserved (including split rows with NULL metrics)
-- -----------------------------------------------------------------------------
CREATE TABLE staging.order_lines_3nf (
    org_id          TEXT NOT NULL,
    order_id        TEXT NOT NULL REFERENCES staging.orders_3nf(order_id),
    product_id      TEXT NOT NULL REFERENCES staging.products_3nf(product_id),
    unit_price      NUMERIC(10,2),   -- Historical transacted price
    quantity        INTEGER,
    line_total      NUMERIC(12,2),
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (order_id, product_id)
);

COMMENT ON TABLE staging.order_lines_3nf IS '3NF: Order line facts - copied from corrected 2NF. ALL 27 rows from flat_sales_1nf. unit_price is historical transaction price. Split rows (ORD-008, ORD-015) have NULL unit_price/quantity/line_total.';

-- -----------------------------------------------------------------------------
-- Step 6: Populate 3NF tables from corrected 2NF tables (faithful copy)
-- -----------------------------------------------------------------------------
INSERT INTO staging.customers_3nf (org_id, customer_id, customer_name, customer_email, customer_city)
SELECT org_id, customer_id, customer_name, customer_email, customer_city
FROM staging.customers_2nf;

INSERT INTO staging.products_3nf (org_id, product_id, product_name, product_category)
SELECT org_id, product_id, product_name, product_category
FROM staging.products_2nf;

INSERT INTO staging.orders_3nf (org_id, order_id, order_date, customer_id, order_city)
SELECT org_id, order_id, order_date, customer_id, order_city
FROM staging.orders_2nf;

INSERT INTO staging.order_lines_3nf (org_id, order_id, product_id, unit_price, quantity, line_total)
SELECT org_id, order_id, product_id, unit_price, quantity, line_total
FROM staging.order_lines_2nf;

-- -----------------------------------------------------------------------------
-- Step 7: Verification - Show row counts for each rebuilt 3NF table
-- -----------------------------------------------------------------------------
SELECT 'customers_3nf' AS table_name, COUNT(*) AS row_count FROM staging.customers_3nf
UNION ALL
SELECT 'products_3nf', COUNT(*) FROM staging.products_3nf
UNION ALL
SELECT 'orders_3nf', COUNT(*) FROM staging.orders_3nf
UNION ALL
SELECT 'order_lines_3nf', COUNT(*) FROM staging.order_lines_3nf;

COMMIT;

-- =============================================================================
-- Rebuilt 3NF Summary:
-- =============================================================================
-- staging.customers_3nf:     6 rows
-- staging.products_3nf:      7 rows (descriptive only, no unit_price)
-- staging.orders_3nf:        22 rows (includes order_city)
-- staging.order_lines_3nf:   27 rows (ALL from flat_sales_1nf, historical unit_price)
--
-- This 3NF schema is now fully consistent with corrected 2NF and preserves
-- all source data including split order lines and transaction-specific prices.
-- =============================================================================