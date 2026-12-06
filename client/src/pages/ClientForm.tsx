import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, type User } from "../api";
import {
  clientStatusNames,
  clientTypeNames,
  type Client,
  type ClientStatus,
  type ClientType,
  type ManagerRef,
} from "../clientTypes";

interface LegalForm {
  id: number;
  name: string;
  isActive: boolean;
}

interface Match {
  id: number;
  name: string;
  type: ClientType;
  status: ClientStatus;
  managers: ManagerRef[];
  canOpen: boolean;
}

interface Values {
  name: string;
  legalFormId: string;
  headName: string;
  inn: string;
  passportIssuedAt: string;
  passportExpiresAt: string;
  address: string;
  phone: string;
  email: string;
  status: ClientStatus;
}

const EMPTY: Values = {
  name: "",
  legalFormId: "",
  headName: "",
  inn: "",
  passportIssuedAt: "",
  passportExpiresAt: "",
  address: "",
  phone: "",
  email: "",
  status: "potential",
};

export default function ClientForm({ currentUser }: { currentUser: User }) {
  const { id } = useParams();
  const editing = id !== undefined;
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isAdmin = currentUser.role === "admin";

  const [type, setType] = useState<ClientType>("individual");
  const [values, setValues] = useState<Values>(EMPTY);
  const [managerIds, setManagerIds] = useState<number[]>([]);
  const [legalForms, setLegalForms] = useState<LegalForm[]>([]);
  const [managers, setManagers] = useState<ManagerRef[]>([]);
  const [matches, setMatches] = useState<Match[]>([]);
  const [loading, setLoading] = useState(editing);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function set<K extends keyof Values>(key: K, value: Values[K]) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  useEffect(() => {
    api<{ items: LegalForm[] }>("/legal-forms")
      .then((data) => setLegalForms(data.items))
      .catch(() => {});
    api<{ managers: ManagerRef[] }>("/clients/managers")
      .then((data) => setManagers(data.managers))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!id) return;
    api<{ client: Client }>(`/clients/${id}`)
      .then(({ client }) => {
        if (!client.canEdit) {
          setError("У вас нет прав на изменение этого клиента");
          return;
        }
        setType(client.type);
        setValues({
          name: client.name,
          legalFormId: client.legalFormId ? String(client.legalFormId) : "",
          headName: client.headName,
          inn: client.inn,
          passportIssuedAt: client.passportIssuedAt ?? "",
          passportExpiresAt: client.passportExpiresAt ?? "",
          address: client.address,
          phone: client.phone,
          email: client.email,
          status: client.status,
        });
        setManagerIds(client.managers.map((m) => m.id));
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Не удалось загрузить клиента"))
      .finally(() => setLoading(false));
  }, [id]);

  async function checkDuplicate() {
    const inn = values.inn.trim();
    if (!inn) {
      setMatches([]);
      return;
    }
    try {
      const excluded = id ? `&excludeId=${id}` : "";
      const data = await api<{ matches: Match[] }>(
        `/clients/check-inn?inn=${encodeURIComponent(inn)}${excluded}`
      );
      setMatches(data.matches);
    } catch {
      setMatches([]);
    }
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
      name: values.name,
      inn: values.inn,
      address: values.address,
      phone: values.phone,
      email: values.email,
      status: values.status,
    };
    if (type === "legal") {
      body.legalFormId = Number(values.legalFormId) || null;
      body.headName = values.headName;
    } else {
      body.passportIssuedAt = values.passportIssuedAt;
      body.passportExpiresAt = values.passportExpiresAt;
    }
    if (!editing) body.type = type;
    if (isAdmin) body.managerIds = managerIds;

    try {
      const data = editing
        ? await api<{ client: Client }>(`/clients/${id}`, { method: "PATCH", body })
        : await api<{ client: Client }>("/clients", { method: "POST", body });
            if (!editing && searchParams.get("next") === "deal") {
        navigate(`/deals/new?clientId=${data.client.id}`);
      } else {
        navigate(`/clients/${data.client.id}`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сохранить клиента");
      setSaving(false);
    }
  }

  if (loading) return <p className="muted">Загрузка…</p>;

  const isLegal = type === "legal";
  const formOptions = legalForms.filter((f) => f.isActive || String(f.id) === values.legalFormId);
  const backTo = editing ? `/clients/${id}` : "/clients";

  return (
    <>
      <Link to={backTo}>← Назад</Link>
      <h1>{editing ? "Изменить клиента" : "Новый клиент"}</h1>

      <form className="card form-card" onSubmit={handleSubmit}>
        {!editing && (
          <div className="choice-row">
            {(["individual", "legal"] as ClientType[]).map((t) => (
              <button
                key={t}
                type="button"
                className={"choice" + (type === t ? " active" : "")}
                onClick={() => setType(t)}
              >
                {clientTypeNames[t]}
              </button>
            ))}
          </div>
        )}

        <div className="form-grid">
          {isLegal && (
            <label className="field">
              <span>ОПФ</span>
              <select
                className="select"
                value={values.legalFormId}
                onChange={(e) => set("legalFormId", e.target.value)}
              >
                <option value="">Выберите…</option>
                {formOptions.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className={"field" + (isLegal ? "" : " wide")}>
            <span>{isLegal ? "Название организации" : "ФИО"}</span>
            <input value={values.name} onChange={(e) => set("name", e.target.value)} autoFocus />
          </label>

          {isLegal && (
            <label className="field wide">
              <span>Руководитель</span>
              <input value={values.headName} onChange={(e) => set("headName", e.target.value)} />
            </label>
          )}

          <label className="field">
            <span>ИНН</span>
            <input
              value={values.inn}
              onChange={(e) => set("inn", e.target.value)}
              onBlur={checkDuplicate}
              inputMode="numeric"
            />
          </label>

          <label className="field">
            <span>Статус</span>
            <select
              className="select"
              value={values.status}
              onChange={(e) => set("status", e.target.value as ClientStatus)}
            >
              {(Object.keys(clientStatusNames) as ClientStatus[]).map((s) => (
                <option key={s} value={s}>
                  {clientStatusNames[s]}
                </option>
              ))}
            </select>
          </label>

          {matches.length > 0 && (
            <div className="warning wide">
              <strong>Клиент с таким ИНН уже есть в системе:</strong>
              <ul>
                {matches.map((m) => (
                  <li key={m.id}>
                    {m.canOpen ? (
                      <Link to={`/clients/${m.id}`} target="_blank">
                        {m.name}
                      </Link>
                    ) : (
                      m.name
                    )}{" "}
                    ({clientTypeNames[m.type]}, {clientStatusNames[m.status].toLowerCase()}
                    {m.managers.length > 0 && `, ведёт: ${m.managers.map((x) => x.fullName).join(", ")}`}
                    )
                  </li>
                ))}
              </ul>
              Проверьте, что вы не создаёте дубликат.
            </div>
          )}

          <label className="field">
            <span>Телефон</span>
            <input value={values.phone} onChange={(e) => set("phone", e.target.value)} />
          </label>

          <label className="field">
            <span>Email</span>
            <input value={values.email} onChange={(e) => set("email", e.target.value)} />
          </label>

          <label className="field wide">
            <span>{isLegal ? "Юридический адрес" : "Адрес"}</span>
            <textarea
              rows={2}
              value={values.address}
              onChange={(e) => set("address", e.target.value)}
            />
          </label>

          {!isLegal && (
            <>
              <label className="field">
                <span>Паспорт: дата выдачи</span>
                <input
                  type="date"
                  value={values.passportIssuedAt}
                  onChange={(e) => set("passportIssuedAt", e.target.value)}
                />
              </label>
              <label className="field">
                <span>Паспорт: действителен до</span>
                <input
                  type="date"
                  value={values.passportExpiresAt}
                  onChange={(e) => set("passportExpiresAt", e.target.value)}
                />
              </label>
            </>
          )}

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
          <button
            type="submit"
            className="btn-primary"
            disabled={saving || !values.name.trim() || (isLegal && !values.legalFormId)}
          >
            {saving ? "Сохранение…" : "Сохранить"}
          </button>
        </div>
      </form>
    </>
  );
}