import { ChevronLeft, ChevronRight, Trash } from "@medusajs/icons"
import { Badge, Button, Container, Heading, IconButton, Input, Text, toast } from "@medusajs/ui"
import { useCallback, useEffect, useState } from "react"
import { api, Line, monthTitle, num, rub, SALE_TYPES, SaleType, selectCls, shiftMonth, Stat, TYPE_LABEL } from "./common"

/** «Финансы» — внутренний учёт владельца по месяцам. Сотрудникам не показывается (сервер отдаёт только владельцу) */

type TypeRow = {
  docs: number; items: number; revenue: number; cost: number; margin: number; margin_pct: number; avg_check: number
  gross: number; returns: number; return_docs: number; return_items: number; return_pct: number
}
type Channel = TypeRow & { name: string; type: SaleType }
type Product = { name: string; brand: string; qty: number; revenue: number; cost: number; margin_pct?: number }
type Expense = { id: string; title: string; category: string; amount: number; recurring: boolean; skipped: boolean }
type Recurring = { id: string; title: string; category: string; amount: number; from: string; to?: string }
type Report = {
  month: string; fetched_at: string; salary_closed: boolean
  sales: {
    by_type: Record<SaleType, TypeRow>; total: TypeRow; channels: Channel[]
    returned_products: Product[]; returned_brands: { name: string; sum: number }[]
    partner_share: { docs: number; revenue: number }
    preorder: { docs: number; items: number; revenue: number; cost: number; margin: number; margin_pct: number; share: number }
    no_cost_items: number
  }
  pnl: { revenue: number; cost: number; gross: number; gross_pct: number; fot: number; fot_pct: number; expenses: number; expenses_pct: number; profit: number; profit_pct: number }
  expenses: Expense[]; expenses_by_category: Record<string, number>; categories: string[]; recurring: Recurring[]
  top_revenue: Product[]; top_qty: Product[]
  brands: { name: string; revenue: number; own: number; partner: number; wholesale: number }[]
}
type SummaryRow = {
  month: string; loaded: boolean; closed?: boolean; expenses: number
  docs?: number; revenue?: number; cost?: number; gross?: number; gross_pct?: number; partner_docs?: number; partner_share?: number
  partner_margin_pct?: number; preorder_docs?: number; returns?: number; return_pct?: number; fot?: number; profit?: number; profit_pct?: number
}

const P = (n: number) => `${num(n)} %`

