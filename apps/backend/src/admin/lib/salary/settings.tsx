import { Trash } from "@medusajs/icons"
import { Button, Container, Heading, IconButton, Input, Label, Switch, Text, toast } from "@medusajs/ui"
import { useEffect, useState } from "react"
import { api, num, Role, ROLE_LABEL, SALE_TYPES, SaleType, selectCls, TYPE_LABEL } from "./common"

type KpiItem = { id: string; title: string; weight: number; hint?: string }
export type Employee = {
  id: string; name: string; role: Role; shift_person_id?: string; user_id?: string
  rate: number; salary: number; kpi_max: number; start_date?: string; active: boolean
}
export type Settings = {
  owners: string[]
  employees: Employee[]
  pot_pct: Record<SaleType, number>
  channels: Record<string, SaleType>
  kpi: { seller: KpiItem[]; backoffice: KpiItem[] }
  new_seller_months: number
  new_seller_pct: number
  payouts: Record<Role, PayoutRule[]>
  staff_from: string
}
type PayPart = "shifts" | "shifts_1" | "shifts_2" | "salary" | "kpi" | "pot" | "extras"
type PayoutRule = { id: string; label: string; parts: PayPart[] }
const PART_LABEL: Record<PayPart, string> = { shifts: "оклад за смены", shifts_1: "оклад за смены 1–15", shifts_2: "оклад за смены 16–конец", salary: "оклад", kpi: "KPI", pot: "процент", extras: "разовые выплаты" }
const PARTS_FOR: Record<Role, PayPart[]> = {
  seller: ["shifts", "shifts_1", "shifts_2", "kpi", "pot", "extras"],
  sub: ["shifts", "shifts_1", "shifts_2", "extras"],
  photo: ["shifts", "shifts_1", "shifts_2", "extras"],
  backoffice: ["salary", "kpi", "extras"],
  onetime: ["extras"],
}
export type Options = {
  users: { id: string; label: string; email: string }[]
  people: { id: string; name: string }[]
  ms_channels: string[]
  ms_error: string | null
}

const DEFAULTS: Record<Role, Pick<Employee, "rate" | "salary" | "kpi_max">> = {
  seller: { rate: 1500, salary: 0, kpi_max: 5000 },
  sub: { rate: 1500, salary: 0, kpi_max: 0 },
  backoffice: { rate: 0, salary: 40000, kpi_max: 30000 },
  photo: { rate: 2500, salary: 0, kpi_max: 0 },
  onetime: { rate: 0, salary: 0, kpi_max: 0 },
}

