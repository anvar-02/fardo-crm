import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, type User } from "../api";
import type { ManagerRef } from "../clientTypes";
import {
  contractStatusBadge,
  contractStatusNames,
  expiryInfo,
  type Contract,
  type ContractStatus,
} from "../contractTypes";
import { billingNames } from "../dealTypes";
import { formatDate, formatMoney } from "../format";

const PAGE_SIZE = 50;

interface Filters {
  q: string;
  status: string;
  managerId: string;
  expiring: boolean;
}

function buildQuery(filters: Filters, offset: number): string {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set("q", filters.q.trim());
  if (filters.status) params.set("status", filters.status);
  if (filters.managerId) params.set("managerId", filters.managerId);
  if (filters.expiring) params.set("expiring", "1");
  params.set("limit", String(PAGE_SIZE));
  params.set("offset", String(offset));
  return params.toString();
}

export default function Contracts({ currentUser }: { currentUser: User }) {
  const isManager = currentUser.role === "manager";
  const isDirector = currentUser.role === "director";

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [status, setStatus] = useState("");
  const [managerId, setManagerId] = useState("");
  const [expiring, setExpiring] = useState(false);

  const [contracts, setContracts] = useState<Contract[]>([]);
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
    const filters: Filters = { q: debouncedSearch, status, managerId, expiring };
    api<{ contracts: Contract[]; total: number }>(`/contracts?${buildQuery(filters, 0)}`)
      .then((data) => {
        if (cancelled) return;
        setContracts(data.contracts);
        setTotal(data.total);
        setError("");
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Не удалось загрузить договоры");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, status, managerId, expiring]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const filters: Filters = { q: debouncedSearch, status, managerId, expiring };
      const data = await api<{ contracts: Contract[]; total: number }>(
        `/contracts?${buildQuery(filters, contracts.length)}`
      );
      setContracts((prev) => [...prev, ...data.contracts]);
      setTotal(data.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить договоры");
    } finally {
      setLoadingMore(false);
    }
  }

  function resetFilters() {
    setSearch("");
    setDebouncedSearch("");
    setStatus("");
    setManagerId("");
    setExpiring(false);
  }

  const hasFilters = Boolean(search || status || managerId || expiring);

  return (
    <>
      <h1>Договоры</h1>
      <p className="muted">
        Договор создаётся из согласованной сделки: откройте сделку и нажмите «Сформировать договор».
      </p>

      <div className="filters">
        <input
          className="search"
          placeholder="Поиск: номер, клиент или услуга"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Все статусы</option>
          {(Object.keys(contractStatusNames) as ContractStatus[]).map((s) => (
            <option key={s} value={s}>
              {contractStatusNames[s]}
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
        <button
          className={expiring ? "btn-primary" : "btn-outline"}
          onClick={() => setExpiring(!expiring)}
        >
          Истекающие
        </button>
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
                  <th>Номер</th>
                  <th>Клиент</th>
                  <th>Услуга</th>
                  <th className="num">Цена, TJS</th>
                  <th>Срок</th>
                  <th>Статус</th>
                </tr>
              </thead>
              <tbody>
                {contracts.map((c) => {
                  const expiry = expiryInfo(c);
                  return (
                    <tr key={c.id}>
                      <td className="nowrap">
                        <Link to={`/contracts/${c.id}`}>{c.number}</Link>
                      </td>
                      <td>
                        <Link to={`/clients/${c.clientId}`}>{c.clientName}</Link>
                      </td>
                      <td>
                        {c.serviceName}
                        <div className="muted small">{billingNames[c.billingType]}</div>
                      </td>
                      <td className="num">{formatMoney(c.price)}</td>
                      <td className="nowrap">
                        {formatDate(c.startDate)} — {c.endDate ? formatDate(c.endDate) : "…"}
                      </td>
                      <td>
                        <span className={`badge ${contractStatusBadge[c.status]}`}>
                          {contractStatusNames[c.status]}
                        </span>
                        {expiry && <span className={`badge ${expiry.badge}`}>{expiry.text}</span>}
                      </td>
                    </tr>
                  );
                })}
                {contracts.length === 0 && (
                  <tr>
                    <td colSpan={6} className="muted">
                      Договоров не найдено.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {contracts.length < total && (
            <div className="load-more">
              <button className="btn-outline" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? "Загрузка…" : `Показать ещё (${total - contracts.length})`}
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}