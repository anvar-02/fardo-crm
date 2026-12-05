CREATE TABLE service_categories (
  id SERIAL PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX service_categories_name_unique ON service_categories (lower(name));

CREATE TABLE legal_forms (
  id SERIAL PRIMARY KEY,
  name VARCHAR(50) NOT NULL,
  full_name VARCHAR(200) NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX legal_forms_name_unique ON legal_forms (lower(name));

CREATE TABLE payment_methods (
  id SERIAL PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  comment TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX payment_methods_name_unique ON payment_methods (lower(name));

CREATE TABLE services (
  id SERIAL PRIMARY KEY,
  name VARCHAR(200) NOT NULL,
  category_id INTEGER NOT NULL REFERENCES service_categories(id),
  billing_type VARCHAR(10) NOT NULL CHECK (billing_type IN ('one_time', 'monthly')),
  base_price NUMERIC(14, 2) NOT NULL CHECK (base_price >= 0),
  description TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX services_name_unique ON services (lower(name));

-- Начальные значения для разработки. По ТЗ (DEP-005) заказчик потом подтверждает
-- свои значения, а администратор меняет их в самой программе.
INSERT INTO legal_forms (name, full_name) VALUES
  ('ООО', 'Общество с ограниченной ответственностью'),
  ('ОАО', 'Открытое акционерное общество'),
  ('ИП', 'Индивидуальный предприниматель');

INSERT INTO payment_methods (name, details, comment) VALUES
  ('Наличные', '', 'Оплата в кассу'),
  ('Банковский перевод', 'Реквизиты уточняются', '');

INSERT INTO service_categories (name) VALUES
  ('Бухгалтерское сопровождение'),
  ('Регистрация и лицензирование');

INSERT INTO services (name, category_id, billing_type, base_price, description)
SELECT 'Ведение бухгалтерского учёта', id, 'monthly', 1500.00, 'Ежемесячное ведение учёта'
FROM service_categories WHERE name = 'Бухгалтерское сопровождение';

INSERT INTO services (name, category_id, billing_type, base_price, description)
SELECT 'Регистрация ООО', id, 'one_time', 3000.00, 'Разовая услуга по регистрации'
FROM service_categories WHERE name = 'Регистрация и лицензирование';