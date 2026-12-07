import { useCallback, useEffect, useState } from "react";
import { api, apiDownload, type User } from "../api";
import type { Contract } from "../contractTypes";
import { formatTimestamp } from "../format";

interface GeneratedDocument {
  id: number;
  number: string;
  version: number;
  templateVersion: number;
  hasPdf: boolean;
  createdAt: string;
  generatedByName: string | null;
}

export default function ContractDocuments({
  contract,
  currentUser,
}: {
  contract: Contract;
  currentUser: User;
}) {
  const [documents, setDocuments] = useState<GeneratedDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await api<{ documents: GeneratedDocument[] }>(
        `/documents?contractId=${contract.id}`
      );
      setDocuments(data.documents);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить документы");
    } finally {
      setLoading(false);
    }
  }, [contract.id]);

  useEffect(() => {
    load();
  }, [load]);

  const canGenerate =
    (currentUser.role === "admin" || currentUser.role === "manager") &&
    contract.status !== "cancelled" &&
    contract.status !== "archived";

  async function generate() {
    setError("");
    setWarning("");
    setGenerating(true);
    try {
      const data = await api<{ warning: string }>("/documents", {
        method: "POST",
        body: { contractId: contract.id },
      });
      if (data.warning) setWarning(data.warning);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сформировать документ");
    } finally {
      setGenerating(false);
    }
  }

  async function download(doc: GeneratedDocument, format: "docx" | "pdf") {
    setError("");
    try {
      await apiDownload(
        `/documents/${doc.id}/file?format=${format}`,
        `Договор ${doc.number} (версия ${doc.version}).${format}`
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось скачать файл");
    }
  }

  return (
    <div className="card">
      <div className="page-header">
        <h2 className="card-title">Документ договора</h2>
        {canGenerate && (
          <button className="btn-primary" onClick={generate} disabled={generating}>
            {generating ? "Формирование…" : "Сформировать документ"}
          </button>
        )}
      </div>

      <p className="muted">
        Документ формируется по действующему шаблону. Каждое формирование сохраняется отдельной
        версией, и последующая смена шаблона старые версии не меняет.
      </p>

      {generating && <p className="muted">Формирование PDF может занять до полминуты.</p>}
      {warning && <div className="warning">{warning}</div>}
      {error && <div className="error">{error}</div>}

      {loading ? (
        <p className="muted">Загрузка…</p>
      ) : documents.length === 0 ? (
        <p className="muted">Документ ещё не формировался.</p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th>Версия</th>
              <th>Сформирован</th>
              <th>Шаблон</th>
              <th>Скачать</th>
            </tr>
          </thead>
          <tbody>
            {documents.map((d) => (
              <tr key={d.id}>
                <td>{d.version}</td>
                <td>
                  {formatTimestamp(d.createdAt)}
                  {d.generatedByName && <div className="muted small">{d.generatedByName}</div>}
                </td>
                <td>версия {d.templateVersion}</td>
                <td>
                  <div className="actions">
                    <button className="btn-small" onClick={() => download(d, "docx")}>
                      DOCX
                    </button>
                    {d.hasPdf ? (
                      <button className="btn-small" onClick={() => download(d, "pdf")}>
                        PDF
                      </button>
                    ) : (
                      <span className="muted small">PDF недоступен</span>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}