import { useEffect, useState } from "react";
import { api, ApiError, getToken, roleNames, setApiBase, setToken, type User } from "./api";
import Login from "./Login";
import ServerSetup from "./ServerSetup";

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [showSetup, setShowSetup] = useState(false);
  const [serverUrl, setServerUrl] = useState("");
  const [canConfigure, setCanConfigure] = useState(false);

  useEffect(() => {
    async function init() {
      const desktop = window.fardoDesktop;
      if (desktop) {
        const config = await desktop.getConfig();
        if (config.packaged) {
          setCanConfigure(true);
          setServerUrl(config.serverUrl);
          if (!config.serverUrl) {
            setShowSetup(true);
            setChecking(false);
            return;
          }
          setApiBase(config.serverUrl);
        }
      }

      if (getToken()) {
        try {
          const data = await api<{ user: User }>("/auth/me");
          setUser(data.user);
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) setToken(null);
        }
      }
      setChecking(false);
    }
    init();
  }, []);

  function logout() {
    setToken(null);
    setUser(null);
  }

  if (checking) return <div className="center-message">Загрузка…</div>;

  if (showSetup) {
    return (
      <ServerSetup
        initialUrl={serverUrl}
        onDone={(url) => {
          setServerUrl(url);
          setToken(null);
          setUser(null);
          setShowSetup(false);
        }}
        onCancel={serverUrl ? () => setShowSetup(false) : undefined}
      />
    );
  }

  if (!user) {
    return (
      <Login
        onLogin={setUser}
        onOpenSettings={canConfigure ? () => setShowSetup(true) : undefined}
      />
    );
  }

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