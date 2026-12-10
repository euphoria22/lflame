import { ChevronLeft, ChevronRight, Trash } from "@medusajs/icons"
import { Badge, Button, Container, Heading, IconButton, Input, Text, toast } from "@medusajs/ui"
import { Fragment, ReactNode, useCallback, useEffect, useState } from "react"
import { api, Line, monthTitle, num, rub, SALE_TYPES, SaleType, selectCls, shiftMonth, Stat, TYPE_LABEL } from "./common"

/** «Финансы» — внутренний учёт владельца по месяцам. Сотрудникам не показывается (сервер отдаёт только владельцу) */

type TypeRow = {
  docs: number; items: number; revenue: number; cost: number; margin: number; margin_pct: number; avg_check: number
  gross: number; returns: number; return_docs: number; return_items: number; return_pct: number
}
type Channel = TypeRow & { name: string; type: SaleType }
type Product = { id?: string; name: string; brand: string; qty: number; revenue: number; cost: number; margin_pct?: number }
type Expense = { id: string; title: string; category: string; amount: number; recurring: boolean; skipped: boolean }
type Recurring = { id: string; title: string; category: string; amount: number; from: string; to?: string }
type Report = {
  month: string; fetched_at: string; salary_closed: boolean
  sales: {
    by_type: Record<SaleType, TypeRow>; total: TypeRow; channels: Channel[]
    returned_products: Product[]; returned_brands: { name: string; sum: number }[]
    partner_share: { docs: number; revenue: number }
    preorder: { docs: number; items: number; revenue: number; cost: number; margin: number; margin_pct: number; share: number; approx: boolean }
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
type OrderGroup = { docs: number; sum: number; shipped: number; unshipped: number }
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

/** Раздел, который можно свернуть; свёрнутые разделы запоминаются в браузере */
function Fold({ id, title, sub, extra, children, inner }: { id: string; title: ReactNode; sub?: ReactNode; extra?: ReactNode; children: ReactNode; inner?: boolean }) {
  const key = `fin-fold:${id}`
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(key) !== "0" } catch { return true } })
  const toggle = () => {
    setOpen(!open)
    try { localStorage.setItem(key, open ? "0" : "1") } catch { /* без хранилища — просто не запоминаем */ }
  }
  return (
    <Container className={`min-w-0 overflow-hidden p-0 ${open ? "divide-y" : ""} ${inner ? "shadow-none" : ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-4">
        <button type="button" onClick={toggle} className="flex min-w-0 flex-1 items-start gap-2 text-left">
          <ChevronRight className={`mt-0.5 shrink-0 text-ui-fg-muted transition-transform ${open ? "rotate-90" : ""}`} />
          <span className="min-w-0">
            <Heading level="h2">{title}</Heading>
            {sub && open && <Text size="small" className="text-ui-fg-subtle">{sub}</Text>}
          </span>
        </button>
        {extra && open && <div className="flex flex-wrap items-center gap-2">{extra}</div>}
      </div>
      {open && children}
    </Container>
  )
}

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
    <div className="flex min-w-0 flex-col gap-4">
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
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
            <Stat label="Заказов" value={data.orders ? data.orders.total.docs : "—"} hint={data.orders ? `на ${rub(data.orders.total.sum)}, не отгружено ${rub(data.orders.total.unshipped)}` : "заказы не загрузились"} />
            <Stat label="Выручка (отгружено)" value={rub(data.pnl.revenue)} hint={`${s.total.docs} продаж, ${s.total.items} шт.${data.pnl.services ? ` · в т. ч. доставка ${rub(data.pnl.services)}` : ""}`} />
            <Stat label="Себестоимость" value={rub(data.pnl.cost)} />
            <Stat label="Валовая маржа" value={rub(data.pnl.gross)} hint={`${P(data.pnl.gross_pct)} от выручки`} />
            <Stat label="ФОТ" value={rub(data.pnl.fot)} hint={`${P(data.pnl.fot_pct)}${data.salary_closed ? " · месяц закрыт" : " · по текущему расчёту"}`} />
            <Stat label="Расходы" value={rub(data.pnl.expenses)} hint={P(data.pnl.expenses_pct)} />
            <Stat label="Прибыль" value={<span className={data.pnl.profit < 0 ? "text-ui-fg-error" : ""}>{rub(data.pnl.profit)}</span>} hint={`${P(data.pnl.profit_pct)} от выручки`} />
          </div>
          {data.partial_cost.length > 0 && <PartialCost rows={data.partial_cost} checked={data.zero_checked_at} />}
          {s.buyprice_products?.length > 0 && <BuyPriceList rows={s.buyprice_products} />}
          {s.no_cost_products.length > 0 && <NoCost rows={s.no_cost_products} items={s.no_cost_items} onSaved={() => load(true)} />}

          <Fold id="types" title="Продажи по типам" sub={<>Как в МойСкладе «Прибыли и убытки»: календарный месяц, возврат — в месяц, когда оформлен; доставка — в выручке сверху (в таблице только товары). Обновлено {new Date(data.fetched_at).toLocaleString("ru-RU")}.</>}>
            <div className="overflow-x-auto px-6 py-4">
              <SalesTable rows={[...SALE_TYPES.map((t) => ({ name: TYPE_LABEL[t], ...s.by_type[t] })), { name: "Итого", ...s.total }]} />
              <div className="mt-3 grid grid-cols-1 gap-x-8 md:grid-cols-2">
                <Line label="Доля партнёрских: продаж" value={P(s.partner_share.docs)} />
                <Line label="Доля партнёрских: выручки" value={P(s.partner_share.revenue)} />
                <Line label="Маржа на партнёрских заказах" value={`${rub(s.by_type.partner.margin)} · ${P(s.by_type.partner.margin_pct)}`} />
                <Line label="Маржа на своих продажах" value={`${rub(s.by_type.own.margin)} · ${P(s.by_type.own.margin_pct)}`} />
                <Line label="Предзаказы: продаж / штук" value={`${s.preorder.docs} / ${s.preorder.items}`} hint={s.preorder.approx ? "по нынешним отметкам «Предзаказ» — история за этот месяц не велась, приблизительно" : "товары, у которых в этом месяце стояла отметка «Предзаказ»"} />
                <Line label="Предзаказы: выручка, маржа" value={`${rub(s.preorder.revenue)} · ${P(s.preorder.margin_pct)} · ${P(s.preorder.share)} выручки`} />
              </div>
            </div>
          </Fold>

          <Fold id="channels" title="По каналам" sub="«Магазин (касса)» — розничные чеки точки продаж, la:flamme — сайт.">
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

          <Fold id="brands" title="Бренды">
            <div className="overflow-x-auto px-6 py-4">
              <table className="w-full text-sm tabular-nums">
                <thead><tr>{["Бренд", "Выручка", "Себестоимость", "Валовая маржа", "Маржа %", "Свои", "Партнёрские", "Опт", "Доля"].map((h, i) => <th key={h} className={`${th} ${i ? "text-right" : ""}`}>{h}</th>)}</tr></thead>
                <tbody>{data.brands.map((b) => (
                  <tr key={b.name} className="whitespace-nowrap border-t border-ui-border-base">
                    <td className={`${td} font-medium`}>{b.name}</td>
                    <td className={`${td} text-right font-medium`}>{rub(b.revenue)}</td>
                    <td className={`${td} text-right text-ui-fg-subtle`}>{b.cost ? rub(b.cost) : "—"}</td>
                    <td className={`${td} text-right`}>{b.cost ? rub(b.margin) : "—"}</td>
                    <td className={`${td} text-right`}>{b.cost ? <Badge size="2xsmall" color={b.margin_pct >= 40 ? "green" : b.margin_pct >= 20 ? "orange" : "red"}>{P(b.margin_pct)}</Badge> : <Badge size="2xsmall" color="grey">нет себест.</Badge>}</td>
                    <td className={`${td} text-right text-ui-fg-subtle`}>{b.own ? rub(b.own) : "—"}</td>
                    <td className={`${td} text-right text-ui-fg-subtle`}>{b.partner ? rub(b.partner) : "—"}</td>
                    <td className={`${td} text-right text-ui-fg-subtle`}>{b.wholesale ? rub(b.wholesale) : "—"}</td>
                    <td className={`${td} text-right text-ui-fg-subtle`}>{P(data.pnl.goods ? Math.round((b.revenue / data.pnl.goods) * 1000) / 10 : 0)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </Fold>
        </>
      )}

      <Summary version={data?.fetched_at ?? ""} current={current} />
      <Preorders version={data?.fetched_at ?? ""} />
    </div>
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
  const color = pct >= 40 ? "green" : pct >= 20 ? "orange" : "red"
  return <span className="flex flex-col items-start gap-0.5"><Badge size="2xsmall" color={color}>{P(Math.round(pct * 10) / 10)}</Badge><span className="text-xs text-ui-fg-subtle">{rub(revenue - cost)}</span></span>
}

/** Товары месяца: одна таблица, переключатель «по выручке / по штукам» */
function Products({ byRevenue, byQty, partial, title = "Товары месяца", inner }: { byRevenue: Product[]; byQty: Product[]; partial: Set<string>; title?: string; inner?: boolean }) {
  const [mode, setMode] = useState<"revenue" | "qty">("revenue")
  const [all, setAll] = useState(false)
  const rows = mode === "revenue" ? byRevenue : byQty
  const shown = all ? rows : rows.slice(0, 10)
  return (
    <Fold id={`products:${title}`} title={title} sub="Продажи минус возвраты, все каналы." inner={inner} extra={
      <div className="flex rounded-md border border-ui-border-base p-0.5">
        {([["revenue", "По выручке"], ["qty", "По штукам"]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setMode(k)} className={`rounded px-3 py-1 text-sm ${mode === k ? "bg-ui-bg-base-pressed font-medium text-ui-fg-base" : "text-ui-fg-subtle"}`}>{l}</button>
        ))}
      </div>
    }>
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
              <td className={td}><MarginBadge revenue={p.revenue} cost={p.cost} />{p.id && partial.has(p.id) && <div className="mt-0.5 text-xs text-ui-fg-error">есть партия с ценой 0 — завышена</div>}</td>
            </tr>
          ))}</tbody>
        </table>
        {rows.length > 10 && <div className="py-3"><Button size="small" variant="transparent" onClick={() => setAll(!all)}>{all ? "Свернуть" : `Показать все ${rows.length}`}</Button></div>}
      </div>
    </Fold>
  )
}

/** Товары без себестоимости: раскрывающийся список; себестоимость можно вписать здесь (только для «Финансов») или в МС */
function NoCost({ rows, items, onSaved }: { rows: Report["sales"]["no_cost_products"]; items: number; onSaved: () => void }) {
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
  const isMsId = (id: string) => /^[0-9a-f-]{36}$/.test(id)
  const [open, setOpen] = useState(false)
  return (
    <Container className="p-0">
      <details className="group" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-6 py-4">
          <span className="flex flex-col">
            <Text weight="plus" className="text-ui-fg-error">Нет себестоимости: {rows.length} товаров, {items} шт.</Text>
            <Text size="small" className="text-ui-fg-subtle">Маржа по ним считается как 100 % и завышает итог. Нажмите, чтобы открыть список и проставить.</Text>
          </span>
          <ChevronRight className="shrink-0 transition-transform group-open:rotate-90" />
        </summary>
        <div className="border-t border-ui-border-base px-6 py-4">
          <Text size="small" className="mb-3 text-ui-fg-subtle">
            Себестоимость МойСклад считает по оприходованиям и приёмкам. Справа — документы с этим товаром: красные — где цена 0 ₽, их и нужно исправить в МойСкладе (потом нажмите «Обновить продажи из МС»). Или впишите себестоимость за 1 шт. здесь — она учтётся только в «Финансах», в МойСклад ничего не записывается.
          </Text>
          <div className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead><tr><th className={th}>Товар</th><th className={`${th} text-right`}>Штук</th><th className={`${th} text-right`}>Выручка</th><th className={th}>Себестоимость за 1 шт., ₽</th><th className={th}>Оприходования и приёмки в МС</th></tr></thead>
              <tbody>{rows.map((p) => (
                <tr key={p.id} className="border-t border-ui-border-base">
                  <td className={`${td} min-w-[260px]`}><div className="font-medium">{p.name}</div><div className="text-xs text-ui-fg-subtle">{p.brand}</div></td>
                  <td className={`${td} text-right`}>{p.qty}</td>
                  <td className={`${td} whitespace-nowrap text-right`}>{rub(p.revenue)}</td>
                  <td className={td}><Input size="small" className="w-32" inputMode="decimal" placeholder={p.qty ? `цена ≈ ${rub(p.revenue / p.qty)}` : ""} value={vals[p.id] ?? ""} onChange={(e) => setVals({ ...vals, [p.id]: e.target.value })} /></td>
                  <td className={td}>{isMsId(p.id) && open ? <Receipts id={p.id} /> : null}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <div className="mt-3"><Button size="small" isLoading={saving} disabled={!Object.values(vals).some((v) => v.trim())} onClick={save}>Сохранить и пересчитать</Button></div>
        </div>
      </details>
    </Container>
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
    <Container className="p-0">
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-6 py-4">
          <span className="flex flex-col">
            <Text weight="plus" className="text-ui-fg-error">Маржа завышена: у {rows.length} товаров в одной из партий нет себестоимости</Text>
            <Text size="small" className="text-ui-fg-subtle">МойСклад усредняет себестоимость по партиям, партия с ценой 0 её занижает. Нажмите, чтобы открыть товары и документы.</Text>
          </span>
          <ChevronRight className="shrink-0 transition-transform group-open:rotate-90" />
        </summary>
        <div className="overflow-x-auto border-t border-ui-border-base px-6 py-4">
          <table className="w-full text-sm tabular-nums">
            <thead><tr><th className={th}>Товар</th><th className={`${th} text-right`}>Штук</th><th className={`${th} text-right`}>Выручка</th><th className={th}>Маржа сейчас</th><th className={th}>Партии с ценой 0 — исправить в МС</th></tr></thead>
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
          {checked && <Text size="xsmall" className="mt-3 text-ui-fg-muted">Партии проверены {new Date(checked).toLocaleString("ru-RU")}. Проверка — каждую ночь и по кнопке «Обновить продажи из МС» (не чаще раза в 6 часов). После исправления в МС нажмите «Обновить».</Text>}
        </div>
      </details>
    </Container>
  )
}

/** Товары, у которых себестоимость взята из закупочной цены в карточке (их нет в отчёте МС «Прибыльность») */
function BuyPriceList({ rows }: { rows: Report["sales"]["buyprice_products"] }) {
  const foreign = rows.filter((r) => r.currency !== "RUB").length
  return (
    <Container className="p-0">
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-6 py-4">
          <span className="flex flex-col">
            <Text weight="plus">Себестоимость по закупочной цене из карточки: {rows.length} товаров{foreign ? `, из них в валюте — ${foreign}` : ""}</Text>
            <Text size="small" className="text-ui-fg-subtle">Этих товаров нет в приёмках и оприходованиях за месяц, поэтому взята закупочная цена из карточки товара в МС. Цена в валюте переведена в рубли по курсу из справочника валют МС на сегодня.</Text>
          </span>
          <ChevronRight className="shrink-0 transition-transform group-open:rotate-90" />
        </summary>
        <div className="overflow-x-auto border-t border-ui-border-base px-6 py-4">
          <table className="w-full text-sm tabular-nums">
            <thead><tr><th className={th}>Товар</th><th className={`${th} text-right`}>Продано, шт.</th><th className={`${th} text-right`}>Закупочная цена</th><th className={`${th} text-right`}>В рублях за шт.</th><th className={th} /></tr></thead>
            <tbody>{rows.map((p) => (
              <tr key={p.id} className="border-t border-ui-border-base">
                <td className={`${td} min-w-[240px]`}><div className="font-medium">{p.name}</div><div className="text-xs text-ui-fg-subtle">{p.brand}</div></td>
                <td className={`${td} text-right`}>{p.qty}</td>
                <td className={`${td} whitespace-nowrap text-right`}>{p.currency === "RUB" ? rub(p.price) : <Badge size="2xsmall" color="blue">{num(p.price)} {p.currency}</Badge>}</td>
                <td className={`${td} whitespace-nowrap text-right`}>{rub(p.rub)}</td>
                <td className={td}>{/^[0-9a-f-]{36}$/.test(p.id) && <a className="text-ui-fg-interactive hover:underline" href={`https://online.moysklad.ru/app/#good/edit?id=${p.id}`} target="_blank" rel="noreferrer">карточка</a>}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </details>
    </Container>
  )
}

