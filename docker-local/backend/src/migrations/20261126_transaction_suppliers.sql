ALTER TABLE transactions ADD COLUMN supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL;
ALTER TABLE transactions ADD CONSTRAINT transactions_supplier_purchase_only
  CHECK (supplier_id IS NULL OR (direction = 'expense' AND type = 'purchase'));
CREATE INDEX idx_transactions_supplier_id ON transactions(supplier_id) WHERE supplier_id IS NOT NULL;
