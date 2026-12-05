import { useState, type FormEvent } from "react";
import { api, setToken, type User } from "./api";

interface Props {
  user: User;
  onDone: () => void;
  onLogout: () => void;
}

export default function ChangePassword({ user, onDone, onLogout }: Props) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");

    if (next.length < 8) {
      setError("Новый пароль должен быть не короче 8 символов");
      return;
    }
    if (next !== repeat) {
      setError("Пароли не совпадают");
      return;
    }

    setLoading(true);
    try {
      const data = await api<{ token: string }>("/auth/change-password", {
        method: "POST",
        body: { currentPassword: current, newPassword: next },
      });
      setToken(data.token);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сменить пароль");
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
        <p className="muted">
          {user.fullName}, для продолжения замените временный пароль на собственный.
        </p>

        <label className="field">
          <span>Временный пароль</span>
          <input
            type="password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            autoComplete="current-password"
            autoFocus
          />
        </label>

        <label className="field">
          <span>Новый пароль</span>
          <input
            type="password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            autoComplete="new-password"
          />
        </label>

        <label className="field">
          <span>Повторите новый пароль</span>
          <input
            type="password"
            value={repeat}
            onChange={(e) => setRepeat(e.target.value)}
            autoComplete="new-password"
          />
        </label>
        <p className="hint">Не короче 8 символов. Он должен отличаться от временного.</p>

        {error && <div className="error">{error}</div>}

        <button
          className="btn-primary"
          type="submit"
          disabled={loading || !current || !next || !repeat}
        >
          {loading ? "Сохранение…" : "Сменить пароль"}
        </button>
        <button className="link-button" type="button" onClick={onLogout}>
          Выйти
        </button>
      </form>
    </div>
  );
}