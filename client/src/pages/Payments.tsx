import { Fragment, useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, type User } from "../api";
import { daysWord, type Charge } from "../chargeTypes";
import { formatDate, formatMoney, formatPeriod } from "../format";
import type { Debtor, Payment } from "../paymentTypes";
import RegisterPaymentDialog, { type PaymentPreset } from "../RegisterPaymentDialog";

const PAGE_SIZE = 50;

function PaymentsTab({
  reloadKey,
  onChanged,
}: {
  reloadKey: number;
  onChanged: () => void;
}) {
  void onChanged;
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [status, setStatus] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const [payments, setPayments] = useState<Payment[]>([]);
  const [total, setTotal] = useState(0);
  const [sum, setSum] = useState("0");
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const query = useCallback(
    (offset: number) => {
      const params = new URLSearchParams();
      if (debouncedSearch.trim()) params.set("q", debouncedSearch.trim());
      if (status) params.set("status", status);
      if (dateFrom) params.set("dateFrom", dateFrom);
      if (dateTo) params.set("dateTo", dateTo);
      params.set("limit", String(PAGE_SIZE));
      params.set("offset", String(offset));
      return `/payments?${params.toString()}`;
    },
    [debouncedSearch, status, dateFrom, dateTo]
  );

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api<{ payments: Payment[]; total: number; sum: string }>(query(0))
      .then((data) => {
        if (cancelled) return;
        setPayments(data.payments);
        setTotal(data.total);
        setSum(data.sum);
        setError("");
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Не удалось загрузить оплаты");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [query, reloadKey]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const data = await api<{ payments: Payment[]; total: number }>(query(payments.length));
      setPayments((prev) => [...prev, ...data.payments]);
      setTotal(data.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить оплаты");
    } finally {
      setLoadingMore(false);
    }
  }

  const hasFilters = Boolean(search || status || dateFrom || dateTo);

  return (
    <>
      <div className="filters">
        <input
          className="search"
          placeholder="Поиск: клиент, договор или получатель"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Все оплаты</option>
          <option value="posted">Проведённые</option>
          <option value="cancelled">Отменённые</option>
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
          <button
            className="btn-outline"
            onClick={() => {
              setSearch("");
              setDebouncedSearch("");
              setStatus("");
              setDateFrom("");
              setDateTo("");
            }}
          >
            Сбросить
          </button>
        )}
      </div>

      <div className="totals">
        <div className="total-box">
          <div className="label">Проведено оплат</div>
          <div className="value">{formatMoney(sum)} TJS</div>
        </div>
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
                  <th>Дата</th>
                  <th>Клиент</th>
                  <th>Договор</th>
                  <th className="num">Сумма, TJS</th>
                  <th className="num">Аванс, TJS</th>
                  <th>Способ</th>
                  <th>Статус</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id} className={p.status === "cancelled" ? "row-inactive" : ""}>
                    <td>
                      <Link to={`/payments/${p.id}`}>№{p.id}</Link>
                    </td>
                    <td className="nowrap">{formatDate(p.paidAt)}</td>
                    <td>
                      <Link to={`/clients/${p.clientId}`}>{p.clientName}</Link>
                    </td>
                    <td className="nowrap">
                      {p.contractId ? (
                        <Link to={`/contracts/${p.contractId}`}>{p.contractNumber}</Link>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="num">{formatMoney(p.amount)}</td>
                    <td className="num">{p.advance === "0.00" ? "—" : formatMoney(p.advance)}</td>
                    <td>{p.methodName || "—"}</td>
                    <td>
                      <span className={p.status === "posted" ? "badge badge-green" : "badge badge-gray"}>
                        {p.status === "posted" ? "Проведена" : "Отменена"}
                      </span>
                    </td>
                  </tr>
                ))}
                {payments.length === 0 && (
                  <tr>
                    <td colSpan={8} className="muted">
                      Оплат не найдено.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {payments.length < total && (
            <div className="load-more">
              <button className="btn-outline" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? "Загрузка…" : `Показать ещё (${total - payments.length})`}
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}

function DebtsTab({
  canRegister,
  reloadKey,
  onRegister,
}: {
  canRegister: boolean;
  reloadKey: number;
  onRegister: (preset: PaymentPreset) => void;
}) {
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [debtors, setDebtors] = useState<Debtor[]>([]);
  const [totalDebt, setTotalDebt] = useState("0");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<number | null>(null);
  const [details, setDetails] = useState<Record<number, Charge[]>>({});

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setDetails({});
    api<{ debtors: Debtor[]; totalDebt: string }>(
      `/finance/debts?q=${encodeURIComponent(debouncedSearch.trim())}`
    )
      .then((data) => {
        if (cancelled) return;
        setDebtors(data.debtors);
        setTotalDebt(data.totalDebt);
        setError("");
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Не удалось загрузить должников");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, reloadKey]);

  async function toggle(clientId: number) {
    if (expanded === clientId) {
      setExpanded(null);
      return;
    }
    setExpanded(clientId);
    if (!details[clientId]) {
      try {
        const data = await api<{ charges: Charge[] }>(
          `/charges?clientId=${clientId}&state=overdue&limit=200`
        );
        setDetails((prev) => ({ ...prev, [clientId]: data.charges }));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Не удалось загрузить начисления");
      }
    }
  }

  return (
    <>
      <div className="filters">
        <input
          className="search"
          placeholder="Поиск по клиенту"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      <div className="totals">
        <div className="total-box">
          <div className="label">Общий долг (просрочено)</div>
          <div className="value">{formatMoney(totalDebt)} TJS</div>
        </div>
        <div className="total-box">
          <div className="label">Должников</div>
          <div className="value">{debtors.length}</div>
        </div>
      </div>

      {error && <div className="error">{error}</div>}

      {loading ? (
        <p className="muted">Загрузка…</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Клиент</th>
                <th className="num">Долг, TJS</th>
                <th>Просрочено начислений</th>
                <th>Макс. просрочка</th>
                <th>Самый ранний срок</th>
                <th className="num">Аванс, TJS</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {debtors.map((d) => (
                <Fragment key={d.clientId}>
                  <tr>
                    <td>
                      <Link to={`/clients/${d.clientId}`}>{d.clientName}</Link>
                    </td>
                    <td className="num">
                      <strong>{formatMoney(d.debt)}</strong>
                    </td>
                    <td>{d.chargesCount}</td>
                    <td>
                      {d.maxDays} {daysWord(d.maxDays)}
                    </td>
                    <td className="nowrap">{formatDate(d.oldestDue)}</td>
                    <td className="num">{d.advance === "0" ? "—" : formatMoney(d.advance)}</td>
                    <td>
                      <button className="btn-small" onClick={() => toggle(d.clientId)}>
                        {expanded === d.clientId ? "Скрыть" : "Начисления"}
                      </button>
                    </td>
                  </tr>
                  {expanded === d.clientId && (
                    <tr className="sub-row">
                      <td colSpan={7}>
                        {!details[d.clientId] ? (
                          <span className="muted">Загрузка…</span>
                        ) : (
                          <table className="table">
                            <thead>
                              <tr>
                                <th>№</th>
                                <th>Договор</th>
                                <th>Период</th>
                                <th>Срок оплаты</th>
                                <th className="num">Остаток, TJS</th>
                                <th>Просрочка</th>
                                <th></th>
                              </tr>
                            </thead>
                            <tbody>
                              {details[d.clientId].map((c) => (
                                <tr key={c.id}>
                                  <td>
                                    <Link to={`/billing/${c.id}`}>№{c.id}</Link>
                                  </td>
                                  <td className="nowrap">
                                    <Link to={`/contracts/${c.contractId}`}>{c.contractNumber}</Link>
                                  </td>
                                  <td>{c.kind === "monthly" ? formatPeriod(c.period) : "Разовое"}</td>
                                  <td className="nowrap">{formatDate(c.dueDate)}</td>
                                  <td className="num">{formatMoney(c.balance)}</td>
                                  <td>
                                    {c.daysOverdue} {daysWord(c.daysOverdue)}
                                  </td>
                                  <td>
                                    {canRegister && (
                                      <button
                                        className="btn-small"
                                        onClick={() => onRegister({ chargeId: c.id })}
                                      >
                                        Принять оплату
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
              {debtors.length === 0 && (
                <tr>
                  <td colSpan={7} className="muted">
                    Просроченных начислений нет.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export default function Payments({ currentUser }: { currentUser: User }) {
  const canRegister = currentUser.role === "admin" || currentUser.role === "accountant";
  const [tab, setTab] = useState<"payments" | "debts">("payments");
  const [reloadKey, setReloadKey] = useState(0);
  const [dialog, setDialog] = useState<PaymentPreset | null>(null);
  const [notice, setNotice] = useState("");

  return (
    <>
      <div className="page-header">
        <h1>Оплаты и долги</h1>
        {canRegister && (
          <button className="btn-primary" onClick={() => setDialog({})}>
            Зарегистрировать оплату
          </button>
        )}
      </div>

      <div className="tabs">
        <button className={"tab" + (tab === "payments" ? " active" : "")} onClick={() => setTab("payments")}>
          Оплаты
        </button>
        <button className={"tab" + (tab === "debts" ? " active" : "")} onClick={() => setTab("debts")}>
          Должники
        </button>
      </div>

      {notice && <div className="notice">{notice}</div>}

      {tab === "payments" ? (
        <PaymentsTab reloadKey={reloadKey} onChanged={() => setReloadKey((n) => n + 1)} />
      ) : (
        <DebtsTab canRegister={canRegister} reloadKey={reloadKey} onRegister={setDialog} />
      )}

      {dialog && (
        <RegisterPaymentDialog
          preset={dialog}
          onClose={() => setDialog(null)}
          onDone={(message) => {
            setDialog(null);
            setNotice(message);
            setReloadKey((n) => n + 1);
          }}
        />
      )}
    </>
  );
}