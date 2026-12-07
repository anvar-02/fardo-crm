CREATE TABLE document_templates (
  id SERIAL PRIMARY KEY,
  kind VARCHAR(30) NOT NULL CHECK (kind IN ('contract_individual', 'contract_legal')),
  version INTEGER NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  storage_name VARCHAR(100) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  note TEXT NOT NULL DEFAULT '',
  uploaded_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (kind, version)
);

-- У каждого вида шаблона только одна действующая версия.
CREATE UNIQUE INDEX document_templates_active_idx ON document_templates (kind) WHERE is_active;

CREATE TABLE generated_documents (
  id SERIAL PRIMARY KEY,
  contract_id INTEGER NOT NULL REFERENCES contracts(id),
  template_id INTEGER NOT NULL REFERENCES document_templates(id),
  number VARCHAR(40) NOT NULL,
  version INTEGER NOT NULL,
  docx_name VARCHAR(100) NOT NULL,
  pdf_name VARCHAR(100),
  generated_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (contract_id, version)
);
CREATE INDEX generated_documents_contract_idx ON generated_documents (contract_id);