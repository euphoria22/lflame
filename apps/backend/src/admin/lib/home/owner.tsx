import { Badge, Heading, Text } from "@medusajs/ui"
import { ReactNode, useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { api, Block, BlockError, dayMonth, num, plural, rub } from "./ui"

/** Блоки «Главной» только для владельца (ТЗ, п. 9.2): каждый грузится отдельно — медленный не держит остальные */

function useBlock<T>(name: string) {
  const [d, setD] = useState<{ data: T | null; error?: string } | null>(null)
  useEffect(() => {
    api<{ data: T | null; error?: string }>(`/owner?block=${name}`).then(setD).catch((e) => setD({ data: null, error: e.message }))
  }, [name])
  return d
}

function Loading({ title }: { title: string }) {
  return <Block title={title}><Text size="small" className="px-5 py-3 text-ui-fg-muted">Загружаю…</Text></Block>
}

const pctDelta = (cur: number, base: number | null | undefined) => {
  if (!base) return null
  const d = Math.round(((cur - base) / Math.abs(base)) * 100)
  return <span className={d > 0 ? "text-ui-tag-green-text" : d < 0 ? "text-ui-tag-red-text" : ""}>{d > 0 ? "+" : d < 0 ? "−" : ""}{Math.abs(d)} %</span>
}

function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="min-w-0 rounded-lg border border-ui-border-base px-3 py-2">
      <Text size="xsmall" className="text-ui-fg-subtle">{label}</Text>
      <Text size="large" weight="plus" className="truncate">{value}</Text>
      {sub && <Text size="xsmall" className="text-ui-fg-muted">{sub}</Text>}
    </div>
  )
}

type Sales = {
  today: { site: { orders: number; revenue: number }; shop: { revenue: number; checks: number } | null }
  week: { site: { orders: number; revenue: number } }
  month: { month: string; revenue: number | null; own: number | null; fetched_at: string | null; plan: number | null; year_ago: number | null; year_ago_part: number | null }
}

function SalesBlock() {
  const d = useBlock<Sales>("sales")
  if (!d) return <Loading title="Продажи" />
  if (!d.data) return <BlockError title="Продажи" error={d.error ?? "нет данных"} />
  const s = d.data
  const m = s.month
  return (
    <Block title="Продажи" to="/stats?tab=finance" toLabel="Финансы" help="Сегодня — по Омску: сайт — оформленные заказы, магазин — розничные чеки МойСклад минус возвраты (обновляется раз в 5 минут). Месяц — из «Финансов» (все каналы, как в МойСклад «Прибыли и убытки»), обновляется раз в час; прошлый год — тот же отрезок месяца.">
      <div className="grid grid-cols-2 gap-2 px-5 py-3 md:grid-cols-4">
        <Stat label="Магазин сегодня" value={s.today.shop ? rub(s.today.shop.revenue) : "—"} sub={s.today.shop ? `${s.today.shop.checks} ${plural(s.today.shop.checks, "чек", "чека", "чеков")}` : "МойСклад не подключён"} />
        <Stat label="Сайт сегодня" value={rub(s.today.site.revenue)} sub={`${s.today.site.orders} ${plural(s.today.site.orders, "заказ", "заказа", "заказов")}`} />
        <Stat label="Сайт за 7 дней" value={rub(s.week.site.revenue)} sub={`${s.week.site.orders} ${plural(s.week.site.orders, "заказ", "заказа", "заказов")}`} />
        <Stat label="Выручка месяца" value={m.revenue != null ? rub(m.revenue) : "—"}
          sub={m.revenue != null ? <>{m.year_ago_part ? <>к прошлому году {pctDelta(m.revenue, m.year_ago_part)}</> : "прошлого года нет"}</> : "откройте «Финансы», чтобы посчитать"} />
      </div>
      {m.plan && m.own != null ? (
        <div className="px-5 pb-3">
          <Text size="small" className="text-ui-fg-subtle">Свои продажи {rub(m.own)} из плана {rub(m.plan)} — {Math.round((m.own / m.plan) * 100)} %</Text>
        </div>
      ) : null}
    </Block>
  )
}

type SiteSum = { visitors: number; visits: number; orders: number; conversion: number; prev_visitors: number } | null
function SiteBlock() {
  const d = useBlock<{ today: SiteSum; week: SiteSum; carts: { sent: number; clicked: number; recovered: number; revenue: number } | null }>("site")
  if (!d) return <Loading title="Сайт" />
  if (!d.data) return <BlockError title="Сайт" error={d.error ?? "нет данных"} />
  const { today, week, carts } = d.data
  return (
    <Block title="Сайт" to="/stats" toLabel="Аналитика" help="Посетители и конверсия (доля визитов с заказом). Рядом с «7 дней» — изменение к предыдущим 7 дням. Брошенные корзины — письма за 30 дней: сколько вернулось и купило.">
      <div className="grid grid-cols-2 gap-2 px-5 py-3 md:grid-cols-4">
        <Stat label="Посетители сегодня" value={today ? num(today.visitors) : "—"} sub={today ? `${today.orders} ${plural(today.orders, "заказ", "заказа", "заказов")}` : undefined} />
        <Stat label="За 7 дней" value={week ? num(week.visitors) : "—"} sub={week ? <>{pctDelta(week.visitors, week.prev_visitors)} к прошлой неделе</> : undefined} />
        <Stat label="Конверсия, 7 дней" value={week ? `${String(Math.round(week.conversion * 100) / 100).replace(".", ",")} %` : "—"} />
        <Stat label="Брошенные корзины" value={carts ? `${carts.recovered} из ${carts.sent}` : "—"} sub={carts ? `вернули ${rub(carts.revenue)}` : undefined} />
      </div>
    </Block>
  )
}

