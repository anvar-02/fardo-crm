import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, type User } from "../api";
import type { ManagerRef } from "../clientTypes";
import { dealStatusBadge, dealStatusNames, billingNames, type Deal, type DealStatus } from "../dealTypes";
import { formatDate, formatMoney } from "../format";

const PAGE_SIZE = 50;

function buildQuery(q: string, status: string, managerId: string, offset: number): string {
  const params = new URLSearchParams();
  if (q.trim()) params.set("q", q.trim());
  if (status) params.set("status", status);
  if (managerId) params.set("managerId", managerId);
  params.set("limit", String(PAGE_SIZE));
  params.set("offset", String(offset));
  return params.toString();
}

export default function Deals({ currentUser }: { currentUser: User }) {
  const [searchParams] = useSearchParams();
  const canCreate = currentUser.role === "admin" || currentUser.role === "manager";
  const isManager = currentUser.role === "manager";
  const isDirector = currentUser.role === "director";

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [status, setStatus] = useState(searchParams.get("status") ?? "");
  const [managerId, setManagerId] = useState("");

  const [deals, setDeals] = useState<Deal[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [managers, setManagers] = useState<ManagerRef[]>([]);

  useEffect(() => {
    api<{ managers: ManagerRef[] }>("/clients/managers")
      .then((data) => setManagers(data.managers))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api<{ deals: Deal[]; total: number }>(`/deals?${buildQuery(debouncedSearch, status, managerId, 0)}`)
      .then((data) => {
        if (cancelled) return;
        setDeals(data.deals);
        setTotal(data.total);
        setError("");
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Не удалось загрузить сделки");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, status, managerId]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const data = await api<{ deals: Deal[]; total: number }>(
        `/deals?${buildQuery(debouncedSearch, status, managerId, deals.length)}`
      );
      setDeals((prev) => [...prev, ...data.deals]);
      setTotal(data.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить сделки");
    } finally {
      setLoadingMore(false);
    }
  }

  function resetFilters() {
    setSearch("");
    setDebouncedSearch("");
    setStatus("");
    setManagerId("");
  }

  const hasFilters = Boolean(search || status || managerId);

  return (
    <>
      <div className="page-header">
        <h1>Сделки</h1>
        {canCreate && (
          <Link className="btn-primary btn-link" to="/deals/new">
            Создать сделку
          </Link>
        )}
      </div>
      {isManager && <p className="muted">Показаны ваши сделки.</p>}

      <div className="filters">
        <input
          className="search"
          placeholder="Поиск: клиент, услуга или номер сделки"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Все статусы</option>
          {(Object.keys(dealStatusNames) as DealStatus[]).map((s) => (
            <option key={s} value={s}>
              {dealStatusNames[s]}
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
        {isDirector && status !== "pending" && (
          <button className="btn-outline" onClick={() => setStatus("pending")}>
            Ожидают согласования
          </button>
        )}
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
                  <th>№</th>
                  <th>Клиент</th>
                  <th>Услуга</th>
                  <th className="num">Цена, TJS</th>
                  <th>Срок</th>
                  <th>Менеджеры</th>
                  <th>Статус</th>
                </tr>
              </thead>
              <tbody>
                {deals.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <Link to={`/deals/${d.id}`}>№{d.id}</Link>
                    </td>
                    <td>
                      <Link to={`/clients/${d.clientId}`}>{d.clientName}</Link>
                    </td>
                    <td>
                      {d.serviceName}
                      <div className="muted small">{billingNames[d.billingType]}</div>
                    </td>
                    <td className="num">
                      {formatMoney(d.price)}
                      {d.price !== d.standardPrice && <div className="muted small">индивидуальная</div>}
                    </td>
                    <td className="nowrap">
                      {formatDate(d.startDate)} — {d.endDate ? formatDate(d.endDate) : "…"}
                    </td>
                    <td>{d.managers.map((m) => m.fullName).join(", ") || "—"}</td>
                    <td>
                      <span className={`badge ${dealStatusBadge[d.status]}`}>
                        {dealStatusNames[d.status]}
                      </span>
                    </td>
                  </tr>
                ))}
                {deals.length === 0 && (
                  <tr>
                    <td colSpan={7} className="muted">
                      Сделок не найдено.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {deals.length < total && (
            <div className="load-more">
              <button className="btn-outline" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? "Загрузка…" : `Показать ещё (${total - deals.length})`}
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}