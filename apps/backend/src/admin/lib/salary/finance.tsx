import { ChevronLeft, ChevronRight, QuestionMarkCircle, Trash } from "@medusajs/icons"
import { Badge, Button, Container, Heading, IconButton, Input, Text, toast, Tooltip } from "@medusajs/ui"
import { Fragment, ReactNode, useCallback, useEffect, useState } from "react"
import { api, Line, monthTitle, num, rub, SALE_TYPES, SaleType, selectCls, shiftMonth, Stat, TYPE_LABEL } from "./common"

/**
 * «Финансы» — внутренний учёт владельца (ТЗ, п. 9.1). Сотрудникам не показывается (сервер отдаёт только владельцу).
 * Три вкладки: «Месяц», «Год», «Предзаказы».
 */

type TypeRow = {
  docs: number; items: number; revenue: number; cost: number; margin: number; margin_pct: number; avg_check: number
  gross: number; returns: number; return_docs: number; return_items: number; return_pct: number
}
type Channel = TypeRow & { name: string; type: SaleType }
type Product = { id?: string; name: string; brand: string; qty: number; revenue: number; cost: number; margin_pct?: number }
type Expense = { id: string; title: string; category: string; amount: number; recurring: boolean; skipped: boolean }
type Recurring = { id: string; title: string; category: string; amount: number; from: string; to?: string }
type Brief = { month: string; orders: number | null; revenue: number; gross: number; profit: number } | null
type Report = {
  month: string; fetched_at: string; salary_closed: boolean
  compare?: { prev: Brief; year_ago: Brief }
  sales: {
    by_type: Record<SaleType, TypeRow>; total: TypeRow; channels: Channel[]
    returned_products: Product[]; returned_brands: { name: string; sum: number }[]
    partner_share: { docs: number; revenue: number }
    no_cost_items: number
    buyprice_products: { id: string; name: string; brand: string; qty: number; price: number; currency: string; rub: number }[]
    no_cost_products: { id: string; name: string; brand: string; qty: number; revenue: number }[]
  }
  orders: Orders | null; orders_error: string | null; manual_costs: Record<string, number>
  zero_checked_at: string | null
  partial_cost: { id: string; name: string; brand: string; qty: number; revenue: number; cost: number; margin_pct: number; batches: Batch[] }[]
  pnl: { goods: number; services: number; revenue: number; cost: number; gross: number; gross_pct: number; fot: number; fot_pct: number; expenses: number; expenses_pct: number; profit: number; profit_pct: number }
  expenses: Expense[]; expenses_by_category: Record<string, number>; categories: string[]; recurring: Recurring[]
  top_revenue: Product[]; top_qty: Product[]
  brands: { name: string; revenue: number; own: number; partner: number; wholesale: number; cost: number; margin: number; margin_pct: number }[]
}
type Batch = { type: string; id: string; name: string; moment: string; quantity: number; url: string }
type OrderGroup = { docs: number; sum: number; shipped: number; unshipped: number; prepaid?: number }
type Orders = {
  total: OrderGroup; cancelled: { docs: number; sum: number }; preorder: OrderGroup
  by_state: (OrderGroup & { name: string; cancelled: boolean })[]
  by_channel: (OrderGroup & { name: string; type: SaleType })[]
  open: { id?: string; name: string; moment: string; channel: string; state: string; sum: number; shipped: number; payed: number; preorder: boolean }[]
}
type Waiting = { id: string; name: string; qty: number; sum: number; orders: { id: string; name: string }[] }
type SummaryRow = {
  month: string; loaded: boolean; closed?: boolean; reload?: boolean; expenses: number
  orders?: number; orders_sum?: number; orders_unshipped?: number; preorders?: number
  docs?: number; revenue?: number; cost?: number; gross?: number; gross_pct?: number; partner_docs?: number; partner_share?: number
  partner_margin_pct?: number; return_docs?: number; returns?: number; return_pct?: number; fot?: number; profit?: number; profit_pct?: number
}

const P = (n: number) => `${num(n)} %`
/** «ноября 2026» — месяц в родительном падеже */
const monthGen = (m: string) => monthTitle(m).replace(/^(\S+?)(ь|й)? /, (_, a: string, e?: string) => `${a}${e ? "я" : "а"} `)
const MS_ORDER = (id: string) => `https://online.moysklad.ru/app/#customerorder/edit?id=${id}`
const MS_GOOD = (id: string) => `https://online.moysklad.ru/app/#good/edit?id=${id}`
const isMsId = (id: string) => /^[0-9a-f-]{36}$/.test(id)
const marginColor = (pct: number) => (pct >= 40 ? "green" : pct >= 20 ? "orange" : "red")
const store = {
  get: (k: string) => { try { return localStorage.getItem(k) } catch { return null } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* без хранилища — не запоминаем */ } },
}

/** Значок «?» с пояснением при наведении */
function Help({ children }: { children: ReactNode }) {
  return (
    <Tooltip content={<span className="block text-left">{children}</span>} maxWidth={420}>
      <span className="inline-flex cursor-help align-middle text-ui-fg-muted"><QuestionMarkCircle /></span>
    </Tooltip>
  )
}

