import { useState, type FormEvent } from "react";
import { setApiBase } from "./api";

interface Props {
  initialUrl: string;
  onDone: (url: string) => void;
  onCancel?: () => void;
}

function normalizeUrl(value: string): string {
  let url = value.trim().replace(/\/+$/, "");
  if (url && !/^https?:\/\//i.test(url)) url = `http://${url}`;
  return url;
}

export default function ServerSetup({ initialUrl, onDone, onCancel }: Props) {
  const [url, setUrl] = useState(initialUrl);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    const clean = normalizeUrl(url);
    if (!clean) return;

    setLoading(true);
    try {
      const response = await fetch(`${clean}/api/health`);
      const data = await response.json();
      if (data.status !== "ok") {
        setError("Сервер найден, но он не может подключиться к базе данных");
        return;
      }
      await window.fardoDesktop?.setServerUrl(clean);
      setApiBase(clean);
      onDone(clean);
    } catch {
      setError("Не удалось подключиться. Проверьте адрес и что сервер запущен");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-page">
      <form className="login-card" onSubmit={handleSubmit}>
        <div className="brand brand-large">
          <span className="brand-bold">Fardo</span> Consulting
        </div>
        <p className="muted">Подключение к серверу</p>

        <label className="field">
          <span>Адрес сервера</span>
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="http://192.168.1.10:3001"
            autoFocus
          />
        </label>
        <p className="hint">Адрес сообщит администратор системы.</p>

        {error && <div className="error">{error}</div>}

        <button className="btn-primary" type="submit" disabled={loading || !url.trim()}>
          {loading ? "Проверка…" : "Проверить и сохранить"}
        </button>
        {onCancel && (
          <button className="link-button" type="button" onClick={onCancel}>
            Отмена
          </button>
        )}
      </form>
    </div>
  );
}