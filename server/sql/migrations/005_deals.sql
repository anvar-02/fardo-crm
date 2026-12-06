CREATE TABLE deals (
  id SERIAL PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  service_id INTEGER NOT NULL REFERENCES services(id),
  service_name VARCHAR(200) NOT NULL,
  billing_type VARCHAR(10) NOT NULL CHECK (billing_type IN ('one_time', 'monthly')),
  standard_price NUMERIC(14, 2) NOT NULL CHECK (standard_price >= 0),
  price NUMERIC(14, 2) NOT NULL CHECK (price >= 0),
  price_comment TEXT NOT NULL DEFAULT '',
  start_date DATE NOT NULL,
  end_date DATE,
  comment TEXT NOT NULL DEFAULT '',
  status VARCHAR(10) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending', 'approved', 'rejected', 'closed')),
  created_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR end_date >= start_date)
);

CREATE INDEX deals_client_idx ON deals (client_id);
CREATE INDEX deals_status_idx ON deals (status);

CREATE TABLE deal_managers (
  deal_id INTEGER NOT NULL REFERENCES deals(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  PRIMARY KEY (deal_id, user_id)
);
CREATE INDEX deal_managers_user_idx ON deal_managers (user_id);

-- История решений по сделке: видна всем, кто видит сделку,
-- в отличие от журнала действий, который открыт только администратору и руководителю.
CREATE TABLE deal_events (
  id SERIAL PRIMARY KEY,
  deal_id INTEGER NOT NULL REFERENCES deals(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id INTEGER REFERENCES users(id),
  user_name TEXT NOT NULL,
  action VARCHAR(20) NOT NULL,
  from_status VARCHAR(10),
  to_status VARCHAR(10) NOT NULL,
  comment TEXT NOT NULL DEFAULT ''
);
CREATE INDEX deal_events_deal_idx ON deal_events (deal_id);