import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api } from "../../api";

export interface FieldDef {
  key: string;
  label: string;
  multiline?: boolean;
  required?: boolean;
}

export interface DictItem {
  id: number;
  isActive: boolean;
  [key: string]: unknown;
}

function DictDialog({
  title,
  fields,
  item,
  endpoint,
  onClose,
  onSaved,
}: {
  title: string;
  fields: FieldDef[];
  item: DictItem | null;
  endpoint: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(fields.map((f) => [f.key, item ? String(item[f.key] ?? "") : ""]))
  );
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      if (item) await api(`${endpoint}/${item.id}`, { method: "PATCH", body: values });
      else await api(endpoint, { method: "POST", body: values });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сохранить");
      setLoading(false);
    }
  }

  const missing = fields.some((f) => f.required && !values[f.key].trim());

  return (
    <div className="modal-backdrop">
      <form className="modal" onSubmit={handleSubmit}>
        <h2>{item ? "Изменить запись" : title}</h2>

        {fields.map((f, index) => (
          <label className="field" key={f.key}>
            <span>{f.label}</span>
            {f.multiline ? (
              <textarea
                rows={3}
                value={values[f.key]}
                onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                autoFocus={index === 0}
              />
            ) : (
              <input
                value={values[f.key]}
                onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                autoFocus={index === 0}
              />
            )}
          </label>
        ))}

        {error && <div className="error">{error}</div>}

        <div className="modal-actions">
          <button type="button" className="btn-outline" onClick={onClose}>
            Отмена
          </button>
          <button type="submit" className="btn-primary" disabled={loading || missing}>
            {loading ? "Сохранение…" : "Сохранить"}
          </button>
        </div>
      </form>
    </div>
  );
}

interface Props {
  endpoint: string;
  fields: FieldDef[];
  canEdit: boolean;
  addLabel: string;
  dialogTitle: string;
}

export default function DictionaryTab({ endpoint, fields, canEdit, addLabel, dialogTitle }: Props) {
  const [items, setItems] = useState<DictItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<DictItem | "new" | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api<{ items: DictItem[] }>(endpoint);
      setItems(data.items);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить данные");
    } finally {
      setLoading(false);
    }
  }, [endpoint]);

  useEffect(() => {
    load();
  }, [load]);

  async function toggle(item: DictItem) {
    setError("");
    try {
      await api(`${endpoint}/${item.id}`, { method: "PATCH", body: { isActive: !item.isActive } });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка");
    }
  }

  const q = query.trim().toLowerCase();
  const visible = items.filter(
    (item) => !q || fields.some((f) => String(item[f.key] ?? "").toLowerCase().includes(q))
  );

  return (
    <>
      <div className="toolbar">
        <input
          className="search"
          placeholder="Поиск"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {canEdit && (
          <button className="btn-primary" onClick={() => setEditing("new")}>
            {addLabel}
          </button>
        )}
      </div>

      {error && <div className="error">{error}</div>}

      {loading ? (
        <p className="muted">Загрузка…</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                {fields.map((f) => (
                  <th key={f.key}>{f.label}</th>
                ))}
                <th>Статус</th>
                {canEdit && <th>Действия</th>}
              </tr>
            </thead>
            <tbody>
              {visible.map((item) => (
                <tr key={item.id} className={item.isActive ? "" : "row-inactive"}>
                  {fields.map((f) => (
                    <td key={f.key}>{String(item[f.key] ?? "")}</td>
                  ))}
                  <td>
                    <span className={item.isActive ? "badge badge-green" : "badge badge-gray"}>
                      {item.isActive ? "Активна" : "Неактивна"}
                    </span>
                  </td>
                  {canEdit && (
                    <td>
                      <div className="actions">
                        <button className="btn-small" onClick={() => setEditing(item)}>
                          Изменить
                        </button>
                        <button className="btn-small" onClick={() => toggle(item)}>
                          {item.isActive ? "Деактивировать" : "Активировать"}
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={fields.length + (canEdit ? 2 : 1)} className="muted">
                    Ничего не найдено
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <DictDialog
          title={dialogTitle}
          fields={fields}
          item={editing === "new" ? null : editing}
          endpoint={endpoint}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </>
  );
}