import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { formatTimestamp } from "../format";
import type { AppNotification } from "../notificationTypes";

const PAGE_SIZE = 30;

export default function Notifications() {
  const navigate = useNavigate();
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [total, setTotal] = useState(0);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");

  const query = useCallback(
    (offset: number) => `/notifications?limit=${PAGE_SIZE}&offset=${offset}${onlyUnread ? "&unread=1" : ""}`,
    [onlyUnread]
  );

  const load = useCallback(async () => {
    try {
      const data = await api<{ notifications: AppNotification[]; total: number; unread: number }>(
        query(0)
      );
      setItems(data.notifications);
      setTotal(data.total);
      setUnread(data.unread);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить уведомления");
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const data = await api<{ notifications: AppNotification[]; total: number }>(query(items.length));
      setItems((prev) => [...prev, ...data.notifications]);
      setTotal(data.total);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить уведомления");
    } finally {
      setLoadingMore(false);
    }
  }

  async function openItem(item: AppNotification) {
    if (!item.isRead) {
      await api(`/notifications/${item.id}/read`, { method: "POST" }).catch(() => {});
    }
    if (item.link) navigate(item.link);
    else load();
  }

  async function readAll() {
    await api("/notifications/read-all", { method: "POST" }).catch(() => {});
    load();
  }

  return (
    <>
      <div className="page-header">
        <h1>Уведомления</h1>
        {unread > 0 && (
          <button className="btn-outline" onClick={readAll}>
            Отметить все прочитанными
          </button>
        )}
      </div>

      <div className="tabs">
        <button className={"tab" + (!onlyUnread ? " active" : "")} onClick={() => setOnlyUnread(false)}>
          Все
        </button>
        <button className={"tab" + (onlyUnread ? " active" : "")} onClick={() => setOnlyUnread(true)}>
          Непрочитанные{unread > 0 ? ` (${unread})` : ""}
        </button>
      </div>

      {error && <div className="error">{error}</div>}

      {loading ? (
        <p className="muted">Загрузка…</p>
      ) : (
        <div className="card notification-list">
          {items.length === 0 && (
            <p className="muted">{onlyUnread ? "Непрочитанных уведомлений нет." : "Уведомлений пока нет."}</p>
          )}
          {items.map((n) => (
            <button
              key={n.id}
              className={"notification-item" + (n.isRead ? "" : " unread")}
              onClick={() => openItem(n)}
            >
              <span className="notification-title">{n.title}</span>
              {n.body && <span className="notification-body">{n.body}</span>}
              <span className="notification-time">{formatTimestamp(n.createdAt)}</span>
            </button>
          ))}
        </div>
      )}

      {items.length < total && (
        <div className="load-more">
          <button className="btn-outline" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? "Загрузка…" : `Показать ещё (${total - items.length})`}
          </button>
        </div>
      )}
    </>
  );
}