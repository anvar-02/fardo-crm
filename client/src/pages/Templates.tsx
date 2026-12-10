import { useCallback, useEffect, useState } from "react";
import { api, apiDownload, apiUpload } from "../api";
import { formatTimestamp } from "../format";

interface TemplateVersion {
  id: number;
  kind: string;
  version: number;
  fileName: string;
  isActive: boolean;
  note: string;
  createdAt: string;
  uploadedByName: string | null;
}

interface KindInfo {
  kind: string;
  title: string;
}

interface FieldInfo {
  tag: string;
  description: string;
  usedIn: string[];
  requiredFor: string[];
}

function scopeLabel(kinds: string[]): string {
  const parts: string[] = [];
  if (kinds.some((k) => k.startsWith("contract_"))) parts.push("Договор");
  if (kinds.includes("invoice")) parts.push("Счёт");
  if (kinds.includes("act")) parts.push("Акт");
  return parts.join(", ");
}

export default function Templates() {
  const [versions, setVersions] = useState<TemplateVersion[]>([]);
  const [kinds, setKinds] = useState<KindInfo[]>([]);
  const [fields, setFields] = useState<FieldInfo[]>([]);
  const [files, setFiles] = useState<Record<string, File | undefined>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [inputKey, setInputKey] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      const [list, info] = await Promise.all([
        api<{ templates: TemplateVersion[] }>("/templates"),
        api<{ kinds: KindInfo[]; fields: FieldInfo[] }>("/templates/fields"),
      ]);
      setVersions(list.templates);
      setKinds(info.kinds);
      setFields(info.fields);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить шаблоны");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function upload(kind: string) {
    const file = files[kind];
    if (!file) return;
    setError("");
    setNotice("");
    setBusy(kind);
    try {
      const note = notes[kind]?.trim();
      const query = note ? `?note=${encodeURIComponent(note)}` : "";
      await apiUpload(`/templates/${kind}${query}`, file);
      setNotice("Шаблон загружен и стал действующим. Ранее сформированные документы не изменились.");
      setFiles((prev) => ({ ...prev, [kind]: undefined }));
      setNotes((prev) => ({ ...prev, [kind]: "" }));
      setInputKey((n) => n + 1);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить шаблон");
    } finally {
      setBusy(null);
    }
  }

  async function download(version: TemplateVersion) {
    setError("");
    try {
      await apiDownload(`/templates/${version.id}/download`, version.fileName);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось скачать файл");
    }
  }

  if (loading) return <p className="muted">Загрузка…</p>;

  return (
    <>
      <h1>Шаблоны документов</h1>
      <p className="muted">
        Загрузите утверждённые Word-шаблоны. Новая версия становится действующей, а уже
        сформированные документы остаются такими, как были.
      </p>

      {notice && <div className="notice">{notice}</div>}
      {error && <div className="error pre">{error}</div>}

      {kinds.map((k) => {
        const list = versions.filter((v) => v.kind === k.kind);
        const active = list.find((v) => v.isActive);
        return (
          <div className="card" key={k.kind}>
            <h2 className="card-title">{k.title}</h2>

            {active ? (
              <p>
                Действует версия {active.version}: <strong>{active.fileName}</strong>{" "}
                <span className="muted">
                  ({formatTimestamp(active.createdAt)}
                  {active.uploadedByName && `, ${active.uploadedByName}`})
                </span>
              </p>
            ) : (
              <p className="muted">
                Шаблон ещё не загружен. Без него нельзя сформировать этот документ.
              </p>
            )}

            <div className="upload-row">
              <input
                key={inputKey}
                type="file"
                accept=".docx"
                onChange={(e) => setFiles((prev) => ({ ...prev, [k.kind]: e.target.files?.[0] }))}
              />
              <input
                className="search"
                placeholder="Комментарий к версии (необязательно)"
                value={notes[k.kind] ?? ""}
                onChange={(e) => setNotes((prev) => ({ ...prev, [k.kind]: e.target.value }))}
              />
              <button
                className="btn-primary"
                disabled={!files[k.kind] || busy !== null}
                onClick={() => upload(k.kind)}
              >
                {busy === k.kind ? "Загрузка…" : "Загрузить новую версию"}
              </button>
            </div>

            {list.length > 0 && (
              <table className="table version-table">
                <thead>
                  <tr>
                    <th>Версия</th>
                    <th>Файл</th>
                    <th>Загружен</th>
                    <th>Комментарий</th>
                    <th>Статус</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((v) => (
                    <tr key={v.id} className={v.isActive ? "" : "row-inactive"}>
                      <td>{v.version}</td>
                      <td>{v.fileName}</td>
                      <td>
                        {formatTimestamp(v.createdAt)}
                        {v.uploadedByName && <div className="muted small">{v.uploadedByName}</div>}
                      </td>
                      <td>{v.note || "—"}</td>
                      <td>
                        <span className={v.isActive ? "badge badge-green" : "badge badge-gray"}>
                          {v.isActive ? "Действует" : "Архив"}
                        </span>
                      </td>
                      <td>
                        <button className="btn-small" onClick={() => download(v)}>
                          Скачать
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        );
      })}

      <div className="card">
        <h2 className="card-title">Поля подстановки</h2>
        <p className="muted">
          В тексте шаблона пишите поля в фигурных скобках, например {"{client_name}"}. В каждом виде
          документа работают только свои поля, а незнакомые система не примет: так опечатки
          находятся при загрузке, а не в готовом документе.
        </p>
        <table className="table">
          <thead>
            <tr>
              <th>Поле</th>
              <th>Что подставляется</th>
              <th>Где работает</th>
              <th>Обязательное для</th>
            </tr>
          </thead>
          <tbody>
            {fields.map((f) => (
              <tr key={f.tag}>
                <td className="nowrap">
                  <code>{`{${f.tag}}`}</code>
                </td>
                <td>{f.description}</td>
                <td>{scopeLabel(f.usedIn)}</td>
                <td>{f.requiredFor.length > 0 ? scopeLabel(f.requiredFor) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}