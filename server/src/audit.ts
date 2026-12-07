import type { AuthUser } from "./auth.js";

// Подойдёт и общее подключение к базе, и подключение внутри транзакции.
export type Db = { query: (text: string, values?: any[]) => Promise<any> };

export interface AuditEntry {
  user: AuthUser | null; // null: действие выполнила система (фоновая задача)
  action: string;
  entityType: string;
  entityId?: number | null;
  entityLabel?: string;
  changes?: Record<string, unknown> | null;
}

export async function writeAudit(db: Db, entry: AuditEntry): Promise<void> {
  await db.query(
    `INSERT INTO audit_log (user_id, user_name, action, entity_type, entity_id, entity_label, changes)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      entry.user?.id ?? null,
      entry.user ? `${entry.user.fullName} (${entry.user.login})` : "Система",
      entry.action,
      entry.entityType,
      entry.entityId ?? null,
      entry.entityLabel ?? "",
      entry.changes ? JSON.stringify(entry.changes) : null,
    ]
  );
}

// Возвращает только изменившиеся поля: { поле: { from, to } }.
// Пустая строка и отсутствие значения считаются одним и тем же.
export function diffFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  keys: string[]
): Record<string, { from: unknown; to: unknown }> {
  const normalize = (value: unknown) => (value === "" || value === undefined ? null : value);
  const changes: Record<string, { from: unknown; to: unknown }> = {};

  for (const key of keys) {
    const from = normalize(before[key]);
    const to = normalize(after[key]);
    if (JSON.stringify(from) !== JSON.stringify(to)) {
      changes[key] = { from, to };
    }
  }
  return changes;
}