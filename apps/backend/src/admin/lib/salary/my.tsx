import { ChevronLeft, ChevronRight } from "@medusajs/icons"
import { Badge, Button, Container, Heading, IconButton, Input, Label, Text, toast } from "@medusajs/ui"
import { useCallback, useEffect, useState } from "react"
import { api, DeductionKind, Line, monthTitle, num, Role, ROLE_LABEL, Row, rub, shiftMonth, Stat, TaskLine, TaskResult } from "./common"

type My = {
  month: string
  employee: { name: string; role: Role; rate: number; salary: number; kpi_max: number }
  kpi_items: { title: string; weight: number; hint: string; mark: 0 | 50 | 100 | null }[]
  closed: boolean
  row: Row | null
  pot: { total: number; plan: { amount: number; actual: number; done: boolean; bonus: number }; tasks: TaskResult[]; avg_items: number }
  forecast: Row | null
  deductions: { kind: DeductionKind; title: string; amount: number }[]
  today: string | null
  fetched_at?: string
}

const MARK: Record<string, string> = { "100": "выполнено", "50": "частично", "0": "не выполнено" }

/** «Моя зарплата»: свой расчёт, котёл, план, задачи, прогноз и калькулятор (ТЗ, п. 9.1 «Кабинет сотрудника») */
export function MySalary({ current }: { current: string }) {
  const [month, setMonth] = useState(current)
  const [data, setData] = useState<My | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => {
    setData(null)
    setError(null)
    api<My>(`/me?month=${month}`).then(setData).catch((e) => setError(e.message))
  }, [month])
  useEffect(load, [load])

  const seller = data?.employee.role === "seller"
  return (
    <div className="flex flex-col gap-4">
      <Container className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
        <div>
          <Heading>Моя зарплата</Heading>
          {data && <Text size="small" className="text-ui-fg-subtle">{data.employee.name} · {ROLE_LABEL[data.employee.role]}</Text>}
        </div>
        <div className="flex items-center gap-1">
          <IconButton size="small" variant="transparent" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft /></IconButton>
          <Text weight="plus" className="w-36 text-center capitalize">{monthTitle(month)}</Text>
          <IconButton size="small" variant="transparent" disabled={month >= current} onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight /></IconButton>
        </div>
      </Container>

      {error && <Container className="px-6 py-4"><Text className="text-ui-fg-error">{error}</Text></Container>}
      {!data && !error && <Container className="px-6 py-4"><Text className="text-ui-fg-subtle">Считаю…</Text></Container>}

      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label={data.closed ? "Итого за месяц" : data.today ? "Начислено на сегодня" : "Начислено"} value={rub(data.row?.total)} hint={data.closed ? "месяц закрыт, сумма зафиксирована" : !data.row?.kpi_set && data.kpi_items.length ? "KPI ещё не проставлен" : undefined} />
            {data.forecast && <Stat label="Прогноз на месяц" value={rub(data.forecast.total)} hint="при текущем темпе продаж, сменах по графику и KPI 100 %" />}
            <Stat label="Смен" value={num(data.row?.shifts ?? 0)} hint={data.today ? "отработано на сегодня" : undefined} />
            {seller && <Stat label="Общий котёл продавцов" value={rub(data.pot.total)} hint="делится по сменам" />}
          </div>

          <Container className="divide-y p-0">
            <div className="px-6 py-4"><Heading level="h2">Из чего складывается</Heading></div>
            <div className="px-6 py-3">
              {data.row ? (
                <>
                  {data.row.shift_pay > 0 && <Line label={`Ставка: ${num(data.row.shifts)} смен × ${rub(data.employee.rate)}`} value={rub(data.row.shift_pay)} />}
                  {data.row.salary > 0 && <Line label="Оклад" value={rub(data.row.salary)} />}
                  {seller && <Line label="Доля котла" value={rub(data.row.pot_share)} />}
                  {data.row.new_cut > 0 && <Line label="Новый продавец: в первые месяцы — половина доли" value={`−${rub(data.row.new_cut)}`} muted />}
                  {data.kpi_items.length > 0 && <Line label={`KPI: ${num(data.row.kpi_pct)} % от ${rub(data.employee.kpi_max)}`} value={data.row.kpi_set ? rub(data.row.kpi) : "владелец проставит до 5-го числа"} />}
                  {data.row.extras > 0 && <Line label="Разовые выплаты" value={rub(data.row.extras)} />}
                  <div className="mt-2 border-t border-ui-border-base pt-2">
                    <Line label={<b>Заработано</b>} value={<b>{rub(data.row.total)}</b>} />
                  </div>
                  {data.deductions.length > 0 && (
                    <div className="mt-2 border-t border-ui-border-base pt-2">
                      {data.deductions.map((d, i) => <Line key={i} label={`Удержание: ${d.title}`} value={`−${rub(d.amount)}`} />)}
                      {data.row.carry > 0 && <Line label="Не покрыто выплатами — перейдёт на следующий месяц" value={rub(data.row.carry)} muted />}
                    </div>
                  )}
                  <div className="mt-2 border-t border-ui-border-base pt-2">
                    <Line label={<b>К выплате</b>} value={<b>{rub(data.row.net)}</b>} />
                    {data.row.payouts.map((p) => <Line key={p.label} label={p.what ? `${p.label} — ${p.what}` : p.label} value={rub(p.amount)} muted />)}
                  </div>
                </>
              ) : <Text size="small" className="text-ui-fg-subtle">В этом месяце начислений нет.</Text>}
            </div>
          </Container>

          {seller && (
            <Container className="divide-y p-0">
              <div className="px-6 py-4">
                <Heading level="h2">План и задачи месяца</Heading>
                <Text size="small" className="text-ui-fg-subtle">Всё, что выполнено, добавляется в общий котёл продавцов.</Text>
              </div>
              <div className="px-6 py-3">
                {data.pot.plan.amount > 0 ? (
                  <Line label={`План по своим продажам: ${rub(data.pot.plan.actual)} из ${rub(data.pot.plan.amount)}`} value={data.pot.plan.done ? `выполнен, +${rub(data.pot.plan.bonus)}` : `осталось ${rub(data.pot.plan.amount - data.pot.plan.actual)}`} muted={!data.pot.plan.done} />
                ) : <Line label="План на месяц не задан" value="" muted />}
                {data.pot.tasks.map((t) => <TaskLine key={t.id} t={t} />)}
                {data.pot.avg_items > 0 && <Line label="Товаров в своём заказе в среднем (ориентир 1,5+)" value={num(data.pot.avg_items)} muted />}
              </div>
            </Container>
          )}

          {data.kpi_items.length > 0 && (
            <Container className="divide-y p-0">
              <div className="px-6 py-4"><Heading level="h2">KPI</Heading></div>
              <div className="flex flex-col gap-2 px-6 py-3">
                {data.kpi_items.map((k) => (
                  <div key={k.title} className="flex items-start justify-between gap-4">
                    <div>
                      <Text size="small" weight="plus">{k.title} · {num(k.weight)} %</Text>
                      <Text size="xsmall" className="text-ui-fg-subtle">{k.hint}</Text>
                    </div>
                    {k.mark === null ? <Badge size="2xsmall">не проставлено</Badge> : <Badge size="2xsmall" color={k.mark === 100 ? "green" : k.mark === 50 ? "orange" : "red"}>{MARK[String(k.mark)]}</Badge>}
                  </div>
                ))}
              </div>
            </Container>
          )}

          {month === current && (data.employee.role === "seller" || data.employee.role === "sub" || data.employee.role === "photo") && <Calculator role={data.employee.role} />}
        </>
      )}
    </div>
  )
}

