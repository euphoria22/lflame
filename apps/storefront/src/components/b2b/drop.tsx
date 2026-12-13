"use client"

import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useEffect, useState, useTransition } from "react"

import { rub, type B2bDrop, type B2bFound, type B2bOrder } from "@/lib/b2b-types"
import { ReceiptList, UploadDrop } from "./file-drop"
import { B2bImg } from "./b2b-img"
import { DropSummary } from "./drop-summary"
import { RecipientEdit } from "./recipient-edit"

const TONE: Record<string, string> = {
  new: "bg-amber-100 text-amber-900", approved: "bg-sky-100 text-sky-900", confirmed: "bg-sky-100 text-sky-900",
  paid: "bg-emerald-100 text-emerald-900", shipped: "bg-black/5 text-foreground", canceled: "bg-black/5 text-muted",
}
const date = (s: string) => new Date(s).toLocaleDateString("ru-RU")

/** Файл → data:…;base64 для отправки */
export function readFile(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(new Error("Не получилось прочитать файл"))
    r.readAsDataURL(f)
  })
}
export const LABEL_ACCEPT = "application/pdf,image/jpeg,image/png"

/** Фид товаров: ссылки на YML и таблицу, замена секрета */
function Feed({ origin, initial }: { origin: string; initial: string | null }) {
  const [token, setToken] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)
  const get = async (renew: boolean) => {
    if (renew && !confirm("Старая ссылка перестанет работать. Заменить?")) return
    setBusy(true)
    const r = await fetch("/api/b2b/drop/feed", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ renew }) }).catch(() => null)
    const d = (await r?.json().catch(() => ({}))) as { feed_token?: string }
    setBusy(false)
    if (d.feed_token) setToken(d.feed_token)
  }
  const copy = async (url: string) => { await navigator.clipboard.writeText(url).catch(() => null); setCopied(url); setTimeout(() => setCopied(null), 1500) }
  if (!token) {
    return (
      <div>
        <p className="text-[13px] leading-relaxed text-muted">Ссылка на весь каталог с остатками, фото, вашими ценами и рекомендованной розницей. Обновляется сама — подключите её к своему сайту или маркетплейсу.</p>
        <button type="button" disabled={busy} onClick={() => get(false)} className="pill mt-3">Получить ссылку</button>
      </div>
    )
  }
  const yml = `${origin}/feed/${token}.xml`
  const csv = `${origin}/feed/${token}.csv`
  const row = (label: string, url: string, hint: string) => (
    <div className="py-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[13px]">{label}</span>
        <button type="button" onClick={() => copy(url)} className="shrink-0 text-[12px] text-muted underline underline-offset-4 hover:text-foreground">{copied === url ? "Скопировано" : "Скопировать"}</button>
      </div>
      <p className="mt-1 break-all font-mono text-[11px] text-muted">{url}</p>
      <p className="mt-1 text-[12px] text-muted">{hint}</p>
    </div>
  )
  return (
    <div>
      <div className="divide-y divide-line">
        {row("YML-фид", yml, "Для сайта, Яндекса и маркетплейсов: цена — рекомендованная розница, закупочная — ваша, остаток по размерам")}
        {row("Таблица для Excel", csv, "Тот же каталог строками: артикул, размер, остаток, ваша цена, розница, ссылки на фото")}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <a href={csv} className="pill pill-sm">Скачать таблицу</a>
        <button type="button" disabled={busy} onClick={() => get(true)} className="pill pill-sm">Новая ссылка</button>
      </div>
    </div>
  )
}

function payState(o: B2bOrder) {
  const d = o.drop!
  if (o.status === "canceled") return null
  if (d.settled_at) return <span>во взаимозачёте {date(d.settled_at)}</span>
  if (d.deferred) return <span>с сайта · во взаимозачёт</span>
  if (d.paid_at) return <span className="text-emerald-800">покупатель оплатил</span>
  return <span>ждёт оплаты покупателя</span>
}

