import { Router } from "express";
import { pool, withTransaction } from "../db.js";
import { diffFields, writeAudit, type Db } from "../audit.js";
import { requireAuth, requirePasswordChanged, requireRole, type AuthUser } from "../auth.js";
import { asyncHandler } from "../http.js";
import { money, parseDate, PRICE_PATTERN, validManagerIds } from "../validation.js";
import { notifyDealTeam, notifyRoles } from "../notifications.js";

export const dealsRouter = Router();
dealsRouter.use(requireAuth, requirePasswordChanged);

const STATUSES = ["draft", "pending", "approved", "rejected", "closed"];
const ACTIONS = ["submit", "approve", "return", "reject", "close"];
const VIEW_ALL_ROLES = ["admin", "accountant", "director"];

const SELECT = `
  SELECT d.id, d.client_id, c.name AS client_name, c.type AS client_type,
         d.service_id, d.service_name, d.billing_type, d.standard_price, d.price, d.price_comment,
         to_char(d.start_date, 'YYYY-MM-DD') AS start_date,
         to_char(d.end_date, 'YYYY-MM-DD') AS end_date,
         d.comment, d.status, d.created_by, d.created_at, d.updated_at,
         COALESCE((
           SELECT json_agg(json_build_object('id', u.id, 'fullName', u.full_name) ORDER BY u.full_name)
           FROM deal_managers dm
           JOIN users u ON u.id = dm.user_id
           WHERE dm.deal_id = d.id
         ), '[]'::json) AS managers
  FROM deals d
  JOIN clients c ON c.id = d.client_id`;

// ---------- права доступа ----------

function isOwn(user: AuthUser, row: any): boolean {
  const managers: { id: number }[] = row.managers ?? [];
  return row.created_by === user.id || managers.some((m) => m.id === user.id);
}

function canView(user: AuthUser, row: any): boolean {
  return VIEW_ALL_ROLES.includes(user.role) || isOwn(user, row);
}

function canManage(user: AuthUser, row: any): boolean {
  return user.role === "admin" || (user.role === "manager" && isOwn(user, row));
}

// Какие действия доступны этому пользователю с этой сделкой прямо сейчас.
function allowedActions(user: AuthUser, row: any): string[] {
  if (row.status === "draft") return canManage(user, row) ? ["submit", "close"] : [];
  if (row.status === "pending") {
    return user.role === "director" ? ["approve", "return", "reject"] : [];
  }
  if (row.status === "approved") return canManage(user, row) ? ["close"] : [];
  return [];
}

function toDto(row: any, user: AuthUser) {
  return {
    id: row.id,
    clientId: row.client_id,
    clientName: row.client_name,
    clientType: row.client_type,
    serviceId: row.service_id,
    serviceName: row.service_name,
    billingType: row.billing_type,
    standardPrice: row.standard_price,
    price: row.price,
    priceComment: row.price_comment,
    startDate: row.start_date,
    endDate: row.end_date,
    comment: row.comment,
    status: row.status,
    managers: row.managers,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    canEdit: row.status === "draft" && canManage(user, row),
    allowedActions: allowedActions(user, row),
  };
}

// ---------- журнал ----------

const AUDIT_KEYS = [
  "clientName",
  "serviceName",
  "standardPrice",
  "price",
  "priceComment",
  "startDate",
  "endDate",
  "comment",
  "status",
  "managers",
];

function auditSnapshot(row: any): Record<string, unknown> {
  return {
    clientName: row.client_name,
    serviceName: row.service_name,
    standardPrice: row.standard_price,
    price: row.price,
    priceComment: row.price_comment,
    startDate: row.start_date,
    endDate: row.end_date,
    comment: row.comment,
    status: row.status,
    managers: (row.managers ?? []).map((m: { fullName: string }) => m.fullName).join(", "),
  };
}

function dealLabel(row: any): string {
  return `Сделка №${row.id}: ${row.client_name}`;
}

function userName(user: AuthUser): string {
  return `${user.fullName} (${user.login})`;
}

// ---------- вспомогательное ----------

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

