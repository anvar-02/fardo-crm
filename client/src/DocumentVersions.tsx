import { formatTimestamp } from "./format";
import type { DocumentVersion } from "./billingDocTypes";

export default function DocumentVersions({
  documents,
  onDownload,
}: {
  documents: DocumentVersion[];
  onDownload: (doc: DocumentVersion, format: "docx" | "pdf") => void;
}) {
  return (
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
              <div className="muted small">{d.generatedByName ?? "Система"}</div>
            </td>
            <td>версия {d.templateVersion}</td>
            <td>
              <div className="actions">
                <button className="btn-small" onClick={() => onDownload(d, "docx")}>
                  DOCX
                </button>
                {d.hasPdf ? (
                  <button className="btn-small" onClick={() => onDownload(d, "pdf")}>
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
  );
}