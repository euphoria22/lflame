import { ChevronLeft, ChevronRight, Trash } from "@medusajs/icons"
import { Badge, Button, Container, Heading, IconButton, Input, Label, Switch, Text, toast } from "@medusajs/ui"
import { useCallback, useEffect, useState } from "react"
import { api, Deduction, DEDUCTION_LABEL, DeductionKind, Line, monthTitle, num, Role, ROLE_LABEL, Row, rub, SALE_TYPES, selectCls, shiftMonth, Stat, TaskLine, TaskResult, TYPE_LABEL, SaleType } from "./common"

type KpiItem = { id: string; title: string; weight: number; hint?: string }
type Employee = { id: string; name: string; role: Role; active: boolean }
export type SettingsLite = { employees: Employee[]; kpi: { seller: KpiItem[]; backoffice: KpiItem[] }; pot_pct: Record<SaleType, number> }

type BrandTask = { id: string; brand: string; goal: "share" | "sum"; target: number; reward: "fixed" | "pct"; value: number; with_partner: boolean }
type Extra = { id: string; employee_id: string; title: string; amount: number }
type Mark = 0 | 50 | 100
type Input = { plan: { amount: number; bonus_pct: number; over_only: boolean }; tasks: BrandTask[]; extras: Extra[]; kpi: Record<string, Record<string, Mark>>; deductions?: Deduction[]
  pot_pct?: Record<SaleType, number> | null; manual?: Record<string, number> }
type Report = {
  month: string
  input: Input
  closed: { at: string; by: string } | null
  fetched_at: string
  recheck: { month: string; fetched_at: string; by_type: Record<SaleType, number>; was: Record<SaleType, number> } | null
  sales: { by_type: Record<SaleType, number>; returns: Record<SaleType, number>; brands: Record<string, Record<SaleType, number>>; channels: Record<string, number> }
  result: {
    pot: { base: Record<SaleType, number>; plan: { amount: number; actual: number; done: boolean; bonus: number }; tasks: TaskResult[]; total: number }
    rows: Row[]; fot: number; revenue: number; fot_pct: number; avg_items: number; deductions?: Deduction[]
  }
}

const kpiFor = (s: SettingsLite, role: Role) => (role === "seller" ? s.kpi.seller : role === "backoffice" ? s.kpi.backoffice : [])