type Receipt = { type: string; id: string; name: string; moment: string; price: number; currency?: string; price_rub?: number; quantity: number; url: string }
// Запросы к МС по одному товару за раз — чтобы не упереться в лимиты МС
let queue: Promise<unknown> = Promise.resolve()
const queued = <T,>(f: () => Promise<T>): Promise<T> => {
  const p = queue.then(f, f)
  queue = p.catch(() => null)
  return p
}

/** Документы поступления товара в МС; нулевая цена — красным */
function Receipts({ id }: { id: string }) {
  const [list, setList] = useState<Receipt[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    queued(() => api<{ receipts: Receipt[] }>(`/finance/receipts/${id}`)).then((d) => setList(d.receipts)).catch((e) => setError(e.message))
  }, [id])
  const card = <a className="text-ui-fg-interactive hover:underline" href={`https://online.moysklad.ru/app/#good/edit?id=${id}`} target="_blank" rel="noreferrer">карточка товара</a>
  if (error) return <Text size="xsmall" className="text-ui-fg-error">{error} · {card}</Text>
  if (!list) return <Text size="xsmall" className="text-ui-fg-muted">ищу в МойСкладе…</Text>
  if (!list.length) return <Text size="xsmall" className="text-ui-fg-subtle">Нет оприходований и приёмок — товар продан без поступления. Оприходуйте его с ценой или поставьте закупочную цену: {card}</Text>
  return (
    <div className="flex flex-col gap-1">
      {list.map((r, i) => (
        <a key={r.id + i} href={r.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-sm hover:underline">
          <span className={r.price ? "text-ui-fg-subtle" : "font-medium text-ui-fg-error"}>{r.name}</span>
          <span className="text-xs text-ui-fg-muted">{r.moment.slice(8, 10)}.{r.moment.slice(5, 7)}.{r.moment.slice(2, 4)} · {r.quantity} шт. · {!r.price ? "цена 0" : r.currency && r.currency !== "RUB" ? `${num(r.price)} ${r.currency} за шт. ≈ ${rub(r.price_rub)} по курсу документа` : `${rub(r.price)} за шт.`}</span>
        </a>
      ))}
    </div>
  )
}

