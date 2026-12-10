ALTER TABLE document_templates DROP CONSTRAINT document_templates_kind_check;
ALTER TABLE document_templates ADD CONSTRAINT document_templates_kind_check
  CHECK (kind IN ('contract_individual', 'contract_legal', 'invoice', 'act'));

-- Формат номеров заказчик подтверждает отдельно (DEP-002), значения можно менять.
INSERT INTO number_sequences (doc_type, prefix, padding) VALUES
  ('invoice', 'СЧ-', 4),
  ('act', 'АКТ-', 4);

CREATE TABLE invoices (
  id SERIAL PRIMARY KEY,
  number VARCHAR(40) NOT NULL UNIQUE,
  charge_id INTEGER NOT NULL UNIQUE REFERENCES charges(id),
  contract_id INTEGER NOT NULL REFERENCES contracts(id),
  client_id INTEGER NOT NULL REFERENCES clients(id),
  amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
  issue_date DATE NOT NULL,
  due_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX invoices_client_idx ON invoices (client_id);
CREATE INDEX invoices_contract_idx ON invoices (contract_id);

CREATE TABLE acts (
  id SERIAL PRIMARY KEY,
  number VARCHAR(40) NOT NULL UNIQUE,
  contract_id INTEGER NOT NULL REFERENCES contracts(id),
  client_id INTEGER NOT NULL REFERENCES clients(id),
  service_name VARCHAR(200) NOT NULL,
  period_from DATE NOT NULL,
  period_to DATE NOT NULL,
  amount NUMERIC(14, 2) NOT NULL CHECK (amount >= 0),
  status VARCHAR(10) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  cancel_reason TEXT NOT NULL DEFAULT '',
  cancelled_by INTEGER REFERENCES users(id),
  cancelled_at TIMESTAMPTZ,
  created_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (period_to >= period_from)
);
CREATE INDEX acts_contract_idx ON acts (contract_id);
CREATE INDEX acts_client_idx ON acts (client_id);

-- Какие начисления вошли в акт.
CREATE TABLE act_charges (
  act_id INTEGER NOT NULL REFERENCES acts(id),
  charge_id INTEGER NOT NULL REFERENCES charges(id),
  PRIMARY KEY (act_id, charge_id)
);

-- Сформированные документы теперь бывают трёх видов: договор, счёт, акт.
ALTER TABLE generated_documents ADD COLUMN doc_kind VARCHAR(10) NOT NULL DEFAULT 'contract'
  CHECK (doc_kind IN ('contract', 'invoice', 'act'));
ALTER TABLE generated_documents ALTER COLUMN contract_id DROP NOT NULL;
ALTER TABLE generated_documents ADD COLUMN invoice_id INTEGER REFERENCES invoices(id);
ALTER TABLE generated_documents ADD COLUMN act_id INTEGER REFERENCES acts(id);
ALTER TABLE generated_documents ADD CONSTRAINT generated_documents_parent_check CHECK (
  (doc_kind = 'contract' AND contract_id IS NOT NULL AND invoice_id IS NULL AND act_id IS NULL) OR
  (doc_kind = 'invoice' AND invoice_id IS NOT NULL AND contract_id IS NULL AND act_id IS NULL) OR
  (doc_kind = 'act' AND act_id IS NOT NULL AND contract_id IS NULL AND invoice_id IS NULL)
);
CREATE UNIQUE INDEX generated_documents_invoice_version
  ON generated_documents (invoice_id, version) WHERE invoice_id IS NOT NULL;
CREATE UNIQUE INDEX generated_documents_act_version
  ON generated_documents (act_id, version) WHERE act_id IS NOT NULL;

-- Защита истории: счета, версии документов и состав акта не меняются,
-- акт меняется только отменой.
CREATE FUNCTION immutable_guard() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Эту запись нельзя изменять или удалять';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER invoices_no_edit
  BEFORE UPDATE OR DELETE ON invoices
  FOR EACH ROW EXECUTE FUNCTION immutable_guard();

CREATE TRIGGER act_charges_no_edit
  BEFORE UPDATE OR DELETE ON act_charges
  FOR EACH ROW EXECUTE FUNCTION immutable_guard();

CREATE TRIGGER generated_documents_no_edit
  BEFORE UPDATE OR DELETE ON generated_documents
  FOR EACH ROW EXECUTE FUNCTION immutable_guard();

CREATE FUNCTION acts_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Акты нельзя удалять, их можно только отменить';
  END IF;
  IF OLD.status = 'cancelled' THEN
    RAISE EXCEPTION 'Отменённый акт нельзя изменять';
  END IF;
  IF NEW.number <> OLD.number OR NEW.contract_id <> OLD.contract_id
     OR NEW.client_id <> OLD.client_id OR NEW.service_name <> OLD.service_name
     OR NEW.period_from <> OLD.period_from OR NEW.period_to <> OLD.period_to
     OR NEW.amount <> OLD.amount THEN
    RAISE EXCEPTION 'Реквизиты акта изменять нельзя: отмените его и создайте новый';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER acts_no_edit
  BEFORE UPDATE OR DELETE ON acts
  FOR EACH ROW EXECUTE FUNCTION acts_guard();