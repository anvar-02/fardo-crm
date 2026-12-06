CREATE TABLE settings (
  key VARCHAR(50) PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO settings (key, value) VALUES ('contract_expiry_days', '30');

CREATE TABLE number_sequences (
  doc_type VARCHAR(20) PRIMARY KEY,
  prefix VARCHAR(20) NOT NULL DEFAULT '',
  padding INTEGER NOT NULL DEFAULT 4 CHECK (padding BETWEEN 1 AND 10),
  last_number INTEGER NOT NULL DEFAULT 0 CHECK (last_number >= 0)
);

-- Формат номеров заказчик подтверждает отдельно (DEP-006), значения можно менять.
INSERT INTO number_sequences (doc_type, prefix, padding) VALUES ('contract', 'Д-', 4);

CREATE TABLE contracts (
  id SERIAL PRIMARY KEY,
  number VARCHAR(40) NOT NULL UNIQUE,
  deal_id INTEGER NOT NULL REFERENCES deals(id),
  client_id INTEGER NOT NULL REFERENCES clients(id),
  service_id INTEGER NOT NULL REFERENCES services(id),
  service_name VARCHAR(200) NOT NULL,
  billing_type VARCHAR(10) NOT NULL CHECK (billing_type IN ('one_time', 'monthly')),
  price NUMERIC(14, 2) NOT NULL CHECK (price >= 0),
  start_date DATE NOT NULL,
  end_date DATE,
  billing_day INTEGER CHECK (billing_day BETWEEN 1 AND 28),
  payment_term_days INTEGER NOT NULL DEFAULT 10 CHECK (payment_term_days BETWEEN 0 AND 365),
  comment TEXT NOT NULL DEFAULT '',
  status VARCHAR(10) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending', 'active', 'completed', 'cancelled', 'archived')),
  approved_at TIMESTAMPTZ,
  approved_by INTEGER REFERENCES users(id),
  created_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR end_date >= start_date),
  CHECK (billing_type = 'monthly' OR billing_day IS NULL)
);

-- По одной сделке не больше одного действующего договора; отменённый не мешает выпустить новый.
CREATE UNIQUE INDEX contracts_deal_unique ON contracts (deal_id) WHERE status <> 'cancelled';
CREATE INDEX contracts_client_idx ON contracts (client_id);
CREATE INDEX contracts_status_idx ON contracts (status);

CREATE TABLE contract_events (
  id SERIAL PRIMARY KEY,
  contract_id INTEGER NOT NULL REFERENCES contracts(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id INTEGER REFERENCES users(id),
  user_name TEXT NOT NULL,
  action VARCHAR(20) NOT NULL,
  from_status VARCHAR(10),
  to_status VARCHAR(10) NOT NULL,
  comment TEXT NOT NULL DEFAULT ''
);
CREATE INDEX contract_events_contract_idx ON contract_events (contract_id);