type Hit = { id: string; title: string; handle: string; thumbnail: string | null; sold: number; left: { size: string; qty: number }[] }
function HitsBlock() {
  const d = useBlock<Hit[]>("hits")
  if (!d) return <Loading title="Хиты, которые кончаются" />
  if (!d.data) return <BlockError title="Хиты, которые кончаются" error={d.error ?? "нет данных"} />
  if (!d.data.length) return null
  return (
    <Block title="Хиты, которые кончаются" count={d.data.length} tone="orange" help="Товары, которые хорошо продаются (сайт и магазин, штук за 60 дней), а в наличии осталось 1–2 размера или 1–2 штуки. Повод дозаказать.">
      <div className="divide-y">
        {d.data.map((h) => (
          <Link key={h.id} to={`/products/${h.id}`} className="flex items-center gap-3 px-5 py-2 hover:bg-ui-bg-base-hover">
            {h.thumbnail ? <img src={h.thumbnail} alt="" className="h-10 w-8 shrink-0 rounded object-cover" /> : <div className="h-10 w-8 shrink-0 rounded bg-ui-bg-component" />}
            <div className="min-w-0 flex-1">
              <Text size="small" weight="plus" className="truncate">{h.title}</Text>
              <Text size="xsmall" className="text-ui-fg-subtle">продано {h.sold} шт. · осталось: {h.left.map((x) => `${x.size} — ${x.qty}`).join(", ")}</Text>
            </div>
          </Link>
        ))}
      </div>
    </Block>
  )
}

function TeamBlock() {
  const d = useBlock<{ people: { name: string; count: number }[]; done: number; overdue: { id: string; title: string; date: string }[]; overdue_stock: number }>("team")
  if (!d) return <Loading title="Работа команды" />
  if (!d.data) return <BlockError title="Работа команды" error={d.error ?? "нет данных"} />
  const t = d.data
  return (
    <Block title="Работа команды за 7 дней" help="Сколько отметок поставил каждый: задачи и отметки по витринам (у задачи «закончился» их несколько). Просрочено — задачи, которые не сделали в свой день.">
      <div className="flex flex-col gap-3 px-5 py-3">
        {t.people.length ? (
          <div className="flex flex-wrap gap-2">
            {t.people.map((p) => <Badge key={p.name} size="small" color="grey">{p.name}: {p.count}</Badge>)}
          </div>
        ) : <Text size="small" className="text-ui-fg-subtle">За неделю отметок нет.</Text>}
        {(t.overdue.length > 0 || t.overdue_stock > 0) && (
          <div>
            <Text size="small" weight="plus" className="text-ui-fg-error">Просрочено: {t.overdue.length + t.overdue_stock}</Text>
            {t.overdue_stock > 0 && <Text size="small" className="text-ui-fg-subtle">Витрины не поправлены: {t.overdue_stock}</Text>}
            {t.overdue.map((x) => <Text key={x.id} size="small" className="text-ui-fg-subtle">{dayMonth(x.date)} — {x.title}</Text>)}
          </div>
        )}
      </div>
    </Block>
  )
}

function DataBlock() {
  const d = useBlock<{ products_with_problems: number | null; sync_failed: { kind: string; error: string | null; at: string } | null; no_cost_items: number | null; zero_cost_docs: number | null }>("data")
  if (!d) return <Loading title="Проблемы данных" />
  if (!d.data) return <BlockError title="Проблемы данных" error={d.error ?? "нет данных"} />
  const x = d.data
  const rows: { text: string; to: string; bad: boolean }[] = []
  if (x.sync_failed) rows.push({ text: `Синхронизация с МойСклад (${x.sync_failed.kind === "stock" ? "остатки" : "каталог"}) упала: ${x.sync_failed.error ?? "без текста ошибки"}`, to: "/site-settings?tab=moysklad", bad: true })
  if (x.products_with_problems) rows.push({ text: `Товаров с проблемами (нет фото, бренда, категории…): ${x.products_with_problems}`, to: "/site-settings?tab=moysklad", bad: false })
  if (x.no_cost_items) rows.push({ text: `Продано в этом месяце без себестоимости: ${x.no_cost_items} шт. — маржа завышена`, to: "/stats?tab=finance", bad: false })
  if (x.zero_cost_docs) rows.push({ text: `Товаров с партиями по цене 0 ₽: ${x.zero_cost_docs}`, to: "/stats?tab=finance", bad: false })
  if (!rows.length) return null
  return (
    <Block title="Проблемы данных" count={rows.length} tone={rows.some((r) => r.bad) ? "red" : "orange"}>
      <div className="divide-y">
        {rows.map((r) => (
          <Link key={r.text} to={r.to} className="block px-5 py-2 hover:bg-ui-bg-base-hover">
            <Text size="small" className={r.bad ? "text-ui-fg-error" : ""}>{r.text}</Text>
          </Link>
        ))}
      </div>
    </Block>
  )
}

export function OwnerBlocks() {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2 pt-2">
        <Heading level="h2">Только для вас</Heading>
        <Text size="small" className="text-ui-fg-muted">сотрудники этого не видят</Text>
      </div>
      <SalesBlock />
      <SiteBlock />
      <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-2">
        <TeamBlock />
        <DataBlock />
        <HitsBlock />
      </div>
    </div>
  )
}