/** Заказы покупателей из МС: созданные в месяце, отгружено / не отгружено на сейчас */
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
    <Fold id="orders" title="Заказы покупателей" sub="Заказы из МойСклада, созданные в этом месяце. «Не отгружено» — на сейчас: принятые, ожидающие, предзаказы. Отменённые (статус «Отменён», «Отказ») в суммы не входят. На зарплату не влияет.">
      <div className="grid grid-cols-2 gap-3 px-6 py-4 md:grid-cols-5">
        <Stat label="Заказов" value={o.total.docs} hint={rub(o.total.sum)} />
        <Stat label="Отгружено" value={rub(o.total.shipped)} hint={P(o.total.sum ? Math.round((o.total.shipped / o.total.sum) * 1000) / 10 : 0)} />
        <Stat label="Не отгружено" value={rub(o.total.unshipped)} hint={`${o.open.length} заказов`} />
        <Stat label="С предзаказом" value={o.preorder.docs} hint={`${rub(o.preorder.sum)}, не отгружено ${rub(o.preorder.unshipped)}`} />
        <Stat label="Отменено" value={o.cancelled.docs} hint={rub(o.cancelled.sum)} />
      </div>
      <div className="grid grid-cols-1 gap-6 px-6 py-4 xl:grid-cols-2">
        <div className="overflow-x-auto"><Text size="small" weight="plus" className="mb-1">По статусам</Text>{table(o.by_state.map((x) => ({ ...x, muted: x.cancelled, sub: x.cancelled ? "отменённые — не в итогах" : undefined })))}</div>
        <div className="overflow-x-auto"><Text size="small" weight="plus" className="mb-1">По каналам</Text>{table(o.by_channel.map((x) => ({ ...x, sub: TYPE_LABEL[x.type] })))}</div>
      </div>
      {o.open.length > 0 && (
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between px-6 py-4">
            <Text weight="plus">Неотгруженные заказы ({o.open.length})</Text>
            <ChevronRight className="transition-transform group-open:rotate-90" />
          </summary>
          <div className="overflow-x-auto px-6 pb-4">
            <table className="w-full text-sm tabular-nums">
              <thead><tr>{["Заказ", "Дата", "Канал", "Статус", "Сумма", "Отгружено", "Оплачено"].map((h, i) => <th key={h} className={`${th} ${i > 3 ? "text-right" : ""}`}>{h}</th>)}</tr></thead>
              <tbody>{o.open.map((x) => (
                <tr key={x.name + x.moment} className="border-t border-ui-border-base">
                  <td className={td}>{x.id ? <a className="text-ui-fg-interactive hover:underline" href={`https://online.moysklad.ru/app/#customerorder/edit?id=${x.id}`} target="_blank" rel="noreferrer">№ {x.name}</a> : <>№ {x.name}</>}{x.preorder && <Badge size="2xsmall" color="purple" className="ml-2">предзаказ</Badge>}</td>
                  <td className={`${td} whitespace-nowrap`}>{x.moment.slice(8, 10)}.{x.moment.slice(5, 7)}</td>
                  <td className={td}>{x.channel}</td>
                  <td className={td}>{x.state}</td>
                  <td className={`${td} whitespace-nowrap text-right`}>{rub(x.sum)}</td>
                  <td className={`${td} whitespace-nowrap text-right`}>{x.shipped ? rub(x.shipped) : "—"}</td>
                  <td className={`${td} whitespace-nowrap text-right`}>{x.payed ? rub(x.payed) : "—"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </details>
      )}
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
    <Fold id="expenses" title="Расходы" sub={`Итого ${rub(data.pnl.expenses)}. Постоянные (аренда, интернет…) повторяются каждый месяц сами; разовые — только в этом месяце.`}>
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

/** Свод за календарный год: месяцы, кварталы, итог года, бренды и товары года; выгрузка для Excel или для анализа */
function Summary({ version, current }: { version: string; current: string }) {
  const [year, setYear] = useState(Number(current.slice(0, 4)))
  const [data, setData] = useState<Year | null>(null)
  const [progress, setProgress] = useState<string | null>(null)
  const reload = useCallback(() => api<Year>(`/finance/summary?year=${year}`).then(setData).catch(() => setData(null)), [year])
  useEffect(() => { reload() }, [reload, version])
  const missing = data?.rows.filter((r) => !r.loaded || r.reload).map((r) => r.month) ?? []
  // Догружаем недостающие месяцы по одному — каждый из МС около минуты
  const loadAll = async () => {
    for (const [i, m] of missing.entries()) {
      setProgress(`Загружаю ${monthTitle(m)} (${i + 1} из ${missing.length})…`)
      await api(`/finance/month/${m}`).catch(() => null)
      await reload()
    }
    setProgress(null)
  }
  const head = ["", "Заказов", "Не отгружено", "Предзаказов", "Продаж", "Выручка", "Маржа", "Маржа %", "Партнёрских", "Доля партн.", "Маржа партн.", "Возвратов", "Возвраты", "ФОТ", "Расходы", "Прибыль", "Прибыль %"]
  const c = "pr-4 py-1.5"
  const cells = (r: SummaryRow) => (
    <>
      <td className={c}>{r.orders ?? "—"}</td><td className={c}>{r.orders_unshipped != null ? rub(r.orders_unshipped) : "—"}</td><td className={c}>{r.preorders ?? "—"}</td>
      <td className={c}>{r.docs}</td><td className={`${c} font-medium`}>{rub(r.revenue)}</td><td className={c}>{rub(r.gross)}</td><td className={c}>{P(r.gross_pct ?? 0)}</td>
      <td className={c}>{r.partner_docs}</td><td className={c}>{P(r.partner_share ?? 0)}</td><td className={c}>{P(r.partner_margin_pct ?? 0)}</td>
      <td className={c}>{r.return_docs}</td><td className={c}>{rub(r.returns)} · {P(r.return_pct ?? 0)}</td>
      <td className={c}>{rub(r.fot)}</td><td className={c}>{rub(r.expenses)}</td>
      <td className={`${c} font-medium ${(r.profit ?? 0) < 0 ? "text-ui-fg-error" : ""}`}>{rub(r.profit)}</td><td className={c}>{P(r.profit_pct ?? 0)}</td>
    </>
  )
  const totalLine = (t: Total, strong?: boolean) => (
    <tr key={t.month} className={`whitespace-nowrap border-t border-ui-border-strong ${strong ? "bg-ui-bg-component font-semibold" : "bg-ui-bg-subtle font-medium"}`}>
      <td className={c}>{t.month}{t.months < t.of && <div className="text-xs font-normal text-ui-fg-muted">загружено {t.months} из {t.of} мес.</div>}</td>
      {t.loaded ? cells(t) : <td colSpan={16} className={`${c} text-ui-fg-muted`}>нет данных</td>}
    </tr>
  )
  const t = data?.total
  return (
    <Fold id="year" title={<span className="flex items-center gap-2">Итоги за {year}</span>} extra={
      <>
        <IconButton size="small" variant="transparent" onClick={() => setYear(year - 1)}><ChevronLeft /></IconButton>
        <Text weight="plus" className="w-12 text-center">{year}</Text>
        <IconButton size="small" variant="transparent" disabled={year >= Number(current.slice(0, 4))} onClick={() => setYear(year + 1)}><ChevronRight /></IconButton>
        {missing.length > 0 && <Button size="small" variant="secondary" isLoading={!!progress} onClick={loadAll}>Загрузить недостающие ({missing.length})</Button>}
        <Button size="small" variant="secondary" onClick={() => window.open(`/admin/salary/finance/summary?year=${year}&format=csv`, "_blank")}>Год в Excel</Button>
      </>
    }>
      <Text size="small" className="px-6 py-2 text-ui-fg-subtle">{progress ?? "По месяцам, кварталам и за год; итоги — только по загруженным месяцам. Текущий и прошлый месяц обновляются сами каждый час, остальные за 12 месяцев — каждую ночь; более ранние — кнопкой «Загрузить недостающие»."}</Text>
      {!data && <Text size="small" className="px-6 py-4 text-ui-fg-muted">Загружаю…</Text>}
      {data && t && (
        <>
          <div className="grid grid-cols-2 gap-3 px-6 py-4 md:grid-cols-4 xl:grid-cols-7">
            <Stat label={`Заказов за ${year}`} value={t.orders ?? "—"} hint={t.orders_sum != null ? rub(t.orders_sum) : undefined} />
            <Stat label="Выручка" value={rub(t.revenue)} hint={`${t.docs ?? 0} продаж`} />
            <Stat label="Себестоимость" value={rub(t.cost)} />
            <Stat label="Валовая маржа" value={rub(t.gross)} hint={`${P(t.gross_pct ?? 0)} от выручки`} />
            <Stat label="ФОТ" value={rub(t.fot)} />
            <Stat label="Расходы" value={rub(t.expenses)} />
            <Stat label="Прибыль" value={<span className={(t.profit ?? 0) < 0 ? "text-ui-fg-error" : ""}>{rub(t.profit)}</span>} hint={`${P(t.profit_pct ?? 0)} от выручки`} />
          </div>
          <div className="grid grid-cols-1 gap-3 px-6 py-4 md:grid-cols-2 2xl:grid-cols-4">
            {data.quarters.map((q) => (
              <div key={q.q} className="rounded-lg border border-ui-border-base px-4 py-3">
                <Text size="small" weight="plus">{q.q} квартал{q.months < q.of && <span className="font-normal text-ui-fg-muted"> · {q.months} из {q.of} мес.</span>}</Text>
                {q.loaded ? (
                  <div className="mt-1 text-sm tabular-nums">
                    <Line label="Выручка" value={rub(q.revenue)} />
                    <Line label="Маржа" value={`${rub(q.gross)} · ${P(q.gross_pct ?? 0)}`} />
                    <Line label="ФОТ + расходы" value={rub((q.fot ?? 0) + q.expenses)} />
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
                    <tr key={r.month} className={`whitespace-nowrap border-t border-ui-border-base ${r.month === current ? "text-ui-fg-base" : ""}`}>
                      <td className={`${c} capitalize`}>{monthTitle(r.month)}{r.closed && <Badge size="2xsmall" className="ml-1">закрыт</Badge>}</td>
                      {r.loaded ? cells(r) : <td colSpan={16} className={`${c} text-ui-fg-muted`}>нет данных{r.expenses ? ` · расходы ${rub(r.expenses)}` : ""}</td>}
                    </tr>
                  ))}
                  {totalLine(q)}
                </Fragment>
              ))}
              {totalLine(t, true)}</tbody>
            </table>
          </div>
          {data.brands.length > 0 && (
            <div className="overflow-x-auto px-6 py-4">
              <Text size="small" weight="plus" className="mb-1">Бренды за {year}</Text>
              <table className="w-full text-sm tabular-nums">
                <thead><tr>{["Бренд", "Выручка", "Себестоимость", "Валовая маржа", "Маржа %", "Доля"].map((h, i) => <th key={h} className={`${th} ${i ? "text-right" : ""}`}>{h}</th>)}</tr></thead>
                <tbody>{data.brands.map((b) => (
                  <tr key={b.name} className="whitespace-nowrap border-t border-ui-border-base">
                    <td className={`${td} font-medium`}>{b.name}</td>
                    <td className={`${td} text-right font-medium`}>{rub(b.revenue)}</td>
                    <td className={`${td} text-right text-ui-fg-subtle`}>{b.cost ? rub(b.cost) : "—"}</td>
                    <td className={`${td} text-right`}>{b.cost ? rub(b.margin) : "—"}</td>
                    <td className={`${td} text-right`}>{b.cost ? <Badge size="2xsmall" color={b.margin_pct >= 40 ? "green" : b.margin_pct >= 20 ? "orange" : "red"}>{P(b.margin_pct)}</Badge> : <Badge size="2xsmall" color="grey">нет себест.</Badge>}</td>
                    <td className={`${td} text-right text-ui-fg-subtle`}>{P(t.revenue ? Math.round((b.revenue / t.revenue) * 1000) / 10 : 0)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </>
      )}
      {data && data.top_revenue.length > 0 && <div className="p-4"><Products inner title={`Товары за ${year}`} byRevenue={data.top_revenue} byQty={data.top_qty} partial={new Set()} /></div>}
    </Fold>
  )
}

type PreorderData = {
  since: string | null
  total: { orders: number; orders_sum: number; shipped: number; unshipped: number; docs: number; items: number; revenue: number; cost: number; margin: number; margin_pct: number }
  rows: { month: string; orders: number | null; orders_sum: number | null; shipped: number | null; unshipped: number | null; docs: number; items: number; revenue: number; cost: number; margin_pct: number; share: number; waiting?: Waiting[] }[]
  products: Product[]
  open: (Orders["open"][number] & { month: string })[]
  waiting?: Waiting[]
}

const orderUrl = (id: string) => `https://online.moysklad.ru/app/#customerorder/edit?id=${id}`

/** Товары, которые ждут отгрузки: штук, сумма, заказы со ссылками на МС */
function WaitingTable({ rows }: { rows: Waiting[] }) {
  return (
    <table className="w-full text-sm tabular-nums">
      <thead><tr>{["Товар", "Ждут, шт.", "На сумму", "Заказы"].map((h, i) => <th key={h} className={`${th} ${i === 1 || i === 2 ? "text-right" : ""}`}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((w) => (
        <tr key={w.id || w.name} className="border-t border-ui-border-base">
          <td className={`${td} min-w-[240px] font-medium`}>{w.name}</td>
          <td className={`${td} text-right`}>{w.qty}</td>
          <td className={`${td} whitespace-nowrap text-right`}>{rub(w.sum)}</td>
          <td className={td}><span className="flex flex-wrap gap-x-2 gap-y-0.5">{w.orders.map((o) => <a key={o.id} className="whitespace-nowrap text-ui-fg-interactive hover:underline" href={orderUrl(o.id)} target="_blank" rel="noreferrer">№ {o.name}</a>)}</span></td>
        </tr>
      ))}</tbody>
    </table>
  )
}

/** Строка месяца в сводке предзаказов; по клику — товары, которые из заказов этого месяца ещё не отгружены */
function PreorderMonth({ r }: { r: PreorderData["rows"][number] }) {
  const [open, setOpen] = useState(false)
  const can = !!r.waiting?.length
  const c = "pr-4 py-1.5"
  return (
    <>
      <tr className={`whitespace-nowrap border-t border-ui-border-base ${can ? "cursor-pointer hover:bg-ui-bg-base-hover" : ""}`} onClick={() => can && setOpen(!open)}>
        <td className={`${c} capitalize`}>
          <span className="flex items-center gap-1">
            {can ? <ChevronRight className={`shrink-0 text-ui-fg-muted transition-transform ${open ? "rotate-90" : ""}`} /> : <span className="w-[15px]" />}
            {monthTitle(r.month)}
          </span>
        </td>
        <td className={c}>{r.orders ?? "—"}</td><td className={c}>{r.orders_sum != null ? rub(r.orders_sum) : "—"}</td>
        <td className={c}>{r.shipped != null ? rub(r.shipped) : "—"}</td><td className={`${c} font-medium`}>{r.unshipped ? rub(r.unshipped) : "—"}</td>
        <td className={c}>{r.docs}</td><td className={c}>{r.items}</td><td className={c}>{r.revenue ? rub(r.revenue) : "—"}</td>
        <td className={c}>{!r.revenue ? "—" : r.cost ? P(r.margin_pct) : <Badge size="2xsmall" color="grey">нет себест.</Badge>}</td><td className={c}>{r.revenue ? P(r.share) : "—"}</td>
      </tr>
      {open && can && (
        <tr className="bg-ui-bg-subtle">
          <td colSpan={10} className="px-6 py-3">
            <Text size="small" weight="plus" className="mb-1">Из заказов за {monthTitle(r.month).toLowerCase()} ещё не отгружено {r.waiting!.reduce((a, w) => a + w.qty, 0)} шт.</Text>
            <WaitingTable rows={r.waiting!} />
          </td>
        </tr>
      )}
    </>
  )
}

/** Предзаказы за всё время: заказы-предзаказы, продажи товаров-предзаказов, товары, неотгруженные сейчас */
function Preorders({ version }: { version: string }) {
  const [d, setD] = useState<PreorderData | null | "loading">("loading")
  useEffect(() => { api<PreorderData>("/finance/preorders").then(setD).catch(() => setD(null)) }, [version])
  if (d === "loading") return <Container className="px-6 py-4"><Text size="small" className="text-ui-fg-muted">Предзаказы за всё время: загружаю… Если какие-то заказы надо перечитать из МойСклада, это займёт до минуты.</Text></Container>
  if (!d || !d.rows.length) return null
  const t = d.total
  const rows = d.rows.filter((r) => r.orders || r.docs)
  const empty = d.rows.length - rows.length
  return (
    <Fold id="preorders" title="Предзаказы — за всё время" sub={`По всем загруженным месяцам (первый — ${monthTitle(d.since!).toLowerCase()}). Заказ-предзаказ — со статусом «Предзаказ» или с товаром, у которого стояла отметка «Предзаказ»; продажи — отгрузки таких товаров.`}>
      <div className="grid grid-cols-2 gap-3 px-6 py-4 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Заказов-предзаказов" value={t.orders} hint={rub(t.orders_sum)} />
        <Stat label="Отгружено" value={rub(t.shipped)} hint={P(t.orders_sum ? Math.round((t.shipped / t.orders_sum) * 1000) / 10 : 0)} />
        <Stat label="Ждут отгрузки" value={rub(t.unshipped)} hint={`${d.open.length} заказов`} />
        <Stat label="Продано товаров" value={`${t.items} шт.`} hint={`${t.docs} продаж`} />
        <Stat label="Выручка" value={rub(t.revenue)} />
        <Stat label="Маржа" value={rub(t.margin)} hint={P(t.margin_pct)} />
      </div>
      <div className="overflow-x-auto px-6 py-4">
        <table className="w-full text-sm tabular-nums">
          <thead className="text-left text-ui-fg-subtle"><tr>{["Месяц", "Заказов", "Сумма заказов", "Отгружено", "Не отгружено", "Продаж", "Штук", "Выручка", "Маржа %", "Доля выручки"].map((h) => <th key={h} className="whitespace-nowrap py-1 pr-4 font-normal">{h}</th>)}</tr></thead>
          <tbody>{rows.map((r) => <PreorderMonth key={r.month} r={r} />)}</tbody>
        </table>
        {empty > 0 && <Text size="xsmall" className="mt-2 text-ui-fg-muted">Месяцы без предзаказов скрыты ({empty}).</Text>}
        {rows.some((r) => r.waiting?.length) && <Text size="xsmall" className="mt-1 text-ui-fg-muted">Нажмите на месяц со стрелкой — откроются товары, которые из его заказов ещё не отгружены.</Text>}
      </div>
      {d.open.length > 0 && (
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between px-6 py-4">
            <Text weight="plus">Предзаказы, которые ждут отгрузки ({d.open.length})</Text>
            <ChevronRight className="transition-transform group-open:rotate-90" />
          </summary>
          <div className="overflow-x-auto px-6 pb-4">
            <table className="w-full text-sm tabular-nums">
              <thead><tr>{["Заказ", "Дата", "Канал", "Статус", "Сумма", "Отгружено", "Оплачено"].map((h, i) => <th key={h} className={`${th} ${i > 3 ? "text-right" : ""}`}>{h}</th>)}</tr></thead>
              <tbody>{d.open.map((x) => (
                <tr key={x.name + x.moment} className="border-t border-ui-border-base">
                  <td className={td}>{x.id ? <a className="text-ui-fg-interactive hover:underline" href={orderUrl(x.id)} target="_blank" rel="noreferrer">№ {x.name}</a> : <>№ {x.name}</>}</td>
                  <td className={`${td} whitespace-nowrap`}>{dmy(x.moment)}</td>
                  <td className={td}>{x.channel}</td>
                  <td className={td}>{x.state}</td>
                  <td className={`${td} whitespace-nowrap text-right`}>{rub(x.sum)}</td>
                  <td className={`${td} whitespace-nowrap text-right`}>{x.shipped ? rub(x.shipped) : "—"}</td>
                  <td className={`${td} whitespace-nowrap text-right`}>{x.payed ? rub(x.payed) : "—"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </details>
      )}
      {!!d.waiting?.length && (
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between px-6 py-4">
            <Text weight="plus">Что ждёт отгрузки — по товарам ({d.waiting.length} товаров, {d.waiting.reduce((a, w) => a + w.qty, 0)} шт.)</Text>
            <ChevronRight className="transition-transform group-open:rotate-90" />
          </summary>
          <div className="overflow-x-auto px-6 pb-4"><WaitingTable rows={d.waiting} /></div>
        </details>
      )}
      {d.products.length > 0 && <div className="p-4"><Products inner title="Товары-предзаказы" byRevenue={d.products} byQty={[...d.products].sort((a, b) => b.qty - a.qty)} partial={new Set()} /></div>}
    </Fold>
  )
}
