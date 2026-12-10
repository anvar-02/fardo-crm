import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, apiDownload, type User } from "../api";
import type { Invoice } from "../billingDocTypes";
import { formatDate, formatMoney } from "../format";

const PAGE_SIZE = 50;

export default function Invoices({ currentUser }: { currentUser: User }) {
  const canGenerate = currentUser.role === "admin" || currentUser.role === "accountant";

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [state, setState] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  function query(offset: number): string {
    const params = new URLSearchParams();
    if (debouncedSearch.trim()) params.set("q", debouncedSearch.trim());
    if (state) params.set("state", state);
    params.set("limit", String(PAGE_SIZE));
    params.set("offset", String(offset));
    return `/invoices?${params.toString()}`;
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams();
    if (debouncedSearch.trim()) params.set("q", debouncedSearch.trim());
    if (state) params.set("state", state);
    params.set("limit", String(PAGE_SIZE));
    params.set("offset", "0");
    api<{ invoices: Invoice[]; total: number }>(`/invoices?${params.toString()}`)
      .then((data) => {
        if (cancelled) return;
        setInvoices(data.invoices);
        setTotal(data.total);
        setError("");
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Не удалось загрузить счета");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, state, reloadKey]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const data = await api<{ invoices: Invoice[]; total: number }>(query(invoices.length));
      setInvoices((prev) => [...prev, ...data.invoices]);
      setTotal(data.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить счета");
    } finally {
      setLoadingMore(false);
    }
  }

  async function download(invoice: Invoice, format: "docx" | "pdf") {
    const doc = invoice.latestDocument;
    if (!doc) return;
    setError("");
    try {
      await apiDownload(
        `/invoices/documents/${doc.id}/file?format=${format}`,
        `Счёт ${invoice.number} (версия ${doc.version}).${format}`
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось скачать файл");
    }
  }

  async function regenerate(invoice: Invoice) {
    setError("");
    setBusyId(invoice.id);
    try {
      await api(`/invoices/${invoice.id}/documents`, { method: "POST" });
      setReloadKey((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сформировать счёт");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <h1>Счета</h1>
      <p className="muted">
        Счёт создаётся автоматически на каждое начисление. Начисления:{" "}
        <Link to="/billing">«Начисления и счета»</Link>.
      </p>

      <div className="filters">
        <input
          className="search"
          placeholder="Поиск: номер счёта, клиент или договор"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select className="select" value={state} onChange={(e) => setState(e.target.value)}>
          <option value="">Все счета</option>
          <option value="active">Действующие</option>
          <option value="annulled">Аннулированные</option>
        </select>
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
                  <th>Договор</th>
                  <th>Начисление</th>
                  <th>Дата</th>
                  <th>Срок оплаты</th>
                  <th className="num">Сумма, TJS</th>
                  <th>Документ</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((i) => (
                  <tr key={i.id} className={i.annulled ? "row-inactive" : ""}>
                    <td className="nowrap">
                      {i.number}
                      {i.annulled && <div className="badge badge-red">Аннулирован</div>}
                    </td>
                    <td>
                      <Link to={`/clients/${i.clientId}`}>{i.clientName}</Link>
                    </td>
                    <td className="nowrap">
                      <Link to={`/contracts/${i.contractId}`}>{i.contractNumber}</Link>
                    </td>
                    <td>
                      <Link to={`/billing/${i.chargeId}`}>№{i.chargeId}</Link>
                    </td>
                    <td className="nowrap">{formatDate(i.issueDate)}</td>
                    <td className="nowrap">{formatDate(i.dueDate)}</td>
                    <td className="num">{formatMoney(i.amount)}</td>
                    <td>
                      {i.latestDocument ? (
                        <div className="actions">
                          <button className="btn-small" onClick={() => download(i, "docx")}>
                            DOCX
                          </button>
                          {i.latestDocument.hasPdf ? (
                            <button className="btn-small" onClick={() => download(i, "pdf")}>
                              PDF
                            </button>
                          ) : (
                            <span className="muted small">PDF недоступен</span>
                          )}
                          {canGenerate && !i.annulled && (
                            <button
                              className="btn-small"
                              disabled={busyId === i.id}
                              onClick={() => regenerate(i)}
                            >
                              {busyId === i.id ? "…" : "Заново"}
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="muted small">
                          {i.annulled ? "—" : "Формируется…"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
                {invoices.length === 0 && (
                  <tr>
                    <td colSpan={8} className="muted">
                      Счетов не найдено.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {invoices.length < total && (
            <div className="load-more">
              <button className="btn-outline" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? "Загрузка…" : `Показать ещё (${total - invoices.length})`}
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}