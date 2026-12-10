import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { actionNames, entityTypeNames, fieldNames, formatChangeValue } from "../auditLabels";
import { formatTimestamp } from "../format";

interface Change {
  from: unknown;
  to: unknown;
}

interface AuditEntry {
  id: number;
  createdAt: string;
  userId: number | null;
  userName: string;
  action: string;
  entityType: string;
  entityId: number | null;
  entityLabel: string;
  changes: Record<string, Change> | null;
}

interface UserRef {
  id: number;
  fullName: string;
  login: string;
}

interface Filters {
  entityType: string;
  entityId: string;
  userId: string;
  action: string;
  dateFrom: string;
  dateTo: string;
}

const PAGE_SIZE = 50;
const ENTITY_FILTER_TYPES = [
  "user",
  "client",
  "deal",
  "contract",
  "template",
  "charge",
  "payment",
  "invoice",
  "act",
];
const ENTITY_ROUTES: Record<string, string> = {
  client: "clients",
  deal: "deals",
  contract: "contracts",
  charge: "billing",
  payment: "payments",
  act: "acts",
};

function buildQuery(filters: Filters, offset: number): string {
  const params = new URLSearchParams();
  if (filters.entityType) params.set("entityType", filters.entityType);
  if (filters.entityId) params.set("entityId", filters.entityId);
  if (filters.userId) params.set("userId", filters.userId);
  if (filters.action) params.set("action", filters.action);
  if (filters.dateFrom) params.set("dateFrom", filters.dateFrom);
  if (filters.dateTo) params.set("dateTo", filters.dateTo);
  params.set("limit", String(PAGE_SIZE));
  params.set("offset", String(offset));
  return params.toString();
}

function ChangesList({ changes }: { changes: Record<string, Change> | null }) {
  if (!changes || Object.keys(changes).length === 0) return <span className="muted">—</span>;

  return (
    <ul className="changes">
      {Object.entries(changes).map(([field, change]) => (
        <li key={field}>
          <strong>{fieldNames[field] ?? field}:</strong>{" "}
          {change.from === null || change.from === undefined ? (
            <span className="new">{formatChangeValue(field, change.to)}</span>
          ) : (
            <>
              <span className="old">{formatChangeValue(field, change.from)}</span>
              {" → "}
              <span className="new">{formatChangeValue(field, change.to)}</span>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

export default function Audit() {
  const [searchParams, setSearchParams] = useSearchParams();
  const entityId = searchParams.get("entityId") ?? "";

  const [entityType, setEntityType] = useState(searchParams.get("entityType") ?? "");
  const [userId, setUserId] = useState("");
  const [action, setAction] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [users, setUsers] = useState<UserRef[]>([]);

  useEffect(() => {
    api<{ users: UserRef[] }>("/users")
      .then((data) => setUsers(data.users))
      .catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const filters: Filters = { entityType, entityId, userId, action, dateFrom, dateTo };
    api<{ entries: AuditEntry[]; total: number }>(`/audit?${buildQuery(filters, 0)}`)
      .then((data) => {
        if (cancelled) return;
        setEntries(data.entries);
        setTotal(data.total);
        setError("");
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Не удалось загрузить журнал");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [entityType, entityId, userId, action, dateFrom, dateTo]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const filters: Filters = { entityType, entityId, userId, action, dateFrom, dateTo };
      const data = await api<{ entries: AuditEntry[]; total: number }>(
        `/audit?${buildQuery(filters, entries.length)}`
      );
      setEntries((prev) => [...prev, ...data.entries]);
      setTotal(data.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить журнал");
    } finally {
      setLoadingMore(false);
    }
  }

  function resetFilters() {
    setEntityType("");
    setUserId("");
    setAction("");
    setDateFrom("");
    setDateTo("");
    setSearchParams({});
  }

  const hasFilters = Boolean(entityType || entityId || userId || action || dateFrom || dateTo);

  return (
    <>
      <h1>Журнал действий</h1>
      <p className="muted">
        Записи журнала нельзя изменить или удалить. Время указано по Душанбе.
      </p>

      {entityId && (
        <div className="warning">
          Показана история записи: {entityTypeNames[entityType] ?? entityType} №{entityId}.
        </div>
      )}

      <div className="filters">
        <select className="select" value={entityType} onChange={(e) => setEntityType(e.target.value)}>
          <option value="">Все объекты</option>
          {ENTITY_FILTER_TYPES.map((t) => (
            <option key={t} value={t}>
              {entityTypeNames[t]}
            </option>
          ))}
        </select>
        <select className="select" value={userId} onChange={(e) => setUserId(e.target.value)}>
          <option value="">Все пользователи</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.fullName} ({u.login})
            </option>
          ))}
        </select>
        <select className="select" value={action} onChange={(e) => setAction(e.target.value)}>
          <option value="">Все действия</option>
          {Object.entries(actionNames).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <label className="date-filter">
          С
          <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
        </label>
        <label className="date-filter">
          По
          <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
        </label>
        {hasFilters && (
          <button className="btn-outline" onClick={resetFilters}>
            Сбросить
          </button>
        )}
      </div>

      {error && <div className="error">{error}</div>}

      {loading ? (
        <p className="muted">Загрузка…</p>
      ) : (
        <>
          <p className="muted result-count">Записей: {total}</p>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Дата и время</th>
                  <th>Пользователь</th>
                  <th>Действие</th>
                  <th>Объект</th>
                  <th>Изменения</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id}>
                    <td className="nowrap">{formatTimestamp(e.createdAt)}</td>
                    <td>{e.userName}</td>
                    <td>{actionNames[e.action] ?? e.action}</td>
                    <td>
                      <div className="muted small">{entityTypeNames[e.entityType] ?? e.entityType}</div>
                                                                  {ENTITY_ROUTES[e.entityType] && e.entityId ? (
                        <Link to={`/${ENTITY_ROUTES[e.entityType]}/${e.entityId}`}>
                          {e.entityLabel}
                        </Link>
                      ) : (
                        e.entityLabel
                      )}
                    </td>
                    <td>
                      <ChangesList changes={e.changes} />
                    </td>
                  </tr>
                ))}
                {entries.length === 0 && (
                  <tr>
                    <td colSpan={5} className="muted">
                      Записей не найдено.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {entries.length < total && (
            <div className="load-more">
              <button className="btn-outline" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? "Загрузка…" : `Показать ещё (${total - entries.length})`}
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}