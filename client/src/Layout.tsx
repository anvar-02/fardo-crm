import { NavLink, Outlet } from "react-router-dom";
import { roleNames, type User } from "./api";
import NotificationBell from "./NotificationBell";
import { navItems } from "./permissions";

interface Props {
  user: User;
  onLogout: () => void;
}

export default function Layout({ user, onLogout }: Props) {
  const items = navItems.filter((item) => item.roles.includes(user.role));

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <span className="brand-bold">Fardo</span> Consulting
        </div>
        <nav className="sidebar-nav">
          {items.map((item) => (
            <NavLink
              key={item.path}
              to={item.path}
              end={item.path === "/"}
              className={({ isActive }) => "nav-link" + (isActive ? " active" : "")}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
      </aside>

      <div className="main">
        <header className="topbar-light">
          <div className="topbar-user">
            <NotificationBell />
            <span className="user-name">{user.fullName}</span>
            <span className="role-badge-light">{roleNames[user.role]}</span>
            <button className="btn-outline" onClick={onLogout}>
              Выйти
            </button>
          </div>
        </header>
        <main className="page">
          <Outlet />
        </main>
      </div>
    </div>
  );
}