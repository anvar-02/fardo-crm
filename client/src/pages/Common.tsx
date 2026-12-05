import type { User } from "../api";

export function Dashboard({ user }: { user: User }) {
  return (
    <>
      <h1>Добро пожаловать, {user.fullName}</h1>
      <p className="muted">
        Здесь появятся показатели: должники, договоры на согласовании, оплаты месяца.
      </p>
    </>
  );
}

export function Placeholder({ title }: { title: string }) {
  return (
    <>
      <h1>{title}</h1>
      <div className="empty">Раздел в разработке</div>
    </>
  );
}

export function NotFound() {
  return (
    <>
      <h1>Раздел недоступен</h1>
      <p className="muted">Такого раздела нет, или у вашей роли нет к нему доступа.</p>
    </>
  );
}