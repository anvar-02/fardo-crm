import { useState, type FormEvent } from "react";

interface Props {
  title: string;
  confirmLabel: string;
  required: boolean;
  danger?: boolean;
  onClose: () => void;
  onSubmit: (comment: string) => Promise<void>;
}

export default function DecisionDialog({
  title,
  confirmLabel,
  required,
  danger,
  onClose,
  onSubmit,
}: Props) {
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setSaving(true);
    try {
      await onSubmit(comment.trim());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось выполнить действие");
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop">
      <form className="modal" onSubmit={handleSubmit}>
        <h2>{title}</h2>

        <label className="field">
          <span>{required ? "Причина (обязательно)" : "Комментарий (необязательно)"}</span>
          <textarea rows={4} value={comment} onChange={(e) => setComment(e.target.value)} autoFocus />
        </label>

        {error && <div className="error">{error}</div>}

        <div className="modal-actions">
          <button type="button" className="btn-outline" onClick={onClose}>
            Отмена
          </button>
          <button
            type="submit"
            className={danger ? "btn-danger" : "btn-primary"}
            disabled={saving || (required && !comment.trim())}
          >
            {saving ? "Сохранение…" : confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
}