type Filter = { q: string; month: string; status: string; limit: number }
const STATUSES = [["", "Все"], ["active", "В работе"], ["label", "Нужна накладная"], ["shipped", "Отправлены"], ["canceled", "Отменены"]] as const
const MONTHS = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"]
const monthName = (m: string) => { const [y, mm] = m.split("-"); return `${MONTHS[Number(mm) - 1]} ${y}` }
const orderWord = (n: number) => (n % 10 === 1 && n % 100 !== 11 ? "заказ" : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? "заказа" : "заказов")

/** Поиск и фильтры заказов: всё в адресе страницы, ищет сервер */
function OrderFilters({ filter, found }: { filter: Filter; found: B2bFound | null }) {
  const router = useRouter()
  const path = usePathname()
  const [pending, start] = useTransition()
  const [q, setQ] = useState(filter.q)
  const go = (patch: Partial<Filter>) => {
    const f = { ...filter, ...patch, limit: patch.limit ?? 30 }
    const qs = new URLSearchParams()
    if (f.q) qs.set("q", f.q)
    if (f.month) qs.set("month", f.month)
    if (f.status) qs.set("status", f.status)
    if (f.limit > 30) qs.set("limit", String(f.limit))
    start(() => router.replace(`${path}${qs.size ? `?${qs}` : ""}`, { scroll: false }))
  }
  // Поиск — через полсекунды после ввода
  useEffect(() => {
    if (q === filter.q) return
    const t = setTimeout(() => go({ q: q.trim() }), 500)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- только при вводе
  }, [q])
  const any = filter.q || filter.month || filter.status
  return (
    <div className="mt-3 space-y-3">
      <div className="flex flex-wrap gap-2">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="№ заказа, ваш номер, покупатель, модель или артикул" className="h-10 min-w-0 flex-1 basis-64 rounded-full border border-line bg-transparent px-4 text-[14px] outline-none focus:border-foreground" />
        <select value={filter.month} onChange={(e) => go({ month: e.target.value })} className="h-10 rounded-full border border-line bg-transparent px-4 text-[14px] outline-none focus:border-foreground">
          <option value="">Все месяцы</option>
          {(found?.months ?? []).map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {STATUSES.map(([v, label]) => (
          <button key={v} type="button" onClick={() => go({ status: v })} className={`rounded-full border px-3 py-1 text-[12px] ${filter.status === v ? "border-foreground bg-foreground text-background" : "border-line hover:border-foreground"}`}>{label}</button>
        ))}
        {any && <button type="button" onClick={() => { setQ(""); go({ q: "", month: "", status: "" }) }} className="ml-1 text-[12px] text-muted underline underline-offset-4 hover:text-foreground">Сбросить</button>}
      </div>
      {found && (
        <p className={`text-[13px] ${pending ? "opacity-50" : ""}`}>
          {found.total ? <>Найдено {found.total} {orderWord(found.total)}{found.sales ? <> · продажи <span className="font-mono">{rub(found.sales)}</span></> : null}{found.earn > 0 ? <> · ваш заработок <span className="font-mono">{rub(found.earn)}</span></> : null}{found.total > 1 && <span className="text-muted"> (без отменённых)</span>}</> : "Ничего не нашлось"}
        </p>
      )}
    </div>
  )
}

/** Раздел «Дроп»: условия, фид, заказы покупателей */
export function B2bDropPage({ drop, orders, found = null, filter = { q: "", month: "", status: "", limit: 30 }, origin, sent }: { drop: B2bDrop; orders: B2bOrder[]; found?: B2bFound | null; filter?: Filter; origin: string; sent: string | null }) {
  const t = drop.terms
  const prepay = t.payment === "prepay"
  const s = drop.settlement
  const [open, setOpen] = useState<string | null>(orders[0]?.id ?? null)
  return (
    <div className="mx-auto max-w-[1100px] px-4 pb-24 pt-6 md:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[24px] tracking-tight">Дропшиппинг</h1>
          <p className="mt-1 text-[13px] text-muted">Продаёте у себя — отправляем вашему покупателю напрямую, без чеков и упаковки Laflamme.</p>
        </div>
        <Link href="/drop/new" className="rounded-full bg-foreground px-6 py-3 text-[14px] text-background">Новый заказ</Link>
      </div>
      {/* После оформления — подытог заказа (его удобно заскринить для менеджера); не нашли заказ — короткая строка */}
      {sent && (orders.find((o) => String(o.number) === sent)
        ? <DropSummary order={orders.find((o) => String(o.number) === sent)!} prepay={prepay} />
        : <p className="mt-4 rounded-xl bg-emerald-50 px-4 py-3 text-[14px] text-emerald-900">Заказ № {sent} отправлен. Менеджер подтвердит наличие{prepay ? ", для обычного заказа — пришлёт реквизиты для оплаты покупателем" : ""}.</p>)}

      <div className="mt-6 grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <section className="rounded-2xl border border-line p-4">
          <h2 className="eyebrow text-muted">Ваши условия</h2>
          <dl className="mt-3 space-y-2 text-[13px]">
            <div className="flex justify-between gap-3"><dt className="text-muted">Оплата</dt><dd className="text-right">{!prepay ? `все заказы — во взаимозачёт, ${t.days} дн.` : t.site_deferred ? "заказы с сайта — во взаимозачёт, остальные оплачивает покупатель" : "покупатель оплачивает заказ до отправки"}</dd></div>
            {!prepay && t.limit && <div className="flex justify-between gap-3"><dt className="text-muted">Лимит неоплаченного</dt><dd>{rub(t.limit)}</dd></div>}
            <div className="flex justify-between gap-3"><dt className="text-muted">Отправка</dt><dd className="text-right">{t.cdek ? "ваша накладная или СДЭК от нас" : "по вашей накладной"}</dd></div>
          </dl>
          <h2 className="eyebrow mt-5 text-muted">Взаиморасчёт сейчас{s.orders ? ` · ${s.orders} заказ.` : ""}</h2>
          <dl className="mt-3 space-y-2 text-[13px]">
            <div className="flex justify-between gap-3"><dt className="text-muted">Заказы с сайта — вы должны</dt><dd className="font-mono">{rub(s.site_owed)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-muted">Ваш заработок — должны вам</dt><dd className="font-mono">{rub(s.commission)}</dd></div>
            <div className="flex justify-between gap-3 border-t border-line pt-2"><dt>{s.net >= 0 ? "Итого вы переводите" : "Итого переводим вам"}</dt><dd className="font-mono">{rub(Math.abs(s.net))}</dd></div>
            {drop.terms.deposit && <div className="flex justify-between gap-3"><dt className="text-muted">Депозит на выкуп</dt><dd className="font-mono">{rub(drop.deposit)}</dd></div>}
            <div><Link href="/money" className="text-[12px] text-muted underline underline-offset-4 hover:text-foreground">Подробно: кто кому должен и почему</Link></div>
          </dl>
          <p className="mt-3 text-[12px] leading-relaxed text-muted">Взаимозачёт — раз в месяц по отправленным заказам. Цены дропа видны в каталоге и в карточке товара. Фото товара одним архивом — кнопка «Скачать фото» в карточке.</p>
        </section>
        <section className="rounded-2xl border border-line p-4">
          <h2 className="eyebrow text-muted">Каталог для вашей площадки</h2>
          <div className="mt-3"><Feed origin={origin} initial={drop.feed_token} /></div>
        </section>
      </div>

      <h2 className="mt-10 text-[18px] tracking-tight">Заказы</h2>
      <OrderFilters key={`${filter.q}|${filter.month}|${filter.status}`} filter={filter} found={found} />
      {!orders.length && !found && <p className="mt-3 text-[14px] text-muted">Заказов пока нет.</p>}
      <div className="mt-3 space-y-3">
        {orders.map((o) => {
          const d = o.drop!
          const r = d.recipient
          return (
            <div key={o.id} className="rounded-2xl border border-line">
              <button type="button" onClick={() => setOpen(open === o.id ? null : o.id)} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left">
                <span className="text-[15px]">№ {o.number}{d.partner_ref && <span className="text-muted"> · у вас {d.partner_ref}</span>}</span>
                <span className="text-[12px] text-muted">{date(o.created_at)}</span>
                <span className={`rounded-full px-2.5 py-0.5 text-[12px] ${o.fake ? "bg-red-100 text-red-900" : (TONE[o.status] ?? "")}`}>{o.status_label}</span>
                <span className="text-[13px] text-muted">{r?.name}{r?.city ? `, ${r.city}` : ""}</span>
                {d.money.sale_pct !== null && <span className="rounded-full bg-sale/10 px-2.5 py-0.5 text-[12px] text-sale">распродажа −{d.money.sale_pct}%</span>}
                {d.money.sale_own && <span className="rounded-full bg-sale/10 px-2.5 py-0.5 text-[12px] text-sale">распродажа в депозит</span>}
                {d.money.commission > 0 && !d.money.sale_pct && <span className="text-[12px] text-emerald-800">заработок {rub(d.money.commission)}</span>}
                {o.returned_total > 0 && <span className="rounded-full bg-black/5 px-2.5 py-0.5 text-[12px]">возврат {rub(o.returned_total)}</span>}
                <span className="ml-auto font-mono text-[14px]">{rub(d.money.due)}</span>
                <span className="text-[12px] text-muted">{payState(o)}</span>
              </button>
              {open === o.id && (
                <div className="border-t border-line px-4 py-3 text-[13px]">
                  <div className="grid gap-3 md:grid-cols-2">
                    <div>
                      <p className="eyebrow text-muted">Получатель</p>
                      <p className="mt-1">{r?.name}, {r?.phone}{r?.email ? `, ${r.email}` : ""}</p>
                      {d.shipping === "cdek" && r && <p className="text-muted">{r.city}, {r.delivery === "door" ? r.address : `ПВЗ ${r.pvz_address ?? r.pvz_code ?? ""}`}</p>}
                    </div>
                    <div>
                      <p className="eyebrow text-muted">Отправка</p>
                      <p className="mt-1">{d.shipping === "cdek" ? `СДЭК от магазина · ${rub(d.delivery_cost)}` : d.carrier ? `${d.carrier} от магазина · ${rub(d.delivery_cost)}` : "По вашей накладной"}</p>
                      {d.track_number && <p>Трек: {d.track_url ? <a href={d.track_url} target="_blank" rel="noreferrer" className="underline underline-offset-4">{d.track_number}</a> : d.track_number}</p>}
                      <p className="eyebrow mt-3 text-muted">Деньги</p>
                      {d.money.sale_own
                        ? <p className="mt-1">Распродажа в депозит, продажи {rub(d.money.retail)}: {d.deferred ? "вы должны" : "покупатель платит"} {rub(d.money.due)}{d.deferred ? " во взаимозачёт" : ""}. {d.money.commission > 0 ? <>Ваш заработок {rub(d.money.commission)} — во взаимозачёт</> : "Заработка нет"}{d.money.deposit ? <>, на депозит +{rub(d.money.deposit)} после отправки</> : ", депозита нет"}</p>
                        : d.money.sale_pct !== null
                        ? <p className="mt-1">Распродажа −{d.money.sale_pct}%: {d.deferred ? "вы должны" : "покупатель платит"} {rub(d.money.due)}{d.deferred ? " во взаимозачёт" : ""}. Комиссии нет{d.money.deposit ? <>, на депозит +{rub(d.money.deposit)} после отправки</> : null}</p>
                        : d.money.deposit > 0
                        ? <p className="mt-1">Своя цена: {d.deferred ? "вы должны" : "покупатель платит"} {rub(d.money.due)}{d.deferred ? " во взаимозачёт" : ""}. Ваш заработок {rub(d.money.deposit)} — на депозит после отправки</p>
                        : d.money.commission === 0 && d.money.retail > 0
                        ? <p className="mt-1">Без комиссии: {d.deferred ? "вы должны" : "покупатель платит"} полную цену {rub(d.money.due)}{d.deferred ? " во взаимозачёт" : ""}</p>
                        : d.deferred
                        ? <p className="mt-1">Заказ с сайта: вы должны {rub(d.money.drop)}{d.money.delivery ? ` + доставка ${rub(d.money.delivery)} = ${rub(d.money.due)}` : ""} во взаимозачёт{d.money.commission > 0 ? `, ваш заработок ${rub(d.money.commission)} остаётся у вас` : ""}</p>
                        : <p className="mt-1">Покупатель платит {rub(d.money.retail)}{d.money.delivery ? ` + доставка ${rub(d.money.delivery)} = ${rub(d.money.due)}` : ""}, ваш заработок {rub(d.money.commission)} во взаимозачёт</p>}
                      {d.shipping === "own" && o.status !== "canceled" && o.status !== "shipped" && (
                        <div className="mt-2">
                          {d.has_label ? <p className="mb-1 text-[12px] text-emerald-800">Накладная получена</p> : <p className="mb-1 text-[12px] text-sale">Нужна накладная</p>}
                          <UploadDrop url={`/api/b2b/drop/orders/${o.id}/label`} title={d.has_label ? "Заменить накладную" : "Накладная"} />
                        </div>
                      )}
                      {o.status !== "canceled" && (
                        <div className="mt-2">
                          <ReceiptList orderId={o.id} files={o.files ?? []} editable={o.receipts_editable} />
                          <UploadDrop url={`/api/b2b/orders/${o.id}/receipt`} title={o.receipts ? "Добавить ещё чек" : "Чек об оплате"} done={o.receipts ? `приложено: ${o.receipts}` : null} multiple />
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="mt-3 divide-y divide-line border-t border-line">
                    {o.items.map((i, k) => (
                      <div key={k} className="flex items-center gap-3 py-2">
                        <div className="h-12 w-9 shrink-0 overflow-hidden rounded bg-[#f2f2f2]">{i.image && <B2bImg src={i.image} sizes="36px" />}</div>
                        <div className="min-w-0 flex-1">
                          <span className="font-mono text-[11px] uppercase text-muted">{i.brand} </span>
                          {i.handle ? <Link href={`/product/${i.handle}`} className="hover:underline">{i.title}</Link> : i.title}
                          {i.size && <span className="text-muted"> · {i.size}</span>}
                          {i.returned_qty > 0 && <span className="text-sale"> · возврат {i.returned_qty} шт</span>}
                          {i.deposit && <span className="text-sale"> · распродажа</span>}
                        </div>
                        <span className="text-right font-mono">{i.qty} × {rub(Math.max(i.retail_price ?? 0, i.price))}{(i.retail_price ?? 0) > i.price && <span className="block text-[11px] text-muted">{i.deposit ? "нам" : "ваша цена"} {rub(i.price)}</span>}</span>
                      </div>
                    ))}
                  </div>
                  {d.editable && (
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      <Link href={`/drop/edit/${o.id}`} className="pill pill-sm">Изменить состав</Link>
                      <span className="text-[12px] text-muted">добавить или убрать товар, количество, цена продажи — пока заказ не отправлен</span>
                    </div>
                  )}
                  {d.recipient_editable && (
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                      <RecipientEdit key={JSON.stringify(d.recipient)} orderId={o.id} recipient={d.recipient} shipping={d.shipping} />
                    </div>
                  )}
                  {o.returned_total > 0 && <p className="mt-2 text-[12px] text-muted">Возврат на {rub(o.returned_total)}{d.paid_at ? (o.refunded_at ? `, деньги вернули ${date(o.refunded_at)}` : " — вернём деньги") : " — к оплате меньше на эту сумму"}</p>}
                  {o.comment && <p className="mt-2 text-[12px] text-muted">Комментарий: {o.comment}</p>}
                </div>
              )}
            </div>
          )
        })}
      </div>
      {found && found.total > orders.length && (
        <div className="mt-4 text-center">
          <Link scroll={false} href={`?${new URLSearchParams({ ...(filter.q ? { q: filter.q } : {}), ...(filter.month ? { month: filter.month } : {}), ...(filter.status ? { status: filter.status } : {}), limit: String(filter.limit + 30) })}`} className="pill">Показать ещё · {Math.min(30, found.total - orders.length)} из {found.total - orders.length}</Link>
        </div>
      )}
    </div>
  )
}