/** Настройки раздела (ТЗ, п. 9.1): сотрудники, проценты котла, каналы МС, пункты KPI, владельцы */
export function SettingsView({ settings, options, me, onSaved }: { settings: Settings; options: Options; me: string; onSaved: () => void }) {
  const [s, setS] = useState(settings)
  const [busy, setBusy] = useState(false)
  useEffect(() => setS(settings), [settings])
  const dirty = JSON.stringify(s) !== JSON.stringify(settings)
  const save = async () => {
    setBusy(true)
    try {
      await api("", s)
      toast.success("Настройки сохранены")
      onSaved()
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  const setE = (i: number, p: Partial<Employee>) => setS((x) => ({ ...x, employees: x.employees.map((e, j) => (j === i ? { ...e, ...p } : e)) }))
  const channels = [...new Set([...options.ms_channels, ...Object.keys(s.channels)])].sort((a, b) => a.localeCompare(b, "ru"))

  return (
    <div className="flex flex-col gap-4">
      <Container className="divide-y p-0">
        <div className="px-6 py-4">
          <Heading level="h2">Сотрудники</Heading>
          <Text size="small" className="text-ui-fg-subtle">«Смены» — человек из графика: оттуда берётся число смен. «Вход» — учётная запись админки: под ней сотрудник видит «Мою зарплату».</Text>
        </div>
        <div className="flex flex-col gap-3 px-6 py-4">
          {s.employees.map((e, i) => (
            <div key={e.id || i} className={`flex flex-wrap items-end gap-2 rounded-md border border-ui-border-base p-3 ${e.active ? "" : "opacity-60"}`}>
              <Field label="Имя"><Input size="small" className="w-36" value={e.name} onChange={(v) => setE(i, { name: v.target.value })} /></Field>
              <Field label="Должность">
                <select className={selectCls} value={e.role} onChange={(v) => { const role = v.target.value as Role; setE(i, { role, ...(e.id ? {} : DEFAULTS[role]) }) }}>
                  {(Object.keys(ROLE_LABEL) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                </select>
              </Field>
              <Field label="Смены">
                <select className={selectCls} value={e.shift_person_id ?? ""} onChange={(v) => setE(i, { shift_person_id: v.target.value || undefined })}>
                  <option value="">—</option>
                  {options.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Field>
              <Field label="Вход в админку">
                <select className={`${selectCls} max-w-[14rem]`} value={e.user_id ?? ""} onChange={(v) => setE(i, { user_id: v.target.value || undefined })}>
                  <option value="">—</option>
                  {options.users.map((u) => <option key={u.id} value={u.id}>{u.label === u.email ? u.email : `${u.label} (${u.email})`}</option>)}
                </select>
              </Field>
              {(e.role === "seller" || e.role === "sub" || e.role === "photo") && <Field label="За смену, ₽"><Input size="small" type="number" className="w-24" value={e.rate || ""} onChange={(v) => setE(i, { rate: Number(v.target.value) })} /></Field>}
              {e.role === "backoffice" && <Field label="Оклад, ₽"><Input size="small" type="number" className="w-28" value={e.salary || ""} onChange={(v) => setE(i, { salary: Number(v.target.value) })} /></Field>}
              {(e.role === "seller" || e.role === "backoffice") && <Field label="KPI до, ₽"><Input size="small" type="number" className="w-24" value={e.kpi_max || ""} onChange={(v) => setE(i, { kpi_max: Number(v.target.value) })} /></Field>}
              {e.role === "seller" && <Field label="Начал работать"><Input size="small" type="date" className="w-36" value={e.start_date ?? ""} onChange={(v) => setE(i, { start_date: v.target.value || undefined })} /></Field>}
              <label className="flex items-center gap-1 pb-1"><Switch checked={e.active} onCheckedChange={(v) => setE(i, { active: v })} /><Text size="xsmall">работает</Text></label>
              <IconButton size="small" variant="transparent" title="Удалить" onClick={() => {
                if (window.confirm(`Удалить «${e.name || "сотрудника"}»? Чтобы сохранить историю, лучше выключить «работает».`)) setS((x) => ({ ...x, employees: x.employees.filter((_, j) => j !== i) }))
              }}><Trash /></IconButton>
            </div>
          ))}
          <div><Button size="small" variant="secondary" onClick={() => setS((x) => ({ ...x, employees: [...x.employees, { id: "", name: "", role: "seller", active: true, ...DEFAULTS.seller }] }))}>Добавить сотрудника</Button></div>
        </div>
      </Container>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Container className="divide-y p-0">
          <div className="px-6 py-4"><Heading level="h2">Котёл продавцов</Heading></div>
          <div className="flex flex-col gap-2 px-6 py-4">
            {SALE_TYPES.map((t) => (
              <div key={t} className="flex items-center justify-between gap-2">
                <Text size="small">{TYPE_LABEL[t]}, % в котёл</Text>
                <Input size="small" type="number" step="0.1" className="w-24" value={s.pot_pct[t]} onChange={(v) => setS({ ...s, pot_pct: { ...s.pot_pct, [t]: Number(v.target.value) } })} />
              </div>
            ))}
            <div className="flex items-center justify-between gap-2 pt-2">
              <Text size="small">Сотрудники видят свою зарплату начиная с месяца</Text>
              <Input size="small" type="month" className="w-40" value={s.staff_from} onChange={(v) => setS({ ...s, staff_from: v.target.value })} />
            </div>
            <div className="flex items-center justify-between gap-2">
              <Text size="small">Новый продавец: первые</Text>
              <div className="flex items-center gap-2">
                <Input size="small" type="number" className="w-16" value={s.new_seller_months} onChange={(v) => setS({ ...s, new_seller_months: Number(v.target.value) })} />
                <Text size="small">мес. получает</Text>
                <Input size="small" type="number" className="w-16" value={s.new_seller_pct} onChange={(v) => setS({ ...s, new_seller_pct: Number(v.target.value) })} />
                <Text size="small">% доли</Text>
              </div>
            </div>
          </div>
        </Container>

        <Container className="divide-y p-0">
          <div className="px-6 py-4">
            <Heading level="h2">Каналы продаж МойСклада</Heading>
            <Text size="small" className="text-ui-fg-subtle">Продажи без канала и каналы не из списка считаются своими.</Text>
            {options.ms_error && <Text size="small" className="text-ui-fg-error">МойСклад: {options.ms_error}</Text>}
          </div>
          <div className="flex max-h-96 flex-col gap-1 overflow-y-auto px-6 py-4">
            {channels.map((c) => (
              <div key={c} className="flex items-center justify-between gap-2">
                <Text size="small">{c}{!options.ms_channels.includes(c) && options.ms_channels.length ? <span className="text-ui-fg-muted"> · нет в МС</span> : null}</Text>
                <select className={selectCls} value={s.channels[c] ?? "own"} onChange={(v) => setS({ ...s, channels: { ...s.channels, [c]: v.target.value as SaleType } })}>
                  {SALE_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
                </select>
              </div>
            ))}
          </div>
        </Container>
      </div>

      <Payouts value={s.payouts} onChange={(payouts) => setS({ ...s, payouts })} />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {(["seller", "backoffice"] as const).map((k) => (
          <KpiEditor key={k} title={k === "seller" ? "KPI продавцов" : "KPI бэк-офиса"} items={s.kpi[k]} onChange={(items) => setS({ ...s, kpi: { ...s.kpi, [k]: items } })} />
        ))}
      </div>

      <Container className="divide-y p-0">
        <div className="px-6 py-4">
          <Heading level="h2">Владельцы</Heading>
          <Text size="small" className="text-ui-fg-subtle">Только эти учётные записи видят расчёт всех сотрудников и настройки. Остальные видят лишь свою зарплату.</Text>
        </div>
        <div className="flex flex-col gap-2 px-6 py-4">
          {options.users.map((u) => (
            <label key={u.id} className="flex items-center gap-2">
              <input type="checkbox" checked={s.owners.includes(u.id)} disabled={u.id === me}
                onChange={(v) => setS({ ...s, owners: v.target.checked ? [...s.owners, u.id] : s.owners.filter((o) => o !== u.id) })} />
              <Text size="small">{u.label === u.email ? u.email : `${u.label} (${u.email})`}{u.id === me ? " — вы" : ""}</Text>
            </label>
          ))}
        </div>
      </Container>

      <div className="sticky bottom-4 flex justify-end">
        <Button disabled={!dirty} isLoading={busy} onClick={save}>Сохранить настройки</Button>
      </div>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="flex flex-col gap-1"><Label size="small">{label}</Label>{children}</div>
}

function KpiEditor({ title, items, onChange }: { title: string; items: KpiItem[]; onChange: (i: KpiItem[]) => void }) {
  const sum = items.reduce((a, i) => a + (Number(i.weight) || 0), 0)
  const set = (i: number, p: Partial<KpiItem>) => onChange(items.map((x, j) => (j === i ? { ...x, ...p } : x)))
  return (
    <Container className="divide-y p-0">
      <div className="flex items-center justify-between px-6 py-4">
        <Heading level="h2">{title}</Heading>
        <Text size="small" className={Math.abs(sum - 100) > 0.01 ? "text-ui-fg-error" : "text-ui-fg-subtle"}>сумма весов {num(sum)} %</Text>
      </div>
      <div className="flex flex-col gap-2 px-6 py-4">
        {items.map((i, n) => (
          <div key={i.id || n} className="flex items-center gap-2">
            <Input size="small" className="flex-1" value={i.title} onChange={(v) => set(n, { title: v.target.value })} />
            <Input size="small" type="number" className="w-20" value={i.weight} onChange={(v) => set(n, { weight: Number(v.target.value) })} />
            <Text size="small">%</Text>
            <IconButton size="small" variant="transparent" onClick={() => onChange(items.filter((_, j) => j !== n))}><Trash /></IconButton>
          </div>
        ))}
        <div><Button size="small" variant="secondary" onClick={() => onChange([...items, { id: "", title: "", weight: 0 }])}>Добавить пункт</Button></div>
      </div>
    </Container>
  )
}

/** График выплат по должностям: когда и какие части зарплаты. Удержания снимаются с последней выплаты */
function Payouts({ value, onChange }: { value: Record<Role, PayoutRule[]>; onChange: (v: Record<Role, PayoutRule[]>) => void }) {
  const setRole = (role: Role, rules: PayoutRule[]) => onChange({ ...value, [role]: rules })
  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">График выплат</Heading>
        <Text size="small" className="text-ui-fg-subtle">За месяц работы. Даты — следующего месяца, если не указано иное. Удержания снимаются с последней выплаты.</Text>
      </div>
      <div className="grid grid-cols-1 gap-4 px-6 py-4 xl:grid-cols-2">
        {(Object.keys(ROLE_LABEL) as Role[]).map((role) => {
          const rules = value[role] ?? []
          const set = (i: number, p: Partial<PayoutRule>) => setRole(role, rules.map((r, j) => (j === i ? { ...r, ...p } : r)))
          return (
            <div key={role} className="flex flex-col gap-2 rounded-md border border-ui-border-base p-3">
              <Text weight="plus" size="small">{ROLE_LABEL[role]}</Text>
              {rules.map((r, i) => (
                <div key={r.id || i} className="flex flex-wrap items-center gap-2">
                  <Input size="small" className="w-56" placeholder="Когда, например «21-го числа»" value={r.label} onChange={(v) => set(i, { label: v.target.value })} />
                  {PARTS_FOR[role].map((p) => (
                    <label key={p} className="flex items-center gap-1 text-xs">
                      <input type="checkbox" checked={r.parts.includes(p)} onChange={(v) => set(i, { parts: v.target.checked ? [...r.parts, p] : r.parts.filter((x) => x !== p) })} />
                      {PART_LABEL[p]}
                    </label>
                  ))}
                  <IconButton size="small" variant="transparent" onClick={() => setRole(role, rules.filter((_, j) => j !== i))}><Trash /></IconButton>
                </div>
              ))}
              <div><Button size="small" variant="transparent" onClick={() => setRole(role, [...rules, { id: "", label: "", parts: [] }])}>+ выплата</Button></div>
            </div>
          )
        })}
      </div>
    </Container>
  )
}
