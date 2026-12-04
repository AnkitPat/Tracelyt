ALTER TABLE api_events
  ADD COLUMN IF NOT EXISTS source LowCardinality(String) DEFAULT 'apollo-client',
  ADD COLUMN IF NOT EXISTS response_bytes UInt64 DEFAULT 0
