import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, type User } from "../api";
import {
  chargeStateBadge,
  chargeStateNames,
  daysWord,
  type Charge,
  type ChargeState,
} from "../chargeTypes";
import type { Contract } from "../contractTypes";
import { formatDate, formatMoney, formatPeriod, todayDushanbe } from "../format";

const PAGE_SIZE = 50;

interface Sums {
  amount: string;
  paid: string;
  balance: string;
}

interface Filters {
  q: string;
  state: string;
  period: string;
}

function buildQuery(filters: Filters, offset: number): string {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set("q", filters.q.trim());
  if (filters.state) params.set("state", filters.state);
  if (filters.period) params.set("period", filters.period);
  params.set("limit", String(PAGE_SIZE));
  params.set("offset", String(offset));
  return params.toString();
}

function CreateChargeDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: () => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Contract[]>([]);
  const [contract, setContract] = useState<Contract | null>(null);
  const [period, setPeriod] = useState(todayDushanbe().slice(0, 7));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (contract) return;
    const timer = setTimeout(() => {
      api<{ contracts: Contract[] }>(
        `/contracts?status=active&limit=8&q=${encodeURIComponent(query)}`
      )
        .then((data) => setResults(data.contracts))
        .catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [query, contract]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!contract) return;
    setError("");
    setSaving(true);
    try {
      await api("/charges", {
        method: "POST",
        body: {
          contractId: contract.id,
          period: contract.billingType === "monthly" ? period : undefined,
        },
      });
      onCreated();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось создать начисление");
      setSaving(false);
    }
  }

  const monthly = contract?.billingType === "monthly";

  return (
    <div className="modal-backdrop">
      <form className="modal" onSubmit={handleSubmit}>
        <h2>Новое начисление</h2>
        <p className="muted">
          Обычно начисления создаются автоматически. Здесь можно добавить начисление вручную,
          например за месяц, пропущенный до утверждения договора.
        </p>

        <div className="field">
          <span>Активный договор</span>
          {contract ? (
            <div className="picker-chip">
              <span>
                <strong>{contract.number}</strong> · {contract.clientName}
                <div className="muted small">{contract.serviceName}</div>
              </span>
              <button type="button" className="link-button" onClick={() => setContract(null)}>
                Изменить
              </button>
            </div>
          ) : (
            <>
              <input
                className="search"
                style={{ width: "100%" }}
                placeholder="Номер договора или клиент"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoFocus
              />
              <div className="picker-list">
                {results.map((c) => (
                  <button key={c.id} type="button" className="picker-item" onClick={() => setContract(c)}>
                    <span>
                      {c.number} · {c.clientName}
                    </span>
                    <span className="muted">{formatMoney(c.price)}</span>
                  </button>
                ))}
                {results.length === 0 && (
                  <div className="picker-item muted">Активных договоров не найдено</div>
                )}
              </div>
            </>
          )}
        </div>

        {contract && monthly && (
          <label className="field">
            <span>Расчётный месяц</span>
            <input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
          </label>
        )}
        {contract && !monthly && (
          <p className="muted">Разовое начисление будет создано на сегодняшнюю дату.</p>
        )}

        {error && <div className="error">{error}</div>}

        <div className="modal-actions">
          <button type="button" className="btn-outline" onClick={onClose}>
            Отмена
          </button>
          <button
            type="submit"
            className="btn-primary"
            disabled={saving || !contract || (monthly && !period)}
          >
            {saving ? "Создание…" : "Создать начисление"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function Billing({ currentUser }: { currentUser: User }) {
  const canCreate = currentUser.role === "admin" || currentUser.role === "accountant";

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [state, setState] = useState("");
  const [period, setPeriod] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [showCreate, setShowCreate] = useState(false);

  const [charges, setCharges] = useState<Charge[]>([]);
  const [total, setTotal] = useState(0);
  const [sums, setSums] = useState<Sums | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const filters: Filters = { q: debouncedSearch, state, period };
    api<{ charges: Charge[]; total: number; sums: Sums }>(`/charges?${buildQuery(filters, 0)}`)
      .then((data) => {
        if (cancelled) return;
        setCharges(data.charges);
        setTotal(data.total);
        setSums(data.sums);
        setError("");
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Не удалось загрузить начисления");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, state, period, reloadKey]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const filters: Filters = { q: debouncedSearch, state, period };
      const data = await api<{ charges: Charge[]; total: number }>(
        `/charges?${buildQuery(filters, charges.length)}`
      );
      setCharges((prev) => [...prev, ...data.charges]);
      setTotal(data.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить начисления");
    } finally {
      setLoadingMore(false);
    }
  }

  function resetFilters() {
    setSearch("");
    setDebouncedSearch("");
    setState("");
    setPeriod("");
  }

  const hasFilters = Boolean(search || state || period);

  return (
    <>
      <div className="page-header">
        <h1>Начисления и счета</h1>
        {canCreate && (
          <button className="btn-primary" onClick={() => setShowCreate(true)}>
            Создать начисление
          </button>
        )}
      </div>
      <p className="muted">
        Начисления создаются автоматически из активных договоров, а счёт на каждое начисление
        формируется сам: <Link to="/invoices">реестр счетов</Link>.
      </p>

      <div className="filters">
        <input
          className="search"
          placeholder="Поиск: клиент или номер договора"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select className="select" value={state} onChange={(e) => setState(e.target.value)}>
          <option value="">Все статусы</option>
          {(Object.keys(chargeStateNames) as ChargeState[]).map((s) => (
            <option key={s} value={s}>
              {chargeStateNames[s]}
            </option>
          ))}
        </select>
        <label className="date-filter">
          Месяц
          <input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
        </label>
        {hasFilters && (
          <button className="btn-outline" onClick={resetFilters}>
            Сбросить
          </button>
        )}
      </div>

      {sums && (
        <div className="totals">
          <div className="total-box">
            <div className="label">Начислено</div>
            <div className="value">{formatMoney(sums.amount)} TJS</div>
          </div>
          <div className="total-box">
            <div className="label">Оплачено</div>
            <div className="value">{formatMoney(sums.paid)} TJS</div>
          </div>
          <div className="total-box">
            <div className="label">Остаток к оплате</div>
            <div className="value">{formatMoney(sums.balance)} TJS</div>
          </div>
        </div>
      )}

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
                  <th>Договор</th>
                  <th>Период</th>
                  <th>Срок оплаты</th>
                  <th className="num">Сумма, TJS</th>
                  <th className="num">Остаток, TJS</th>
                  <th>Статус</th>
                </tr>
              </thead>
              <tbody>
                {charges.map((c) => (
                  <tr key={c.id} className={c.state === "cancelled" ? "row-inactive" : ""}>
                    <td>
                      <Link to={`/billing/${c.id}`}>№{c.id}</Link>
                    </td>
                    <td>
                      <Link to={`/clients/${c.clientId}`}>{c.clientName}</Link>
                    </td>
                    <td className="nowrap">
                      <Link to={`/contracts/${c.contractId}`}>{c.contractNumber}</Link>
                    </td>
                    <td>{c.kind === "monthly" ? formatPeriod(c.period) : "Разовое"}</td>
                    <td className="nowrap">{formatDate(c.dueDate)}</td>
                    <td className="num">{formatMoney(c.amount)}</td>
                    <td className="num">{formatMoney(c.balance)}</td>
                    <td>
                      <span className={`badge ${chargeStateBadge[c.state]}`}>
                        {chargeStateNames[c.state]}
                      </span>
                      {c.state === "overdue" && (
                        <div className="muted small">
                          {c.daysOverdue} {daysWord(c.daysOverdue)}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
                {charges.length === 0 && (
                  <tr>
                    <td colSpan={8} className="muted">
                      Начислений не найдено.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {charges.length < total && (
            <div className="load-more">
              <button className="btn-outline" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? "Загрузка…" : `Показать ещё (${total - charges.length})`}
              </button>
            </div>
          )}
        </>
      )}

      {showCreate && (
        <CreateChargeDialog
          onClose={() => setShowCreate(false)}
          onCreated={() => {
            setShowCreate(false);
            setReloadKey((n) => n + 1);
          }}
        />
      )}
    </>
  );
}