import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, roleNames, type Role, type User } from "../api";

interface ManagedUser {
  id: number;
  login: string;
  fullName: string;
  role: Role;
  isActive: boolean;
  mustChangePassword: boolean;
  createdAt: string;
}

const ROLE_OPTIONS = Object.keys(roleNames) as Role[];

function generatePassword(): string {
  const chars = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint32Array(10);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

function CreateUserDialog({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [login, setLogin] = useState("");
  const [fullName, setFullName] = useState("");
  const [role, setRole] = useState<Role>("manager");
  const [password, setPassword] = useState(generatePassword);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      await api("/users", { method: "POST", body: { login, fullName, role, password } });
      onDone(
        `Пользователь ${login.trim().toLowerCase()} создан. Временный пароль: ${password}. ` +
          `Передайте его сотруднику, при первом входе он будет заменён.`
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось создать пользователя");
      setLoading(false);
    }
  }

  return (
    <div className="modal-backdrop">
      <form className="modal" onSubmit={handleSubmit}>
        <h2>Новый пользователь</h2>

        <label className="field">
          <span>Логин</span>
          <input
            value={login}
            onChange={(e) => setLogin(e.target.value)}
            placeholder="ivanov"
            autoFocus
          />
        </label>
        <p className="hint">Латиница, цифры, точка, дефис, подчёркивание. От 3 символов.</p>

        <label className="field">
          <span>ФИО</span>
          <input value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </label>

        <label className="field">
          <span>Роль</span>
          <select
            className="select"
            value={role}
            onChange={(e) => setRole(e.target.value as Role)}
          >
            {ROLE_OPTIONS.map((r) => (
              <option key={r} value={r}>
                {roleNames[r]}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>Временный пароль</span>
          <div className="input-row">
            <input value={password} onChange={(e) => setPassword(e.target.value)} />
            <button
              type="button"
              className="btn-outline"
              onClick={() => setPassword(generatePassword())}
            >
              Другой
            </button>
          </div>
        </label>

        {error && <div className="error">{error}</div>}

        <div className="modal-actions">
          <button type="button" className="btn-outline" onClick={onClose}>
            Отмена
          </button>
          <button
            type="submit"
            className="btn-primary"
            disabled={loading || !login || !fullName || password.length < 8}
          >
            {loading ? "Создание…" : "Создать"}
          </button>
        </div>
      </form>
    </div>
  );
}

function ResetPasswordDialog({
  user,
  onClose,
  onDone,
}: {
  user: ManagedUser;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [password, setPassword] = useState(generatePassword);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      await api(`/users/${user.id}/reset-password`, { method: "POST", body: { password } });
      onDone(
        `Пароль пользователя ${user.login} сброшен. Временный пароль: ${password}. ` +
          `Все его сеансы завершены.`
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сбросить пароль");
      setLoading(false);
    }
  }

  return (
    <div className="modal-backdrop">
      <form className="modal" onSubmit={handleSubmit}>
        <h2>Сброс пароля</h2>
        <p className="muted">
          {user.fullName} ({user.login}) должен будет сменить временный пароль при входе.
        </p>

        <label className="field">
          <span>Временный пароль</span>
          <div className="input-row">
            <input value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
            <button
              type="button"
              className="btn-outline"
              onClick={() => setPassword(generatePassword())}
            >
              Другой
            </button>
          </div>
        </label>

        {error && <div className="error">{error}</div>}

        <div className="modal-actions">
          <button type="button" className="btn-outline" onClick={onClose}>
            Отмена
          </button>
          <button type="submit" className="btn-primary" disabled={loading || password.length < 8}>
            {loading ? "Сброс…" : "Сбросить пароль"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function Users({ currentUser }: { currentUser: User }) {
  const canEdit = currentUser.role === "admin";
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [resetTarget, setResetTarget] = useState<ManagedUser | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api<{ users: ManagedUser[] }>("/users");
      setUsers(data.users);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить список");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function run(action: () => Promise<unknown>, success: string) {
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(success);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка");
    }
  }

  function changeRole(user: ManagedUser, role: Role) {
    run(
      () => api(`/users/${user.id}`, { method: "PATCH", body: { role } }),
      `Роль пользователя ${user.login} изменена: ${roleNames[role]}`
    );
  }

  function toggleActive(user: ManagedUser) {
    if (user.isActive && !window.confirm(`Заблокировать пользователя ${user.login}?`)) return;
    run(
      () => api(`/users/${user.id}`, { method: "PATCH", body: { isActive: !user.isActive } }),
      user.isActive ? `Пользователь ${user.login} заблокирован` : `Пользователь ${user.login} активирован`
    );
  }

  function endSessions(user: ManagedUser) {
    if (!window.confirm(`Завершить все сеансы пользователя ${user.login}?`)) return;
    run(
      () => api(`/users/${user.id}/logout`, { method: "POST" }),
      `Сеансы пользователя ${user.login} завершены`
    );
  }

  return (
    <>
      <div className="page-header">
        <h1>Пользователи</h1>
        {canEdit && (
          <button className="btn-primary" onClick={() => setShowCreate(true)}>
            Создать пользователя
          </button>
        )}
      </div>
      {!canEdit && <p className="muted">Просмотр: изменять пользователей может администратор.</p>}

      {notice && <div className="notice">{notice}</div>}
      {error && <div className="error">{error}</div>}

      {loading ? (
        <p className="muted">Загрузка…</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Логин</th>
                <th>ФИО</th>
                <th>Роль</th>
                <th>Статус</th>
                <th>Создан</th>
                {canEdit && <th>Действия</th>}
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const isSelf = u.id === currentUser.id;
                return (
                  <tr key={u.id}>
                    <td>{u.login}</td>
                    <td>{u.fullName}</td>
                    <td>
                      {canEdit ? (
                        <select
                          className="select"
                          value={u.role}
                          disabled={isSelf}
                          onChange={(e) => changeRole(u, e.target.value as Role)}
                        >
                          {ROLE_OPTIONS.map((r) => (
                            <option key={r} value={r}>
                              {roleNames[r]}
                            </option>
                          ))}
                        </select>
                      ) : (
                        roleNames[u.role]
                      )}
                    </td>
                    <td>
                      <span className={u.isActive ? "badge badge-green" : "badge badge-red"}>
                        {u.isActive ? "Активен" : "Заблокирован"}
                      </span>
                      {u.mustChangePassword && (
                        <span className="badge badge-amber">Временный пароль</span>
                      )}
                    </td>
                    <td>{new Date(u.createdAt).toLocaleDateString("ru-RU")}</td>
                    {canEdit && (
                      <td>
                        <div className="actions">
                          <button
                            className="btn-small"
                            disabled={isSelf}
                            onClick={() => toggleActive(u)}
                          >
                            {u.isActive ? "Заблокировать" : "Активировать"}
                          </button>
                          <button className="btn-small" onClick={() => setResetTarget(u)}>
                            Сбросить пароль
                          </button>
                          <button className="btn-small" onClick={() => endSessions(u)}>
                            Завершить сеансы
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {showCreate && (
        <CreateUserDialog
          onClose={() => setShowCreate(false)}
          onDone={(message) => {
            setShowCreate(false);
            setNotice(message);
            setError("");
            load();
          }}
        />
      )}

      {resetTarget && (
        <ResetPasswordDialog
          user={resetTarget}
          onClose={() => setResetTarget(null)}
          onDone={(message) => {
            setResetTarget(null);
            setNotice(message);
            setError("");
            load();
          }}
        />
      )}
    </>
  );
}