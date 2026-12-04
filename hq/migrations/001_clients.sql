CREATE TABLE clients (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  domain text NOT NULL UNIQUE,
  usage_base_url text NOT NULL,
  plan text NOT NULL CHECK (plan IN ('starter', 'growth', 'enterprise')),
  status text NOT NULL CHECK (status IN ('provisioning', 'active', 'failed', 'suspended')),
  owner_email text NOT NULL,
  stripe_customer_id text,
  stripe_subscription_id text,
  hq_token_hash text,
  last_usage_json jsonb,
  usage_at timestamptz,
  ingest_key_last_shown_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