/** Расчёт месяца для владельца (ТЗ, п. 9.1): продажи, котёл, таблица, KPI, план, задачи, разовые выплаты, закрытие */
export function MonthView({ current, settings }: { current: string; settings: SettingsLite }) {
  const [month, setMonth] = useState(current)
  const [data, setData] = useState<Report | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback((refresh = false) => {
    setError(null)
    if (!refresh) setData(null)
    setBusy(refresh)
    api<Report>(`/month/${month}${refresh ? "?refresh=1" : ""}`).then(setData).catch((e) => setError(e.message)).finally(() => setBusy(false))
  }, [month])
  useEffect(() => load(), [load])

  const save = async (patch: Partial<Input>) => {
    try {
      setData(await api<Report>(`/month/${month}`, patch))
      toast.success("Сохранено")
    } catch (e) { toast.error((e as Error).message) }
  }
  const close = async (action: "close" | "reopen") => {
    const q = action === "close"
      ? `Закрыть ${monthTitle(month)}? Суммы зафиксируются и больше не будут пересчитываться.`
      : `Открыть ${monthTitle(month)} заново? Суммы будут пересчитаны по текущим данным.`
    if (!window.confirm(q)) return
    setBusy(true)
    try {
      setData(await api<Report>(`/month/${month}/close`, { action }))
      toast.success(action === "close" ? "Месяц закрыт" : "Месяц открыт")
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }

  const r = data?.result
  const locked = !!data?.closed
  return (
    <div className="flex flex-col gap-4">
      <Container className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
        <div className="flex items-center gap-1">
          <IconButton size="small" variant="transparent" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft /></IconButton>
          <Text weight="plus" className="w-36 text-center capitalize">{monthTitle(month)}</Text>
          <IconButton size="small" variant="transparent" disabled={month >= current} onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight /></IconButton>
          {locked && <Badge size="2xsmall" color="green" className="ml-2">закрыт {new Date(data!.closed!.at).toLocaleDateString("ru-RU")}</Badge>}
        </div>
        <div className="flex flex-wrap gap-2">
          {!locked && <Button size="small" variant="secondary" isLoading={busy} onClick={() => load(true)}>Обновить продажи из МС</Button>}
          <Button size="small" variant="secondary" onClick={() => window.open(`/admin/salary/month/${month}/export`, "_blank")}>Выгрузить в Excel</Button>
          {!locked && month < current && <Button size="small" onClick={() => close("close")}>Закрыть месяц</Button>}
          {locked && <Button size="small" variant="secondary" onClick={() => close("reopen")}>Открыть заново</Button>}
        </div>
      </Container>

      {error && <Container className="px-6 py-4"><Text className="text-ui-fg-error">{error}</Text></Container>}
      {!data && !error && <Container className="px-6 py-4"><Text className="text-ui-fg-subtle">Считаю продажи из МойСклада… Первый раз за месяц это может занять минуту.</Text></Container>}

      {data && r && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Фонд оплаты труда" value={rub(r.fot)} hint={`${num(r.fot_pct)} % от выручки`} />
            <Stat label="Выручка за месяц" value={rub(r.revenue)} hint="за вычетом возвратов" />
            <Stat label="Котёл продавцов" value={rub(r.pot.total)} />
            <Stat label="Товаров в своём заказе" value={num(r.avg_items)} hint="подсказка для KPI «Допродажи», ориентир 1,5+" />
          </div>

          <Container className="divide-y p-0">
            <div className="px-6 py-4">
              <Heading level="h2">Зарплаты</Heading>
              {r.rows.some((x) => !x.kpi_set && kpiFor(settings, x.role).length) && <Text size="small" className="text-ui-fg-subtle">KPI проставлен не у всех — до отметки он считается как 0.</Text>}
            </div>
            <div className="overflow-x-auto px-6 py-4">
              <table className="w-full text-sm">
                <thead className="text-left text-ui-fg-subtle">
                  <tr>{["Сотрудник", "Смены", "За смены", "Оклад", "Доля котла", "KPI", "Разовые", "Заработано", "Удержано", "К выплате", "Выплаты"].map((h) => <th key={h} className="whitespace-nowrap py-1 pr-4 font-normal">{h}</th>)}</tr>
                </thead>
                <tbody className="tabular-nums">
                  {r.rows.map((x) => (
                    <tr key={x.employee_id} className="border-t border-ui-border-base">
                      <td className="py-2 pr-4"><div>{x.name}{x.manual && <Badge size="2xsmall" className="ml-1">вручную</Badge>}</div><div className="text-xs text-ui-fg-subtle">{ROLE_LABEL[x.role]}</div></td>
                      <td className="pr-4">{num(x.shifts)}</td>
                      <td className="pr-4">{x.shift_pay ? rub(x.shift_pay) : "—"}</td>
                      <td className="pr-4">{x.salary ? rub(x.salary) : "—"}</td>
                      <td className="pr-4">{x.pot_share ? rub(x.pot_share) : "—"}{x.new_cut > 0 && <div className="text-xs text-ui-fg-subtle">новый: −{rub(x.new_cut)}</div>}</td>
                      <td className="pr-4">{kpiFor(settings, x.role).length ? <>{rub(x.kpi)}<div className="text-xs text-ui-fg-subtle">{num(x.kpi_pct)} %{x.kpi_set ? "" : ", не проставлен"}</div></> : "—"}</td>
                      <td className="pr-4">{x.extras ? rub(x.extras) : "—"}</td>
                      <td className="pr-4 font-medium">{rub(x.total)}</td>
                      <td className="pr-4">{x.deductions ? `−${rub(x.deductions)}` : "—"}{x.carry > 0 && <div className="text-xs text-ui-fg-error">ещё {rub(x.carry)} — на следующий месяц</div>}</td>
                      <td className="pr-4 font-medium">{rub(x.net)}</td>
                      <td className="py-2 pr-4 text-xs text-ui-fg-subtle">{x.payouts.map((p) => <div key={p.label} className="whitespace-nowrap">{p.label}{p.what ? ` (${p.what})` : ""}: <span className="text-ui-fg-base">{rub(p.amount)}</span></div>)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Container>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Container className="divide-y p-0">
              <div className="px-6 py-4">
                <Heading level="h2">Продажи и котёл</Heading>
                <Text size="small" className="text-ui-fg-subtle">Из МойСклада по дате отгрузки, минус возвраты по этим продажам. Обновлено {new Date(data.fetched_at).toLocaleString("ru-RU")}.</Text>
              </div>
              <div className="px-6 py-3">
                {SALE_TYPES.map((t) => <Line key={t} label={`${TYPE_LABEL[t]}: ${rub(data.sales.by_type[t])}${data.sales.returns[t] ? ` (возвраты ${rub(data.sales.returns[t])})` : ""}`} value={rub(r.pot.base[t])} />)}
                {r.pot.plan.amount > 0 && <Line label={`План ${rub(r.pot.plan.amount)}: ${r.pot.plan.done ? "выполнен" : "не выполнен"}`} value={rub(r.pot.plan.bonus)} muted={!r.pot.plan.done} />}
                {r.pot.tasks.map((t) => <TaskLine key={t.id} t={t} />)}
                <div className="mt-2 border-t border-ui-border-base pt-2"><Line label={<b>Котёл</b>} value={<b>{rub(r.pot.total)}</b>} /></div>
                <details className="mt-3">
                  <summary className="cursor-pointer text-sm text-ui-fg-subtle">По каналам продаж</summary>
                  {Object.entries(data.sales.channels).sort((a, b) => b[1] - a[1]).map(([c, v]) => <Line key={c} label={c} value={rub(v)} muted />)}
                </details>
                <details className="mt-1">
                  <summary className="cursor-pointer text-sm text-ui-fg-subtle">По брендам (свои продажи)</summary>
                  {Object.entries(data.sales.brands).sort((a, b) => b[1].own - a[1].own).slice(0, 40).map(([b, v]) => <Line key={b} label={b} value={rub(v.own)} muted />)}
                </details>
              </div>
            </Container>

            <PlanTasks input={data.input} locked={locked} onSave={save} brands={Object.keys(data.sales.brands).sort()} />
          </div>

          <MonthRules input={data.input} settings={settings} locked={locked} onSave={save} />
          <KpiMarks input={data.input} settings={settings} rows={r.rows} locked={locked} onSave={save} />
          <Extras input={data.input} settings={settings} locked={locked} onSave={save} />
          <Deductions input={data.input} settings={settings} locked={locked} onSave={save} auto={(r.deductions ?? []).filter((d) => d.kind === "recalc" || d.kind === "carry")} recheck={data.recheck} />
        </>
      )}
    </div>
  )
}

function PlanTasks({ input, locked, onSave, brands }: { input: Input; locked: boolean; onSave: (p: Partial<Input>) => void; brands: string[] }) {
  const [plan, setPlan] = useState(input.plan)
  const [tasks, setTasks] = useState(input.tasks)
  useEffect(() => { setPlan(input.plan); setTasks(input.tasks) }, [input])
  const dirty = JSON.stringify(plan) !== JSON.stringify(input.plan) || JSON.stringify(tasks) !== JSON.stringify(input.tasks)
  const setT = (i: number, p: Partial<BrandTask>) => setTasks((l) => l.map((t, j) => (j === i ? { ...t, ...p } : t)))
  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">План и задачи по брендам</Heading>
        <Text size="small" className="text-ui-fg-subtle">Всё выполненное идёт в котёл продавцов.</Text>
      </div>
      <div className="flex flex-wrap items-end gap-3 px-6 py-4">
        <div className="flex flex-col gap-1"><Label size="small">План своих продаж, ₽</Label><Input size="small" type="number" className="w-40" disabled={locked} value={plan.amount || ""} placeholder="не задан" onChange={(e) => setPlan({ ...plan, amount: Number(e.target.value) })} /></div>
        <div className="flex flex-col gap-1"><Label size="small">Надбавка, %</Label><Input size="small" type="number" step="0.1" className="w-24" disabled={locked} value={plan.bonus_pct || ""} onChange={(e) => setPlan({ ...plan, bonus_pct: Number(e.target.value) })} /></div>
        <label className="flex items-center gap-2 pb-1"><Switch disabled={locked} checked={plan.over_only} onCheckedChange={(v) => setPlan({ ...plan, over_only: v })} /><Text size="small">только на превышение плана</Text></label>
      </div>
      <div className="flex flex-col gap-3 px-6 py-4">
        <datalist id="salary-brands">{brands.map((b) => <option key={b} value={b} />)}</datalist>
        {tasks.map((t, i) => (
          <div key={t.id || i} className="flex flex-wrap items-center gap-2 rounded-md border border-ui-border-base p-2">
            <Input size="small" className="w-40" list="salary-brands" placeholder="Бренд" disabled={locked} value={t.brand} onChange={(e) => setT(i, { brand: e.target.value })} />
            <select className={selectCls} disabled={locked} value={t.goal} onChange={(e) => setT(i, { goal: e.target.value as BrandTask["goal"] })}>
              <option value="share">доля в продажах ≥, %</option><option value="sum">продажи бренда ≥, ₽</option>
            </select>
            <Input size="small" type="number" className="w-28" disabled={locked} value={t.target || ""} onChange={(e) => setT(i, { target: Number(e.target.value) })} />
            <Text size="small" className="text-ui-fg-subtle">→</Text>
            <select className={selectCls} disabled={locked} value={t.reward} onChange={(e) => setT(i, { reward: e.target.value as BrandTask["reward"] })}>
              <option value="fixed">в котёл, ₽</option><option value="pct">+% с продаж бренда</option>
            </select>
            <Input size="small" type="number" className="w-24" disabled={locked} value={t.value || ""} onChange={(e) => setT(i, { value: Number(e.target.value) })} />
            <label className="flex items-center gap-1"><Switch disabled={locked} checked={t.with_partner} onCheckedChange={(v) => setT(i, { with_partner: v })} /><Text size="xsmall">с партнёрскими</Text></label>
            {!locked && <IconButton size="small" variant="transparent" onClick={() => setTasks((l) => l.filter((_, j) => j !== i))}><Trash /></IconButton>}
          </div>
        ))}
        {!locked && (
          <div className="flex gap-2">
            <Button size="small" variant="secondary" onClick={() => setTasks((l) => [...l, { id: "", brand: "", goal: "share", target: 0, reward: "fixed", value: 0, with_partner: false }])}>Добавить задачу</Button>
            <Button size="small" disabled={!dirty} onClick={() => onSave({ plan, tasks })}>Сохранить</Button>
          </div>
        )}
      </div>
    </Container>
  )
}

function KpiMarks({ input, settings, rows, locked, onSave }: { input: Input; settings: SettingsLite; rows: Row[]; locked: boolean; onSave: (p: Partial<Input>) => void }) {
  const [kpi, setKpi] = useState(input.kpi)
  useEffect(() => setKpi(input.kpi), [input])
  const people = rows.filter((x) => kpiFor(settings, x.role).length)
  if (!people.length) return null
  const dirty = JSON.stringify(kpi) !== JSON.stringify(input.kpi)
  const mark = (eid: string, item: string, v: Mark) => setKpi((k) => ({ ...k, [eid]: { ...(k[eid] ?? {}), [item]: v } }))
  const all = (eid: string, items: KpiItem[]) => setKpi((k) => ({ ...k, [eid]: Object.fromEntries(items.map((i) => [i.id, 100 as Mark])) }))
  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">KPI</Heading>
        <Text size="small" className="text-ui-fg-subtle">Проставляется до 5-го числа следующего месяца: выполнено — 100 %, частично — 50 %, нет — 0 %.</Text>
      </div>
      <div className="grid grid-cols-1 gap-4 px-6 py-4 lg:grid-cols-2">
        {people.map((p) => {
          const items = kpiFor(settings, p.role)
          return (
            <div key={p.employee_id} className="rounded-md border border-ui-border-base p-3">
              <div className="mb-2 flex items-center justify-between">
                <Text weight="plus">{p.name}</Text>
                {!locked && <Button size="small" variant="transparent" onClick={() => all(p.employee_id, items)}>Всё выполнено</Button>}
              </div>
              {items.map((i) => {
                const cur = kpi[p.employee_id]?.[i.id]
                return (
                  <div key={i.id} className="flex items-center justify-between gap-2 py-1">
                    <Text size="small" title={i.hint}>{i.title} <span className="text-ui-fg-subtle">· {num(i.weight)} %</span></Text>
                    <div className="flex shrink-0 gap-1">
                      {([100, 50, 0] as Mark[]).map((v) => (
                        <button key={v} type="button" disabled={locked} onClick={() => mark(p.employee_id, i.id, v)}
                          className={`h-7 w-12 rounded border text-xs ${cur === v ? "border-ui-fg-base bg-ui-bg-base-pressed font-semibold" : "border-ui-border-base text-ui-fg-subtle"}`}>{v} %</button>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>
      {!locked && <div className="px-6 py-3"><Button size="small" disabled={!dirty} onClick={() => onSave({ kpi })}>Сохранить KPI</Button></div>}
    </Container>
  )
}

function Extras({ input, settings, locked, onSave }: { input: Input; settings: SettingsLite; locked: boolean; onSave: (p: Partial<Input>) => void }) {
  const [list, setList] = useState(input.extras)
  useEffect(() => setList(input.extras), [input])
  const dirty = JSON.stringify(list) !== JSON.stringify(input.extras)
  const set = (i: number, p: Partial<Extra>) => setList((l) => l.map((x, j) => (j === i ? { ...x, ...p } : x)))
  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">Разовые выплаты</Heading>
        <Text size="small" className="text-ui-fg-subtle">Пиковая нагрузка бэк-офиса, разовая помощь, премии — сумма добавится к итогу сотрудника.</Text>
      </div>
      <div className="flex flex-col gap-2 px-6 py-4">
        {list.map((x, i) => (
          <div key={x.id || i} className="flex flex-wrap items-center gap-2">
            <select className={selectCls} disabled={locked} value={x.employee_id} onChange={(e) => set(i, { employee_id: e.target.value })}>
              <option value="">— сотрудник —</option>
              {settings.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
            <Input size="small" className="w-64" placeholder="За что" disabled={locked} value={x.title} onChange={(e) => set(i, { title: e.target.value })} />
            <Input size="small" type="number" className="w-32" placeholder="₽" disabled={locked} value={x.amount || ""} onChange={(e) => set(i, { amount: Number(e.target.value) })} />
            {!locked && <IconButton size="small" variant="transparent" onClick={() => setList((l) => l.filter((_, j) => j !== i))}><Trash /></IconButton>}
          </div>
        ))}
        {!locked && (
          <div className="flex gap-2 pt-1">
            <Button size="small" variant="secondary" onClick={() => setList((l) => [...l, { id: "", employee_id: "", title: "", amount: 0 }])}>Добавить выплату</Button>
            <Button size="small" disabled={!dirty} onClick={() => onSave({ extras: list })}>Сохранить</Button>
          </div>
        )}
      </div>
    </Container>
  )
}

/** Удержания (не штрафы): материальная ответственность, вещь в счёт зарплаты, прочее; плюс автоматические */
function Deductions({ input, settings, locked, onSave, auto, recheck }: {
  input: Input; settings: SettingsLite; locked: boolean; onSave: (p: Partial<Input>) => void
  auto: Deduction[]; recheck: Report["recheck"]
}) {
  const [list, setList] = useState(input.deductions ?? [])
  useEffect(() => setList(input.deductions ?? []), [input])
  const dirty = JSON.stringify(list) !== JSON.stringify(input.deductions ?? [])
  const set = (i: number, p: Partial<Deduction>) => setList((l) => l.map((x, j) => (j === i ? { ...x, ...p } : x)))
  const name = (id: string) => settings.employees.find((e) => e.id === id)?.name ?? "—"
  const kinds: DeductionKind[] = ["damage", "goods", "other"]
  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">Удержания</Heading>
        <Text size="small" className="text-ui-fg-subtle">Не штрафы, а возмещение: кража или недостача, ошибка в отправке (обратная доставка), вещь в счёт зарплаты. Уменьшают выплату, начиная с последней; что не покрылось — переходит на следующий месяц.</Text>
      </div>
      {(auto.length > 0 || recheck) && (
        <div className="px-6 py-3">
          <Text size="small" weight="plus">Автоматически</Text>
          {recheck && (
            <Text size="xsmall" className="text-ui-fg-subtle">
              Продажи за {monthTitle(recheck.month)} перечитаны {new Date(recheck.fetched_at).toLocaleString("ru-RU")}: свои {rub(recheck.by_type.own)} (при закрытии {rub(recheck.was.own)}),
              партнёрские {rub(recheck.by_type.partner)} ({rub(recheck.was.partner)}), опт {rub(recheck.by_type.wholesale)} ({rub(recheck.was.wholesale)}).
            </Text>
          )}
          {auto.map((d) => <Line key={d.id} label={`${name(d.employee_id)} · ${d.title}`} value={`−${rub(d.amount)}`} />)}
          {!auto.length && <Text size="xsmall" className="text-ui-fg-muted">Возвратов после закрытия прошлого месяца нет.</Text>}
        </div>
      )}
      <div className="flex flex-col gap-2 px-6 py-4">
        {list.map((x, i) => (
          <div key={x.id || i} className="flex flex-wrap items-center gap-2">
            <select className={selectCls} disabled={locked} value={x.employee_id} onChange={(e) => set(i, { employee_id: e.target.value })}>
              <option value="">— сотрудник —</option>
              {settings.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
            <select className={selectCls} disabled={locked} value={x.kind} onChange={(e) => set(i, { kind: e.target.value as DeductionKind })}>
              {kinds.map((k) => <option key={k} value={k}>{DEDUCTION_LABEL[k]}</option>)}
            </select>
            <Input size="small" className="w-72" placeholder="Что случилось / какая вещь" disabled={locked} value={x.title} onChange={(e) => set(i, { title: e.target.value })} />
            <Input size="small" type="number" className="w-32" placeholder="₽" disabled={locked} value={x.amount || ""} onChange={(e) => set(i, { amount: Number(e.target.value) })} />
            {!locked && <IconButton size="small" variant="transparent" onClick={() => setList((l) => l.filter((_, j) => j !== i))}><Trash /></IconButton>}
          </div>
        ))}
        {!locked && (
          <div className="flex gap-2 pt-1">
            <Button size="small" variant="secondary" onClick={() => setList((l) => [...l, { id: "", employee_id: "", kind: "damage", title: "", amount: 0 }])}>Добавить удержание</Button>
            <Button size="small" disabled={!dirty} onClick={() => onSave({ deductions: list })}>Сохранить</Button>
          </div>
        )}
      </div>
    </Container>
  )
}

/**
 * Правила месяца — для учёта прошлых месяцев со старой системой оплаты:
 * свои проценты котла и итог зарплаты вручную (без смен, котла и KPI)
 */
function MonthRules({ input, settings, locked, onSave }: { input: Input; settings: SettingsLite; locked: boolean; onSave: (p: Partial<Input>) => void }) {
  const [own, setOwn] = useState<Record<SaleType, number> | null>(input.pot_pct ?? null)
  const [manual, setManual] = useState<Record<string, string>>({})
  const init = () => {
    setOwn(input.pot_pct ?? null)
    setManual(Object.fromEntries(Object.entries(input.manual ?? {}).map(([k, v]) => [k, String(v)])))
  }
  useEffect(init, [input])
  const clean = Object.fromEntries(Object.entries(manual).filter(([, v]) => v.trim() !== "").map(([k, v]) => [k, Number(v)]))
  const dirty = JSON.stringify(own ?? null) !== JSON.stringify(input.pot_pct ?? null) || JSON.stringify(clean) !== JSON.stringify(input.manual ?? {})
  const open = !!input.pot_pct || Object.keys(input.manual ?? {}).length > 0
  return (
    <Container className="divide-y p-0">
      <details open={open}>
        <summary className="cursor-pointer px-6 py-4">
          <span className="inline-flex flex-col">
            <Heading level="h2" className="inline">Правила месяца</Heading>
            <Text size="small" className="text-ui-fg-subtle">Для учёта прошлых месяцев, когда система оплаты была другой: свои проценты котла и зарплата вручную.</Text>
          </span>
        </summary>
        <div className="flex flex-col gap-3 border-t border-ui-border-base px-6 py-4">
          <label className="flex items-center gap-2">
            <Switch disabled={locked} checked={!!own} onCheckedChange={(v) => setOwn(v ? { ...settings.pot_pct } : null)} />
            <Text size="small">Свои проценты котла для этого месяца</Text>
          </label>
          {own && (
            <div className="flex flex-wrap gap-4">
              {SALE_TYPES.map((t) => (
                <div key={t} className="flex items-center gap-2">
                  <Text size="small">{TYPE_LABEL[t]}</Text>
                  <Input size="small" type="number" step="0.1" className="w-20" disabled={locked} value={own[t]} onChange={(e) => setOwn({ ...own, [t]: Number(e.target.value) })} />
                  <Text size="small">%</Text>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="flex flex-col gap-2 border-t border-ui-border-base px-6 py-4">
          <Text size="small" weight="plus">Зарплата вручную</Text>
          <Text size="xsmall" className="text-ui-fg-subtle">Впишите итог за месяц — он заменит расчёт по сменам, котлу и KPI. Пусто — считается как обычно. Нужного человека нет — добавьте его в настройках и выключите «работает».</Text>
          {settings.employees.map((e) => (
            <div key={e.id} className="flex items-center gap-2">
              <Text size="small" className="w-40">{e.name}{e.active ? "" : " (не работает)"}</Text>
              <Input size="small" type="number" className="w-36" placeholder="по расчёту" disabled={locked} value={manual[e.id] ?? ""} onChange={(v) => setManual({ ...manual, [e.id]: v.target.value })} />
              <Text size="small">₽</Text>
            </div>
          ))}
        </div>
        {!locked && <div className="border-t border-ui-border-base px-6 py-3"><Button size="small" disabled={!dirty} onClick={() => onSave({ pot_pct: own, manual: clean })}>Сохранить правила месяца</Button></div>}
      </details>
    </Container>
  )
}
