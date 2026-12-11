import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Badge, Button, Container, Heading, Input, Text, toast } from "@medusajs/ui"
import { useCallback, useEffect, useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { Help, num, rub, Segmented, stamp, store } from "../../lib/home/ui"

/** Отчёты по товару (ТЗ, п. 9.4): мёртвый остаток, продаваемость, ABC по брендам и категориям, размерная сетка. Данные МойСклад */

type Size = { size: string; stock: number; sold: number }
type Prod = { id: string; title: string; handle: string | null; thumbnail: string | null; brand: string; category: string; on_site: boolean; stock: number; stock_cost: number; stock_retail: number; days: number | null; sold: number; revenue: number; profit: number; returned: number; sell_through: number; sizes: Size[] }
type Group = { name: string; revenue: number; profit: number; sold: number; stock: number; stock_cost: number; products: number; share: number; sell_through: number; abc: "A" | "B" | "C" }
type Grid = { category: string; sold: number; stock: number; sizes: { size: string; sold: number; stock: number; sold_share: number; stock_share: number; sell_through: number }[] }
type Report = { days: number; built_at: string; totals: { revenue: number; profit: number; sold: number; stock: number; stock_cost: number; dead_cost: number; dead_count: number }; dead: Prod[]; products: Prod[]; brands: Group[]; categories: Group[]; sizes: Grid[] }

type Tab = "dead" | "sell" | "abc" | "sizes"

const Thumb = ({ src }: { src: string | null }) => (src ? <img src={src} alt="" className="h-10 w-8 shrink-0 rounded object-cover" /> : <div className="h-10 w-8 shrink-0 rounded bg-ui-bg-component" />)

function Name({ p }: { p: Prod }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Thumb src={p.thumbnail} />
      <div className="min-w-0">
        {p.on_site ? <Link to={`/products/${p.id}`} className="block truncate text-sm text-ui-fg-base hover:underline">{p.title}</Link> : <Text size="small" className="truncate">{p.title}</Text>}
        <Text size="xsmall" className="truncate text-ui-fg-muted">{p.brand} · {p.category}{p.on_site ? "" : " · нет на сайте"}</Text>
      </div>
    </div>
  )
}

const stCls = (v: number) => (v >= 60 ? "text-ui-tag-green-text" : v >= 30 ? "text-ui-fg-base" : "text-ui-tag-red-text")

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-ui-border-base bg-ui-bg-base px-4 py-3">
      <Text size="xsmall" className="text-ui-fg-muted">{label}</Text>
      <Text size="large" weight="plus">{value}</Text>
      {hint && <Text size="xsmall" className="text-ui-fg-subtle">{hint}</Text>}
    </div>
  )
}

const sizesLine = (s: Size[], key: "stock" | "sold") => s.filter((x) => x[key] > 0).map((x) => `${x.size}${x[key] > 1 ? `×${x[key]}` : ""}`).join(" ") || "—"