async function loadDeal(id: number, db: Db = pool, lock = false) {
  const result = await db.query(`${SELECT} WHERE d.id = $1 ${lock ? "FOR UPDATE OF d" : ""}`, [id]);
  return result.rows[0];
}

async function setDealManagers(db: Db, dealId: number, ids: number[]) {
  await db.query("DELETE FROM deal_managers WHERE deal_id = $1", [dealId]);
  if (ids.length > 0) {
    await db.query(
      "INSERT INTO deal_managers (deal_id, user_id) SELECT $1, unnest($2::int[])",
      [dealId, ids]
    );
  }
}

// Клиент, с которым пользователь вправе работать (менеджер: только свои).
async function loadClientForDeal(user: AuthUser, clientId: number) {
  const result = await pool.query(
    `SELECT c.id, c.name, c.status,
            (c.created_by = $2 OR EXISTS (
               SELECT 1 FROM client_managers cm WHERE cm.client_id = c.id AND cm.user_id = $2
            )) AS own
     FROM clients c WHERE c.id = $1`,
    [clientId, user.id]
  );
  const row = result.rows[0];
  if (!row) return null;
  if (user.role === "manager" && !row.own) return null;
  return row;
}

// Собирает и проверяет данные сделки. Название услуги и стандартная цена
// копируются в сделку и дальше не зависят от справочника (BR-010).
async function buildDealData(
  body: any,
  existing: any | null
): Promise<{ data: Record<string, unknown> } | { error: string }> {
  const has = (key: string) => body?.[key] !== undefined;

  let serviceId: number;
  if (has("serviceId")) serviceId = Number(body.serviceId);
  else if (existing) serviceId = existing.service_id;
  else return { error: "Выберите услугу" };
  if (!Number.isInteger(serviceId) || serviceId <= 0) return { error: "Выберите услугу" };

  const serviceResult = await pool.query(
    "SELECT id, name, billing_type, base_price, is_active FROM services WHERE id = $1",
    [serviceId]
  );
  const service = serviceResult.rows[0];
  if (!service) return { error: "Услуга не найдена" };
  if (!service.is_active && existing?.service_id !== serviceId) {
    return { error: "Эта услуга неактивна, выберите другую" };
  }

  const standard: string = service.base_price;

  let price: string;
  if (has("price")) {
    const raw = String(body.price ?? "").trim().replace(",", ".");
    if (!PRICE_PATTERN.test(raw)) {
      return { error: "Цена: число не меньше 0, не больше двух знаков после запятой" };
    }
    price = money(raw);
  } else if (existing && existing.service_id === serviceId) {
    price = existing.price;
  } else {
    price = standard;
  }

  let priceComment = has("priceComment")
    ? String(body.priceComment ?? "").trim()
    : (existing?.price_comment ?? "");
  if (priceComment.length > 1000) return { error: "Комментарий к цене не длиннее 1000 символов" };
  if (price === standard) priceComment = "";
  else if (!priceComment) return { error: "Для индивидуальной цены укажите комментарий" };

  const start =
    has("startDate") || !existing
      ? parseDate(body?.startDate, "Дата начала")
      : { value: existing.start_date as string | null };
  if ("error" in start) return start;
  if (!start.value) return { error: "Укажите дату начала" };

  const end = has("endDate")
    ? parseDate(body.endDate, "Дата окончания")
    : { value: (existing?.end_date ?? null) as string | null };
  if ("error" in end) return end;

  if (service.billing_type === "monthly" && !end.value) {
    return { error: "Для ежемесячной услуги укажите дату окончания" };
  }
  if (end.value && end.value < start.value) return { error: "Дата окончания раньше даты начала" };

  const comment = has("comment") ? String(body.comment ?? "").trim() : (existing?.comment ?? "");
  if (comment.length > 2000) return { error: "Комментарий не длиннее 2000 символов" };

  return {
    data: {
      service_id: serviceId,
      service_name: service.name,
      billing_type: service.billing_type,
      standard_price: standard,
      price,
      price_comment: priceComment,
      start_date: start.value,
      end_date: end.value,
      comment,
    },
  };
}

// ---------- маршруты ----------

dealsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const where: string[] = [];
    const params: unknown[] = [];
    const add = (value: unknown) => {
      params.push(value);
      return `$${params.length}`;
    };

    if (user.role === "manager") {
      const p = add(user.id);
      where.push(
        `(d.created_by = ${p} OR EXISTS (
           SELECT 1 FROM deal_managers dm WHERE dm.deal_id = d.id AND dm.user_id = ${p}))`
      );
    }

    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (q) {
      const like = `%${escapeLike(q)}%`;
      const parts = [`c.name ILIKE ${add(like)}`, `d.service_name ILIKE ${add(like)}`];
      if (/^\d{1,9}$/.test(q)) parts.push(`d.id = ${add(Number(q))}`);
      where.push(`(${parts.join(" OR ")})`);
    }

    const status = req.query.status;
    if (typeof status === "string" && status) {
      if (!STATUSES.includes(status)) {
        res.status(400).json({ message: "Некорректный статус" });
        return;
      }
      where.push(`d.status = ${add(status)}`);
    }

    const clientId = Number(req.query.clientId);
    if (req.query.clientId && Number.isInteger(clientId)) {
      where.push(`d.client_id = ${add(clientId)}`);
    }

    const serviceId = Number(req.query.serviceId);
    if (req.query.serviceId && Number.isInteger(serviceId)) {
      where.push(`d.service_id = ${add(serviceId)}`);
    }

    const managerId = Number(req.query.managerId);
    if (req.query.managerId && Number.isInteger(managerId)) {
      where.push(
        `EXISTS (SELECT 1 FROM deal_managers dm2
                 WHERE dm2.deal_id = d.id AND dm2.user_id = ${add(managerId)})`
      );
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const count = await pool.query(
      `SELECT count(*)::int AS total
       FROM deals d JOIN clients c ON c.id = d.client_id ${whereSql}`,
      params
    );

    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const offset = Math.max(Number(req.query.offset) || 0, 0);
    const rows = await pool.query(
      `${SELECT} ${whereSql} ORDER BY d.id DESC LIMIT ${add(limit)} OFFSET ${add(offset)}`,
      params
    );

    res.json({ deals: rows.rows.map((row) => toDto(row, user)), total: count.rows[0].total });
  })
);

dealsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "Некорректный идентификатор" });
      return;
    }
    const row = await loadDeal(id);
    if (!row || !canView(user, row)) {
      res.status(404).json({ message: "Сделка не найдена" });
      return;
    }

    const events = await pool.query(
      `SELECT id, created_at, user_name, action, from_status, to_status, comment
       FROM deal_events WHERE deal_id = $1 ORDER BY created_at DESC, id DESC`,
      [id]
    );

    res.json({
      deal: toDto(row, user),
      events: events.rows.map((e) => ({
        id: e.id,
        createdAt: e.created_at,
        userName: e.user_name,
        action: e.action,
        fromStatus: e.from_status,
        toStatus: e.to_status,
        comment: e.comment,
      })),
    });
  })
);

dealsRouter.post(
  "/",
  requireRole("admin", "manager"),
  asyncHandler(async (req, res) => {
    const user = req.user!;

    const clientId = Number(req.body?.clientId);
    if (!Number.isInteger(clientId) || clientId <= 0) {
      res.status(400).json({ message: "Выберите клиента" });
      return;
    }
    const client = await loadClientForDeal(user, clientId);
    if (!client) {
      res.status(404).json({ message: "Клиент не найден" });
      return;
    }
    if (client.status === "archived") {
      res.status(400).json({ message: "Для архивного клиента нельзя создать сделку" });
      return;
    }

    const built = await buildDealData(req.body, null);
    if ("error" in built) {
      res.status(400).json({ message: built.error });
      return;
    }

    let managerIds: number[];
    if (user.role === "manager") {
      managerIds = [user.id];
    } else {
      const ids = await validManagerIds(req.body?.managerIds ?? []);
      if (ids === null) {
        res.status(400).json({ message: "Некорректный список менеджеров" });
        return;
      }
      managerIds = ids;
    }

    const data = { ...built.data, client_id: clientId, created_by: user.id };
    const columns = Object.keys(data);
    const values = Object.values(data);

    const newId = await withTransaction(async (db) => {
      const inserted = await db.query(
        `INSERT INTO deals (${columns.join(", ")})
         VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING id`,
        values
      );
      const id: number = inserted.rows[0].id;
      await setDealManagers(db, id, managerIds);
      await db.query(
        `INSERT INTO deal_events (deal_id, user_id, user_name, action, from_status, to_status)
         VALUES ($1, $2, $3, 'create', NULL, 'draft')`,
        [id, user.id, userName(user)]
      );

      const created = await loadDeal(id, db);
      await writeAudit(db, {
        user,
        action: "create",
        entityType: "deal",
        entityId: id,
        entityLabel: dealLabel(created),
        changes: diffFields({}, auditSnapshot(created), AUDIT_KEYS),
      });
      return id;
    });

    res.status(201).json({ deal: toDto(await loadDeal(newId), user) });
  })
);