export function FinanceView({ current }: { current: string }) {
  const [month, setMonth] = useState(current)
  const [data, setData] = useState<Report | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback((refresh = false) => {
    setError(null)
    if (!refresh) setData(null)
    setBusy(refresh)
    api<Report>(`/finance/month/${month}${refresh ? "?refresh=1" : ""}`).then(setData).catch((e) => setError(e.message)).finally(() => setBusy(false))
  }, [month])
  useEffect(() => load(), [load])

  const s = data?.sales
  return (
    <div className="flex flex-col gap-4">
      <Container className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
        <div className="flex items-center gap-1">
          <IconButton size="small" variant="transparent" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft /></IconButton>
          <Text weight="plus" className="w-36 text-center capitalize">{monthTitle(month)}</Text>
          <IconButton size="small" variant="transparent" disabled={month >= current} onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight /></IconButton>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="small" variant="secondary" isLoading={busy} onClick={() => load(true)}>Обновить продажи из МС</Button>
          <Button size="small" variant="secondary" onClick={() => window.open(`/admin/salary/finance/month/${month}/export`, "_blank")}>Месяц в Excel</Button>
        </div>
      </Container>

      {error && <Container className="px-6 py-4"><Text className="text-ui-fg-error">{error}</Text></Container>}
      {!data && !error && <Container className="px-6 py-4"><Text className="text-ui-fg-subtle">Считаю продажи из МойСклада… Первый раз за месяц это может занять минуту.</Text></Container>}

      {data && s && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <Stat label="Выручка" value={rub(data.pnl.revenue)} hint={`${s.total.docs} продаж, ${s.total.items} шт.`} />
            <Stat label="Себестоимость" value={rub(data.pnl.cost)} />
            <Stat label="Валовая маржа" value={rub(data.pnl.gross)} hint={`${P(data.pnl.gross_pct)} от выручки`} />
            <Stat label="ФОТ" value={rub(data.pnl.fot)} hint={`${P(data.pnl.fot_pct)}${data.salary_closed ? " · месяц закрыт" : " · по текущему расчёту"}`} />
            <Stat label="Расходы" value={rub(data.pnl.expenses)} hint={P(data.pnl.expenses_pct)} />
            <Stat label="Прибыль" value={<span className={data.pnl.profit < 0 ? "text-ui-fg-error" : ""}>{rub(data.pnl.profit)}</span>} hint={`${P(data.pnl.profit_pct)} от выручки`} />
          </div>
          {s.no_cost_items > 0 && <Text size="small" className="text-ui-fg-error">У {s.no_cost_items} проданных шт. в МойСкладе нет себестоимости — маржа по ним завышена.</Text>}

          <Container className="divide-y p-0">
            <div className="px-6 py-4">
              <Heading level="h2">Продажи по типам</Heading>
              <Text size="small" className="text-ui-fg-subtle">Из МойСклада по дате продажи; возврат — к месяцу продажи. Обновлено {new Date(data.fetched_at).toLocaleString("ru-RU")}.</Text>
            </div>
            <div className="overflow-x-auto px-6 py-4">
              <SalesTable rows={[...SALE_TYPES.map((t) => ({ name: TYPE_LABEL[t], ...s.by_type[t] })), { name: "Итого", ...s.total }]} />
              <div className="mt-3 grid grid-cols-1 gap-x-8 md:grid-cols-2">
                <Line label="Доля партнёрских: продаж" value={P(s.partner_share.docs)} />
                <Line label="Доля партнёрских: выручки" value={P(s.partner_share.revenue)} />
                <Line label="Маржа на партнёрских заказах" value={`${rub(s.by_type.partner.margin)} · ${P(s.by_type.partner.margin_pct)}`} />
                <Line label="Маржа на своих продажах" value={`${rub(s.by_type.own.margin)} · ${P(s.by_type.own.margin_pct)}`} />
                <Line label="Предзаказы: продаж / штук" value={`${s.preorder.docs} / ${s.preorder.items}`} hint="товары с отметкой «Предзаказ» на сайте" />
                <Line label="Предзаказы: выручка, маржа" value={`${rub(s.preorder.revenue)} · ${P(s.preorder.margin_pct)} · ${P(s.preorder.share)} выручки`} />
              </div>
            </div>
          </Container>

          <Container className="divide-y p-0">
            <div className="px-6 py-4">
              <Heading level="h2">По каналам</Heading>
              <Text size="small" className="text-ui-fg-subtle">«Магазин (касса)» — розничные чеки точки продаж, la:flamme — сайт.</Text>
            </div>
            <div className="overflow-x-auto px-6 py-4"><SalesTable rows={s.channels.map((c) => ({ ...c, name: `${c.name}`, sub: TYPE_LABEL[c.type] }))} channels /></div>
          </Container>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Container className="divide-y p-0">
              <div className="px-6 py-4">
                <Heading level="h2">Возвраты</Heading>
                <Text size="small" className="text-ui-fg-subtle">{s.total.return_docs} возвратов, {s.total.return_items} шт. на {rub(s.total.returns)} — {P(s.total.return_pct)} от продаж.</Text>
              </div>
              <div className="px-6 py-3">
                {SALE_TYPES.map((t) => <Line key={t} label={TYPE_LABEL[t]} value={`${s.by_type[t].return_docs} · ${rub(s.by_type[t].returns)} · ${P(s.by_type[t].return_pct)}`} />)}
                <Text size="small" weight="plus" className="mt-3">Что возвращают</Text>
                {s.returned_products.length ? s.returned_products.map((p) => <Line key={p.name} label={`${p.name} · ${p.brand}`} value={`${p.qty} шт. · ${rub(p.revenue)}`} muted />) : <Text size="small" className="text-ui-fg-muted">Возвратов нет</Text>}
                {s.returned_brands.length > 0 && <Text size="small" weight="plus" className="mt-3">По брендам</Text>}
                {s.returned_brands.map((b) => <Line key={b.name} label={b.name} value={rub(b.sum)} muted />)}
              </div>
            </Container>
            <Expenses data={data} month={month} onChanged={setData} />
          </div>

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <ProductList title="Товары месяца — по выручке" rows={data.top_revenue} />
            <ProductList title="Товары месяца — по штукам" rows={data.top_qty} />
          </div>

          <Container className="divide-y p-0">
            <div className="px-6 py-4"><Heading level="h2">Бренды</Heading></div>
            <div className="overflow-x-auto px-6 py-4">
              <table className="w-full text-sm tabular-nums">
                <thead className="text-left text-ui-fg-subtle"><tr>{["Бренд", "Выручка", "Свои", "Партнёрские", "Опт", "Доля"].map((h) => <th key={h} className="py-1 pr-4 font-normal">{h}</th>)}</tr></thead>
                <tbody>{data.brands.map((b) => (
                  <tr key={b.name} className="border-t border-ui-border-base"><td className="py-1.5 pr-4">{b.name}</td><td className="pr-4">{rub(b.revenue)}</td><td className="pr-4">{rub(b.own)}</td><td className="pr-4">{rub(b.partner)}</td><td className="pr-4">{rub(b.wholesale)}</td><td className="pr-4">{P(data.pnl.revenue ? (b.revenue / data.pnl.revenue) * 100 : 0)}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </Container>
        </>
      )}

      <Summary />
    </div>
  )
}

function SalesTable({ rows, channels }: { rows: (TypeRow & { name: string; sub?: string })[]; channels?: boolean }) {
  const head = ["", "Продаж", "Штук", "Средний чек", "Продажи", "Возвраты", "Выручка", "Себестоимость", "Маржа", "Маржа %"]
  return (
    <table className="w-full text-sm tabular-nums">
      <thead className="text-left text-ui-fg-subtle"><tr>{head.map((h) => <th key={h} className="whitespace-nowrap py-1 pr-4 font-normal">{h}</th>)}</tr></thead>
      <tbody>{rows.map((r) => (
        <tr key={r.name} className={`border-t border-ui-border-base ${r.name === "Итого" && !channels ? "font-medium" : ""}`}>
          <td className="py-1.5 pr-4">{r.name}{r.sub && <div className="text-xs text-ui-fg-subtle">{r.sub}</div>}</td>
          <td className="pr-4">{r.docs}</td><td className="pr-4">{r.items}</td><td className="pr-4">{rub(r.avg_check)}</td>
          <td className="pr-4">{rub(r.gross)}</td>
          <td className="pr-4">{r.returns ? <>{rub(r.returns)}<div className="text-xs text-ui-fg-subtle">{r.return_docs} возвр. · {P(r.return_pct)}</div></> : "—"}</td>
          <td className="pr-4">{rub(r.revenue)}</td><td className="pr-4">{rub(r.cost)}</td><td className="pr-4">{rub(r.margin)}</td><td className="pr-4">{P(r.margin_pct)}</td>
        </tr>
      ))}</tbody>
    </table>
  )
}

function ProductList({ title, rows }: { title: string; rows: Product[] }) {
  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4"><Heading level="h2">{title}</Heading></div>
      <div className="px-6 py-3">
        {rows.map((p, i) => <Line key={p.name + i} label={<>{i + 1}. {p.name} <span className="text-ui-fg-subtle">· {p.brand}</span></>} value={`${p.qty} шт. · ${rub(p.revenue)} · маржа ${P(p.margin_pct ?? 0)}`} />)}
      </div>
    </Container>
  )
}

/** Расходы месяца: постоянные (аренда и т. п.) и разовые; статьи и постоянные расходы — общие для всех месяцев */
function Expenses({ data, month, onChanged }: { data: Report; month: string; onChanged: (r: Report) => void }) {
  const [items, setItems] = useState(data.expenses.filter((x) => !x.recurring))
  const [skip, setSkip] = useState(data.expenses.filter((x) => x.recurring && x.skipped).map((x) => x.id))
  const [rec, setRec] = useState<Recurring[]>(data.recurring)
  const [cats, setCats] = useState(data.categories.join(", "))
  const [edit, setEdit] = useState(false)
  useEffect(() => {
    setItems(data.expenses.filter((x) => !x.recurring))
    setSkip(data.expenses.filter((x) => x.recurring && x.skipped).map((x) => x.id))
    setRec(data.recurring)
    setCats(data.categories.join(", "))
  }, [data])
  const saveMonth = async () => {
    try {
      onChanged(await api<Report>(`/finance/month/${month}`, { items, skip }))
      toast.success("Расходы сохранены")
    } catch (e) { toast.error((e as Error).message) }
  }
  const saveRec = async () => {
    try {
      await api("/finance/settings", { recurring: rec, categories: cats.split(",").map((c) => c.trim()).filter(Boolean) })
      onChanged(await api<Report>(`/finance/month/${month}`))
      toast.success("Сохранено")
      setEdit(false)
    } catch (e) { toast.error((e as Error).message) }
  }
  const recurring = data.expenses.filter((x) => x.recurring)
  const setI = (i: number, p: Partial<Expense>) => setItems((l) => l.map((x, j) => (j === i ? { ...x, ...p } : x)))
  const setR = (i: number, p: Partial<Recurring>) => setRec((l) => l.map((x, j) => (j === i ? { ...x, ...p } : x)))
  const catSelect = (value: string, on: (v: string) => void) => (
    <select className={selectCls} value={value} onChange={(e) => on(e.target.value)}>{data.categories.map((c) => <option key={c}>{c}</option>)}</select>
  )
  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h2">Расходы</Heading>
        <Text size="small" className="text-ui-fg-subtle">Итого {rub(data.pnl.expenses)}. Постоянные (аренда, интернет…) повторяются каждый месяц сами; разовые — только в этом месяце.</Text>
      </div>
      <div className="px-6 py-3">
        {Object.entries(data.expenses_by_category).sort((a, b) => b[1] - a[1]).map(([c, v]) => <Line key={c} label={c} value={rub(v)} />)}
      </div>
      <div className="flex flex-col gap-2 px-6 py-4">
        <div className="flex items-center justify-between">
          <Text size="small" weight="plus">Постоянные</Text>
          <Button size="small" variant="transparent" onClick={() => setEdit(!edit)}>{edit ? "Свернуть" : "Изменить постоянные и статьи"}</Button>
        </div>
        {!edit && recurring.map((x) => (
          <label key={x.id} className={`flex items-center justify-between gap-2 ${skip.includes(x.id) ? "opacity-50" : ""}`}>
            <span className="flex items-center gap-2">
              <input type="checkbox" checked={!skip.includes(x.id)} onChange={(e) => setSkip(e.target.checked ? skip.filter((s) => s !== x.id) : [...skip, x.id])} />
              <Text size="small">{x.title} <span className="text-ui-fg-subtle">· {x.category}</span></Text>
            </span>
            <Text size="small" className="tabular-nums">{rub(x.amount)}</Text>
          </label>
        ))}
        {!edit && !recurring.length && <Text size="small" className="text-ui-fg-muted">Нет — добавьте аренду и другие ежемесячные расходы.</Text>}
        {edit && (
          <>
            {rec.map((r, i) => (
              <div key={r.id || i} className="flex flex-wrap items-center gap-2">
                <Input size="small" className="w-40" placeholder="Аренда" value={r.title} onChange={(e) => setR(i, { title: e.target.value })} />
                {catSelect(r.category, (v) => setR(i, { category: v }))}
                <Input size="small" type="number" className="w-28" placeholder="₽ в месяц" value={r.amount || ""} onChange={(e) => setR(i, { amount: Number(e.target.value) })} />
                <Text size="xsmall">с</Text><Input size="small" type="month" className="w-36" value={r.from} onChange={(e) => setR(i, { from: e.target.value })} />
                <Text size="xsmall">по</Text><Input size="small" type="month" className="w-36" value={r.to ?? ""} onChange={(e) => setR(i, { to: e.target.value || undefined })} />
                <IconButton size="small" variant="transparent" onClick={() => setRec((l) => l.filter((_, j) => j !== i))}><Trash /></IconButton>
              </div>
            ))}
            <div><Button size="small" variant="secondary" onClick={() => setRec((l) => [...l, { id: "", title: "", category: data.categories[0], amount: 0, from: month }])}>Добавить постоянный расход</Button></div>
            <Text size="small" weight="plus" className="mt-2">Статьи расходов (через запятую)</Text>
            <Input size="small" value={cats} onChange={(e) => setCats(e.target.value)} />
            <div><Button size="small" onClick={saveRec}>Сохранить постоянные и статьи</Button></div>
          </>
        )}
      </div>
      <div className="flex flex-col gap-2 px-6 py-4">
        <Text size="small" weight="plus">Разовые в этом месяце</Text>
        {items.map((x, i) => (
          <div key={x.id || i} className="flex flex-wrap items-center gap-2">
            <Input size="small" className="w-48" placeholder="За что" value={x.title} onChange={(e) => setI(i, { title: e.target.value })} />
            {catSelect(x.category, (v) => setI(i, { category: v }))}
            <Input size="small" type="number" className="w-28" placeholder="₽" value={x.amount || ""} onChange={(e) => setI(i, { amount: Number(e.target.value) })} />
            <IconButton size="small" variant="transparent" onClick={() => setItems((l) => l.filter((_, j) => j !== i))}><Trash /></IconButton>
          </div>
        ))}
        <div className="flex gap-2">
          <Button size="small" variant="secondary" onClick={() => setItems((l) => [...l, { id: "", title: "", category: data.categories[0], amount: 0, recurring: false, skipped: false }])}>Добавить расход</Button>
          <Button size="small" onClick={saveMonth}>Сохранить расходы месяца</Button>
        </div>
      </div>
    </Container>
  )
}

