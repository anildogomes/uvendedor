ALTER TABLE brand_logos ADD COLUMN IF NOT EXISTS hidden_from_store boolean NOT NULL DEFAULT false;
