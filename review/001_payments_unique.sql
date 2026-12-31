-- Run before deploying the corrected handler.
BEGIN;
LOCK TABLE payments IN EXCLUSIVE MODE;

-- Keep duplicates for investigation: each one may be a member who was extended twice.
CREATE TABLE payments_duplicates (LIKE payments);
WITH ranked AS (
  SELECT ctid AS row_id, row_number() OVER (PARTITION BY payment_id ORDER BY ctid) AS n FROM payments
), moved AS (
  DELETE FROM payments p USING ranked r WHERE p.ctid = r.row_id AND r.n > 1 RETURNING p.*
)
INSERT INTO payments_duplicates SELECT * FROM moved;

ALTER TABLE payments ADD CONSTRAINT payments_payment_id_unique UNIQUE (payment_id);
ALTER TABLE payments ADD COLUMN status text NOT NULL DEFAULT 'APPLIED'
  CHECK (status IN ('APPLIED', 'AMOUNT_MISMATCH'));
COMMIT;
