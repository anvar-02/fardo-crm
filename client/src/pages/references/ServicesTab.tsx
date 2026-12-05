import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api } from "../../api";
import { formatMoney } from "../../format";

type BillingType = "one_time" | "monthly";

interface Service {
  id: number;
  name: string;
  categoryId: number;
  categoryName: string;
  billingType: BillingType;
  basePrice: string;
  description: string;
  isActive: boolean;
}

interface Category {
  id: number;
  name: string;
  isActive: boolean;
}

const billingNames: Record<BillingType, string> = {
  one_time: "Разовая",
  monthly: "Ежемесячная",
};

function ServiceDialog({
  service,
  categories,
  onClose,
  onSaved,
}: {
  service: Service | null;
  categories: Category[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(service?.name ?? "");
  const [categoryId, setCategoryId] = useState(service ? String(service.categoryId) : "");
  const [billingType, setBillingType] = useState<BillingType>(service?.billingType ?? "one_time");
  const [price, setPrice] = useState(service?.basePrice ?? "");
  const [description, setDescription] = useState(service?.description ?? "");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setLoading(true);
    const body = {
      name,
      categoryId: Number(categoryId),
      billingType,
      basePrice: price,
      description,
    };
    try {
      if (service) await api(`/services/${service.id}`, { method: "PATCH", body });
      else await api("/services", { method: "POST", body });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сохранить");
      setLoading(false);
    }
  }

  const options = categories.filter((c) => c.isActive || String(c.id) === categoryId);

  return (
    <div className="modal-backdrop">
      <form className="modal" onSubmit={handleSubmit}>
        <h2>{service ? "Изменить услугу" : "Новая услуга"}</h2>

        <label className="field">
          <span>Название</span>
          <input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </label>

        <label className="field">
          <span>Категория</span>
          <select
            className="select"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
          >
            <option value="">Выберите…</option>
            {options.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.isActive ? "" : " (неактивна)"}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span>Тип оплаты</span>
          <select
            className="select"
            value={billingType}
            onChange={(e) => setBillingType(e.target.value as BillingType)}
          >
            <option value="one_time">{billingNames.one_time}</option>
            <option value="monthly">{billingNames.monthly}</option>
          </select>
        </label>

        <label className="field">
          <span>Стандартная стоимость, TJS</span>
          <input
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            inputMode="decimal"
            placeholder="1500.00"
          />
        </label>

        <label className="field">
          <span>Описание</span>
          <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>

        {error && <div className="error">{error}</div>}

        <div className="modal-actions">
          <button type="button" className="btn-outline" onClick={onClose}>
            Отмена
          </button>
          <button
            type="submit"
            className="btn-primary"
            disabled={loading || !name.trim() || !categoryId || !price.trim()}
          >
            {loading ? "Сохранение…" : "Сохранить"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function ServicesTab({ canEdit }: { canEdit: boolean }) {
  const [services, setServices] = useState<Service[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Service | "new" | null>(null);

  const load = useCallback(async () => {
    try {
      const [servicesData, categoriesData] = await Promise.all([
        api<{ items: Service[] }>("/services"),
        api<{ items: Category[] }>("/service-categories"),
      ]);
      setServices(servicesData.items);
      setCategories(categoriesData.items);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить данные");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function toggle(service: Service) {
    setError("");
    try {
      await api(`/services/${service.id}`, {
        method: "PATCH",
        body: { isActive: !service.isActive },
      });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ошибка");
    }
  }

  const q = query.trim().toLowerCase();
  const visible = services.filter(
    (s) =>
      !q ||
      s.name.toLowerCase().includes(q) ||
      s.categoryName.toLowerCase().includes(q) ||
      s.description.toLowerCase().includes(q)
  );

  return (
    <>
      <div className="toolbar">
        <input
          className="search"
          placeholder="Поиск по названию или категории"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {canEdit && (
          <button className="btn-primary" onClick={() => setEditing("new")}>
            Добавить услугу
          </button>
        )}
      </div>

      {error && <div className="error">{error}</div>}

      {loading ? (
        <p className="muted">Загрузка…</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Услуга</th>
                <th>Категория</th>
                <th>Тип оплаты</th>
                <th className="num">Стоимость, TJS</th>
                <th>Статус</th>
                {canEdit && <th>Действия</th>}
              </tr>
            </thead>
            <tbody>
              {visible.map((s) => (
                <tr key={s.id} className={s.isActive ? "" : "row-inactive"}>
                  <td>
                    {s.name}
                    {s.description && <div className="muted small">{s.description}</div>}
                  </td>
                  <td>{s.categoryName}</td>
                  <td>{billingNames[s.billingType]}</td>
                  <td className="num">{formatMoney(s.basePrice)}</td>
                  <td>
                    <span className={s.isActive ? "badge badge-green" : "badge badge-gray"}>
                      {s.isActive ? "Активна" : "Неактивна"}
                    </span>
                  </td>
                  {canEdit && (
                    <td>
                      <div className="actions">
                        <button className="btn-small" onClick={() => setEditing(s)}>
                          Изменить
                        </button>
                        <button className="btn-small" onClick={() => toggle(s)}>
                          {s.isActive ? "Деактивировать" : "Активировать"}
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={canEdit ? 6 : 5} className="muted">
                    Ничего не найдено
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <ServiceDialog
          service={editing === "new" ? null : editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </>
  );
}