CREATE TABLE notifications (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  type VARCHAR(40) NOT NULL,
  title VARCHAR(200) NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  link VARCHAR(200) NOT NULL DEFAULT '',
  entity_type VARCHAR(40),
  entity_id INTEGER,
  dedupe_key VARCHAR(100),
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at TIMESTAMPTZ
);

CREATE INDEX notifications_user_idx ON notifications (user_id, is_read, created_at DESC);

-- Для фоновых уведомлений: один и тот же ключ у одного пользователя не повторится.
CREATE UNIQUE INDEX notifications_dedupe_idx
  ON notifications (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;