dealsRouter.patch(
  "/:id",
  requireRole("admin", "manager"),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "Некорректный идентификатор" });
      return;
    }

    const existing = await loadDeal(id);
    if (!existing || !canView(user, existing)) {
      res.status(404).json({ message: "Сделка не найдена" });
      return;
    }
    if (!canManage(user, existing)) {
      res.status(403).json({ message: "Недостаточно прав" });
      return;
    }
    if (existing.status !== "draft") {
      res.status(409).json({ message: "Изменять можно только сделку в статусе «Черновик»" });
      return;
    }
    if (user.role !== "admin" && req.body?.managerIds !== undefined) {
      res.status(403).json({ message: "Назначать ответственных менеджеров может администратор" });
      return;
    }
    if (req.body?.clientId !== undefined && Number(req.body.clientId) !== existing.client_id) {
      res.status(400).json({ message: "Клиента в сделке изменить нельзя" });
      return;
    }

    const built = await buildDealData(req.body, existing);
    if ("error" in built) {
      res.status(400).json({ message: built.error });
      return;
    }

    let managerIds: number[] | null = null;
    if (req.body?.managerIds !== undefined) {
      const ids = await validManagerIds(req.body.managerIds);
      if (ids === null) {
        res.status(400).json({ message: "Некорректный список менеджеров" });
        return;
      }
      managerIds = ids;
    }

    const columns = Object.keys(built.data);
    const values = Object.values(built.data);
    const sets = columns.map((column, i) => `${column} = $${i + 1}`);
    sets.push("updated_at = now()");
    values.push(id);

    const saved = await withTransaction(async (db) => {
      const before = await loadDeal(id, db, true);
      if (before.status !== "draft") return false;

      await db.query(`UPDATE deals SET ${sets.join(", ")} WHERE id = $${values.length}`, values);
      if (managerIds !== null) await setDealManagers(db, id, managerIds);
      const after = await loadDeal(id, db);

      const changes = diffFields(auditSnapshot(before), auditSnapshot(after), AUDIT_KEYS);
      if (Object.keys(changes).length > 0) {
        await writeAudit(db, {
          user,
          action: "update",
          entityType: "deal",
          entityId: id,
          entityLabel: dealLabel(after),
          changes,
        });
      }
      return true;
    });

    if (!saved) {
      res.status(409).json({ message: "Изменять можно только сделку в статусе «Черновик»" });
      return;
    }

    res.json({ deal: toDto(await loadDeal(id), user) });
  })
);

