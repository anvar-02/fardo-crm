import { useCallback, useEffect, useState } from "react";
import { HashRouter, Route, Routes } from "react-router-dom";
import {
  api,
  ApiError,
  getToken,
  setApiBase,
  setToken,
  setUnauthorizedHandler,
  type User,
} from "./api";
import ChangePassword from "./ChangePassword";
import Layout from "./Layout";
import Login from "./Login";
import { Dashboard, NotFound, Placeholder } from "./pages/Common";
import Users from "./pages/Users";
import References from "./pages/References";
import { navItems } from "./permissions";
import ServerSetup from "./ServerSetup";
import ClientCard from "./pages/ClientCard";
import ClientForm from "./pages/ClientForm";
import Clients from "./pages/Clients";

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [showSetup, setShowSetup] = useState(false);
  const [serverUrl, setServerUrl] = useState("");
  const [canConfigure, setCanConfigure] = useState(false);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    return () => setUnauthorizedHandler(null);
  }, [logout]);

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

  if (user.mustChangePassword) {
    return (
      <ChangePassword
        user={user}
        onDone={() => setUser({ ...user, mustChangePassword: false })}
        onLogout={logout}
      />
    );
  }

  const sections = navItems.filter((item) => item.path !== "/" && item.roles.includes(user.role));

  return (
    <HashRouter>
      <Routes>
        <Route element={<Layout user={user} onLogout={logout} />}>
          <Route index element={<Dashboard user={user} />} />
            {sections.map((item) => {
              if (item.path === "/users") {
                return <Route key={item.path} path={item.path} element={<Users currentUser={user} />} />;
              }
              if (item.path === "/references") {
                return <Route key={item.path} path={item.path} element={<References currentUser={user} />} />;
              }
              return <Route key={item.path} path={item.path} element={<Placeholder title={item.label} />} />;
            })}
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </HashRouter>
  );
}