/** Свод за 12 месяцев — из уже загруженных месяцев; выгрузка для Excel или для анализа */
function Summary() {
  const [rows, setRows] = useState<SummaryRow[] | null>(null)
  useEffect(() => { api<{ rows: SummaryRow[] }>("/finance/summary").then((d) => setRows(d.rows)).catch(() => setRows([])) }, [])
  if (!rows) return null
  const head = ["Месяц", "Продаж", "Выручка", "Маржа", "Маржа %", "Партнёрских", "Доля партн.", "Маржа партн.", "Предзаказов", "Возвраты", "ФОТ", "Расходы", "Прибыль", "Прибыль %"]
  return (
    <Container className="divide-y p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-4">
        <div>
          <Heading level="h2">По месяцам</Heading>
          <Text size="small" className="text-ui-fg-subtle">Месяцы, которые ещё не открывали, — «нет данных»: откройте месяц стрелками выше, продажи загрузятся.</Text>
        </div>
        <Button size="small" variant="secondary" onClick={() => window.open("/admin/salary/finance/summary?format=csv", "_blank")}>Свод в Excel</Button>
      </div>
      <div className="overflow-x-auto px-6 py-4">
        <table className="w-full text-sm tabular-nums">
          <thead className="text-left text-ui-fg-subtle"><tr>{head.map((h) => <th key={h} className="whitespace-nowrap py-1 pr-4 font-normal">{h}</th>)}</tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.month} className="border-t border-ui-border-base">
              <td className="whitespace-nowrap py-1.5 pr-4 capitalize">{monthTitle(r.month)}{r.closed && <Badge size="2xsmall" className="ml-1">закрыт</Badge>}</td>
              {r.loaded ? (
                <>
                  <td className="pr-4">{r.docs}</td><td className="pr-4">{rub(r.revenue)}</td><td className="pr-4">{rub(r.gross)}</td><td className="pr-4">{P(r.gross_pct ?? 0)}</td>
                  <td className="pr-4">{r.partner_docs}</td><td className="pr-4">{P(r.partner_share ?? 0)}</td><td className="pr-4">{P(r.partner_margin_pct ?? 0)}</td>
                  <td className="pr-4">{r.preorder_docs}</td><td className="pr-4">{rub(r.returns)} · {P(r.return_pct ?? 0)}</td>
                  <td className="pr-4">{rub(r.fot)}</td><td className="pr-4">{rub(r.expenses)}</td>
                  <td className={`pr-4 font-medium ${(r.profit ?? 0) < 0 ? "text-ui-fg-error" : ""}`}>{rub(r.profit)}</td><td className="pr-4">{P(r.profit_pct ?? 0)}</td>
                </>
              ) : <td colSpan={13} className="pr-4 text-ui-fg-muted">нет данных{r.expenses ? ` · расходы ${rub(r.expenses)}` : ""}</td>}
            </tr>
          ))}</tbody>
        </table>
      </div>
    </Container>
  )
}
