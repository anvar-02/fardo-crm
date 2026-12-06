import type { Db } from "./audit.js";

export interface NewNotification {
  type: string;
  title: string;
  body?: string;
  link?: string;
  entityType?: string;
  entityId?: number;
  dedupeKey?: string;
}

type MaybeId = number | null | undefined;

// Создаёт уведомление каждому активному пользователю из списка.
// exceptUserId: автор действия, ему уведомление не нужно.
export async function notifyUsers(
  db: Db,
  userIds: MaybeId[],
  n: NewNotification,
  exceptUserId?: number
): Promise<void> {
  const ids = [
    ...new Set(userIds.filter((id): id is number => typeof id === "number" && id !== exceptUserId)),
  ];
  if (ids.length === 0) return;

  await db.query(
    `INSERT INTO notifications (user_id, type, title, body, link, entity_type, entity_id, dedupe_key)
     SELECT u.id, $2::varchar, $3::varchar, $4::text, $5::varchar, $6::varchar, $7::int, $8::varchar
     FROM users u
     WHERE u.id = ANY($1::int[]) AND u.is_active
     ON CONFLICT DO NOTHING`,
    [
      ids,
      n.type,
      n.title,
      n.body ?? "",
      n.link ?? "",
      n.entityType ?? null,
      n.entityId ?? null,
      n.dedupeKey ?? null,
    ]
  );
}

export async function notifyRoles(
  db: Db,
  roles: string[],
  n: NewNotification,
  exceptUserId?: number
): Promise<void> {
  const result = await db.query(
    "SELECT id FROM users WHERE role = ANY($1::text[]) AND is_active",
    [roles]
  );
  await notifyUsers(
    db,
    result.rows.map((r: { id: number }) => r.id),
    n,
    exceptUserId
  );
}

// Тем, кто ведёт сделку: ответственные менеджеры и создатель сделки.
export async function notifyDealTeam(
  db: Db,
  dealId: number,
  n: NewNotification,
  exceptUserId?: number,
  extraUserIds: MaybeId[] = []
): Promise<void> {
  const result = await db.query(
    `SELECT user_id AS id FROM deal_managers WHERE deal_id = $1
     UNION
     SELECT created_by AS id FROM deals WHERE id = $1 AND created_by IS NOT NULL`,
    [dealId]
  );
  await notifyUsers(
    db,
    [...result.rows.map((r: { id: number }) => r.id), ...extraUserIds],
    n,
    exceptUserId
  );
}