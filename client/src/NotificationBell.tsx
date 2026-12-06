import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "./api";
import { formatTimestamp } from "./format";
import type { AppNotification } from "./notificationTypes";

export default function NotificationBell() {
  const navigate = useNavigate();
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[]>([]);
  const wrapRef = useRef<HTMLDivElement>(null);

  const refreshCount = useCallback(() => {
    api<{ count: number }>("/notifications/unread-count")
      .then((data) => setCount(data.count))
      .catch(() => {});
  }, []);

  useEffect(() => {
    refreshCount();
    const timer = setInterval(refreshCount, 30000);
    return () => clearInterval(timer);
  }, [refreshCount]);

  // Панель закрывается щелчком вне её.
  useEffect(() => {
    function onMouseDown(event: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, []);

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (next) {
      try {
        const data = await api<{ notifications: AppNotification[] }>("/notifications?limit=8");
        setItems(data.notifications);
      } catch {
        setItems([]);
      }
      refreshCount();
    }
  }

  async function openItem(item: AppNotification) {
    if (!item.isRead) {
      await api(`/notifications/${item.id}/read`, { method: "POST" }).catch(() => {});
    }
    setOpen(false);
    refreshCount();
    if (item.link) navigate(item.link);
  }

  async function readAll() {
    await api("/notifications/read-all", { method: "POST" }).catch(() => {});
    setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
    refreshCount();
  }

  return (
    <div className="bell-wrap" ref={wrapRef}>
      <button className="bell-button" onClick={toggle} aria-label="Уведомления">
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {count > 0 && <span className="bell-badge">{count > 99 ? "99+" : count}</span>}
      </button>

      {open && (
        <div className="bell-panel">
          <div className="bell-header">
            <strong>Уведомления</strong>
            {count > 0 && (
              <button className="link-button" onClick={readAll}>
                Отметить все прочитанными
              </button>
            )}
          </div>

          {items.length === 0 ? (
            <div className="bell-empty">Уведомлений пока нет</div>
          ) : (
            items.map((n) => (
              <button
                key={n.id}
                className={"notification-item" + (n.isRead ? "" : " unread")}
                onClick={() => openItem(n)}
              >
                <span className="notification-title">{n.title}</span>
                {n.body && <span className="notification-body">{n.body}</span>}
                <span className="notification-time">{formatTimestamp(n.createdAt)}</span>
              </button>
            ))
          )}

          <div className="bell-footer">
            <Link to="/notifications" onClick={() => setOpen(false)}>
              Все уведомления
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}