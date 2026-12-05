CREATE TABLE clients (
  id SERIAL PRIMARY KEY,
  type VARCHAR(10) NOT NULL CHECK (type IN ('individual', 'legal')),
  name VARCHAR(250) NOT NULL,
  legal_form_id INTEGER REFERENCES legal_forms(id),
  head_name VARCHAR(250) NOT NULL DEFAULT '',
  inn VARCHAR(20) NOT NULL DEFAULT '',
  passport_issued_at DATE,
  passport_expires_at DATE,
  address TEXT NOT NULL DEFAULT '',
  phone VARCHAR(40) NOT NULL DEFAULT '',
  email VARCHAR(200) NOT NULL DEFAULT '',
  status VARCHAR(12) NOT NULL DEFAULT 'potential'
    CHECK (status IN ('potential', 'active', 'inactive', 'archived')),
  created_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (type = 'legal' OR (legal_form_id IS NULL AND head_name = '')),
  CHECK (type = 'individual' OR (passport_issued_at IS NULL AND passport_expires_at IS NULL))
);

CREATE INDEX clients_inn_idx ON clients (inn) WHERE inn <> '';
CREATE INDEX clients_status_idx ON clients (status);

CREATE TABLE client_managers (
  client_id INTEGER NOT NULL REFERENCES clients(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  PRIMARY KEY (client_id, user_id)
);
CREATE INDEX client_managers_user_idx ON client_managers (user_id);