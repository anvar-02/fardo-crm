import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, apiDownload, type User } from "../api";
import type { Act } from "../billingDocTypes";
import type { Contract } from "../contractTypes";
import { formatDate, formatMoney, todayDushanbe } from "../format";

const PAGE_SIZE = 50;

function CreateActDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (message: string, actId: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Contract[]>([]);
  const [contract, setContract] = useState<Contract | null>(null);
  const [periodFrom, setPeriodFrom] = useState(`${todayDushanbe().slice(0, 7)}-01`);
  const [periodTo, setPeriodTo] = useState(todayDushanbe());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (contract) return;
    const timer = setTimeout(() => {
      api<{ contracts: Contract[] }>(`/contracts?limit=8&q=${encodeURIComponent(query)}`)
        .then((data) =>
          setResults(data.contracts.filter((c) => c.status !== "draft" && c.status !== "pending"))
        )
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
      const data = await api<{ act: Act; warning: string }>("/acts", {
        method: "POST",
        body: { contractId: contract.id, periodFrom, periodTo },
      });
      onCreated(
        data.warning
          ? `Акт ${data.act.number} создан. ${data.warning}`
          : `Акт ${data.act.number} создан, документ сформирован.`,
        data.act.id
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось создать акт");
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop">
      <form className="modal" onSubmit={handleSubmit}>
        <h2>Новый акт</h2>
        <p className="muted">
          В акт войдут действующие начисления договора с датой начисления в выбранном периоде.
          Сумма акта считается автоматически.
        </p>

        <div className="field">
          <span>Договор</span>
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
                    <span className="muted">{c.serviceName}</span>
                  </button>
                ))}
                {results.length === 0 && <div className="picker-item muted">Договоров не найдено</div>}
              </div>
            </>
          )}
        </div>

        <div className="form-grid">
          <label className="field">
            <span>Период с</span>
            <input type="date" value={periodFrom} onChange={(e) => setPeriodFrom(e.target.value)} />
          </label>
          <label className="field">
            <span>Период по</span>
            <input type="date" value={periodTo} onChange={(e) => setPeriodTo(e.target.value)} />
          </label>
        </div>

        {error && <div className="error">{error}</div>}

        <div className="modal-actions">
          <button type="button" className="btn-outline" onClick={onClose}>
            Отмена
          </button>
          <button
            type="submit"
            className="btn-primary"
            disabled={saving || !contract || !periodFrom || !periodTo}
          >
            {saving ? "Формирование…" : "Создать акт"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function Acts({ currentUser }: { currentUser: User }) {
  const canCreate =
    currentUser.role === "admin" || currentUser.role === "accountant" || currentUser.role === "manager";
  const isManager = currentUser.role === "manager";

  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [status, setStatus] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [showCreate, setShowCreate] = useState(false);
  const [notice, setNotice] = useState("");

  const [acts, setActs] = useState<Act[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  function query(offset: number): string {
    const params = new URLSearchParams();
    if (debouncedSearch.trim()) params.set("q", debouncedSearch.trim());
    if (status) params.set("status", status);
    params.set("limit", String(PAGE_SIZE));
    params.set("offset", String(offset));
    return `/acts?${params.toString()}`;
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams();
    if (debouncedSearch.trim()) params.set("q", debouncedSearch.trim());
    if (status) params.set("status", status);
    params.set("limit", String(PAGE_SIZE));
    params.set("offset", "0");
    api<{ acts: Act[]; total: number }>(`/acts?${params.toString()}`)
      .then((data) => {
        if (cancelled) return;
        setActs(data.acts);
        setTotal(data.total);
        setError("");
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Не удалось загрузить акты");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, status, reloadKey]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const data = await api<{ acts: Act[]; total: number }>(query(acts.length));
      setActs((prev) => [...prev, ...data.acts]);
      setTotal(data.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить акты");
    } finally {
      setLoadingMore(false);
    }
  }

  async function download(act: Act, format: "docx" | "pdf") {
    const doc = act.latestDocument;
    if (!doc) return;
    setError("");
    try {
      await apiDownload(
        `/acts/documents/${doc.id}/file?format=${format}`,
        `Акт ${act.number} (версия ${doc.version}).${format}`
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось скачать файл");
    }
  }

  return (
    <>
      <div className="page-header">
        <h1>Акты</h1>
        {canCreate && (
          <button className="btn-primary" onClick={() => setShowCreate(true)}>
            Создать акт
          </button>
        )}
      </div>
      {isManager && <p className="muted">Показаны акты по вашим договорам.</p>}

      {notice && <div className="notice">{notice}</div>}

      <div className="filters">
        <input
          className="search"
          placeholder="Поиск: номер акта, клиент или договор"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Все акты</option>
          <option value="active">Действующие</option>
          <option value="cancelled">Отменённые</option>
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
                  <th>Период</th>
                  <th className="num">Сумма, TJS</th>
                  <th>Документ</th>
                </tr>
              </thead>
              <tbody>
                {acts.map((a) => (
                  <tr key={a.id} className={a.status === "cancelled" ? "row-inactive" : ""}>
                    <td className="nowrap">
                      <Link to={`/acts/${a.id}`}>{a.number}</Link>
                      {a.status === "cancelled" && <div className="badge badge-gray">Отменён</div>}
                    </td>
                    <td>
                      <Link to={`/clients/${a.clientId}`}>{a.clientName}</Link>
                    </td>
                    <td className="nowrap">
                      <Link to={`/contracts/${a.contractId}`}>{a.contractNumber}</Link>
                    </td>
                    <td className="nowrap">
                      {formatDate(a.periodFrom)} — {formatDate(a.periodTo)}
                    </td>
                    <td className="num">{formatMoney(a.amount)}</td>
                    <td>
                      {a.latestDocument ? (
                        <div className="actions">
                          <button className="btn-small" onClick={() => download(a, "docx")}>
                            DOCX
                          </button>
                          {a.latestDocument.hasPdf ? (
                            <button className="btn-small" onClick={() => download(a, "pdf")}>
                              PDF
                            </button>
                          ) : (
                            <span className="muted small">PDF недоступен</span>
                          )}
                        </div>
                      ) : (
                        <span className="muted small">Не сформирован</span>
                      )}
                    </td>
                  </tr>
                ))}
                {acts.length === 0 && (
                  <tr>
                    <td colSpan={6} className="muted">
                      Актов не найдено.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {acts.length < total && (
            <div className="load-more">
              <button className="btn-outline" onClick={loadMore} disabled={loadingMore}>
                {loadingMore ? "Загрузка…" : `Показать ещё (${total - acts.length})`}
              </button>
            </div>
          )}
        </>
      )}

      {showCreate && (
        <CreateActDialog
          onClose={() => setShowCreate(false)}
          onCreated={(message) => {
            setShowCreate(false);
            setNotice(message);
            setReloadKey((n) => n + 1);
          }}
        />
      )}
    </>
  );
}