function Dead({ r }: { r: Report }) {
  const [q, setQ] = useState("")
  const rows = r.dead.filter((p) => !q || `${p.title} ${p.brand} ${p.category}`.toLowerCase().includes(q.toLowerCase()))
  return (
    <Container className="p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ui-border-base px-5 py-3">
        <div>
          <Heading level="h2">Мёртвый остаток <Help>Есть на складе, но за {r.days} дней не продано ни одной штуки (ни на сайте, ни в магазине) и лежит не меньше этого срока. Сверху — где заморожено больше денег по себестоимости. Что делать: скидка, аутлет, перенос на витрину, возврат поставщику.</Help></Heading>
          <Text size="small" className="text-ui-fg-subtle">{num(r.totals.dead_count)} товаров · заморожено {rub(r.totals.dead_cost)} по себестоимости</Text>
        </div>
        <Input className="w-56" placeholder="Поиск" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead><tr className="border-b border-ui-border-base text-left text-xs text-ui-fg-subtle"><th className="px-5 py-2 font-normal">Товар</th><th className="px-2 font-normal">Размеры на складе</th><th className="px-2 text-right font-normal">Шт.</th><th className="px-2 text-right font-normal">Дней лежит</th><th className="px-2 text-right font-normal">Себестоимость</th><th className="px-5 text-right font-normal">В рознице</th></tr></thead>
          <tbody className="divide-y">
            {rows.map((p) => (
              <tr key={p.id}>
                <td className="sticky left-0 z-[1] max-w-[220px] bg-ui-bg-base px-5 py-2 sm:max-w-[320px]"><Name p={p} /></td>
                <td className="px-2 text-xs text-ui-fg-subtle">{sizesLine(p.sizes, "stock")}</td>
                <td className="px-2 text-right">{p.stock}</td>
                <td className="px-2 text-right">{p.days ?? "—"}</td>
                <td className="px-2 text-right">{rub(p.stock_cost)}</td>
                <td className="px-5 text-right text-ui-fg-subtle">{rub(p.stock_retail)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <Text size="small" className="px-5 py-4 text-ui-fg-subtle">Мёртвого остатка нет — всё продаётся.</Text>}
      </div>
    </Container>
  )
}

type SortKey = "revenue" | "profit" | "sold" | "sell_through" | "stock"

function Sell({ r }: { r: Report }) {
  const [q, setQ] = useState("")
  const [sort, setSort] = useState<SortKey>("revenue")
  const [dir, setDir] = useState<1 | -1>(-1)
  const rows = useMemo(() => r.products.filter((p) => !q || `${p.title} ${p.brand} ${p.category}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => (a[sort] - b[sort]) * dir), [r, q, sort, dir])
  const th = (k: SortKey, label: string) => (
    <th className="px-2 text-right font-normal"><button type="button" className={sort === k ? "text-ui-fg-base" : ""} onClick={() => (sort === k ? setDir(dir === 1 ? -1 : 1) : (setSort(k), setDir(-1)))}>{label}{sort === k ? (dir === -1 ? " ↓" : " ↑") : ""}</button></th>
  )
  return (
    <Container className="p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ui-border-base px-5 py-3">
        <div>
          <Heading level="h2">Продаваемость <Help>Sell-through — какая доля товара продалась за {r.days} дней: продано ÷ (продано + осталось). 80% — почти всё ушло, пора дозаказывать; 10% — товар стоит. Прибыль — выручка минус себестоимость по МойСклад, возвраты вычтены.</Help></Heading>
          <Text size="small" className="text-ui-fg-subtle">Нажмите на заголовок столбца, чтобы отсортировать</Text>
        </div>
        <Input className="w-56" placeholder="Поиск" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead><tr className="border-b border-ui-border-base text-left text-xs text-ui-fg-subtle"><th className="px-5 py-2 font-normal">Товар</th>{th("sold", "Продано")}{th("stock", "Осталось")}{th("sell_through", "Продаваемость")}{th("revenue", "Выручка")}{th("profit", "Прибыль")}<th className="px-5 font-normal">Продано по размерам</th></tr></thead>
          <tbody className="divide-y">
            {rows.slice(0, 300).map((p) => (
              <tr key={p.id}>
                <td className="sticky left-0 z-[1] max-w-[220px] bg-ui-bg-base px-5 py-2 sm:max-w-[300px]"><Name p={p} /></td>
                <td className="px-2 text-right">{p.sold}{p.returned ? <span className="text-xs text-ui-fg-muted"> (возвр. {p.returned})</span> : null}</td>
                <td className="px-2 text-right">{p.stock}</td>
                <td className={`px-2 text-right ${stCls(p.sell_through)}`}>{p.sell_through}%</td>
                <td className="px-2 text-right">{rub(p.revenue)}</td>
                <td className="px-2 text-right">{rub(p.profit)}</td>
                <td className="px-5 text-xs text-ui-fg-subtle">{sizesLine(p.sizes, "sold")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Container>
  )
}

const abcColor = { A: "green", B: "orange", C: "grey" } as const

function Abc({ r }: { r: Report }) {
  const [by, setBy] = useState<"brands" | "categories">("brands")
  const list = r[by]
  return (
    <Container className="p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ui-border-base px-5 py-3">
        <div>
          <Heading level="h2">ABC-анализ <Help>Группы отсортированы по выручке за {r.days} дней. A — дают первые 80% выручки (главное, держать в наличии), B — следующие 15%, C — остальные 5% (кандидаты на сокращение закупки). Рядом — сколько денег лежит на складе в этой группе.</Help></Heading>
          <Text size="small" className="text-ui-fg-subtle">{list.filter((g) => g.abc === "A").length} в группе A из {list.length}</Text>
        </div>
        <Segmented value={by} onChange={setBy} items={[["brands", "Бренды"], ["categories", "Категории"]]} />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead><tr className="border-b border-ui-border-base text-left text-xs text-ui-fg-subtle"><th className="px-5 py-2 font-normal">{by === "brands" ? "Бренд" : "Категория"}</th><th className="px-2 font-normal">Класс</th><th className="px-2 text-right font-normal">Доля выручки</th><th className="px-2 text-right font-normal">Выручка</th><th className="px-2 text-right font-normal">Прибыль</th><th className="px-2 text-right font-normal">Продано</th><th className="px-2 text-right font-normal">Продаваемость</th><th className="px-5 text-right font-normal">На складе</th></tr></thead>
          <tbody className="divide-y">
            {list.map((g) => (
              <tr key={g.name}>
                <td className="px-5 py-2"><Text size="small" weight="plus">{g.name}</Text><Text size="xsmall" className="text-ui-fg-muted">{g.products} товаров</Text></td>
                <td className="px-2"><Badge size="2xsmall" color={abcColor[g.abc]}>{g.abc}</Badge></td>
                <td className="px-2 text-right">
                  <div className="flex items-center justify-end gap-2"><div className="h-1.5 w-16 overflow-hidden rounded bg-ui-bg-component"><div className="h-full bg-ui-fg-interactive" style={{ width: `${Math.min(100, g.share)}%` }} /></div>{g.share}%</div>
                </td>
                <td className="px-2 text-right">{rub(g.revenue)}</td>
                <td className="px-2 text-right">{rub(g.profit)}</td>
                <td className="px-2 text-right">{num(g.sold)}</td>
                <td className={`px-2 text-right ${stCls(g.sell_through)}`}>{g.sell_through}%</td>
                <td className="px-5 text-right"><Text size="small">{num(g.stock)} шт.</Text><Text size="xsmall" className="text-ui-fg-muted">{rub(g.stock_cost)}</Text></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Container>
  )
}

function Sizes({ r }: { r: Report }) {
  return (
    <div className="flex flex-col gap-3">
      <Container className="px-5 py-3">
        <Heading level="h2">Размерная сетка <Help>По каждой категории: какую долю продаж дал размер и какую долю склада он занимает. Красный — размера на складе заметно больше, чем он продаётся (перезакупили). Зелёный — продаётся больше, чем лежит (докупать).</Help></Heading>
        <Text size="small" className="text-ui-fg-subtle">Подсказка для следующей закупки: сравните «в продажах» и «на складе»</Text>
      </Container>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {r.sizes.map((c) => (
          <Container key={c.category} className="p-0">
            <div className="flex items-baseline justify-between border-b border-ui-border-base px-5 py-2.5"><Text weight="plus">{c.category}</Text><Text size="xsmall" className="text-ui-fg-muted">продано {c.sold} · на складе {c.stock}</Text></div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-ui-fg-subtle"><th className="px-5 py-1.5 font-normal">Размер</th><th className="px-2 font-normal">В продажах</th><th className="px-2 font-normal">На складе</th><th className="px-5 text-right font-normal">Продано / осталось</th></tr></thead>
                <tbody>
                  {c.sizes.map((s) => {
                    const gap = s.stock_share - s.sold_share
                    const cls = gap >= 10 ? "text-ui-tag-red-text" : gap <= -10 ? "text-ui-tag-green-text" : ""
                    return (
                      <tr key={s.size}>
                        <td className={`px-5 py-1 font-medium ${cls}`}>{s.size}</td>
                        <td className="px-2"><div className="flex items-center gap-2"><div className="h-1.5 w-20 overflow-hidden rounded bg-ui-bg-component"><div className="h-full bg-ui-tag-green-icon" style={{ width: `${s.sold_share}%` }} /></div><span className="text-xs">{s.sold_share}%</span></div></td>
                        <td className="px-2"><div className="flex items-center gap-2"><div className="h-1.5 w-20 overflow-hidden rounded bg-ui-bg-component"><div className="h-full bg-ui-tag-blue-icon" style={{ width: `${s.stock_share}%` }} /></div><span className="text-xs">{s.stock_share}%</span></div></td>
                        <td className="px-5 text-right text-xs text-ui-fg-subtle">{s.sold} / {s.stock}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Container>
        ))}
      </div>
    </div>
  )
}

const ReportsPage = () => {
  const [days, setDaysState] = useState<string>(() => store.get("reports-days") || "90")
  const [tab, setTabState] = useState<Tab>(() => (store.get("reports-tab") as Tab) || "dead")
  const [r, setR] = useState<Report | null>(null)
  const [err, setErr] = useState("")
  const [busy, setBusy] = useState(false)
  const setDays = (d: string) => { setDaysState(d); store.set("reports-days", d) }
  const setTab = (t: Tab) => { setTabState(t); store.set("reports-tab", t) }
  const load = useCallback(async (refresh = false) => {
    setBusy(true); setErr("")
    try {
      const res = await fetch(`/admin/reports/products?days=${days}${refresh ? "&refresh=1" : ""}`, { credentials: "include" })
      const d = await res.json()
      if (!res.ok) throw new Error(d.message ?? `Ошибка ${res.status}`)
      setR(d)
    } catch (e) {
      setErr((e as Error).message)
      if (refresh) toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }, [days])
  useEffect(() => { load() }, [load])
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div>
          <Heading level="h1">Отчёты по товару</Heading>
          <Text size="small" className="text-ui-fg-subtle">Сайт и магазин вместе, по данным МойСклад{r ? ` · посчитано ${stamp(r.built_at)}` : ""}</Text>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented value={days} onChange={setDays} items={[["30", "30 дней"], ["90", "90"], ["180", "180"], ["365", "год"]]} />
          <Button size="small" variant="secondary" isLoading={busy} onClick={() => load(true)}>Обновить</Button>
        </div>
      </div>
      {err && !r && <Container className="px-5 py-4"><Text size="small" className="text-ui-fg-error">{err}</Text></Container>}
      {!r && !err && <Container className="px-5 py-4"><Text size="small" className="text-ui-fg-subtle">Считаю по МойСклад — первый раз может занять до минуты…</Text></Container>}
      {r && (
        <>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
            <Stat label={`Выручка за ${r.days} дн.`} value={rub(r.totals.revenue)} />
            <Stat label="Прибыль" value={rub(r.totals.profit)} hint={r.totals.revenue ? `${Math.round((r.totals.profit / r.totals.revenue) * 100)}% от выручки` : undefined} />
            <Stat label="Продано, шт." value={num(r.totals.sold)} />
            <Stat label="На складе" value={`${num(r.totals.stock)} шт.`} hint={`${rub(r.totals.stock_cost)} по себестоимости`} />
            <Stat label="Мёртвый остаток" value={rub(r.totals.dead_cost)} hint={`${r.totals.dead_count} товаров`} />
          </div>
          <Segmented value={tab} onChange={setTab} items={[["dead", "Мёртвый остаток"], ["sell", "Продаваемость"], ["abc", "ABC"], ["sizes", "Размеры"]]} />
          {tab === "dead" ? <Dead r={r} /> : tab === "sell" ? <Sell r={r} /> : tab === "abc" ? <Abc r={r} /> : <Sizes r={r} />}
        </>
      )}
    </div>
  )
}

// В меню не показывается: открывается вкладкой «Товары» в «Аналитике»
export const config = defineRouteConfig({})

export default ReportsPage