/** Калькулятор «а если»: обороты по типам и число смен → зарплата по действующим правилам */
function Calculator({ role }: { role: Role }) {
  const [v, setV] = useState({ own: "", partner: "", wholesale: "", shifts: "" })
  const [res, setRes] = useState<{ row: Row | null; pot: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const n = (s: string) => Number(s.replace(/\s/g, "").replace(",", ".")) || 0
  const run = async () => {
    setBusy(true)
    try {
      setRes(await api("/me/calc", { own: n(v.own), partner: n(v.partner), wholesale: n(v.wholesale), shifts: n(v.shifts) }))
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  const field = (key: keyof typeof v, label: string, ph: string) => (
    <div className="flex flex-col gap-1">
      <Label size="small">{label}</Label>
      <Input size="small" inputMode="decimal" placeholder={ph} value={v[key]} onChange={(e) => setV({ ...v, [key]: e.target.value })} />
    </div>
  )
  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">Калькулятор «а если»</Heading>
        <Text size="small" className="text-ui-fg-subtle">Введите оборот магазина за месяц и число своих смен — увидите зарплату по текущим правилам. Смены остальных — по графику, KPI — 100 %, задачи по брендам не учитываются.</Text>
      </div>
      <div className="grid grid-cols-2 gap-3 px-6 py-4 md:grid-cols-5">
        {role === "seller" && field("own", "Свои продажи, ₽", "2 000 000")}
        {role === "seller" && field("partner", "Партнёрские, ₽", "800 000")}
        {role === "seller" && field("wholesale", "Опт, ₽", "300 000")}
        {field("shifts", "Мои смены", "15")}
        <div className="flex items-end"><Button size="small" isLoading={busy} onClick={run}>Посчитать</Button></div>
      </div>
      {res?.row && (
        <div className="px-6 py-3">
          {role === "seller" && <Line label={`Котёл ${rub(res.pot)}, моя доля`} value={rub(res.row.pot_share)} />}
          <Line label="Ставка за смены" value={rub(res.row.shift_pay)} />
          {res.row.kpi > 0 && <Line label="KPI 100 %" value={rub(res.row.kpi)} />}
          <Line label={<b>Зарплата</b>} value={<b>{rub(res.row.total)}</b>} />
        </div>
      )}
    </Container>
  )
}
