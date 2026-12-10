import { useCallback, useEffect, useState } from "react";
import { api, apiDownload, type User } from "../api";
import type { DocumentVersion, Invoice } from "../billingDocTypes";
import DocumentVersions from "../DocumentVersions";
import { formatDate, formatMoney } from "../format";

export default function ChargeInvoice({
  chargeId,
  currentUser,
}: {
  chargeId: number;
  currentUser: User;
}) {
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [documents, setDocuments] = useState<DocumentVersion[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");

  const load = useCallback(async () => {
    try {
      const list = await api<{ invoices: Invoice[] }>(`/invoices?chargeId=${chargeId}&limit=1`);
      const found = list.invoices[0] ?? null;
      setInvoice(found);
      if (found) {
        const detail = await api<{ documents: DocumentVersion[] }>(`/invoices/${found.id}`);
        setDocuments(detail.documents);
      }
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить счёт");
    } finally {
      setLoading(false);
    }
  }, [chargeId]);

  useEffect(() => {
    load();
  }, [load]);

  const canGenerate =
    (currentUser.role === "admin" || currentUser.role === "accountant") && invoice && !invoice.annulled;

  async function generate() {
    if (!invoice) return;
    setError("");
    setWarning("");
    setGenerating(true);
    try {
      const data = await api<{ warning: string }>(`/invoices/${invoice.id}/documents`, {
        method: "POST",
      });
      if (data.warning) setWarning(data.warning);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сформировать счёт");
    } finally {
      setGenerating(false);
    }
  }

  async function download(doc: DocumentVersion, format: "docx" | "pdf") {
    if (!invoice) return;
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

  return (
    <div className="card">
      <div className="page-header">
        <h2 className="card-title">Счёт</h2>
        {canGenerate && (
          <button className="btn-outline" onClick={generate} disabled={generating}>
            {generating ? "Формирование…" : "Сформировать заново"}
          </button>
        )}
      </div>

      {warning && <div className="warning">{warning}</div>}
      {error && <div className="error">{error}</div>}

      {loading ? (
        <p className="muted">Загрузка…</p>
      ) : !invoice ? (
        <p className="muted">Счёт для этого начисления не создаётся (начисление отменено или ещё обрабатывается).</p>
      ) : (
        <>
          <p>
            <strong>{invoice.number}</strong> от {formatDate(invoice.issueDate)}, срок оплаты до{" "}
            {formatDate(invoice.dueDate)}, сумма {formatMoney(invoice.amount)} TJS
            {invoice.annulled && <span className="badge badge-red"> Аннулирован</span>}
          </p>
          {documents.length === 0 ? (
            <p className="muted">
              Файл счёта формируется. Обычно это занимает несколько секунд, обнови страницу.
              Если файла нет долго, проверь, что в «Шаблонах документов» загружен шаблон счёта.
            </p>
          ) : (
            <DocumentVersions documents={documents} onDownload={download} />
          )}
        </>
      )}
    </div>
  );
}