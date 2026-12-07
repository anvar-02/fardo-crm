CREATE TABLE charges (
  id SERIAL PRIMARY KEY,
  contract_id INTEGER NOT NULL REFERENCES contracts(id),
  client_id INTEGER NOT NULL REFERENCES clients(id),
  kind VARCHAR(10) NOT NULL CHECK (kind IN ('one_time', 'monthly')),
  period DATE NOT NULL,
  charge_date DATE NOT NULL,
  due_date DATE NOT NULL,
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  status VARCHAR(10) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  cancel_reason TEXT NOT NULL DEFAULT '',
  cancelled_by INTEGER REFERENCES users(id),
  cancelled_at TIMESTAMPTZ,
  source VARCHAR(10) NOT NULL DEFAULT 'auto' CHECK (source IN ('auto', 'manual')),
  created_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (due_date >= charge_date)
);

-- За договор и расчётный период не больше одного действующего начисления.
CREATE UNIQUE INDEX charges_contract_period_unique ON charges (contract_id, period) WHERE status = 'active';
CREATE INDEX charges_client_idx ON charges (client_id);
CREATE INDEX charges_contract_idx ON charges (contract_id);
CREATE INDEX charges_due_idx ON charges (due_date) WHERE status = 'active';

CREATE TABLE payments (
  id SERIAL PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  contract_id INTEGER REFERENCES contracts(id),
  charge_id INTEGER REFERENCES charges(id),
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  paid_at DATE NOT NULL,
  method_id INTEGER REFERENCES payment_methods(id),
  method_name VARCHAR(150) NOT NULL DEFAULT '',
  recipient VARCHAR(250) NOT NULL DEFAULT '',
  comment TEXT NOT NULL DEFAULT '',
  status VARCHAR(10) NOT NULL DEFAULT 'posted' CHECK (status IN ('posted', 'cancelled')),
  cancel_reason TEXT NOT NULL DEFAULT '',
  cancelled_by INTEGER REFERENCES users(id),
  cancelled_at TIMESTAMPTZ,
  created_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX payments_client_idx ON payments (client_id);
CREATE INDEX payments_contract_idx ON payments (contract_id);

-- На какие начисления пошла оплата. Остаток оплаты, не попавший сюда, и есть аванс клиента.
CREATE TABLE payment_allocations (
  id SERIAL PRIMARY KEY,
  payment_id INTEGER NOT NULL REFERENCES payments(id),
  charge_id INTEGER NOT NULL REFERENCES charges(id),
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX payment_allocations_charge_idx ON payment_allocations (charge_id);
CREATE INDEX payment_allocations_payment_idx ON payment_allocations (payment_id);

CREATE TABLE job_runs (
  id SERIAL PRIMARY KEY,
  job VARCHAR(50) NOT NULL,
  started_at TIMESTAMPTZ NOT NULL,
  finished_at TIMESTAMPTZ,
  ok BOOLEAN,
  details TEXT NOT NULL DEFAULT ''
);

-- Защита финансовой истории (BR-008): исправление только отменой и новой записью.
CREATE FUNCTION charges_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Начисления нельзя удалять, их можно только отменить';
  END IF;
  IF OLD.status = 'cancelled' THEN
    RAISE EXCEPTION 'Отменённое начисление нельзя изменять';
  END IF;
  IF NEW.contract_id <> OLD.contract_id OR NEW.client_id <> OLD.client_id
     OR NEW.kind <> OLD.kind OR NEW.period <> OLD.period
     OR NEW.charge_date <> OLD.charge_date OR NEW.due_date <> OLD.due_date
     OR NEW.amount <> OLD.amount THEN
    RAISE EXCEPTION 'Реквизиты начисления изменять нельзя: отмените его и создайте новое';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER charges_no_edit
  BEFORE UPDATE OR DELETE ON charges
  FOR EACH ROW EXECUTE FUNCTION charges_guard();

CREATE FUNCTION payments_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Оплаты нельзя удалять, их можно только отменить';
  END IF;
  IF OLD.status = 'cancelled' THEN
    RAISE EXCEPTION 'Отменённую оплату нельзя изменять';
  END IF;
  IF NEW.client_id <> OLD.client_id
     OR NEW.contract_id IS DISTINCT FROM OLD.contract_id
     OR NEW.charge_id IS DISTINCT FROM OLD.charge_id
     OR NEW.amount <> OLD.amount OR NEW.paid_at <> OLD.paid_at
     OR NEW.method_name <> OLD.method_name OR NEW.recipient <> OLD.recipient
     OR NEW.comment <> OLD.comment THEN
    RAISE EXCEPTION 'Реквизиты оплаты изменять нельзя: отмените её и внесите заново';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER payments_no_edit
  BEFORE UPDATE OR DELETE ON payments
  FOR EACH ROW EXECUTE FUNCTION payments_guard();

CREATE FUNCTION allocations_guard() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Распределение оплат изменять нельзя';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER allocations_no_edit
  BEFORE UPDATE OR DELETE ON payment_allocations
  FOR EACH ROW EXECUTE FUNCTION allocations_guard();