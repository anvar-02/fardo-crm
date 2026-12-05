import { useEffect, useState } from "react";
import { api, ApiError, getToken, roleNames, setToken, type User } from "./api";
import Login from "./Login";

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(Boolean(getToken()));

  useEffect(() => {
    if (!getToken()) return;
    api<{ user: User }>("/auth/me")
      .then((data) => setUser(data.user))
      .catch((e) => {
        if (e instanceof ApiError && e.status === 401) setToken(null);
      })
      .finally(() => setChecking(false));
  }, []);

  function logout() {
    setToken(null);
    setUser(null);
  }

  if (checking) return <div className="center-message">Загрузка…</div>;
  if (!user) return <Login onLogin={setUser} />;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-bold">Fardo</span> Consulting
        </div>
        <div className="topbar-user">
          <span>{user.fullName}</span>
          <span className="role-badge">{roleNames[user.role]}</span>
          <button className="btn-secondary" onClick={logout}>
            Выйти
          </button>
        </div>
      </header>
      <main className="content">
        <h1>Добро пожаловать, {user.fullName}</h1>
        <p className="muted">Здесь появятся разделы программы.</p>
      </main>
    </div>
  );
}