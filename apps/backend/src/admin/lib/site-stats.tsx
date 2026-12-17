import { Container, Heading, Text } from "@medusajs/ui"
import { Fragment, useState } from "react"
import { Link } from "react-router-dom"

/** Раздел «Посещаемость» на странице «Статистика»: данные из /admin/stats/site */
type Row = { key: string; visits: number; visitors: number; bounce: number; orders: number; revenue: number; conversion: number }
export type SiteReport = {
  summary: {
    visits: number; visitors: number; new_visitors: number; pageviews: number; pages_per_visit: number
    avg_duration: number; bounce: number; mobile: number; orders: number; revenue: number; conversion: number
    prev_visits: number; prev_visitors: number; prev_conversion: number; since: string | null
  }
  funnel: { key: string; label: string; visits: number }[]
  by_day: { key: string; visits: number; visitors: number; orders: number }[]
  by_hour: number[]
  channels: Row[]; sources: Row[]; campaigns: Row[]; devices: Row[]; os: Row[]; browsers: Row[]; landings: Row[]
  countries?: Row[]; source_countries?: Record<string, Row[]>; channel_countries?: Record<string, Row[]>
  pages: { key: string; views: number; entries: number }[]
  products: { key: string; title: string; views: number; carts: number }[]
  searches: { key: string; count: number }[]
  order_sources?: { id: string; n: number; at: string; total: number; source: string | null; channel: string | null; first: string | null; visits: number; reason: string | null }[]
}

