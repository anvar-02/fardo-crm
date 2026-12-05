import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, type User } from "../api";
import {
  clientStatusBadge,
  clientStatusNames,
  clientTypeNames,
  type Client,
  type ClientStatus,
  type ClientType,
  type ManagerRef,
} from "../clientTypes";

interface LegalForm {
  id: number;
  name: string;
}

interface Filters {
  type: "" | ClientType;
  legalFormId: string;
  managerId: string;
  status: "" | ClientStatus;
}

const PAGE_SIZE = 50;

function buildQuery(q: string, filters: Filters, offset: number): string {
  const params = new URLSearchParams();
  if (q.trim()) params.set("q", q.trim());
  if (filters.type) params.set("type", filters.type);
  if (filters.legalFormId) params.set("legalFormId", filters.legalFormId);
  if (filters.managerId) params.set("managerId", filters.managerId);
  if (filters.status) params.set("status", filters.status);
  params.set("limit", String(PAGE_SIZE));
  params.set("offset", String(offset));
  return params.toString();
}

export default function Clients({ currentUser }: { currentUser: User }) {
  const canCreate = currentUser.role === "admin" || currentUser.role === "manager";
  const isManager = currentUser.role === "manager";

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [type, setType] = useState<"" | ClientType>("");
  const [legalFormId, setLegalFormId] = useState("");
  const [managerId, setManagerId] = useState("");
  const [status, setStatus] = useState<"" | ClientStatus>("");

  const [clients, setClients] = useState<Client[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [legalForms, setLegalForms] = useState<LegalForm[]>([]);
  const [managers, setManagers] = useState<ManagerRef[]>([]);

  useEffect(() => {
    api<{ items: LegalForm[] }>("/legal-forms")
      .then((data) => setLegalForms(data.items))
      .catch(() => {});
    api<{ managers: ManagerRef[] }>("/clients/managers")
      .then((data) => setManagers(data.managers))
      .catch(() => {});
  }, []);

  // Поиск срабатывает через четверть секунды после последнего нажатия клавиши.
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const filters: Filters = { type, legalFormId, managerId, status };
    api<{ clients: Client[]; total: number }>(`/clients?${buildQuery(debouncedSearch, filters, 0)}`)
      .then((data) => {
        if (cancelled) return;
        setClients(data.clients);
        setTotal(data.total);
        setError("");
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Не удалось загрузить клиентов");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, type, legalFormId, managerId, status]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const filters: Filters = { type, legalFormId, managerId, status };
      const data = await api<{ clients: Client[]; total: number }>(
        `/clients?${buildQuery(debouncedSearch, filters, clients.length)}`
      );
      setClients((prev) => [...prev, ...data.clients]);
      setTotal(data.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить клиентов");
    } finally {
      setLoadingMore(false);
    }
  }

  function resetFilters() {
    setSearch("");
    setDebouncedSearch("");
    setType("");
    setLegalFormId("");
    setManagerId("");
    setStatus("");
  }

  const hasFilters = Boolean(search || type || legalFormId || managerId || status);

  return (
    <>
      <div className="page-header">
        <h1>Клиенты</h1>
        {canCreate && (
          <Link className="btn-primary btn-link" to="/clients/new">
            Добавить клиента
          </Link>
        )}
      </div>
      {isManager && <p className="muted">Показаны клиенты, за которыми закреплены вы.</p>}

      <div className="filters">
        <input
          className="search"
          placeholder="Поиск: название, ФИО, ИНН или телефон"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          className="select"
          value={type}
          onChange={(e) => {
            const value = e.target.value as "" | ClientType;
            setType(value);
            if (value === "individual") setLegalFormId("");
          }}
        >
          <option value="">Все типы</option>
          <option value="individual">{clientTypeNames.individual}</option>
          <option value="legal">{clientTypeNames.legal}</option>
        </select>
        <select
          className="select"
          value={legalFormId}
          disabled={type === "individual"}
          onChange={(e) => setLegalFormId(e.target.value)}
        >
          <option value="">Все ОПФ</option>
          {legalForms.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
        {!isManager && (
          <select className="select" value={managerId} onChange={(e) => setManagerId(e.target.value)}>
            <option value="">Все менеджеры</option>
            {managers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.fullName}
              </option>
            ))}
          </select>
        )}
        <select
          className="select"
          value={status}
          onChange={(e) => setStatus(e.target.value as "" | ClientStatus)}
        >
          <option value="">Все статусы</option>
          {(Object.keys(clientStatusNames) as ClientStatus[]).map((s) => (
            <option key={s} value={s}>
              {clientStatusNames[s]}
            </option>
          ))}
        </select>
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
          <p className="muted result-count">Найдено: {total}</p>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Название / ФИО</th>
                  <th>Тип</th>
                  <th>ОПФ</th>
                  <th>ИНН</th>
                  <th>Телефон</th>
                  <th>Менеджеры</th>
                  <th>Статус</th>
                </tr>
              </thead>
              <tbody>
                {clients.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link to={`/clients/${c.id}`}>{c.name}</Link>
                    </td>
                    <td>{clientTypeNames[c.type]}</td>
                    <td>{c.legalFormName ?? "—"}</td>
                    <td>{c.inn || "—"}</td>
                    <td>{c.phone || "—"}</td>
                    <td>{c.managers.map((m) => m.fullName).join(", ") || "—"}</td>
                    <td>
                      <span className={`badge ${clientStatusBadge[c.status]}`}>
                        {clientStatusNames[c.status]}
                      </span>
                    </td>
                  </tr>
                ))}
                {clients.length === 0 && (
                  <tr>
                    <td colSpan={7} className="muted">
                      Клиентов не найдено. Измените условия поиска или фильтры.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {clients.length < total && (
            <div className="load-more">
              <button className="btn-outline" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? "Загрузка…" : `Показать ещё (${total - clients.length})`}
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}