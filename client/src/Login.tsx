import { useState, type FormEvent } from "react";
import { api, setToken, type User } from "./api";

interface Props {
  onLogin: (user: User) => void;
  onOpenSettings?: () => void;
}

export default function Login({ onLogin, onOpenSettings }: Props) {
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      const data = await api<{ token: string; user: User }>("/auth/login", {
        method: "POST",
        body: { login, password },
      });
      setToken(data.token);
      onLogin(data.user);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось войти");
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
        <p className="muted">Вход в систему</p>

        <label className="field">
          <span>Логин</span>
          <input
            value={login}
            onChange={(e) => setLogin(e.target.value)}
            autoComplete="username"
            autoFocus
          />
        </label>

        <label className="field">
          <span>Пароль</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
          />
        </label>

        {error && <div className="error">{error}</div>}

        <button className="btn-primary" type="submit" disabled={loading || !login || !password}>
          {loading ? "Вход…" : "Войти"}
        </button>

        {onOpenSettings && (
          <button className="link-button" type="button" onClick={onOpenSettings}>
            Настройки подключения
          </button>
        )}
      </form>
    </div>
  );
}