const rub = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} ₽`
const int = (n: number) => Math.round(n).toLocaleString("ru-RU")
const dur = (s: number) => `${Math.floor(s / 60)} мин ${String(s % 60).padStart(2, "0")} с`
const label = (k: string) => new Date(`${k}T12:00:00Z`).toLocaleDateString("ru-RU", { day: "numeric", month: "short" })

function Delta({ now, prev, points }: { now: number; prev: number; points?: boolean }) {
  if (points) {
    const d = Math.round((now - prev) * 10) / 10
    if (!prev && !now) return null
    return <span className={`text-xs ${d >= 0 ? "text-ui-tag-green-text" : "text-ui-tag-red-text"}`}>{d >= 0 ? "▲" : "▼"} {Math.abs(d)} п.п. к прошлому периоду</span>
  }
  if (!prev) return now ? <span className="text-ui-fg-subtle text-xs">прошлый период — 0</span> : null
  const pct = Math.round(((now - prev) / prev) * 100)
  return <span className={`text-xs ${pct >= 0 ? "text-ui-tag-green-text" : "text-ui-tag-red-text"}`}>{pct >= 0 ? "▲" : "▼"} {Math.abs(pct)}% к прошлому периоду</span>
}

function Kpi({ title, value, hint, help }: { title: string; value: string; hint?: React.ReactNode; help?: string }) {
  return (
    <div className="rounded-lg border border-ui-border-base p-4" title={help}>
      <Text size="small" className="text-ui-fg-subtle">{title}</Text>
      <p className="mt-1 text-2xl font-medium text-ui-fg-base">{value}</p>
      {hint && <div className="mt-1">{hint}</div>}
    </div>
  )
}

function Box({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <Container className="p-0">
      <div className="px-6 py-4">
        <Heading level="h2">{title}</Heading>
        {note && <Text size="small" className="text-ui-fg-subtle">{note}</Text>}
      </div>
      <div className="px-6 pb-5">{children}</div>
    </Container>
  )
}

const Empty = () => <Text size="small" className="text-ui-fg-muted">Нет данных за период</Text>

/** Строка таблицы: визиты, посетители, отказы, конверсия, заказы, выручка */
function Cells({ r }: { r: Row }) {
  return (
    <>
      <td className="py-1.5 pr-3 text-right">{int(r.visits)}</td>
      <td className="py-1.5 pr-3 text-right">{int(r.visitors)}</td>
      <td className="py-1.5 pr-3 text-right">{r.bounce}%</td>
      <td className="py-1.5 pr-3 text-right font-medium">{r.conversion}%</td>
      <td className="py-1.5 pr-3 text-right">{r.orders}</td>
      <td className="py-1.5 text-right">{r.revenue ? rub(r.revenue) : "—"}</td>
    </>
  )
}

/**
 * Таблица источников, устройств, страниц входа. С detail строки раскрываются по нажатию:
 * под каналом или источником — страны его посетителей
 */
function Table({ title, note, rows, first, detail }: { title: string; note?: string; rows: Row[]; first: string; detail?: Record<string, Row[]> }) {
  const max = Math.max(1, ...rows.map((r) => r.visits))
  const [open, setOpen] = useState<Set<string>>(new Set())
  const toggle = (k: string) => setOpen((o) => { const n = new Set(o); if (n.has(k)) n.delete(k); else n.add(k); return n })
  return (
    <Box title={title} note={note}>
      {!rows.length ? <Empty /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-ui-fg-subtle">
                <th className="py-1 pr-3 font-normal">{first}</th>
                <th className="py-1 pr-3 text-right font-normal">Визиты</th>
                <th className="py-1 pr-3 text-right font-normal">Посетители</th>
                <th className="py-1 pr-3 text-right font-normal">Отказы</th>
                <th className="py-1 pr-3 text-right font-normal">Конверсия</th>
                <th className="py-1 pr-3 text-right font-normal">Заказы</th>
                <th className="py-1 text-right font-normal">Выручка</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const sub = detail?.[r.key]
                const shown = sub && open.has(r.key)
                return (
                  <Fragment key={r.key}>
                    <tr className={`border-t border-ui-border-base ${sub ? "cursor-pointer hover:bg-ui-bg-base-hover" : ""}`}
                      onClick={sub ? () => toggle(r.key) : undefined} title={sub ? "Нажмите — страны посетителей" : undefined}>
                      <td className="max-w-[260px] py-1.5 pr-3">
                        <div className="flex items-center gap-1 truncate text-ui-fg-base" title={r.key}>
                          {sub && <span className="w-3 shrink-0 text-xs text-ui-fg-muted">{shown ? "▾" : "▸"}</span>}
                          <span className="truncate">{r.key}</span>
                        </div>
                        <div className="mt-1 h-1 rounded-full bg-ui-bg-subtle"><div className="h-1 rounded-full bg-ui-fg-interactive" style={{ width: `${(r.visits / max) * 100}%` }} /></div>
                      </td>
                      <Cells r={r} />
                    </tr>
                    {shown && sub.map((c) => (
                      <tr key={`${r.key}|${c.key}`} className="bg-ui-bg-subtle text-xs text-ui-fg-subtle">
                        <td className="max-w-[260px] truncate py-1 pl-5 pr-3">{countryName(c.key)}</td>
                        <Cells r={c} />
                      </tr>
                    ))}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Box>
  )
}

const regionNames = (() => { try { return new Intl.DisplayNames(["ru"], { type: "region" }) } catch { return null } })()
/** «RU» → «🇷🇺 Россия»; «—» — страна не определилась */
function countryName(code: string) {
  if (!/^[A-Z]{2}$/.test(code)) return "Не определена"
  const flag = String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65))
  return `${flag} ${regionNames?.of(code) ?? code}`
}

function Funnel({ steps }: { steps: SiteReport["funnel"] }) {
  const top = Math.max(1, steps[0]?.visits ?? 0)
  return (
    <Box title="Путь до заказа" note="Сколько визитов дошло до каждого шага. Справа — сколько ушло на этом шаге">
      <div className="flex flex-col gap-3">
        {steps.map((s, i) => {
          const prev = i ? steps[i - 1].visits : 0
          const lost = i && prev ? Math.round(((prev - s.visits) / prev) * 100) : null
          return (
            <div key={s.key}>
              <div className="flex justify-between gap-3 text-sm">
                <span className="text-ui-fg-base">{s.label}</span>
                <span className="text-ui-fg-subtle">
                  <span className="font-medium text-ui-fg-base">{int(s.visits)}</span> · {Math.round((s.visits / top) * 1000) / 10}% визитов
                  {lost !== null && lost > 0 && <span className="ml-2 text-ui-tag-red-text">−{lost}% на шаге</span>}
                </span>
              </div>
              <div className="mt-1 h-3 rounded bg-ui-bg-subtle">
                <div className="h-3 rounded bg-ui-fg-interactive" style={{ width: `${Math.max(s.visits ? 0.5 : 0, (s.visits / top) * 100)}%` }} />
              </div>
            </div>
          )
        })}
      </div>
    </Box>
  )
}

function Daily({ rows }: { rows: SiteReport["by_day"] }) {
  const max = Math.max(1, ...rows.map((r) => r.visits))
  return (
    <Box title="Визиты по дням" note="Наведите на столбик: визиты, посетители и заказы за день">
      <div className="flex h-40 items-end gap-[2px]">
        {rows.map((r) => (
          <div key={r.key} className="group relative flex h-full flex-1 items-end" title={`${label(r.key)}: ${r.visits} визитов, ${r.visitors} посетителей, ${r.orders} зак.`}>
            <div className="w-full rounded-t-sm bg-ui-fg-interactive opacity-80 group-hover:opacity-100" style={{ height: `${Math.max(r.visits ? 2 : 0, (r.visits / max) * 100)}%` }} />
            {r.orders > 0 && <span className="absolute left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-ui-tag-green-icon" style={{ bottom: `calc(${(r.visits / max) * 100}% + 3px)` }} />}
          </div>
        ))}
      </div>
      {rows.length > 0 && (
        <div className="mt-2 flex justify-between text-xs text-ui-fg-muted">
          <span>{label(rows[0].key)}</span>
          <span className="flex items-center gap-1"><span className="inline-block h-1.5 w-1.5 rounded-full bg-ui-tag-green-icon" /> в этот день были заказы</span>
          <span>{label(rows[rows.length - 1].key)}</span>
        </div>
      )}
    </Box>
  )
}

function Hours({ hours }: { hours: number[] }) {
  const max = Math.max(1, ...hours)
  return (
    <Box title="Время визитов" note="По московскому времени: когда заходят на сайт">
      <div className="flex h-24 items-end gap-[3px]">
        {hours.map((v, h) => (
          <div key={h} className="flex h-full flex-1 items-end" title={`${h}:00–${h + 1}:00 — ${v} визитов`}>
            <div className="w-full rounded-t-sm bg-ui-fg-interactive opacity-70" style={{ height: `${Math.max(v ? 3 : 0, (v / max) * 100)}%` }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-xs text-ui-fg-muted"><span>0:00</span><span>6:00</span><span>12:00</span><span>18:00</span><span>23:00</span></div>
    </Box>
  )
}

function Simple({ title, note, head, rows }: { title: string; note?: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <Box title={title} note={note}>
      {!rows.length ? <Empty /> : (
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-ui-fg-subtle">{head.map((h, i) => <th key={h} className={`py-1 font-normal ${i ? "pl-3 text-right" : ""}`}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={String(r[0])} className="border-t border-ui-border-base">
                {r.map((c, i) => <td key={i} className={`py-1.5 ${i ? "pl-3 text-right" : "max-w-[320px] truncate"}`} title={i ? undefined : String(c)}>{c}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Box>
  )
}

function OrderSources({ rows }: { rows: NonNullable<SiteReport["order_sources"]> }) {
  const [all, setAll] = useState(false)
  const list = all ? rows : rows.slice(0, 15)
  const when = (s: string) => new Date(s).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Moscow" })
  return (
    <Box title="Заказы: откуда пришёл покупатель" note="Источник — последний визит до заказа не напрямую и не с оплаты (как в Метрике). «Впервые» — откуда человек пришёл на сайт в первый раз. Нажмите на номер — откроется заказ">
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs text-ui-fg-subtle">
          <th className="py-1 font-normal">Заказ</th><th className="py-1 font-normal">Источник</th><th className="py-1 pl-3 font-normal">Впервые</th>
          <th className="py-1 pl-3 text-right font-normal">Визитов</th><th className="py-1 pl-3 text-right font-normal">Сумма</th>
        </tr></thead>
        <tbody>
          {list.map((o) => (
            <tr key={o.id} className="border-t border-ui-border-base">
              <td className="whitespace-nowrap py-1.5"><Link to={`/orders/${o.id}`} className="text-ui-fg-interactive hover:underline">#{o.n}</Link> <span className="text-xs text-ui-fg-subtle">{when(o.at)}</span></td>
              <td className="py-1.5">{o.source ? <>{o.source}{o.channel && <span className="text-xs text-ui-fg-subtle"> · {o.channel}</span>}</> : <span className="text-xs text-ui-fg-subtle">{o.reason ?? "—"}</span>}</td>
              <td className="py-1.5 pl-3 text-ui-fg-subtle">{o.first ?? ""}</td>
              <td className="py-1.5 pl-3 text-right">{o.visits || ""}</td>
              <td className="whitespace-nowrap py-1.5 pl-3 text-right">{rub(o.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > 15 && <button className="mt-2 text-xs text-ui-fg-interactive hover:underline" onClick={() => setAll(!all)}>{all ? "Свернуть" : `Показать все (${rows.length})`}</button>}
    </Box>
  )
}

export function SiteSection({ data }: { data: SiteReport }) {
  const s = data.summary
  if (!s.since) {
    return (
      <Container className="px-6 py-8">
        <Heading level="h2">Данных пока нет</Heading>
        <Text size="small" className="text-ui-fg-subtle">Статистика начнёт собираться после публикации. Первые цифры появятся, как только на сайт кто-нибудь зайдёт.</Text>
      </Container>
    )
  }
  return (
    <>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Kpi title="Посетители" value={int(s.visitors)} hint={<Delta now={s.visitors} prev={s.prev_visitors} />} help="Разные люди, заходившие на сайт" />
        <Kpi title="Визиты" value={int(s.visits)} hint={<Delta now={s.visits} prev={s.prev_visits} />} help="Заходы на сайт. Новый визит — если человек пропадал больше 30 минут" />
        <Kpi title="Конверсия в заказ" value={`${s.conversion}%`} hint={<Delta now={s.conversion} prev={s.prev_conversion} points />} help="Заказы сайта ÷ визиты" />
        <Kpi title="Заказы с сайта" value={String(s.orders)} hint={<span className="text-xs text-ui-fg-subtle">на {rub(s.revenue)}</span>} />
        <Kpi title="Просмотры страниц" value={int(s.pageviews)} hint={<span className="text-xs text-ui-fg-subtle">{s.pages_per_visit} стр. за визит</span>} />
        <Kpi title="Время на сайте" value={dur(s.avg_duration)} hint={<span className="text-xs text-ui-fg-subtle">в среднем за визит</span>} />
        <Kpi title="Отказы" value={`${s.bounce}%`} hint={<span className="text-xs text-ui-fg-subtle">одна страница и меньше 15 с</span>} />
        <Kpi title="Новые посетители" value={`${s.visitors ? Math.round((s.new_visitors / s.visitors) * 100) : 0}%`} hint={<span className="text-xs text-ui-fg-subtle">с телефона — {s.mobile}% визитов</span>} />
      </div>
      <div className="grid gap-3 xl:grid-cols-2">
        <Funnel steps={data.funnel} />
        <Table title="Каналы" note="Откуда приходят: поиск, соцсети, реклама, нейросети, прямые заходы. Нажмите на строку — страны" rows={data.channels} first="Канал" detail={data.channel_countries} />
      </div>
      <Daily rows={data.by_day} />
      <Table title="Источники" note="Конкретные сайты и метки utm. Заказ засчитывается источнику, если оформлен в том же визите. Нажмите на строку — из каких стран пришли" rows={data.sources} first="Источник" detail={data.source_countries} />
      {!!data.order_sources?.length && <OrderSources rows={data.order_sources} />}
      {data.campaigns.length > 0 && <Table title="Рекламные кампании (utm_campaign)" rows={data.campaigns} first="Кампания" />}
      {data.countries && (
        <Table title="Страны" first="Страна" rows={data.countries.map((r) => ({ ...r, key: countryName(r.key) }))}
          note="Все визиты. Страна — по IP посетителя (база GeoLite2 от MaxMind), сам адрес не сохраняется. Через VPN — страна сервера VPN" />
      )}
      <div className="grid gap-3 xl:grid-cols-2">
        <Table title="Устройства" rows={data.devices} first="Устройство" />
        <Hours hours={data.by_hour} />
        <Table title="Системы" rows={data.os} first="Система" />
        <Table title="Браузеры" rows={data.browsers} first="Браузер" />
      </div>
      <Table title="Страницы входа" note="С какой страницы начался визит — так видно, какие страницы приводят покупателей" rows={data.landings} first="Страница" />
      <div className="grid gap-3 xl:grid-cols-2">
        <Simple title="Популярные страницы" head={["Страница", "Просмотры", "Входы"]} rows={data.pages.map((p) => [p.key, int(p.views), int(p.entries)])} />
        <Simple title="Товары: просмотры и корзины" note="Мало корзин при многих просмотрах — стоит проверить цену, фото и размеры"
          head={["Товар", "Просмотры", "В корзину", "%"]}
          rows={data.products.map((p) => [p.title, int(p.views), int(p.carts), p.views ? `${Math.round((p.carts / p.views) * 100)}%` : "—"])} />
        <Simple title="Поиск по сайту" note="Что ищут покупатели. Частые запросы без нужного товара — подсказка для закупки" head={["Запрос", "Раз"]} rows={data.searches.map((q) => [q.key, q.count])} />
      </div>
      <Text size="small" className="text-ui-fg-muted">
        Статистика собирается с {new Date(`${s.since}T12:00:00Z`).toLocaleDateString("ru-RU", { day: "numeric", month: "long" })}. Роботы поисковиков не учитываются. Посетители без согласия на cookie считаются по суткам,
        поэтому за длинный период число посетителей немного завышено. Записи визитов и карта кликов — в Яндекс Метрике.
      </Text>
    </>
  )
}