// Переходы между статусами.
dealsRouter.post(
  "/:id/transition",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const id = Number(req.params.id);
    const action = req.body?.action;
    const comment = typeof req.body?.comment === "string" ? req.body.comment.trim() : "";

    if (!Number.isInteger(id)) {
      res.status(400).json({ message: "Некорректный идентификатор" });
      return;
    }
    if (!ACTIONS.includes(action)) {
      res.status(400).json({ message: "Неизвестное действие" });
      return;
    }
    if (comment.length > 1000) {
      res.status(400).json({ message: "Комментарий не длиннее 1000 символов" });
      return;
    }

    type Outcome = { error: { status: number; message: string } } | { ok: true };

    const outcome = await withTransaction(async (db): Promise<Outcome> => {
      // Блокировка строки: два одновременных решения по одной сделке не пройдут.
      const before = await loadDeal(id, db, true);
      if (!before || !canView(user, before)) {
        return { error: { status: 404, message: "Сделка не найдена" } };
      }
      if (!allowedActions(user, before).includes(action)) {
        return {
          error: {
            status: 409,
            message: "Это действие недоступно: проверьте статус сделки и свои права",
          },
        };
      }
      if ((action === "return" || action === "reject") && !comment) {
        return { error: { status: 400, message: "Укажите причину" } };
      }
            if (action === "close") {
        const open = await db.query(
          "SELECT 1 FROM contracts WHERE deal_id = $1 AND status IN ('draft', 'pending', 'active')",
          [id]
        );
        if (open.rows.length > 0) {
          return {
            error: {
              status: 409,
              message: "У сделки есть незавершённый договор. Сначала завершите или отмените его",
            },
          };
        }
      }

      let toStatus: string;
      let eventComment = comment;

      if (action === "submit") {
        const serviceResult = await db.query(
          "SELECT name, billing_type, base_price, is_active FROM services WHERE id = $1",
          [before.service_id]
        );
        const service = serviceResult.rows[0];
        if (!service || !service.is_active) {
          return {
            error: {
              status: 409,
              message: "Услуга сделки неактивна. Измените сделку и выберите действующую услугу",
            },
          };
        }

        const differs = before.price !== service.base_price;
        if (differs && !String(before.price_comment).trim()) {
          return {
            error: { status: 400, message: "Для индивидуальной цены укажите комментарий в сделке" },
          };
        }

        // На момент отправки фиксируем актуальную стандартную цену.
        await db.query(
          "UPDATE deals SET service_name = $1, billing_type = $2, standard_price = $3 WHERE id = $4",
          [service.name, service.billing_type, service.base_price, id]
        );

        toStatus = differs ? "pending" : "approved";
        if (!eventComment) {
          eventComment = differs
            ? "Индивидуальная цена, требуется согласование руководителя"
            : "Стандартная цена, согласование руководителя не требуется";
        }
      } else if (action === "approve") {
        toStatus = "approved";
      } else if (action === "return") {
        toStatus = "draft";
      } else if (action === "reject") {
        toStatus = "rejected";
      } else {
        toStatus = "closed";
      }

      await db.query("UPDATE deals SET status = $1, updated_at = now() WHERE id = $2", [
        toStatus,
        id,
      ]);
      await db.query(
        `INSERT INTO deal_events (deal_id, user_id, user_name, action, from_status, to_status, comment)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [id, user.id, userName(user), action, before.status, toStatus, eventComment]
      );

      const after = await loadDeal(id, db);
      const changes = diffFields(auditSnapshot(before), auditSnapshot(after), [
        "status",
        "serviceName",
        "standardPrice",
      ]);
      if (comment) changes.decisionComment = { from: null, to: comment };

      await writeAudit(db, {
        user,
        action,
        entityType: "deal",
        entityId: id,
        entityLabel: dealLabel(after),
        changes,
      });
            const link = `/deals/${id}`;
      const label = `Сделка №${id}, ${after.client_name}`;
      if (action === "submit" && toStatus === "pending") {
        await notifyRoles(
          db,
          ["director"],
          {
            type: "deal_pending",
            title: "Сделка ожидает согласования цены",
            body: label,
            link,
            entityType: "deal",
            entityId: id,
          },
          user.id
        );
      } else if (action === "approve" || action === "return" || action === "reject") {
        const titles: Record<string, string> = {
          approve: "Сделка согласована",
          return: "Сделка возвращена на доработку",
          reject: "Сделка отклонена",
        };
        await notifyDealTeam(
          db,
          id,
          {
            type: `deal_${action}`,
            title: titles[action],
            body: comment ? `${label}. ${comment}` : label,
            link,
            entityType: "deal",
            entityId: id,
          },
          user.id
        );
      }
      return { ok: true };
    });

    if ("error" in outcome) {
      res.status(outcome.error.status).json({ message: outcome.error.message });
      return;
    }

    res.json({ deal: toDto(await loadDeal(id), user) });
  })
);