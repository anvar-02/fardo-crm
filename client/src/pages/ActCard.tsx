import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, apiDownload, ApiError } from "../api";
import type { Act, ActCharge, DocumentVersion } from "../billingDocTypes";
import DecisionDialog from "../DecisionDialog";
import DocumentVersions from "../DocumentVersions";
import { formatDate, formatMoney, formatPeriod, formatTimestamp } from "../format";

export default function ActCard() {
  const { id } = useParams();
  const [act, setAct] = useState<Act | null>(null);
  const [charges, setCharges] = useState<ActCharge[]>([]);
  const [documents, setDocuments] = useState<DocumentVersion[]>([]);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");
  const [generating, setGenerating] = useState(false);
  const [showCancel, setShowCancel] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api<{ act: Act; charges: ActCharge[]; documents: DocumentVersion[] }>(
        `/acts/${id}`
      );
      setAct(data.act);
      setCharges(data.charges);
      setDocuments(data.documents);
      setError("");
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setNotFound(true);
      else setError(e instanceof Error ? e.message : "Не удалось загрузить акт");
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  async function generate() {
    setError("");
    setWarning("");
    setGenerating(true);
    try {
      const data = await api<{ warning: string }>(`/acts/${id}/documents`, { method: "POST" });
      if (data.warning) setWarning(data.warning);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сформировать документ");
    } finally {
      setGenerating(false);
    }
  }

  async function download(doc: DocumentVersion, format: "docx" | "pdf") {
    if (!act) return;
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

  if (notFound) {
    return (
      <>
        <Link to="/acts">← Акты</Link>
        <h1>Акт не найден</h1>
        <p className="muted">Такого акта нет, или у вас нет доступа к нему.</p>
      </>
    );
  }

  if (!act) {
    return error ? <div className="error">{error}</div> : <p className="muted">Загрузка…</p>;
  }

  const cancelled = act.status === "cancelled";

  return (
    <>
      <Link to="/acts">← Акты</Link>

      <div className="page-header card-header">
        <div>
          <h1>Акт {act.number}</h1>
          <span className={cancelled ? "badge badge-gray" : "badge badge-green"}>
            {cancelled ? "Отменён" : "Действует"}
          </span>
        </div>
      </div>

      {warning && <div className="warning">{warning}</div>}
      {error && <div className="error">{error}</div>}

      <div className="card">
        <dl className="info-grid">
          <dt>Клиент</dt>
          <dd>
            <Link to={`/clients/${act.clientId}`}>{act.clientName}</Link>
          </dd>
          <dt>Договор</dt>
          <dd>
            <Link to={`/contracts/${act.contractId}`}>{act.contractNumber}</Link>
          </dd>
          <dt>Услуга</dt>
          <dd>{act.serviceName}</dd>
          <dt>Период</dt>
          <dd>
            {formatDate(act.periodFrom)} — {formatDate(act.periodTo)}
          </dd>
          <dt>Сумма</dt>
          <dd>
            <strong>{formatMoney(act.amount)} TJS</strong>
          </dd>
          <dt>Создан</dt>
          <dd>
            {formatTimestamp(act.createdAt)}
            {act.createdByName && `, ${act.createdByName}`}
          </dd>
          {cancelled && (
            <>
              <dt>Причина отмены</dt>
              <dd>{act.cancelReason}</dd>
            </>
          )}
        </dl>
      </div>

      {act.canCancel && (
        <div className="card">
          <h2 className="card-title">Действия</h2>
          <p className="muted">
            Акт нельзя изменить. Если он составлен ошибочно, отмените его, и входившие в него
            начисления можно будет включить в новый акт.
          </p>
          <div className="action-bar">
            <button className="btn-danger" onClick={() => setShowCancel(true)}>
              Отменить акт
            </button>
          </div>
        </div>
      )}

      <div className="card">
        <h2 className="card-title">Начисления в акте</h2>
        <table className="table">
          <thead>
            <tr>
              <th>Начисление</th>
              <th>Период</th>
              <th className="num">Сумма, TJS</th>
            </tr>
          </thead>
          <tbody>
            {charges.map((c) => (
              <tr key={c.id}>
                <td>
                  <Link to={`/billing/${c.id}`}>№{c.id}</Link>
                </td>
                <td>{c.kind === "monthly" ? formatPeriod(c.period) : "Разовое"}</td>
                <td className="num">{formatMoney(c.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <div className="page-header">
          <h2 className="card-title">Документ акта</h2>
          {act.canWork && (
            <button className="btn-outline" onClick={generate} disabled={generating}>
              {generating ? "Формирование…" : "Сформировать заново"}
            </button>
          )}
        </div>
        {documents.length === 0 ? (
          <p className="muted">
            Документ ещё не сформирован. Проверьте, что в «Шаблонах документов» загружен шаблон
            акта, и нажмите «Сформировать заново».
          </p>
        ) : (
          <DocumentVersions documents={documents} onDownload={download} />
        )}
      </div>

      <div className="card">
        <h2 className="card-title">Подписанный акт</h2>
        <p className="muted">Загрузка подписанного скана появится на этапе работы с файлами.</p>
      </div>

      {showCancel && (
        <DecisionDialog
          title="Отменить акт"
          confirmLabel="Отменить акт"
          required
          danger
          onClose={() => setShowCancel(false)}
          onSubmit={async (reason) => {
            await api(`/acts/${id}/cancel`, { method: "POST", body: { reason } });
            setShowCancel(false);
            await load();
          }}
        />
      )}
    </>
  );
}