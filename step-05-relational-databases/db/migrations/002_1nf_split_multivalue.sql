-- Migration 002: 1NF — Split multi-value product cells into atomic rows
-- Purpose: Resolve 1NF violation where product_id/product_name contain
-- comma-separated values in 2 rows (ORD-2024-008, ORD-2024-015).
-- Preserves all source data; original staging.flat_sales remains unchanged.

-- ==================================----------------------
-- Step 1: Create the 1NF table with identical schema
-- ==================================----------------------
CREATE TABLE IF NOT EXISTS staging.flat_sales_1nf (
    row_id SERIAL PRIMARY KEY,
    org_id TEXT NOT NULL,
    order_id TEXT NOT NULL,
    order_date DATE NOT NULL,
    customer_id TEXT,
    customer_name TEXT,
    customer_email TEXT,
    customer_city TEXT,
    product_id TEXT,
    product_name TEXT,
    product_category TEXT,
    unit_price NUMERIC(10,2),
    quantity INTEGER,
    line_total NUMERIC(10,2)
);

-- ==================================----------------------
-- Step 2: Copy all 23 rows with atomic (single) product_id
-- ==================================----------------------
INSERT INTO staging.flat_sales_1nf (
    org_id, order_id, order_date, customer_id, customer_name,
    customer_email, customer_city, product_id, product_name,
    product_category, unit_price, quantity, line_total
)
SELECT org_id, order_id, order_date, customer_id, customer_name,
       customer_email, customer_city, product_id, product_name,
       product_category, unit_price, quantity, line_total
FROM staging.flat_sales
WHERE product_id NOT LIKE '%,%';

-- ==================================----------------------
-- Step 3: Split ORD-2024-008 into 2 atomic rows
-- ==================================----------------------
-- Sources: org_id, customer_id, etc. from original record
-- unit_price/quantity line_total: preserved as NULL (cannot be inferred from combined data)
-- Documented: original combined line_total was 33.75
INSERT INTO staging.flat_sales_1nf (
    org_id, order_id, order_date, customer_id, customer_name,
    customer_email, customer_city, product_id, product_name,
    product_category, unit_price, quantity, line_total
)
SELECT s.org_id, s.order_id, s.order_date, s.customer_id, s.customer_name,
       s.customer_email, s.customer_city,
       SPLIT_PART(s.product_id, ', ', 1) AS product_id,
       SPLIT_PART(s.product_name, ', ', 1) AS product_name,
       SPLIT_PART(s.product_category, ', ', 1) AS product_category,
       NULL::NUMERIC(10,2) AS unit_price,
       NULL::INTEGER AS quantity,
       NULL::NUMERIC(10,2) AS line_total  -- was 33.75 combined; indiv. allocation unknown
FROM staging.flat_sales s
WHERE s.order_id = 'ORD-2024-008'
UNION ALL
SELECT s.org_id, s.order_id, s.order_date, s.customer_id, s.customer_name,
       s.customer_email, s.customer_city,
       SPLIT_PART(s.product_id, ', ', 2) AS product_id,
       SPLIT_PART(s.product_name, ', ', 2) AS product_name,
       SPLIT_PART(s.product_category, ', ', 2) AS product_category,
       NULL::NUMERIC(10,2) AS unit_price,
       NULL::INTEGER AS quantity,
       NULL::NUMERIC(10,2) AS line_total  -- was part of 33.75 combined
FROM staging.flat_sales s
WHERE s.order_id = 'ORD-2024-008';

-- ==================================----------------------
-- Step 4: Split ORD-2024-015 into 2 atomic rows
-- ==================================----------------------
-- Sources: org_id, customer_id, etc. from original record
-- unit_price/quantity line_total: preserved as NULL (cannot be inferred)
-- Documented: original combined line_total was 33.50
INSERT INTO staging.flat_sales_1nf (
    org_id, order_id, order_date, customer_id, customer_name,
    customer_email, customer_city, product_id, product_name,
    product_category, unit_price, quantity, line_total
)
SELECT s.org_id, s.order_id, s.order_date, s.customer_id, s.customer_name,
       s.customer_email, s.customer_city,
       SPLIT_PART(s.product_id, ', ', 1) AS product_id,
       SPLIT_PART(s.product_name, ', ', 1) AS product_name,
       SPLIT_PART(s.product_category, ', ', 1) AS product_category,
       NULL::NUMERIC(10,2) AS unit_price,
       NULL AS quantity,
       NULL AS line_total  -- was 33.50 combined; indiv. allocation unknown
FROM staging.flat_sales s
WHERE s.order_id = 'ORD-2024-015'
UNION ALL
SELECT s.org_id, s.order_id, s.order_date, s.customer_id, s.customer_name,
       s.customer_email, s.customer_city,
       SPLIT_PART(s.product_id, ', ', 2) AS product_id,
       SPLIT_PART(s.product_name, ', ', 2) AS product_name,
       SPLIT_PART(s.product_category, ', ', 2) AS product_category,
       NULL::NUMERIC(10,2) AS unit_price,
       NULL::INTEGER AS quantity,
       NULL::NUMERIC(10,2) AS line_total  -- was part of 33.50 combined
FROM staging.flat_sales s
WHERE s.order_id = 'ORD-2024-015';