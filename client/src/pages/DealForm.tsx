import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, type User } from "../api";
import { clientStatusNames, type ClientStatus, type ManagerRef } from "../clientTypes";
import { billingNames, type BillingType, type Deal } from "../dealTypes";
import { formatMoney } from "../format";

interface PickedClient {
  id: number;
  name: string;
  status: ClientStatus;
  inn: string;
}

interface Service {
  id: number;
  name: string;
  categoryName: string;
  billingType: BillingType;
  basePrice: string;
  isActive: boolean;
}

function ClientPicker({
  value,
  onChange,
}: {
  value: PickedClient | null;
  onChange: (client: PickedClient | null) => void;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PickedClient[]>([]);

  useEffect(() => {
    if (value) return;
    const timer = setTimeout(() => {
      api<{ clients: PickedClient[] }>(`/clients?q=${encodeURIComponent(query)}&limit=10`)
        .then((data) => setResults(data.clients))
        .catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [query, value]);

  if (value) {
    return (
      <div className="picker-chip">
        <span>
          <strong>{value.name}</strong>
          {value.inn && <span className="muted"> · ИНН {value.inn}</span>}
        </span>
        <button type="button" className="link-button" onClick={() => onChange(null)}>
          Изменить
        </button>
      </div>
    );
  }

  return (
    <div>
      <input
        className="search"
        style={{ width: "100%" }}
        placeholder="Начните вводить название, ФИО, ИНН или телефон"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="picker-list">
        {results.map((c) => (
          <button
            key={c.id}
            type="button"
            className="picker-item"
            disabled={c.status === "archived"}
            onClick={() => onChange(c)}
          >
            <span>{c.name}</span>
            <span className="muted">{clientStatusNames[c.status]}</span>
          </button>
        ))}
        {results.length === 0 && <div className="picker-item muted">Клиентов не найдено</div>}
      </div>
      <p className="hint">
        Нет в списке? <Link to="/clients/new?next=deal">Создать нового клиента</Link>
      </p>
    </div>
  );
}

export default function DealForm({ currentUser }: { currentUser: User }) {
  const { id } = useParams();
  const editing = id !== undefined;
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const isAdmin = currentUser.role === "admin";

  const [client, setClient] = useState<PickedClient | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [serviceId, setServiceId] = useState("");
  const [price, setPrice] = useState("");
  const [priceComment, setPriceComment] = useState("");
  const [startDate, setStartDate] = useState(() =>
    new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Dushanbe" })
  );
  const [endDate, setEndDate] = useState("");
  const [comment, setComment] = useState("");
  const [managerIds, setManagerIds] = useState<number[]>([]);
  const [managers, setManagers] = useState<ManagerRef[]>([]);
  const [loading, setLoading] = useState(editing);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ items: Service[] }>("/services")
      .then((data) => setServices(data.items))
      .catch(() => {});
    api<{ managers: ManagerRef[] }>("/clients/managers")
      .then((data) => setManagers(data.managers))
      .catch(() => {});
  }, []);

  // Клиент, выбранный заранее (из карточки клиента или после создания нового).
  const presetClientId = searchParams.get("clientId");
  useEffect(() => {
    if (editing || !presetClientId) return;
    api<{ client: PickedClient }>(`/clients/${presetClientId}`)
      .then((data) => setClient(data.client))
      .catch(() => {});
  }, [editing, presetClientId]);

  useEffect(() => {
    if (!id) return;
    api<{ deal: Deal }>(`/deals/${id}`)
      .then(({ deal }) => {
        if (!deal.canEdit) {
          setError("Изменять можно только черновик, и только у вас есть на это право");
          return;
        }
        setClient({ id: deal.clientId, name: deal.clientName, status: "active", inn: "" });
        setServiceId(String(deal.serviceId));
        setPrice(deal.price);
        setPriceComment(deal.priceComment);
        setStartDate(deal.startDate);
        setEndDate(deal.endDate ?? "");
        setComment(deal.comment);
        setManagerIds(deal.managers.map((m) => m.id));
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Не удалось загрузить сделку"))
      .finally(() => setLoading(false));
  }, [id]);

  const service = services.find((s) => String(s.id) === serviceId);
  const serviceOptions = services.filter((s) => s.isActive || String(s.id) === serviceId);
  const normalizedPrice = price.trim().replace(",", ".");
  const custom =
    Boolean(service) && normalizedPrice !== "" && Number(normalizedPrice) !== Number(service?.basePrice);

  function chooseService(value: string) {
    setServiceId(value);
    const chosen = services.find((s) => String(s.id) === value);
    if (chosen) setPrice(chosen.basePrice);
  }

  function toggleManager(managerId: number) {
    setManagerIds((prev) =>
      prev.includes(managerId) ? prev.filter((m) => m !== managerId) : [...prev, managerId]
    );
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setSaving(true);

    const body: Record<string, unknown> = {
      serviceId: Number(serviceId),
      price,
      priceComment,
      startDate,
      endDate,
      comment,
    };
    if (!editing) body.clientId = client?.id;
    if (isAdmin) body.managerIds = managerIds;

    try {
      const data = editing
        ? await api<{ deal: Deal }>(`/deals/${id}`, { method: "PATCH", body })
        : await api<{ deal: Deal }>("/deals", { method: "POST", body });
      navigate(`/deals/${data.deal.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сохранить сделку");
      setSaving(false);
    }
  }

  if (loading) return <p className="muted">Загрузка…</p>;

  const monthly = service?.billingType === "monthly";
  const backTo = editing ? `/deals/${id}` : "/deals";
  const invalid =
    !client ||
    !serviceId ||
    !price.trim() ||
    !startDate ||
    (custom && !priceComment.trim()) ||
    (monthly && !endDate);

  return (
    <>
      <Link to={backTo}>← Назад</Link>
      <h1>{editing ? `Изменить сделку №${id}` : "Новая сделка"}</h1>

      <form className="card form-card" onSubmit={handleSubmit}>
        <div className="form-grid">
          <div className="field wide">
            <span>Клиент</span>
            {editing ? (
              <div className="picker-chip">
                <strong>{client?.name}</strong>
              </div>
            ) : (
              <ClientPicker value={client} onChange={setClient} />
            )}
          </div>

          <label className="field wide">
            <span>Услуга</span>
            <select className="select" value={serviceId} onChange={(e) => chooseService(e.target.value)}>
              <option value="">Выберите…</option>
              {serviceOptions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({billingNames[s.billingType].toLowerCase()})
                </option>
              ))}
            </select>
          </label>

          {service && (
            <p className="hint wide">
              Стандартная цена: {formatMoney(service.basePrice)} TJS. Тип оплаты:{" "}
              {billingNames[service.billingType].toLowerCase()}.
            </p>
          )}

          <label className="field">
            <span>Цена, TJS</span>
            <input
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              inputMode="decimal"
              placeholder="1500.00"
            />
          </label>

          {custom && (
            <div className="warning wide">
              Цена отличается от стандартной. Укажите причину: сделку должен будет согласовать руководитель.
            </div>
          )}

          {custom && (
            <label className="field wide">
              <span>Комментарий к цене (обязательно)</span>
              <textarea
                rows={2}
                value={priceComment}
                onChange={(e) => setPriceComment(e.target.value)}
              />
            </label>
          )}

          <label className="field">
            <span>Дата начала</span>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </label>

          <label className="field">
            <span>Дата окончания{monthly ? " (обязательно)" : ""}</span>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </label>

          <label className="field wide">
            <span>Комментарий</span>
            <textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} />
          </label>

          <div className="field wide">
            <span>Ответственные менеджеры</span>
            {isAdmin ? (
              managers.length > 0 ? (
                <div className="checks">
                  {managers.map((m) => (
                    <label key={m.id} className="check">
                      <input
                        type="checkbox"
                        checked={managerIds.includes(m.id)}
                        onChange={() => toggleManager(m.id)}
                      />
                      {m.fullName}
                    </label>
                  ))}
                </div>
              ) : (
                <p className="muted">Активных менеджеров пока нет.</p>
              )
            ) : (
              <p className="muted">
                {editing
                  ? "Менеджеров назначает администратор."
                  : "Вы будете назначены ответственным автоматически."}
              </p>
            )}
          </div>
        </div>

        {error && <div className="error">{error}</div>}

        <div className="modal-actions">
          <Link className="btn-outline btn-link" to={backTo}>
            Отмена
          </Link>
          <button type="submit" className="btn-primary" disabled={saving || invalid}>
            {saving ? "Сохранение…" : "Сохранить черновик"}
          </button>
        </div>
      </form>
    </>
  );
}