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
  rules: Rules
  deductions: { kind: DeductionKind; title: string; amount: number }[]
  today: string | null
  fetched_at?: string
}

type Rules = {
  pot_pct: { own: number; partner: number; wholesale: number }
  new_seller_months: number
  new_seller_pct: number
  is_new: boolean
  plan_over_only: boolean
  plan_bonus_pct: number
  payouts: { label: string; what: string }[]
}

const MARK: Record<string, string> = { "100": "выполнено", "50": "частично", "0": "не выполнено" }

/** «Моя зарплата»: свой расчёт, котёл, план, задачи, прогноз и калькулятор (ТЗ, п. 9.1 «Кабинет сотрудника») */
export function MySalary({ current, from = "" }: { current: string; from?: string }) {
  const [month, setMonth] = useState(current < from ? from : current)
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
          <IconButton size="small" variant="transparent" disabled={!!from && month <= from} onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft /></IconButton>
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
                  {data.row.shift_pay > 0 && <Line label={`Оклад за смены: ${num(data.row.shifts)} × ${rub(data.employee.rate)}`} value={rub(data.row.shift_pay)} hint="неполная смена — доля обычной: 6 часов из 9 = 0,67 смены" />}
                  {data.row.salary > 0 && <Line label="Оклад" value={rub(data.row.salary)} />}
                  {seller && <Line label="Процент (доля котла)" value={rub(data.row.pot_share)} hint="котёл × ваши смены ÷ смены всех продавцов за месяц" />}
                  {data.row.new_cut > 0 && <Line label="Новый продавец: в первые месяцы — половина доли" value={`−${rub(data.row.new_cut)}`} muted />}
                  {data.kpi_items.length > 0 && <Line label={`KPI: ${num(data.row.kpi_pct)} % от ${rub(data.employee.kpi_max)}`} value={data.row.kpi_set ? rub(data.row.kpi) : "владелец проставит до 5-го числа"} hint="сумма весов пунктов с учётом отметок 100 / 50 / 0 %" />}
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
                    {data.row.payouts.map((p) => {
                      const what = p.what || data.rules?.payouts.find((x) => x.label === p.label)?.what
                      return <Line key={p.label} label={what ? `${p.label} — ${what}` : p.label} value={rub(p.amount)} muted />
                    })}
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

          <HowItWorks data={data} />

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

const pct = (n: number) => `${num(n)} %`

/** «Как считается зарплата»: правила своей должности словами, с цифрами из текущих настроек (ТЗ, п. 9.1) */
function HowItWorks({ data }: { data: My }) {
  const { employee: e, rules: r } = data
  if (!r) return null
  const P = ({ children }: { children: React.ReactNode }) => <Text size="small" className="text-ui-fg-subtle">{children}</Text>
  const H = ({ children }: { children: React.ReactNode }) => <Text size="small" weight="plus" className="mt-3">{children}</Text>
  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">Как считается зарплата</Heading>
        <Text size="small" className="text-ui-fg-subtle">Все суммы — «на руки». Цифры ниже — действующие сейчас.</Text>
      </div>
      <div className="flex flex-col gap-1 px-6 py-4">
        {e.role === "seller" && (
          <>
            <P>Зарплата продавца = оклад за смены + процент (доля общего котла) + KPI. Условия у всех продавцов одинаковые, разница — только в числе смен и результате.</P>
            <H>Оклад за смены</H>
            <P>{rub(e.rate)} за каждую смену из графика «Смены». Неполная смена считается долей обычной. Дополнительный выход (инвентаризация, приёмка в выходной) — как обычная смена.</P>
            <H>Процент — общий котёл продавцов</H>
            <P>В котёл идёт {pct(r.pot_pct.own)} со своих продаж (магазин и сайт), {pct(r.pot_pct.partner)} с партнёрских и маркетплейсов, {pct(r.pot_pct.wholesale)} с опта. Продажи берутся из МойСклада за вычетом возвратов.</P>
            <P>Котёл делится по сменам: ваша доля = котёл × ваши смены ÷ смены всех продавцов за месяц. Чем больше продаёт магазин — тем больше котёл у всех.</P>
            <P>Если выполнен план своих продаж месяца, в котёл добавляется ещё {r.plan_bonus_pct ? pct(r.plan_bonus_pct) : "надбавка"} {r.plan_over_only ? "с суммы сверх плана" : "со всех своих продаж"}. За выполненные задачи по брендам — дополнительная сумма в котёл. План и задачи — в блоке «План и задачи месяца».</P>
            {r.new_seller_months > 0 && (
              <P>Новый продавец первые {r.new_seller_months} мес. получает {pct(r.new_seller_pct)} своей доли котла, остальное достаётся другим продавцам.{r.is_new ? " Это правило сейчас действует для вас." : ""}</P>
            )}
            <H>KPI — до {rub(e.kpi_max)}</H>
            <P>Владелец оценивает каждый пункт до 5-го числа следующего месяца: выполнено — 100 %, частично — 50 %, нет — 0 %. Пункты и их вес — в блоке «KPI». Штрафов нет: ошибки снижают KPI.</P>
          </>
        )}
        {e.role === "backoffice" && (
          <>
            <P>Зарплата = оклад + KPI. Оклад не зависит от оборота магазина.</P>
            <H>Оклад — {rub(e.salary)} в месяц</H>
            <H>KPI — до {rub(e.kpi_max)}</H>
            <P>Владелец оценивает каждый пункт до 5-го числа следующего месяца: выполнено — 100 %, частично — 50 %, нет — 0 %. Пункты и их вес — в блоке «KPI».</P>
            <H>Пиковая нагрузка</H>
            <P>Отдельная фиксированная доплата, согласуется заранее на месяц или период. Появится в расчёте строкой «Разовые выплаты».</P>
          </>
        )}
        {(e.role === "photo" || e.role === "sub") && (
          <>
            <P>{rub(e.rate)} за каждую смену из графика «Смены». Неполная смена считается долей обычной.{e.role === "sub" ? " Подменный продавец получает только оплату смен, без котла и KPI." : ""}</P>
          </>
        )}
        {e.role === "onetime" && <P>Сумма за подключение согласуется заранее и вносится владельцем в расчёт месяца.</P>}

        <H>Когда выплачивается</H>
        {r.payouts.map((p) => <P key={p.label}>• {p.label} — {p.what}</P>)}
        <P>Даты — следующего месяца за отработанный, если не указано иное.</P>

        <H>Удержания</H>
        <P>Это не штрафы, а возмещение: кража или недостача, ошибка в отправке (не тот товар или размер — обратная доставка), вещь в счёт зарплаты. Удержание снимается с последней выплаты месяца; если её не хватает — с предыдущих, остаток переносится на следующий месяц.</P>
        {e.role === "seller" && (
          <>
            <H>Возвраты</H>
            <P>Возврат уменьшает продажи того месяца, в котором вещь была продана. Если месяц уже закрыт и выплачен, а возврат пришёл позже, котёл пересчитывается, и разница удерживается из зарплаты следующего месяца строкой «Перерасчёт по возвратам».</P>
          </>
        )}
        <H>Прогноз</H>
        <P>Прогноз на месяц — если магазин продолжит продавать в том же темпе, вы отработаете все смены по графику и KPI будет 100 %. Это ориентир, а не обещание.</P>
      </div>
    </Container>
  )
}