/** Раздел, который можно свернуть; свёрнутые разделы запоминаются в браузере. sub — одна короткая строка, подробности — в «?» */
function Fold({ id, title, sub, help, extra, children, inner }: { id: string; title: ReactNode; sub?: ReactNode; help?: ReactNode; extra?: ReactNode; children: ReactNode; inner?: boolean }) {
  const key = `fin-fold:${id}`
  const [open, setOpen] = useState(() => store.get(key) !== "0")
  const toggle = () => {
    setOpen(!open)
    store.set(key, open ? "0" : "1")
  }
  return (
    <Container className={`min-w-0 overflow-hidden p-0 ${open ? "divide-y" : ""} ${inner ? "shadow-none" : ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <button type="button" onClick={toggle} className="flex min-w-0 items-center gap-2 text-left">
              <ChevronRight className={`shrink-0 text-ui-fg-muted transition-transform ${open ? "rotate-90" : ""}`} />
              <Heading level="h2">{title}</Heading>
            </button>
            {help && open && <Help>{help}</Help>}
          </div>
          {sub && open && <Text size="small" className="pl-7 text-ui-fg-subtle">{sub}</Text>}
        </div>
        {extra && open && <div className="flex flex-wrap items-center gap-2">{extra}</div>}
      </div>
      {open && children}
    </Container>
  )
}

/** Переключатель-«таблетка» */
function Segmented<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: [T, ReactNode][] }) {
  return (
    <div className="flex w-fit flex-wrap rounded-md border border-ui-border-base p-0.5">
      {items.map(([k, l]) => (
        <button key={k} type="button" onClick={() => onChange(k)} className={`rounded px-3 py-1 text-sm ${value === k ? "bg-ui-bg-base-pressed font-medium text-ui-fg-base" : "text-ui-fg-subtle"}`}>{l}</button>
      ))}
    </div>
  )
}

/** Изменение к другому месяцу: «+12 % к ноя» */
const MON = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"]
function Delta({ cur, base, month, current }: { cur: number; base: number | null | undefined; month: string; current: string }) {
  if (base == null || !base) return null
  const d = Math.round(((cur - base) / Math.abs(base)) * 100)
  const label = `${MON[Number(month.slice(5)) - 1]}${month.slice(0, 4) !== current.slice(0, 4) ? ` ${month.slice(2, 4)}` : ""}`
  return <span className={d > 0 ? "text-ui-tag-green-text" : d < 0 ? "text-ui-tag-red-text" : ""}>{d > 0 ? "+" : d < 0 ? "−" : ""}{Math.abs(d)} % к {label}</span>
}
function Compare({ k, value, data }: { k: "revenue" | "gross" | "profit" | "orders"; value: number; data: Report }) {
  const { prev, year_ago } = data.compare ?? { prev: null, year_ago: null }
  const a = prev ? <Delta cur={value} base={prev[k]} month={prev.month} current={data.month} /> : null
  const b = year_ago ? <Delta cur={value} base={year_ago[k]} month={year_ago.month} current={data.month} /> : null
  const hasA = !!prev && !!prev[k], hasB = !!year_ago && !!year_ago[k]
  if (!hasA && !hasB) return null
  return <span className="mt-0.5 block">{a}{hasA && hasB ? " · " : ""}{b}</span>
}

type Tab = "month" | "year" | "preorders"

export function FinanceView({ current }: { current: string }) {
  const [tab, setTabState] = useState<Tab>(() => (store.get("fin-tab") as Tab) || "month")
  const setTab = (t: Tab) => { setTabState(t); store.set("fin-tab", t) }
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Segmented value={tab} onChange={setTab} items={[["month", "Месяц"], ["year", "Год"], ["preorders", "Предзаказы"]]} />
      {tab === "month" && <MonthView current={current} />}
      {tab === "year" && <Summary current={current} />}
      {tab === "preorders" && <Preorders />}
    </div>
  )
}

function MonthView({ current }: { current: string }) {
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
    <>
      <Container className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
        <div className="flex items-center gap-1">
          <IconButton size="small" variant="transparent" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft /></IconButton>
          <Text weight="plus" className="w-36 text-center capitalize">{monthTitle(month)}</Text>
          <IconButton size="small" variant="transparent" disabled={month >= current} onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight /></IconButton>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data && <Text size="xsmall" className="text-ui-fg-muted">обновлено {new Date(data.fetched_at).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</Text>}
          <Button size="small" variant="secondary" isLoading={busy} onClick={() => load(true)}>Обновить из МойСклада</Button>
          <Button size="small" variant="secondary" onClick={() => window.open(`/admin/salary/finance/month/${month}/export`, "_blank")}>Месяц в Excel</Button>
        </div>
      </Container>

      {error && <Container className="px-6 py-4"><Text className="text-ui-fg-error">{error}</Text></Container>}
      {!data && !error && <Container className="px-6 py-4"><Text className="text-ui-fg-subtle">Считаю продажи из МойСклада… Первый раз за месяц это может занять минуту.</Text></Container>}

      {data && s && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
            <Stat label="Заказов" value={data.orders ? data.orders.total.docs : "—"} hint={data.orders ? <>на {rub(data.orders.total.sum)}<Compare k="orders" value={data.orders.total.docs} data={data} /></> : "заказы не загрузились"} />
            <Stat label="Выручка" value={rub(data.pnl.revenue)} hint={<>{s.total.docs} продаж{data.pnl.services ? `, доставка ${rub(data.pnl.services)}` : ""}<Compare k="revenue" value={data.pnl.revenue} data={data} /></>} />
            <Stat label="Себестоимость" value={rub(data.pnl.cost)} />
            <Stat label="Маржа" value={rub(data.pnl.gross)} hint={<>{P(data.pnl.gross_pct)} от выручки<Compare k="gross" value={data.pnl.gross} data={data} /></>} />
            <Stat label="Зарплаты (ФОТ)" value={rub(data.pnl.fot)} hint={`${P(data.pnl.fot_pct)}${data.salary_closed ? " · месяц закрыт" : " · по текущему расчёту"}`} />
            <Stat label="Расходы" value={rub(data.pnl.expenses)} hint={P(data.pnl.expenses_pct)} />
            <Stat label="Прибыль" value={<span className={data.pnl.profit < 0 ? "text-ui-fg-error" : ""}>{rub(data.pnl.profit)}</span>} hint={<>{P(data.pnl.profit_pct)} от выручки<Compare k="profit" value={data.pnl.profit} data={data} /></>} />
          </div>
          <DataChecks data={data} onSaved={() => load(true)} />

          <Fold id="types" title="Продажи по типам" sub="Выручка = продажи − возвраты; доставка — сверху, в таблице только товары."
            help="Как в МойСкладе «Прибыли и убытки»: календарный месяц по Москве, возврат — в месяц, когда оформлен. Маржа = выручка − себестоимость.">
            <div className="overflow-x-auto px-6 py-4">
              <SalesTable rows={[...SALE_TYPES.map((t) => ({ name: TYPE_LABEL[t], ...s.by_type[t] })), { name: "Итого", ...s.total }]} />
              <div className="mt-3 grid grid-cols-1 gap-x-8 md:grid-cols-2">
                <Line label="Доля партнёрских: продаж" value={P(s.partner_share.docs)} />
                <Line label="Доля партнёрских: выручки" value={P(s.partner_share.revenue)} />
                <Line label="Маржа на партнёрских заказах" value={`${rub(s.by_type.partner.margin)} · ${P(s.by_type.partner.margin_pct)}`} />
                <Line label="Маржа на своих продажах" value={`${rub(s.by_type.own.margin)} · ${P(s.by_type.own.margin_pct)}`} />
              </div>
            </div>
          </Fold>

          <Fold id="channels" title="По каналам" sub="«Магазин (касса)» — чеки точки продаж, la:flamme — сайт.">
            <div className="overflow-x-auto px-6 py-4"><SalesTable rows={s.channels.map((c) => ({ ...c, name: `${c.name}`, sub: TYPE_LABEL[c.type] }))} channels /></div>
          </Fold>

          <OrdersBlock orders={data.orders} error={data.orders_error} />

          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <Fold id="returns" title="Возвраты" sub={`${s.total.return_docs} возвратов, ${s.total.return_items} шт. на ${rub(s.total.returns)} — ${P(s.total.return_pct)} от продаж.`}>
              <div className="px-6 py-3">
                {SALE_TYPES.map((t) => <Line key={t} label={TYPE_LABEL[t]} value={`${s.by_type[t].return_docs} · ${rub(s.by_type[t].returns)} · ${P(s.by_type[t].return_pct)}`} />)}
                <Text size="small" weight="plus" className="mt-3">Что возвращают</Text>
                {s.returned_products.length ? s.returned_products.map((p) => <Line key={p.name} label={<><span className="text-ui-fg-base">{p.name}</span><span className="block text-xs text-ui-fg-subtle">{p.brand}</span></>} value={<span className="whitespace-nowrap">{p.qty} шт. · {rub(p.revenue)}</span>} />) : <Text size="small" className="text-ui-fg-muted">Возвратов нет</Text>}
                {s.returned_brands.length > 0 && <Text size="small" weight="plus" className="mt-3">По брендам</Text>}
                {s.returned_brands.map((b) => <Line key={b.name} label={b.name} value={rub(b.sum)} muted />)}
              </div>
            </Fold>
            <Expenses data={data} month={month} onChanged={setData} />
          </div>

          <Products byRevenue={data.top_revenue} byQty={data.top_qty} partial={new Set(data.partial_cost.map((x) => x.id))} />
          <BrandsTable rows={data.brands} total={data.pnl.goods} detail />
        </>
      )}
    </>
  )
}

type BrandRow = { name: string; revenue: number; cost: number; margin: number; margin_pct: number; own?: number; partner?: number; wholesale?: number }

/** Бренды: выручка, себестоимость, маржа; detail — ещё разбивка по типам продаж */
function BrandsTable({ rows, total, detail, title = "Бренды" }: { rows: BrandRow[]; total: number; detail?: boolean; title?: string }) {
  if (!rows.length) return null
  const head = ["Бренд", "Выручка", "Себестоимость", "Маржа", "Маржа %", ...(detail ? ["Свои", "Партнёрские", "Опт"] : []), "Доля"]
  return (
    <Fold id={detail ? "brands" : "brands:year"} title={title}>
      <div className="overflow-x-auto px-6 py-4">
        <table className="w-full text-sm tabular-nums">
          <thead><tr>{head.map((h, i) => <th key={h} className={`${th} ${i ? "text-right" : ""}`}>{h}</th>)}</tr></thead>
          <tbody>{rows.map((b) => (
            <tr key={b.name} className="whitespace-nowrap border-t border-ui-border-base">
              <td className={`${td} font-medium`}>{b.name}</td>
              <td className={`${td} text-right font-medium`}>{rub(b.revenue)}</td>
              <td className={`${td} text-right text-ui-fg-subtle`}>{b.cost ? rub(b.cost) : "—"}</td>
              <td className={`${td} text-right`}>{b.cost ? rub(b.margin) : "—"}</td>
              <td className={`${td} text-right`}>{b.cost ? <Badge size="2xsmall" color={marginColor(b.margin_pct)}>{P(b.margin_pct)}</Badge> : <Badge size="2xsmall" color="grey">нет себестоимости</Badge>}</td>
              {detail && <>
                <td className={`${td} text-right text-ui-fg-subtle`}>{b.own ? rub(b.own) : "—"}</td>
                <td className={`${td} text-right text-ui-fg-subtle`}>{b.partner ? rub(b.partner) : "—"}</td>
                <td className={`${td} text-right text-ui-fg-subtle`}>{b.wholesale ? rub(b.wholesale) : "—"}</td>
              </>}
              <td className={`${td} text-right text-ui-fg-subtle`}>{P(total ? Math.round((b.revenue / total) * 1000) / 10 : 0)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </Fold>
  )
}

function SalesTable({ rows, channels }: { rows: (TypeRow & { name: string; sub?: string })[]; channels?: boolean }) {
  const head = ["", "Продаж", "Штук", "Средний чек", "Продажи", "Возвраты", "Выручка", "Себестоимость", "Маржа", "Маржа %"]
  return (
    <table className="w-full text-sm tabular-nums">
      <thead className="text-left text-ui-fg-subtle"><tr>{head.map((h) => <th key={h} className="whitespace-nowrap py-1 pr-4 font-normal">{h}</th>)}</tr></thead>
      <tbody>{rows.map((r) => (
        <tr key={r.name} className={`whitespace-nowrap border-t border-ui-border-base ${r.name === "Итого" && !channels ? "font-medium" : ""}`}>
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

const th = "whitespace-nowrap py-2 pr-4 text-left text-xs font-normal uppercase tracking-wide text-ui-fg-muted"
const td = "py-2.5 pr-4 align-top"

/** Маржа товара: цветная плашка, без себестоимости — серая */
function MarginBadge({ revenue, cost }: { revenue: number; cost: number }) {
  if (!cost) return <Badge size="2xsmall" color="grey">нет себестоимости</Badge>
  const pct = revenue ? ((revenue - cost) / revenue) * 100 : 0
  return <span className="flex flex-col items-start gap-0.5"><Badge size="2xsmall" color={marginColor(pct)}>{P(Math.round(pct * 10) / 10)}</Badge><span className="text-xs text-ui-fg-subtle">{rub(revenue - cost)}</span></span>
}

/** Товары: одна таблица, переключатель «по выручке / по штукам» */
function Products({ byRevenue, byQty, partial, title = "Товары месяца", sub = "Продажи минус возвраты, все каналы." }: { byRevenue: Product[]; byQty: Product[]; partial: Set<string>; title?: string; sub?: string }) {
  const [mode, setMode] = useState<"revenue" | "qty">("revenue")
  const [all, setAll] = useState(false)
  const rows = mode === "revenue" ? byRevenue : byQty
  const shown = all ? rows : rows.slice(0, 10)
  return (
    <Fold id={`products:${title.startsWith("Товары за") ? "year" : title}`} title={title} sub={sub} extra={<Segmented value={mode} onChange={setMode} items={[["revenue", "По выручке"], ["qty", "По штукам"]]} />}>
      <div className="overflow-x-auto px-6 py-2">
        <table className="w-full text-sm tabular-nums">
          <thead><tr><th className={`${th} w-8`}>№</th><th className={th}>Товар</th><th className={`${th} text-right`}>Штук</th><th className={`${th} text-right`}>Выручка</th><th className={`${th} text-right`}>Себестоимость</th><th className={th}>Маржа</th></tr></thead>
          <tbody>{shown.map((p, i) => (
            <tr key={p.name + i} className="border-t border-ui-border-base">
              <td className={`${td} text-ui-fg-muted`}>{i + 1}</td>
              <td className={`${td} min-w-[260px]`}><div className="font-medium text-ui-fg-base">{p.name}</div><div className="text-xs text-ui-fg-subtle">{p.brand}</div></td>
              <td className={`${td} text-right`}>{p.qty}</td>
              <td className={`${td} whitespace-nowrap text-right font-medium`}>{rub(p.revenue)}</td>
              <td className={`${td} whitespace-nowrap text-right text-ui-fg-subtle`}>{p.cost ? rub(p.cost) : "—"}</td>
              <td className={td}><MarginBadge revenue={p.revenue} cost={p.cost} />{p.id && partial.has(p.id) && <div className="mt-0.5 text-xs text-ui-fg-error">есть партия с ценой 0 — маржа завышена</div>}</td>
            </tr>
          ))}</tbody>
        </table>
        {rows.length > 10 && <div className="py-3"><Button size="small" variant="transparent" onClick={() => setAll(!all)}>{all ? "Свернуть" : `Показать все ${rows.length}`}</Button></div>}
      </div>
    </Fold>
  )
}

type Check = { id: string; label: string; line: string; bad: boolean }

/** «Проверьте данные»: всё, из-за чего маржа месяца может быть неточной, — в одном блоке с вкладками */
function DataChecks({ data, onSaved }: { data: Report; onSaved: () => void }) {
  const s = data.sales
  const items = [
    data.partial_cost.length ? { id: "partial", label: `Маржа завышена (${data.partial_cost.length})`, line: `маржа завышена у ${data.partial_cost.length} тов. — в одной из партий нет себестоимости`, bad: true } : null,
    s.no_cost_products.length ? { id: "nocost", label: `Нет себестоимости (${s.no_cost_products.length})`, line: `нет себестоимости у ${s.no_cost_products.length} тов. (${s.no_cost_items} шт.) — маржа по ним 100 %`, bad: true } : null,
    s.buyprice_products?.length ? { id: "buy", label: `По закупочной цене (${s.buyprice_products.length})`, line: `${s.buyprice_products.length} тов. — себестоимость по закупочной цене из карточки`, bad: false } : null,
  ].filter((x): x is Check => !!x)
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState("")
  if (!items.length) return null
  const cur = items.some((x) => x.id === tab) ? tab : items[0].id
  const bad = items.some((x) => x.bad)
  return (
    <Container className="p-0">
      <details className="group" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-6 py-4">
          <span className="flex flex-col">
            <Text weight="plus" className={bad ? "text-ui-fg-error" : ""}>Проверьте данные ({items.length})</Text>
            <Text size="small" className="text-ui-fg-subtle first-letter:uppercase">{items.map((x) => x.line).join("; ")}.</Text>
          </span>
          <ChevronRight className="shrink-0 transition-transform group-open:rotate-90" />
        </summary>
        <div className="border-t border-ui-border-base px-6 py-4">
          <div className="mb-3"><Segmented value={cur} onChange={setTab} items={items.map((x) => [x.id, x.label] as [string, ReactNode])} /></div>
          {cur === "partial" && <PartialCost rows={data.partial_cost} checked={data.zero_checked_at} />}
          {cur === "nocost" && <NoCost rows={s.no_cost_products} active={open} onSaved={onSaved} />}
          {cur === "buy" && <BuyPriceList rows={s.buyprice_products} />}
        </div>
      </details>
    </Container>
  )
}

/** Товары без себестоимости: себестоимость можно вписать здесь (только для «Финансов») или исправить в МойСкладе */
function NoCost({ rows, active, onSaved }: { rows: Report["sales"]["no_cost_products"]; active: boolean; onSaved: () => void }) {
  const [vals, setVals] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const save = async () => {
    const costs = Object.fromEntries(Object.entries(vals).filter(([, v]) => v.trim() !== "").map(([k, v]) => [k, Number(v.replace(",", "."))]))
    if (!Object.keys(costs).length) return
    setSaving(true)
    try {
      await api("/finance/costs", { costs })
      toast.success("Себестоимость сохранена, пересчитываю месяц…")
      setVals({})
      onSaved()
    } catch (e) { toast.error((e as Error).message) } finally { setSaving(false) }
  }
  return (
    <>
      <Text size="small" className="mb-3 text-ui-fg-subtle">
        Красные документы справа — где цена 0 ₽: исправьте их в МойСкладе и нажмите «Обновить из МойСклада». Или впишите себестоимость за 1 шт. здесь — она учтётся только в «Финансах», в МойСклад ничего не записывается.
      </Text>
      <div className="overflow-x-auto">
        <table className="w-full text-sm tabular-nums">
          <thead><tr><th className={th}>Товар</th><th className={`${th} text-right`}>Штук</th><th className={`${th} text-right`}>Выручка</th><th className={th}>Себестоимость за 1 шт., ₽</th><th className={th}>Оприходования и приёмки</th></tr></thead>
          <tbody>{rows.map((p) => (
            <tr key={p.id} className="border-t border-ui-border-base">
              <td className={`${td} min-w-[260px]`}><div className="font-medium">{p.name}</div><div className="text-xs text-ui-fg-subtle">{p.brand}</div></td>
              <td className={`${td} text-right`}>{p.qty}</td>
              <td className={`${td} whitespace-nowrap text-right`}>{rub(p.revenue)}</td>
              <td className={td}><Input size="small" className="w-32" inputMode="decimal" placeholder={p.qty ? `цена ≈ ${rub(p.revenue / p.qty)}` : ""} value={vals[p.id] ?? ""} onChange={(e) => setVals({ ...vals, [p.id]: e.target.value })} /></td>
              <td className={td}>{isMsId(p.id) && active ? <Receipts id={p.id} /> : null}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <div className="mt-3"><Button size="small" isLoading={saving} disabled={!Object.values(vals).some((v) => v.trim())} onClick={save}>Сохранить и пересчитать</Button></div>
    </>
  )
}

const dmy = (m: string) => `${m.slice(8, 10)}.${m.slice(5, 7)}.${m.slice(2, 4)}`

/** Ссылки на партии с ценой 0 */
function BatchLinks({ list }: { list: Batch[] }) {
  return (
    <div className="flex flex-col gap-1">
      {list.slice(0, 5).map((b) => (
        <a key={b.type + b.id} href={b.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-sm hover:underline">
          <span className="font-medium text-ui-fg-error">{b.name}</span>
          <span className="text-xs text-ui-fg-muted">{dmy(b.moment)} · {b.quantity} шт. · цена 0 ₽</span>
        </a>
      ))}
      {list.length > 5 && <Text size="xsmall" className="text-ui-fg-muted">и ещё {list.length - 5}</Text>}
    </div>
  )
}

/** Товары, у которых себестоимость есть, но хоть одна партия поступила с ценой 0 — маржа завышена */
function PartialCost({ rows, checked }: { rows: Report["partial_cost"]; checked: string | null }) {
  return (
    <div className="overflow-x-auto">
      <Text size="small" className="mb-3 text-ui-fg-subtle">МойСклад усредняет себестоимость по партиям, и партия с ценой 0 её занижает. Исправьте цену в документах по ссылкам.</Text>
      <table className="w-full text-sm tabular-nums">
        <thead><tr><th className={th}>Товар</th><th className={`${th} text-right`}>Штук</th><th className={`${th} text-right`}>Выручка</th><th className={th}>Маржа сейчас</th><th className={th}>Партии с ценой 0</th></tr></thead>
        <tbody>{rows.map((p) => (
          <tr key={p.id} className="border-t border-ui-border-base">
            <td className={`${td} min-w-[240px]`}><div className="font-medium">{p.name}</div><div className="text-xs text-ui-fg-subtle">{p.brand}</div></td>
            <td className={`${td} text-right`}>{p.qty}</td>
            <td className={`${td} whitespace-nowrap text-right`}>{rub(p.revenue)}</td>
            <td className={td}><Badge size="2xsmall" color="orange">{P(p.margin_pct)} — завышена</Badge></td>
            <td className={td}><BatchLinks list={p.batches} /></td>
          </tr>
        ))}</tbody>
      </table>
      {checked && <Text size="xsmall" className="mt-3 text-ui-fg-muted">Партии проверены {new Date(checked).toLocaleString("ru-RU")}. Проверка — каждую ночь и по кнопке «Обновить из МойСклада» (не чаще раза в 6 часов).</Text>}
    </div>
  )
}

/** Товары, у которых себестоимость взята из закупочной цены в карточке (их нет в отчёте МойСклада «Прибыльность») */
function BuyPriceList({ rows }: { rows: Report["sales"]["buyprice_products"] }) {
  return (
    <div className="overflow-x-auto">
      <Text size="small" className="mb-3 text-ui-fg-subtle">Этих товаров нет в приёмках и оприходованиях, поэтому взята закупочная цена из карточки. Цена в валюте переведена в рубли по курсу из справочника валют МойСклада на сегодня.</Text>
      <table className="w-full text-sm tabular-nums">
        <thead><tr><th className={th}>Товар</th><th className={`${th} text-right`}>Продано, шт.</th><th className={`${th} text-right`}>Закупочная цена</th><th className={`${th} text-right`}>В рублях за шт.</th><th className={th} /></tr></thead>
        <tbody>{rows.map((p) => (
          <tr key={p.id} className="border-t border-ui-border-base">
            <td className={`${td} min-w-[240px]`}><div className="font-medium">{p.name}</div><div className="text-xs text-ui-fg-subtle">{p.brand}</div></td>
            <td className={`${td} text-right`}>{p.qty}</td>
            <td className={`${td} whitespace-nowrap text-right`}>{p.currency === "RUB" ? rub(p.price) : <Badge size="2xsmall" color="blue">{num(p.price)} {p.currency}</Badge>}</td>
            <td className={`${td} whitespace-nowrap text-right`}>{rub(p.rub)}</td>
            <td className={td}>{isMsId(p.id) && <a className="text-ui-fg-interactive hover:underline" href={MS_GOOD(p.id)} target="_blank" rel="noreferrer">карточка</a>}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  )
}

type Receipt = { type: string; id: string; name: string; moment: string; price: number; currency?: string; price_rub?: number; quantity: number; url: string }
// Запросы в МойСклад по одному товару за раз — чтобы не упереться в его лимиты
let queue: Promise<unknown> = Promise.resolve()
const queued = <T,>(f: () => Promise<T>): Promise<T> => {
  const p = queue.then(f, f)
  queue = p.catch(() => null)
  return p
}

/** Документы поступления товара в МойСклад; нулевая цена — красным */
function Receipts({ id }: { id: string }) {
  const [list, setList] = useState<Receipt[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    queued(() => api<{ receipts: Receipt[] }>(`/finance/receipts/${id}`)).then((d) => setList(d.receipts)).catch((e) => setError(e.message))
  }, [id])
  const card = <a className="text-ui-fg-interactive hover:underline" href={MS_GOOD(id)} target="_blank" rel="noreferrer">карточка товара</a>
  if (error) return <Text size="xsmall" className="text-ui-fg-error">{error} · {card}</Text>
  if (!list) return <Text size="xsmall" className="text-ui-fg-muted">ищу в МойСкладе…</Text>
  if (!list.length) return <Text size="xsmall" className="text-ui-fg-subtle">Нет оприходований и приёмок — товар продан без поступления. Оприходуйте его с ценой или поставьте закупочную цену: {card}</Text>
  return (
    <div className="flex flex-col gap-1">
      {list.map((r, i) => (
        <a key={r.id + i} href={r.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-sm hover:underline">
          <span className={r.price ? "text-ui-fg-subtle" : "font-medium text-ui-fg-error"}>{r.name}</span>
          <span className="text-xs text-ui-fg-muted">{dmy(r.moment)} · {r.quantity} шт. · {!r.price ? "цена 0" : r.currency && r.currency !== "RUB" ? `${num(r.price)} ${r.currency} за шт. ≈ ${rub(r.price_rub)} по курсу документа` : `${rub(r.price)} за шт.`}</span>
        </a>
      ))}
    </div>
  )
}

/** Список заказов со ссылками на МойСклад */
function OrderList({ rows, withYear }: { rows: Orders["open"]; withYear?: boolean }) {
  return (
    <table className="w-full text-sm tabular-nums">
      <thead><tr>{["Заказ", "Дата", "Канал", "Статус", "Сумма", "Отгружено", "Оплачено"].map((h, i) => <th key={h} className={`${th} ${i > 3 ? "text-right" : ""}`}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((x) => (
        <tr key={x.name + x.moment} className="border-t border-ui-border-base">
          <td className={td}>{x.id ? <a className="text-ui-fg-interactive hover:underline" href={MS_ORDER(x.id)} target="_blank" rel="noreferrer">№ {x.name}</a> : <>№ {x.name}</>}{!withYear && x.preorder && <Badge size="2xsmall" color="purple" className="ml-2">предзаказ</Badge>}</td>
          <td className={`${td} whitespace-nowrap`}>{withYear ? dmy(x.moment) : `${x.moment.slice(8, 10)}.${x.moment.slice(5, 7)}`}</td>
          <td className={td}>{x.channel}</td>
          <td className={td}>{x.state}</td>
          <td className={`${td} whitespace-nowrap text-right`}>{rub(x.sum)}</td>
          <td className={`${td} whitespace-nowrap text-right`}>{x.shipped ? rub(x.shipped) : "—"}</td>
          <td className={`${td} whitespace-nowrap text-right`}>{x.payed ? rub(x.payed) : "—"}</td>
        </tr>
      ))}</tbody>
    </table>
  )
}

/** Раскрывающаяся строка внутри раздела */
function Sub({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center justify-between px-6 py-4">
        <Text weight="plus">{title}</Text>
        <ChevronRight className="transition-transform group-open:rotate-90" />
      </summary>
      <div className="overflow-x-auto px-6 pb-4">{children}</div>
    </details>
  )
}

/** Заказы покупателей из МойСклада: созданные в месяце, отгружено / не отгружено на сейчас */
function OrdersBlock({ orders: o, error }: { orders: Orders | null; error: string | null }) {
  if (!o) return <Container className="px-6 py-4"><Heading level="h2">Заказы покупателей</Heading><Text size="small" className="text-ui-fg-error">Не удалось загрузить заказы из МойСклада: {error ?? "нет данных"}</Text></Container>
  const head = ["", "Заказов", "Сумма", "Отгружено", "Не отгружено"]
  const table = (rows: (OrderGroup & { name: string; sub?: string; muted?: boolean })[]) => (
    <table className="w-full text-sm tabular-nums">
      <thead><tr>{head.map((h, i) => <th key={h} className={`${th} ${i ? "text-right" : ""}`}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r) => (
        <tr key={r.name} className={`border-t border-ui-border-base ${r.muted ? "text-ui-fg-muted" : ""}`}>
          <td className={td}>{r.name}{r.sub && <div className="text-xs text-ui-fg-subtle">{r.sub}</div>}</td>
          <td className={`${td} text-right`}>{r.docs}</td>
          <td className={`${td} whitespace-nowrap text-right`}>{rub(r.sum)}</td>
          <td className={`${td} whitespace-nowrap text-right`}>{rub(r.shipped)}</td>
          <td className={`${td} whitespace-nowrap text-right font-medium`}>{r.unshipped ? rub(r.unshipped) : "—"}</td>
        </tr>
      ))}</tbody>
    </table>
  )
  return (
    <Fold id="orders" title="Заказы покупателей" sub={`${o.total.docs} заказов на ${rub(o.total.sum)}, созданных в этом месяце.`}
      help="Заказы из МойСклада, созданные в этом месяце. «Не отгружено» — на сейчас: принятые, ожидающие, предзаказы. Отменённые (статус «Отменён», «Отказ») в суммы не входят. На зарплату не влияет.">
      <div className="grid grid-cols-1 gap-3 px-6 py-4 sm:grid-cols-3">
        <Stat label="Отгружено" value={rub(o.total.shipped)} hint={`${P(o.total.sum ? Math.round((o.total.shipped / o.total.sum) * 1000) / 10 : 0)} от суммы заказов`} />
        <Stat label="Не отгружено" value={rub(o.total.unshipped)} hint={`${o.open.length} заказов${o.total.prepaid ? `, из них оплачено ${rub(o.total.prepaid)}` : ""}`} />
        <Stat label="Отменено" value={o.cancelled.docs} hint={rub(o.cancelled.sum)} />
      </div>
      <div className="grid grid-cols-1 gap-6 px-6 py-4 xl:grid-cols-2">
        <div className="overflow-x-auto"><Text size="small" weight="plus" className="mb-1">По статусам</Text>{table(o.by_state.map((x) => ({ ...x, muted: x.cancelled, sub: x.cancelled ? "отменённые — не в итогах" : undefined })))}</div>
        <div className="overflow-x-auto"><Text size="small" weight="plus" className="mb-1">По каналам</Text>{table(o.by_channel.map((x) => ({ ...x, sub: TYPE_LABEL[x.type] })))}</div>
      </div>
      {o.open.length > 0 && <Sub title={`Неотгруженные заказы (${o.open.length})`}><OrderList rows={o.open} /></Sub>}
    </Fold>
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
    <Fold id="expenses" title="Расходы" sub={`Итого ${rub(data.pnl.expenses)}.`} help="Постоянные (аренда, интернет…) повторяются каждый месяц сами, в любом месяце их можно отключить галочкой; разовые — только в этом месяце.">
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
    </Fold>
  )
}

type Total = SummaryRow & { months: number; of: number }
type Year = {
  year: number; rows: SummaryRow[]; quarters: (Total & { q: number })[]; total: Total
  brands: { name: string; revenue: number; cost: number; margin: number; margin_pct: number }[]
  top_revenue: Product[]; top_qty: Product[]
}

/** Деления оси: 1, 2 или 5 × 10ⁿ */
const niceStep = (x: number) => {
  if (x <= 0) return 1
  const p = 10 ** Math.floor(Math.log10(x))
  const f = x / p
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p
}
const short = (v: number) => (Math.abs(v) >= 1e6 ? `${num(Math.round(v / 1e5) / 10)} млн` : Math.abs(v) >= 1e3 ? `${Math.round(v / 1e3)} тыс` : String(Math.round(v)))
/** Столбик с закруглённым (4px) концом со стороны значения и плоским у нуля */
const barPath = (x: number, w: number, y0: number, y1: number) => {
  const h = Math.abs(y1 - y0)
  if (h < 0.5) return ""
  const r = Math.min(4, w / 2, h)
  const s = y1 < y0 ? 1 : -1
  return `M${x},${y0}V${y1 + s * r}Q${x},${y1} ${x + r},${y1}H${x + w - r}Q${x + w},${y1} ${x + w},${y1 + s * r}V${y0}Z`
}

/** График года: выручка и прибыль по месяцам (одна ось, рубли); наведите на месяц — цифры */
function YearChart({ rows }: { rows: SummaryRow[] }) {
  const [hover, setHover] = useState<number | null>(null)
  const loaded = rows.filter((r) => r.loaded)
  if (!loaded.length) return null
  const W = 760, H = 200, L = 56, B = 22, T = 10
  const vals = loaded.flatMap((r) => [r.revenue ?? 0, r.profit ?? 0])
  const hi = Math.max(...vals, 0), lo = Math.min(...vals, 0)
  const step = niceStep((hi - lo) / 4)
  const top = Math.max(step, Math.ceil(hi / step) * step)
  const bot = Math.floor(lo / step) * step
  const y = (v: number) => T + ((top - v) / (top - bot)) * (H - T - B)
  const slot = (W - L) / 12
  const bw = Math.min(16, slot * 0.32)
  const ticks: number[] = []
  for (let v = bot; v <= top + step / 2; v += step) ticks.push(v)
  const at = (i: number) => rows.find((r) => Number(r.month.slice(5)) - 1 === i)
  const h = hover != null ? at(hover) : null
  return (
    <div className="px-6 py-4">
      <div className="mb-2 flex flex-wrap items-center gap-4 text-xs text-ui-fg-subtle">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#257de0] dark:bg-[#338ced]" />Выручка</span>
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#f47230] dark:bg-[#e76624]" />Прибыль</span>
        <span className="text-ui-fg-muted">наведите на месяц — цифры</span>
      </div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label="Выручка и прибыль по месяцам">
          {ticks.map((v) => (
            <g key={v}>
              <line x1={L} x2={W} y1={y(v)} y2={y(v)} className={Math.abs(v) < 1e-6 ? "stroke-ui-border-strong" : "stroke-ui-border-base"} strokeWidth={1} />
              <text x={L - 8} y={y(v) + 4} textAnchor="end" className="fill-ui-fg-muted" fontSize={11}>{short(v)}</text>
            </g>
          ))}
          {Array.from({ length: 12 }, (_, i) => {
            const r = at(i)
            const cx = L + slot * i + slot / 2
            return (
              <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                <rect x={L + slot * i} y={0} width={slot} height={H} className={hover === i ? "fill-ui-bg-base-hover" : "fill-transparent"} />
                {r?.loaded && <>
                  <path d={barPath(cx - bw - 1, bw, y(0), y(r.revenue ?? 0))} className="fill-[#257de0] dark:fill-[#338ced]" />
                  <path d={barPath(cx + 1, bw, y(0), y(r.profit ?? 0))} className="fill-[#f47230] dark:fill-[#e76624]" />
                </>}
                <text x={cx} y={H - 6} textAnchor="middle" className={r?.loaded ? "fill-ui-fg-subtle" : "fill-ui-fg-disabled"} fontSize={11}>{MON[i]}</text>
              </g>
            )
          })}
        </svg>
        {h && hover != null && (
          <div className="pointer-events-none absolute top-0 z-10 rounded-md border border-ui-border-base bg-ui-bg-base px-3 py-2 text-xs shadow-elevation-tooltip" style={{ left: `${((L + slot * hover + slot / 2) / W) * 100}%`, transform: `translateX(${hover > 7 ? "calc(-100% - 12px)" : "12px"})` }}>
            <div className="mb-1 font-medium capitalize text-ui-fg-base">{monthTitle(h.month)}</div>
            {h.loaded ? <div className="tabular-nums text-ui-fg-subtle">
              <div className="flex justify-between gap-4 whitespace-nowrap"><span>Выручка</span><span className="text-ui-fg-base">{rub(h.revenue)}</span></div>
              <div className="flex justify-between gap-4 whitespace-nowrap"><span>Маржа</span><span className="text-ui-fg-base">{rub(h.gross)} · {P(h.gross_pct ?? 0)}</span></div>
              <div className="flex justify-between gap-4 whitespace-nowrap"><span>Прибыль</span><span className="text-ui-fg-base">{rub(h.profit)} · {P(h.profit_pct ?? 0)}</span></div>
            </div> : <div className="text-ui-fg-muted">нет данных</div>}
          </div>
        )}
      </div>
    </div>
  )
}

/** Свод за календарный год: график, кварталы, месяцы, бренды и товары года; выгрузка для Excel */
function Summary({ current }: { current: string }) {
  const [year, setYear] = useState(Number(current.slice(0, 4)))
  const [data, setData] = useState<Year | null>(null)
  const [progress, setProgress] = useState<string | null>(null)
  const reload = useCallback(() => api<Year>(`/finance/summary?year=${year}`).then(setData).catch(() => setData(null)), [year])
  useEffect(() => { setData(null); reload() }, [reload])
  const missing = data?.rows.filter((r) => !r.loaded || r.reload).map((r) => r.month) ?? []
  // Догружаем недостающие месяцы по одному — каждый из МойСклада около минуты
  const loadAll = async () => {
    for (const [i, m] of missing.entries()) {
      setProgress(`Загружаю ${monthTitle(m)} (${i + 1} из ${missing.length})…`)
      await api(`/finance/month/${m}`).catch(() => null)
      await reload()
    }
    setProgress(null)
  }
  const head = ["", "Заказов", "Продаж", "Выручка", "Маржа", "Маржа %", "Зарплаты (ФОТ)", "Расходы", "Прибыль", "Прибыль %"]
  const c = "pr-4 py-1.5"
  const cells = (r: SummaryRow) => (
    <>
      <td className={c}>{r.orders ?? "—"}</td><td className={c}>{r.docs}</td>
      <td className={`${c} font-medium`}>{rub(r.revenue)}</td><td className={c}>{rub(r.gross)}</td><td className={c}>{P(r.gross_pct ?? 0)}</td>
      <td className={c}>{rub(r.fot)}</td><td className={c}>{rub(r.expenses)}</td>
      <td className={`${c} font-medium ${(r.profit ?? 0) < 0 ? "text-ui-fg-error" : ""}`}>{rub(r.profit)}</td><td className={c}>{P(r.profit_pct ?? 0)}</td>
    </>
  )
  const span = head.length - 1
  const totalLine = (t: Total, strong?: boolean) => (
    <tr key={t.month} className={`whitespace-nowrap border-t border-ui-border-strong ${strong ? "bg-ui-bg-component font-semibold" : "bg-ui-bg-subtle font-medium"}`}>
      <td className={c}>{t.month}{t.months < t.of && <div className="text-xs font-normal text-ui-fg-muted">загружено {t.months} из {t.of} мес.</div>}</td>
      {t.loaded ? cells(t) : <td colSpan={span} className={`${c} text-ui-fg-muted`}>нет данных</td>}
    </tr>
  )
  const t = data?.total
  const loadedRows = data?.rows.filter((r) => r.loaded) ?? []
  return (
    <>
      <Container className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
        <div className="flex items-center gap-1">
          <IconButton size="small" variant="transparent" onClick={() => setYear(year - 1)}><ChevronLeft /></IconButton>
          <Text weight="plus" className="w-24 text-center">{year} год</Text>
          <IconButton size="small" variant="transparent" disabled={year >= Number(current.slice(0, 4))} onClick={() => setYear(year + 1)}><ChevronRight /></IconButton>
          <span className="ml-1"><Help>Итоги — только по загруженным месяцам. Текущий и прошлый месяц обновляются сами каждый час, остальные за 12 месяцев — каждую ночь; более ранние — кнопкой «Загрузить недостающие».</Help></span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {progress && <Text size="xsmall" className="text-ui-fg-muted">{progress}</Text>}
          {missing.length > 0 && <Button size="small" variant="secondary" isLoading={!!progress} onClick={loadAll}>Загрузить недостающие ({missing.length})</Button>}
          <Button size="small" variant="secondary" onClick={() => window.open(`/admin/salary/finance/summary?year=${year}&format=csv`, "_blank")}>Год в Excel</Button>
        </div>
      </Container>
      {!data && <Container className="px-6 py-4"><Text size="small" className="text-ui-fg-muted">Загружаю…</Text></Container>}
      {data && t && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
            <Stat label="Заказов" value={t.orders ?? "—"} hint={t.orders_sum != null ? `на ${rub(t.orders_sum)}` : undefined} />
            <Stat label="Выручка" value={rub(t.revenue)} hint={`${t.docs ?? 0} продаж`} />
            <Stat label="Себестоимость" value={rub(t.cost)} />
            <Stat label="Маржа" value={rub(t.gross)} hint={`${P(t.gross_pct ?? 0)} от выручки`} />
            <Stat label="Зарплаты (ФОТ)" value={rub(t.fot)} />
            <Stat label="Расходы" value={rub(t.expenses)} />
            <Stat label="Прибыль" value={<span className={(t.profit ?? 0) < 0 ? "text-ui-fg-error" : ""}>{rub(t.profit)}</span>} hint={`${P(t.profit_pct ?? 0)} от выручки`} />
          </div>
          <Fold id="year-months" title="По месяцам и кварталам" sub={t.months < t.of ? `Загружено ${t.months} из ${t.of} мес.` : undefined}>
            <YearChart rows={data.rows} />
            <div className="grid grid-cols-1 gap-3 px-6 py-4 md:grid-cols-2 2xl:grid-cols-4">
              {data.quarters.map((q) => (
                <div key={q.q} className="rounded-lg border border-ui-border-base px-4 py-3">
                  <Text size="small" weight="plus">{q.q} квартал{q.months < q.of && <span className="font-normal text-ui-fg-muted"> · {q.months} из {q.of} мес.</span>}</Text>
                  {q.loaded ? (
                    <div className="mt-1 text-sm tabular-nums">
                      <Line label="Выручка" value={rub(q.revenue)} />
                      <Line label="Маржа" value={`${rub(q.gross)} · ${P(q.gross_pct ?? 0)}`} />
                      <Line label="Зарплаты и расходы" value={rub((q.fot ?? 0) + q.expenses)} />
                      <Line label="Прибыль" value={<span className={`font-medium ${(q.profit ?? 0) < 0 ? "text-ui-fg-error" : ""}`}>{rub(q.profit)} · {P(q.profit_pct ?? 0)}</span>} />
                    </div>
                  ) : <Text size="small" className="mt-1 text-ui-fg-muted">нет данных</Text>}
                </div>
              ))}
            </div>
            <div className="overflow-x-auto px-6 py-4">
              <table className="w-full text-sm tabular-nums">
                <thead className="text-left text-ui-fg-subtle"><tr>{head.map((h) => <th key={h} className="whitespace-nowrap py-1 pr-4 font-normal">{h}</th>)}</tr></thead>
                <tbody>{data.quarters.map((q) => (
                  <Fragment key={q.q}>
                    {data.rows.filter((r) => Math.ceil(Number(r.month.slice(5)) / 3) === q.q).map((r) => (
                      <tr key={r.month} className="whitespace-nowrap border-t border-ui-border-base">
                        <td className={`${c} capitalize`}>{monthTitle(r.month)}{r.closed && <Badge size="2xsmall" className="ml-1">закрыт</Badge>}</td>
                        {r.loaded ? cells(r) : <td colSpan={span} className={`${c} text-ui-fg-muted`}>нет данных{r.expenses ? ` · расходы ${rub(r.expenses)}` : ""}</td>}
                      </tr>
                    ))}
                    {totalLine(q)}
                  </Fragment>
                ))}
                {totalLine(t, true)}</tbody>
              </table>
            </div>
            {loadedRows.length > 0 && (
              <Sub title="Партнёрские продажи и возвраты по месяцам">
                <table className="w-full text-sm tabular-nums">
                  <thead><tr>{["", "Партнёрских продаж", "Доля партнёрских", "Маржа партнёрских", "Возвратов", "Возвраты", "Возвраты %"].map((h, i) => <th key={h} className={`${th} ${i ? "text-right" : ""}`}>{h}</th>)}</tr></thead>
                  <tbody>{[...loadedRows, t].map((r) => (
                    <tr key={r.month} className={`whitespace-nowrap border-t border-ui-border-base ${r === t ? "font-medium" : ""}`}>
                      <td className={`${td} capitalize`}>{r === t ? `${year} год` : monthTitle(r.month)}</td>
                      <td className={`${td} text-right`}>{r.partner_docs}</td>
                      <td className={`${td} text-right`}>{P(r.partner_share ?? 0)}</td>
                      <td className={`${td} text-right`}>{P(r.partner_margin_pct ?? 0)}</td>
                      <td className={`${td} text-right`}>{r.return_docs}</td>
                      <td className={`${td} text-right`}>{rub(r.returns)}</td>
                      <td className={`${td} text-right`}>{P(r.return_pct ?? 0)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </Sub>
            )}
          </Fold>
          <BrandsTable title={`Бренды за ${year}`} rows={data.brands} total={t.revenue ?? 0} />
          {data.top_revenue.length > 0 && <Products title={`Товары за ${year}`} byRevenue={data.top_revenue} byQty={data.top_qty} partial={new Set()} />}
        </>
      )}
    </>
  )
}

type PreorderRow = {
  month: string; orders: number | null; orders_sum: number | null; shipped: number | null; unshipped: number | null; prepaid?: number | null
  docs: number | null; items: number | null; revenue: number | null; cost: number | null; margin_pct: number | null; share: number | null; waiting?: Waiting[]
}
type PreorderData = {
  since: string | null
  stale?: number
  total: { orders: number; orders_sum: number; shipped: number; unshipped: number; prepaid?: number; docs: number; items: number; revenue: number; cost: number; margin: number; margin_pct: number }
  rows: PreorderRow[]
  products: Product[]
  open: (Orders["open"][number] & { month: string })[]
  waiting?: Waiting[]
}

/** Товары, которые ждут отгрузки: штук, сумма, заказы со ссылками на МойСклад */
function WaitingTable({ rows }: { rows: Waiting[] }) {
  return (
    <table className="w-full text-sm tabular-nums">
      <thead><tr>{["Товар", "Ждут, шт.", "На сумму", "Заказы"].map((h, i) => <th key={h} className={`${th} ${i === 1 || i === 2 ? "text-right" : ""}`}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((w) => (
        <tr key={w.id || w.name} className="border-t border-ui-border-base">
          <td className={`${td} min-w-[240px] font-medium`}>{w.name}</td>
          <td className={`${td} text-right`}>{w.qty}</td>
          <td className={`${td} whitespace-nowrap text-right`}>{rub(w.sum)}</td>
          <td className={td}><span className="flex flex-wrap gap-x-2 gap-y-0.5">{w.orders.map((o) => <a key={o.id} className="whitespace-nowrap text-ui-fg-interactive hover:underline" href={MS_ORDER(o.id)} target="_blank" rel="noreferrer">№ {o.name}</a>)}</span></td>
        </tr>
      ))}</tbody>
    </table>
  )
}

const PRE_HEAD = ["Месяц", "Заказов", "Сумма заказов", "Отгружено", "Ждут отгрузки", "Оплачено, не отгружено", "Выручка отгрузок", "Маржа %"]

/** Строка месяца в сводке предзаказов; по клику — товары, которые из заказов этого месяца ещё не отгружены */
function PreorderMonth({ r }: { r: PreorderRow }) {
  const [open, setOpen] = useState(false)
  const can = !!r.waiting?.length
  const c = "pr-4 py-1.5"
  const money = (v: number | null | undefined) => (v ? rub(v) : "—")
  return (
    <>
      <tr className={`whitespace-nowrap border-t border-ui-border-base ${can ? "cursor-pointer hover:bg-ui-bg-base-hover" : ""}`} onClick={() => can && setOpen(!open)}>
        <td className={`${c} capitalize`}>
          <span className="flex items-center gap-1">
            {can ? <ChevronRight className={`shrink-0 text-ui-fg-muted transition-transform ${open ? "rotate-90" : ""}`} /> : <span className="w-[15px]" />}
            {monthTitle(r.month)}
          </span>
        </td>
        <td className={c}>{r.orders ?? "—"}</td><td className={c}>{money(r.orders_sum)}</td>
        <td className={c}>{money(r.shipped)}</td><td className={`${c} font-medium`}>{money(r.unshipped)}</td><td className={c}>{money(r.prepaid)}</td>
        <td className={c}>{r.revenue == null ? <span className="text-ui-fg-muted">пересчитается</span> : money(r.revenue)}</td>
        <td className={c}>{!r.revenue ? "—" : r.cost ? P(r.margin_pct ?? 0) : <Badge size="2xsmall" color="grey">нет себестоимости</Badge>}</td>
      </tr>
      {open && can && (
        <tr className="bg-ui-bg-subtle">
          <td colSpan={PRE_HEAD.length} className="px-6 py-3">
            <Text size="small" weight="plus" className="mb-1">Из заказов за {monthTitle(r.month).toLowerCase()} ещё не отгружено {r.waiting!.reduce((a, w) => a + w.qty, 0)} шт.</Text>
            <WaitingTable rows={r.waiting!} />
          </td>
        </tr>
      )}
    </>
  )
}

/** Предзаказы за всё время — по заказам-предзаказам: заказано, отгружено, ждёт отгрузки, оплачено; выручка и маржа отгрузок */
function Preorders() {
  const [d, setD] = useState<PreorderData | null | "loading">("loading")
  useEffect(() => { api<PreorderData>("/finance/preorders").then(setD).catch(() => setD(null)) }, [])
  if (d === "loading") return <Container className="px-6 py-4"><Text size="small" className="text-ui-fg-muted">Загружаю предзаказы… Если какие-то заказы надо перечитать из МойСклада, это займёт до минуты.</Text></Container>
  if (!d || !d.rows.length) return <Container className="px-6 py-4"><Text size="small" className="text-ui-fg-muted">Пока нет данных — откройте хотя бы один месяц на вкладке «Месяц».</Text></Container>
  const t = d.total
  const rows = d.rows.filter((r) => r.orders || r.docs)
  const empty = d.rows.length - rows.length
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Заказов-предзаказов" value={t.orders} hint={`на ${rub(t.orders_sum)}`} />
        <Stat label="Отгружено" value={rub(t.shipped)} hint={`${P(t.orders_sum ? Math.round((t.shipped / t.orders_sum) * 1000) / 10 : 0)} от заказанного`} />
        <Stat label="Ждут отгрузки" value={rub(t.unshipped)} hint={`${d.open.length} заказов`} />
        <Stat label="Оплачено, не отгружено" value={rub(t.prepaid ?? 0)} hint="деньги покупателей уже у вас" />
        <Stat label="Выручка отгрузок" value={rub(t.revenue)} hint={`${t.items} шт.`} />
        <Stat label="Маржа отгрузок" value={rub(t.margin)} hint={t.cost ? P(t.margin_pct) : "нет себестоимости"} />
      </div>
      <Fold id="preorders" title="По месяцам" sub={`С ${monthGen(d.since!)}. Нажмите на месяц со стрелкой — откроется, что из его заказов ещё не отгружено.`}
        help={<>Предзаказ — заказ, который хоть раз был со статусом «Предзаказ» или с товаром, у которого стояла отметка «Предзаказ» на сайте. Отметку потом можно снять — заказ останется предзаказом.<br /><br />Колонки до «Оплачено» — по месяцу, когда создан заказ (суммы — на сейчас). «Выручка отгрузок» и маржа — отгрузки по заказам-предзаказам в этом месяце, как в «Прибылях и убытках».</>}>
        <div className="overflow-x-auto px-6 py-4">
          <table className="w-full text-sm tabular-nums">
            <thead className="text-left text-ui-fg-subtle"><tr>{PRE_HEAD.map((h) => <th key={h} className="whitespace-nowrap py-1 pr-4 font-normal">{h}</th>)}</tr></thead>
            <tbody>{rows.map((r) => <PreorderMonth key={r.month} r={r} />)}</tbody>
          </table>
          {(empty > 0 || !!d.stale) && (
            <Text size="xsmall" className="mt-2 text-ui-fg-muted">
              {empty > 0 && `Месяцы без предзаказов скрыты (${empty}). `}
              {!!d.stale && "«Пересчитается» — месяц посчитан по старым правилам; обновится ночью или при открытии месяца."}
            </Text>
          )}
        </div>
        {d.open.length > 0 && <Sub title={`Ждут отгрузки — по заказам (${d.open.length})`}><OrderList rows={d.open} withYear /></Sub>}
        {!!d.waiting?.length && <Sub title={`Ждут отгрузки — по товарам (${d.waiting.length} товаров, ${d.waiting.reduce((a, w) => a + w.qty, 0)} шт.)`}><WaitingTable rows={d.waiting} /></Sub>}
      </Fold>
      {d.products.length > 0 && <Products title="Отгружено по предзаказам — товары" sub="Отгрузки по заказам-предзаказам минус возвраты." byRevenue={d.products} byQty={[...d.products].sort((a, b) => b.qty - a.qty)} partial={new Set()} />}
    </>
  )
}
