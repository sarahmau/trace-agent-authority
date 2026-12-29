-- Existing rows remain NULL. No backfill or alteration of historical evidence.
ALTER TABLE receipts ADD COLUMN attribution_json TEXT;
