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
import Audit from "./pages/Audit";
import ClientCard from "./pages/ClientCard";
import ClientForm from "./pages/ClientForm";
import Clients from "./pages/Clients";
import { Dashboard, NotFound, Placeholder } from "./pages/Common";
import ContractCard from "./pages/ContractCard";
import ContractForm from "./pages/ContractForm";
import Contracts from "./pages/Contracts";
import DealCard from "./pages/DealCard";
import DealForm from "./pages/DealForm";
import Deals from "./pages/Deals";
import References from "./pages/References";
import Users from "./pages/Users";
import { navItems } from "./permissions";
import ServerSetup from "./ServerSetup";
import Notifications from "./pages/Notifications";
import Templates from "./pages/Templates";
import Billing from "./pages/Billing";
import ChargeCard from "./pages/ChargeCard";
import PaymentCard from "./pages/PaymentCard";
import Payments from "./pages/Payments";
import ActCard from "./pages/ActCard";
import Acts from "./pages/Acts";
import Invoices from "./pages/Invoices";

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

  // Клиенты, сделки и договоры описаны отдельными маршрутами ниже,
  // остальные разделы строятся из списка в permissions.ts.
  const separate = [
    "/",
    "/clients",
    "/deals",
    "/contracts",
    "/billing",
    "/payments",
    "/invoices",
    "/acts",
  ];
  const sections = navItems.filter(
    (item) => !separate.includes(item.path) && item.roles.includes(user.role)
  );

  return (
    <HashRouter>
      <Routes>
        <Route element={<Layout user={user} onLogout={logout} />}>
          <Route index element={<Dashboard user={user} />} />

          <Route path="clients" element={<Clients currentUser={user} />} />
          <Route path="clients/new" element={<ClientForm currentUser={user} />} />
          <Route path="clients/:id" element={<ClientCard currentUser={user} />} />
          <Route path="clients/:id/edit" element={<ClientForm currentUser={user} />} />

          <Route path="deals" element={<Deals currentUser={user} />} />
          <Route path="deals/new" element={<DealForm currentUser={user} />} />
          <Route path="deals/:id" element={<DealCard currentUser={user} />} />
          <Route path="deals/:id/edit" element={<DealForm currentUser={user} />} />

          <Route path="contracts" element={<Contracts currentUser={user} />} />
          <Route path="contracts/:id" element={<ContractCard currentUser={user} />} />
          <Route path="contracts/:id/edit" element={<ContractForm />} />
          <Route path="billing" element={<Billing currentUser={user} />} />
          <Route path="billing/:id" element={<ChargeCard currentUser={user} />} />
          <Route path="payments" element={<Payments currentUser={user} />} />
          <Route path="payments/:id" element={<PaymentCard />} />
          <Route path="invoices" element={<Invoices currentUser={user} />} />
          <Route path="acts" element={<Acts currentUser={user} />} />
          <Route path="acts/:id" element={<ActCard />} />
          <Route path="notifications" element={<Notifications />} />

          {sections.map((item) => {
            if (item.path === "/users") {
              return <Route key={item.path} path={item.path} element={<Users currentUser={user} />} />;
            }
            if (item.path === "/references") {
              return (
                <Route key={item.path} path={item.path} element={<References currentUser={user} />} />
              );
            }
            if (item.path === "/audit") {
              return <Route key={item.path} path={item.path} element={<Audit />} />;
            }
            if (item.path === "/templates") {
              return <Route key={item.path} path={item.path} element={<Templates />} />;
            }
            return (
              <Route key={item.path} path={item.path} element={<Placeholder title={item.label} />} />
            );
          })}

          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </HashRouter>
  );
}