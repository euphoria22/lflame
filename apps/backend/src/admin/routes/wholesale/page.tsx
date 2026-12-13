import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Buildings } from "@medusajs/icons"
import { Badge, Button, Container, Heading, Input, Label, Select, Text, Textarea, toast } from "@medusajs/ui"
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react"

import { CityPick, type CdekCity, PointPick } from "../../lib/cdek-pick"

/**
 * Опт: заявки партнёров (одобрение → резерв в МойСклад → согласование → оплата → отгрузка),
 * партнёры (проверка анкет, индивидуальные наценки) и общие правила цен.
 */
type Status = "new" | "approved" | "confirmed" | "paid" | "shipped" | "canceled"
type Pay = "cash" | "transfer"
type Partner = {
  id: string; email: string; company: string; inn: string | null; contact_name: string; phone: string; city: string; links: string | null
  about: string | null; status: "pending" | "approved" | "rejected" | "blocked"; manager_note: string | null; created_at: string
  orders?: number; paid_total?: number; ms_counterparty_id: string | null
  dropship: boolean; drop_payment: "prepay" | "deferred"; drop_days: number; drop_limit: number | null; drop_cdek: boolean; drop_sender: string | null; ms_channel: string | null
  drop_auto: boolean; drop_site_deferred: boolean; sale_enabled: boolean; deposit_enabled: boolean; custom_price_enabled: boolean; custom_price_mode: "commission" | "discount"; deposit_k: number; site_no_commission: boolean; sale_own_enabled: boolean; deposit_k_high: number | null; deposit_high_from: number | null; sale_own_promo?: boolean
; terms_template_id?: string | null }
type Scope = "wholesale" | "dropship"
type Rule = { id: string; partner_id: string | null; brand: string | null; category: string | null; mode: "markup_cost" | "discount_retail"; value: number; scope: Scope | null; preorder: boolean }
type Recipient = { name: string; phone: string; email: string | null; delivery: "pvz" | "door"; city: string; city_code: number | null; pvz_code: string | null; pvz_address: string | null; address: string | null }
type Item = { id: string; title: string; brand: string | null; size: string | null; sku: string | null; image: string | null; qty: number; price: number; retail_price: number | null; ms_assortment: string | null; variant_id: string | null; returned_qty: number; cost?: number | null }
type Order = {
  id: string; number: number; partner_id: string; status: Status; payment: Pay; comment: string | null; manager_note: string | null
  total: number; units: number; ms_order_id: string | null; ms_error: string | null; created_at: string
  history?: { at: string; who: string; text: string }[] | null; partner?: { company: string; city: string } | null
  kind: "wholesale" | "dropship"; recipient: Recipient | null; shipping: "own" | "cdek" | null; carrier?: string | null; partner_ref: string | null; delivery_cost: number
  track_number: string | null; cdek_uuid: string | null; paid_at: string | null; due_at: string | null
  returned_total: number; refunded_at: string | null
  deferred: boolean; from_site: boolean; shipped_at: string | null; settled_at: string | null; sale_pct: number | null; deposit_k: number | null; no_commission: boolean; fake: boolean
  custom_pct: number | null; custom_mode: "commission" | "discount" | null; custom_deposit: boolean; sale_own: boolean
}
type Config = { transfer_pct: number; no_cost_discount_pct: number; min_order: number; rounding: number }
type Size = { variant_id: string; size: string; sku: string | null; stock: number; retail: number; cash: number; transfer: number; drop?: number; cost?: number | null; ask?: boolean }
type Found = { id: string; title: string; brand: { name: string } | null; image: string | null; cost: number | null; preorder: boolean; sizes: Size[] }

const STATUS: Record<Status, { label: string; color: "orange" | "blue" | "purple" | "green" | "grey" | "red" }> = {
  new: { label: "Новая", color: "orange" }, approved: { label: "Резерв", color: "blue" }, confirmed: { label: "Согласована", color: "purple" },
  paid: { label: "Оплачена", color: "green" }, shipped: { label: "Отгружена", color: "grey" }, canceled: { label: "Отменена", color: "red" },
}
const PSTATUS: Record<Partner["status"], { label: string; color: "orange" | "green" | "red" | "grey" }> = {
  pending: { label: "Ждёт проверки", color: "orange" }, approved: { label: "Работает", color: "green" }, rejected: { label: "Отклонён", color: "grey" }, blocked: { label: "Закрыт", color: "red" },
}
const NEXT: Partial<Record<Status, { to: Status; label: string }>> = {
  new: { to: "approved", label: "Одобрить и зарезервировать" }, approved: { to: "confirmed", label: "Состав согласован" },
  confirmed: { to: "paid", label: "Оплата получена" }, paid: { to: "shipped", label: "Отгружено" },
}
const PAY: Record<Pay, string> = { cash: "Физлицо", transfer: "Юрлицо, перевод" }
const SCOPE: Record<Scope, string> = { wholesale: "только опт", dropship: "только дроп" }
const DROP_STATUS: Record<Status, string> = { new: "Новый", approved: "Принят, резерв", confirmed: "Принят, резерв", paid: "Оплачен", shipped: "Отправлен", canceled: "Отменён" }
/** Себестоимости нет или 0 — нужно уточнить в МойСклад (графа «Себестоимость» в остатках) */
const NoCost = () => <Badge size="2xsmall" color="orange" className="ml-2 align-middle">Требуется уточнение себестоимости</Badge>
/** Деньги дроп-заказа (как на сервере, lib/wholesale/settlement.ts): розница, цена партнёра, комиссия, кто сколько платит */
function dropMoney(o: Order, items: Item[]) {
  let retail = 0, drop = 0
  // Распродажа со своей ценой: retail_price — цена продажи партнёра, price — наша часть; множитель 0 — был заработок
  if (o.sale_own) {
    for (const i of items) { const q = i.qty - (i.returned_qty ?? 0); if (q > 0) { drop += q * i.price; retail += q * Math.max(i.retail_price ?? i.price, i.price) } }
    const delivery = drop > 0 ? o.delivery_cost : 0
    return { retail, drop, commission: retail - drop, delivery, due: (o.deferred ? drop : retail) + delivery, deposit: drop * (o.deposit_k ?? 0) }
  }
  for (const i of items) {
    const q = i.qty - (i.returned_qty ?? 0)
    if (q <= 0) continue
    drop += q * i.price
    retail += q * (o.sale_pct === null && i.retail_price && i.retail_price > i.price ? i.retail_price : i.price)
  }
  if (o.no_commission) drop = retail
  // Своя цена с заработком на депозит: во взаимозачёте комиссии нет, заработок — на депозит
  let customDeposit = 0
  if (o.custom_deposit && o.sale_pct === null) { customDeposit = retail - drop; drop = retail }
  const delivery = drop > 0 ? o.delivery_cost : 0
  return { retail, drop, commission: retail - drop, delivery, due: (o.deferred ? drop : retail) + delivery, deposit: o.sale_pct === null ? customDeposit : drop * (o.deposit_k ?? 2) }
}
const rub = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} ₽`
const date = (s: string) => new Date(s).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })

async function api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const r = await fetch(path, { method: init?.method ?? "GET", credentials: "include", headers: { "content-type": "application/json" }, body: init?.body ? JSON.stringify(init.body) : undefined })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error((d as { message?: string }).message ?? "Ошибка")
  return d as T
}

function useTaxonomy() {
  const [brands, setBrands] = useState<{ handle: string; name: string }[]>([])
  const [cats, setCats] = useState<{ handle: string; name: string }[]>([])
  useEffect(() => {
    api<{ brands: { handle: string; name: string }[] }>("/admin/site-brands").then((d) => setBrands([...d.brands].sort((a, b) => a.name.localeCompare(b.name)))).catch(() => null)
    api<{ product_categories: { handle: string; name: string }[] }>("/admin/product-categories?limit=1000&fields=handle,name").then((d) => setCats([...d.product_categories].sort((a, b) => a.name.localeCompare(b.name)))).catch(() => null)
  }, [])
  return { brands, cats }
}

// ——— Правила цен (общие и партнёра) ———

function Rules({ partnerId }: { partnerId: string | null }) {
  const { brands, cats } = useTaxonomy()
  const [rules, setRules] = useState<Rule[]>([])
  const [draft, setDraft] = useState({ brand: "", category: "", mode: "markup_cost" as Rule["mode"], value: "", scope: "" as "" | Scope, preorder: false })
  const load = useCallback(() => {
    api<{ rules: Rule[] }>(`/admin/wholesale/rules${partnerId ? `?partner_id=${partnerId}` : ""}`).then((d) => setRules(d.rules.filter((r) => (partnerId ? r.partner_id === partnerId : !r.partner_id)))).catch((e) => toast.error(e.message))
  }, [partnerId])
  useEffect(load, [load])
  const name = (list: { handle: string; name: string }[], h: string | null) => (h ? list.find((x) => x.handle === h)?.name ?? h : null)
  const add = async () => {
    try {
      await api("/admin/wholesale/rules", { method: "POST", body: { partner_id: partnerId, brand: draft.brand || null, category: draft.category || null, mode: draft.mode, value: Number(draft.value.replace(",", ".")), scope: draft.scope || null, preorder: draft.preorder } })
      setDraft({ ...draft, value: "" })
      load()
      toast.success("Правило сохранено")
    } catch (e) { toast.error((e as Error).message) }
  }
  const remove = async (id: string) => { await api(`/admin/wholesale/rules/${id}`, { method: "DELETE" }); load() }
  const w = (r: Rule) => Number(!!r.scope) * 8 + Number(!!r.preorder) * 5 + Number(!!r.brand) * 2 + Number(!!r.category)
  const sorted = [...rules].sort((a, b) => w(a) - w(b))
  return (
    <div className="flex flex-col gap-3">
      {!sorted.length && <Text size="small" className="text-ui-fg-subtle">{partnerId ? "Своих правил нет — действуют общие." : "Общих правил нет — действует скидка 30% от розницы."}</Text>}
      {sorted.map((r) => (
        <div key={r.id} className="flex items-center justify-between gap-3 rounded-md border border-ui-border-base px-3 py-2 text-sm">
          <span>
            <b>{[name(brands, r.brand), name(cats, r.category)].filter(Boolean).join(" · ") || "Все товары"}</b>
            {r.scope && <Badge size="2xsmall" color={r.scope === "dropship" ? "purple" : "blue"} className="ml-2">{SCOPE[r.scope]}</Badge>}
            {r.preorder && <Badge size="2xsmall" color="orange" className="ml-2">Предзаказ</Badge>}
            <span className="text-ui-fg-subtle"> — {r.mode === "markup_cost" ? `себестоимость + ${r.value}%` : `розница − ${r.value}%`}</span>
          </span>
          <Button size="small" variant="transparent" onClick={() => remove(r.id)}>Удалить</Button>
        </div>
      ))}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-7">
        <Select value={draft.scope || "_"} onValueChange={(v) => setDraft({ ...draft, scope: v === "_" ? "" : (v as Scope) })}>
          <Select.Trigger><Select.Value /></Select.Trigger>
          <Select.Content><Select.Item value="_">Опт и дроп</Select.Item><Select.Item value="wholesale">Только опт</Select.Item><Select.Item value="dropship">Только дроп</Select.Item></Select.Content>
        </Select>
        <Select value={draft.preorder ? "pre" : "_"} onValueChange={(v) => setDraft({ ...draft, preorder: v === "pre" })}>
          <Select.Trigger><Select.Value /></Select.Trigger>
          <Select.Content><Select.Item value="_">Все товары</Select.Item><Select.Item value="pre">Только предзаказ</Select.Item></Select.Content>
        </Select>
        <Select value={draft.brand || "_"} onValueChange={(v) => setDraft({ ...draft, brand: v === "_" ? "" : v })}>
          <Select.Trigger><Select.Value placeholder="Бренд" /></Select.Trigger>
          <Select.Content><Select.Item value="_">Все бренды</Select.Item>{brands.map((b) => <Select.Item key={b.handle} value={b.handle}>{b.name}</Select.Item>)}</Select.Content>
        </Select>
        <Select value={draft.category || "_"} onValueChange={(v) => setDraft({ ...draft, category: v === "_" ? "" : v })}>
          <Select.Trigger><Select.Value placeholder="Категория" /></Select.Trigger>
          <Select.Content><Select.Item value="_">Все категории</Select.Item>{cats.map((c) => <Select.Item key={c.handle} value={c.handle}>{c.name}</Select.Item>)}</Select.Content>
        </Select>
        <Select value={draft.mode} onValueChange={(v) => setDraft({ ...draft, mode: v as Rule["mode"] })}>
          <Select.Trigger><Select.Value /></Select.Trigger>
          <Select.Content><Select.Item value="markup_cost">Наценка на себестоимость, %</Select.Item><Select.Item value="discount_retail">Скидка от розницы, %</Select.Item></Select.Content>
        </Select>
        <Input placeholder="%" inputMode="decimal" value={draft.value} onChange={(e) => setDraft({ ...draft, value: e.target.value })} />
        <Button variant="secondary" disabled={!draft.value} onClick={add}>Добавить</Button>
      </div>
      <Text size="xsmall" className="text-ui-fg-muted">
        Действует самое точное правило: {partnerId ? "правила партнёра важнее общих; " : ""}«только опт» или «только дроп» важнее общего для обоих; для товаров на предзаказ правило «только предзаказ» важнее остальных; дальше бренд + категория → бренд → категория → все товары. Цена не ниже себестоимости и не выше розницы.
        Себестоимость — из МойСклад, графа «Себестоимость» в остатках. Если её нет, партнёр видит «Требует уточнения» и не может заказать этот товар.
      </Text>
    </div>
  )
}

// ——— Скрытое в оптовом кабинете ———

type HiddenRow = { id: string; kind: "brand" | "category" | "product"; value: string; title: string | null }

function HiddenList({ partnerId }: { partnerId: string | null }) {
  const { brands, cats } = useTaxonomy()
  const [rows, setRows] = useState<HiddenRow[]>([])
  const [brand, setBrand] = useState("")
  const [cat, setCat] = useState("")
  const [q, setQ] = useState("")
  const [found, setFound] = useState<Found[]>([])
  const load = useCallback(() => {
    api<{ hidden: HiddenRow[] }>(`/admin/wholesale/hidden${partnerId ? `?partner_id=${partnerId}` : ""}`).then((d) => setRows(d.hidden)).catch((e) => toast.error(e.message))
  }, [partnerId])
  useEffect(load, [load])
  const add = async (kind: HiddenRow["kind"], value: string) => {
    if (!value) return
    try { await api("/admin/wholesale/hidden", { method: "POST", body: { partner_id: partnerId, kind, value } }); load(); toast.success("Скрыто") } catch (e) { toast.error((e as Error).message) }
  }
  const remove = async (id: string) => { await api(`/admin/wholesale/hidden/${id}`, { method: "DELETE" }); load() }
  const search = async () => setFound((await api<{ items: Found[] }>(`/admin/wholesale/search?q=${encodeURIComponent(q)}&partner_id=${partnerId ?? ""}`)).items)
  const name = (r: HiddenRow) => r.kind === "brand" ? brands.find((b) => b.handle === r.value)?.name ?? r.value : r.kind === "category" ? cats.find((c) => c.handle === r.value)?.name ?? r.value : r.title ?? r.value
  const KIND = { brand: "Бренд", category: "Категория", product: "Товар" }
  const hiddenProducts = new Set(rows.filter((r) => r.kind === "product").map((r) => r.value))
  return (
    <div className="flex flex-col gap-3">
      {!rows.length && <Text size="small" className="text-ui-fg-subtle">Ничего не скрыто{partnerId ? " — партнёр видит то же, что и все" : " — партнёры видят весь каталог сайта"}.</Text>}
      {rows.map((r) => (
        <div key={r.id} className="flex items-center justify-between gap-3 rounded-md border border-ui-border-base px-3 py-2 text-sm">
          <span><span className="text-ui-fg-subtle">{KIND[r.kind]}:</span> <b>{name(r)}</b></span>
          <Button size="small" variant="transparent" onClick={() => remove(r.id)}>Показывать</Button>
        </div>
      ))}
      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        <div className="flex gap-2">
          <Select value={brand || "_"} onValueChange={(v) => setBrand(v === "_" ? "" : v)}>
            <Select.Trigger><Select.Value placeholder="Бренд" /></Select.Trigger>
            <Select.Content><Select.Item value="_">Выберите бренд</Select.Item>{brands.map((b) => <Select.Item key={b.handle} value={b.handle}>{b.name}</Select.Item>)}</Select.Content>
          </Select>
          <Button variant="secondary" disabled={!brand} onClick={() => { add("brand", brand); setBrand("") }}>Скрыть бренд</Button>
        </div>
        <div className="flex gap-2">
          <Select value={cat || "_"} onValueChange={(v) => setCat(v === "_" ? "" : v)}>
            <Select.Trigger><Select.Value placeholder="Категория" /></Select.Trigger>
            <Select.Content><Select.Item value="_">Выберите категорию</Select.Item>{cats.map((c) => <Select.Item key={c.handle} value={c.handle}>{c.name}</Select.Item>)}</Select.Content>
          </Select>
          <Button variant="secondary" disabled={!cat} onClick={() => { add("category", cat); setCat("") }}>Скрыть категорию</Button>
        </div>
      </div>
      <div className="flex gap-2"><Input placeholder="Товар: название или артикул" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search()} /><Button variant="secondary" onClick={search}>Найти</Button></div>
      {found.slice(0, 10).map((f) => (
        <div key={f.id} className="flex items-center justify-between gap-3 text-sm">
          <span className="flex items-center gap-2 truncate">{f.image && <img src={f.image} alt="" className="h-8 w-6 rounded object-contain" />}{f.brand?.name} · {f.title}</span>
          {hiddenProducts.has(f.id) ? <Text size="small" className="text-ui-fg-subtle">скрыт</Text> : <Button size="small" variant="secondary" onClick={() => add("product", f.id)}>Скрыть</Button>}
        </div>
      ))}
    </div>
  )
}

// ——— Проверка цен: что увидит партнёр ———

function PriceCheck({ partnerId }: { partnerId: string | null }) {
  const [q, setQ] = useState("")
  const [items, setItems] = useState<Found[]>([])
  const search = async () => {
    try { setItems((await api<{ items: Found[] }>(`/admin/wholesale/search?q=${encodeURIComponent(q)}&partner_id=${partnerId ?? ""}`)).items) } catch (e) { toast.error((e as Error).message) }
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2"><Input placeholder="Товар или артикул" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search()} /><Button variant="secondary" onClick={search}>Проверить цены</Button></div>
      {items.slice(0, 8).map((i) => (
        <div key={i.id} className="flex flex-col gap-1 border-b border-ui-border-base pb-2 text-sm last:border-0">
          <span className="truncate font-medium">{i.brand?.name} · {i.title}</span>
          {/* Себестоимость своя у каждого размера: у размера без неё (предзаказ в пути) цена «себестоимость + %» требует уточнения */}
          {i.sizes.map((s) => (
            <div key={s.variant_id} className="flex justify-between gap-3 text-ui-fg-subtle">
              <span className="w-16 shrink-0 text-ui-fg-base">{s.size}</span>
              <span className="text-right">
                себестоимость {s.cost ? rub(s.cost) : "—"}{!s.cost && <NoCost />} · розница {rub(s.retail)} · {s.ask ? <b className="text-ui-fg-error">требует уточнения</b> : <><b className="text-ui-fg-base">физлицо {rub(s.cash)}</b> · юрлицо {rub(s.transfer)}</>}{s.drop !== undefined ? <> · дроп <b className="text-ui-fg-base">{rub(s.drop)}</b></> : null}
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

// ——— Дроп-заказ: получатель, накладная, СДЭК, трек, оплата ———

function DropPanel({ order, items, partner, label, busy, act }: {
  order: Order; items: Item[]; partner: Partner; label: { name: string } | null; busy: boolean
  act: (fn: () => Promise<{ order: Order; items: Item[] } | null>, ok: string) => Promise<void>
}) {
  const r = order.recipient
  const [track, setTrack] = useState(order.track_number ?? "")
  const base = `/admin/wholesale/orders/${order.id}`
  const due = order.due_at ? new Date(order.due_at) : null
  const m = dropMoney(order, items)
  return (
    <div className="grid gap-4 px-6 py-4 text-sm md:grid-cols-3">
      <div>
        <Text size="small" weight="plus">Получатель</Text>
        {r ? (
          <div className="mt-1 text-ui-fg-subtle">
            <div className="text-ui-fg-base">{r.name}</div>
            <div>{r.phone}{r.email ? ` · ${r.email}` : ""}</div>
            {r.city && <div>{r.city}</div>}
            {order.shipping === "cdek" && <div>{r.delivery === "door" ? `Курьер: ${r.address ?? ""}` : `ПВЗ ${r.pvz_code ?? ""}${r.pvz_address ? `, ${r.pvz_address}` : ""}`}</div>}
          </div>
        ) : <Text size="small" className="text-ui-fg-subtle">нет данных</Text>}
        {order.partner_ref && <Text size="small" className="mt-1">Номер у партнёра: {order.partner_ref}</Text>}
        {order.status !== "canceled" && order.status !== "shipped" && !order.settled_at && (order.cdek_uuid || order.track_number
          ? <Text size="xsmall" className="mt-2 text-ui-fg-muted">Получателя не поменять: заказ уже передан в доставку{order.cdek_uuid ? " (есть накладная СДЭК)" : " (есть трек-номер)"}</Text>
          : <DropRecipient order={order} busy={busy} act={act} />)}
      </div>
      <div>
        <Text size="small" weight="plus">Отправка</Text>
        <Text size="small" className="mt-1 text-ui-fg-subtle">
          {order.shipping === "cdek" ? `СДЭК от магазина, отправитель «${partner.drop_sender || partner.company}» · доставка ${rub(order.delivery_cost)}` : order.carrier ? `${order.carrier} от магазина · доставка ${rub(order.delivery_cost)}` : `Накладная партнёра${order.delivery_cost ? ` · доставка ${rub(order.delivery_cost)}` : ""}`}
        </Text>
        <Text size="xsmall" className="text-ui-fg-muted">Без чека и фирменной упаковки LAFLAMME</Text>
        <div className="mt-2 flex flex-wrap gap-2">
          {order.shipping !== "cdek" && !order.carrier && (label
            ? <a className="text-ui-fg-interactive" href={`${base}/label`} target="_blank" rel="noreferrer">Накладная: {label.name} ↗</a>
            : <Badge size="2xsmall" color="orange">Ждём накладную от партнёра</Badge>)}
          {order.shipping === "cdek" && !order.cdek_uuid && order.status !== "canceled" && (
            <Button size="small" variant="secondary" isLoading={busy} disabled={order.status === "new"} onClick={() => act(() => api(`${base}/cdek`, { method: "POST" }), "Заказ в СДЭК создан")}>Создать накладную СДЭК</Button>
          )}
          {order.cdek_uuid && <a className="text-ui-fg-interactive" href={`${base}/cdek-label`} target="_blank" rel="noreferrer">Ярлык СДЭК (PDF) ↗</a>}
        </div>
        {!order.settled_at && order.status !== "canceled" && <DropDelivery order={order} busy={busy} act={act} />}
        <div className="mt-2 flex gap-2">
          <Input size="small" placeholder="Трек-номер" value={track} onChange={(e) => setTrack(e.target.value)} />
          <Button size="small" variant="secondary" disabled={busy || track === (order.track_number ?? "")} onClick={() => act(() => api(`${base}/track`, { method: "POST", body: { track } }), "Трек сохранён")}>Сохранить</Button>
        </div>
      </div>
      <div>
        <Text size="small" weight="plus">Оплата{order.from_site ? " · заказ с сайта" : ""}{order.sale_pct !== null ? ` · распродажа −${order.sale_pct}%` : ""}{order.sale_own ? " · распродажа, своя цена" : ""}{order.custom_pct !== null ? ` · своя цена` : ""}</Text>
        {order.custom_pct !== null ? (
          <Text size="small" className="mt-1 text-ui-fg-subtle">
            Цена продажи партнёра {rub(m.retail)}; {order.custom_mode === "discount" ? `его цена — наша розница −${order.custom_pct}%` : `его комиссия ${order.custom_pct}% от цены продажи`}.{" "}
            {order.deferred ? "Деньги у партнёра: он должен" : "Покупатель платит нам"} <b className="text-ui-fg-base">{rub(m.due)}</b>{m.delivery ? ` (в т. ч. доставка ${rub(m.delivery)})` : ""}.{" "}
            {order.custom_deposit ? <>Заработок партнёра {rub(m.deposit)} — на депозит после отправки</> : <>Заработок партнёра {rub(m.commission)} — во взаимозачёт</>}
          </Text>
        ) : order.sale_own ? (
          <Text size="small" className="mt-1 text-ui-fg-subtle">
            Партнёр продал за {rub(m.retail)}, нам — не больше цены сайта: {order.deferred ? "он должен" : "покупатель платит нам"} <b className="text-ui-fg-base">{rub(m.due)}</b>{m.delivery ? ` (в т. ч. доставка ${rub(m.delivery)})` : ""}.{" "}
            {m.commission > 0 ? <>Продал дороже сайта: заработок партнёра {rub(m.commission)} — во взаимозачёт, депозита нет</> : <>Заработка нет — депозит партнёра +{rub(m.deposit)} (× {order.deposit_k ?? 0}) после отправки</>}
          </Text>
        ) : order.sale_pct !== null ? (
          <Text size="small" className="mt-1 text-ui-fg-subtle">
            {order.deferred ? "Деньги у партнёра: он должен" : "Покупатель платит нам"} <b className="text-ui-fg-base">{rub(m.due)}</b>{m.delivery ? ` (в т. ч. доставка ${rub(m.delivery)})` : ""}. Комиссии нет — депозит партнёра +{rub(m.deposit)} (× {order.deposit_k ?? 2}) после отправки
          </Text>
        ) : order.no_commission ? (
          <Text size="small" className="mt-1 text-ui-fg-subtle">
            Без комиссии: {order.deferred ? "партнёр должен" : "покупатель платит нам"} полную цену <b className="text-ui-fg-base">{rub(m.due)}</b>{m.delivery ? ` (в т. ч. доставка ${rub(m.delivery)})` : ""}
          </Text>
        ) : order.deferred ? (
          <Text size="small" className="mt-1 text-ui-fg-subtle">
            Отсрочка {partner.drop_days} дн. Деньги у партнёра: он должен цену дропа {rub(m.drop)}{m.delivery ? ` + доставка ${rub(m.delivery)}` : ""} = <b className="text-ui-fg-base">{rub(m.due)}</b> во взаимозачёт
          </Text>
        ) : (
          <Text size="small" className="mt-1 text-ui-fg-subtle">
            Предоплата: покупатель платит нам цену продажи {rub(m.retail)}{m.delivery ? ` + доставка ${rub(m.delivery)}` : ""} = <b className="text-ui-fg-base">{rub(m.due)}</b>. Заработок партнёра {rub(m.commission)} — во взаимозачёт
          </Text>
        )}
        {order.sale_pct === null && !order.sale_own && order.custom_pct === null && !order.settled_at && order.status !== "canceled" && (
          <label className="mt-1 flex items-center gap-2 text-xs">
            <input type="checkbox" checked={!order.no_commission} disabled={busy} onChange={(e) => act(() => api(`${base}/commission`, { method: "POST", body: { no_commission: !e.target.checked } }), e.target.checked ? "С комиссией" : "Без комиссии")} />
            Комиссия партнёру{order.no_commission ? " не начисляется" : ""}
          </label>
        )}
        {order.sale_pct === null && !order.sale_own && !order.settled_at && order.status !== "canceled" && !(order.custom_deposit && order.status === "shipped") && (
          <DropPricing order={order} items={items} busy={busy} act={act} />
        )}
        {order.settled_at && <Badge size="2xsmall" color="grey" className="mt-1">Во взаимозачёте {new Date(order.settled_at).toLocaleDateString("ru-RU")}</Badge>}
        {order.paid_at
          ? <Badge size="2xsmall" color="green" className="mt-1">Оплачено {new Date(order.paid_at).toLocaleDateString("ru-RU")}</Badge>
          : due ? <Badge size="2xsmall" color={due < new Date() ? "red" : "orange"} className="mt-1">Оплатить до {due.toLocaleDateString("ru-RU")}</Badge> : null}
        <div className="mt-2">
          {order.status !== "canceled" && (order.paid_at
            ? <Button size="small" variant="transparent" disabled={busy} onClick={() => confirm("Снять отметку об оплате?") && act(() => api(`${base}/paid`, { method: "POST", body: { paid: false } }), "Отметка снята")}>Снять отметку</Button>
            : <Button size="small" variant="secondary" disabled={busy || order.status === "new"} onClick={() => act(() => api(`${base}/paid`, { method: "POST", body: { paid: true } }), "Оплата отмечена")}>Оплата получена</Button>)}
        </div>
      </div>
    </div>
  )
}

/** Сменить получателя или адрес дроп-заказа, пока он не передан в доставку. СДЭК от магазина — город и пункт, доставка пересчитается */
function DropRecipient({ order, busy, act }: {
  order: Order; busy: boolean
  act: (fn: () => Promise<{ order: Order; items: Item[] } | null>, ok: string) => Promise<void>
}) {
  const r = order.recipient
  const cdek = order.shipping === "cdek"
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({ name: "", phone: "", email: "", address: "" })
  const [delivery, setDelivery] = useState<"pvz" | "door">("pvz")
  const [city, setCity] = useState<CdekCity | null>(null)
  const [point, setPoint] = useState<{ code: string; address: string } | null>(null)
  const start = () => {
    setF({ name: r?.name ?? "", phone: r?.phone ?? "", email: r?.email ?? "", address: r?.address ?? "" })
    setDelivery(r?.delivery === "door" ? "door" : "pvz")
    setCity(r?.city_code ? { code: r.city_code, city: r.city, full_name: r.city } : null)
    setPoint(r?.pvz_code ? { code: r.pvz_code, address: r.pvz_address ?? "" } : null)
    setOpen(true)
  }
  if (!open) return <button type="button" className="mt-2 block text-xs text-ui-fg-interactive" disabled={busy} onClick={start}>Изменить получателя{cdek ? " или адрес" : ""}</button>
  const ok = !cdek || (f.name.trim().length > 1 && f.phone.replace(/\D/g, "").length >= 10 && city && (delivery === "pvz" ? point : f.address.trim().length > 4))
  const body = cdek
    ? { ...f, delivery, city: city?.city ?? "", city_code: city?.code ?? null, pvz_code: delivery === "pvz" ? point?.code ?? null : null, pvz_address: delivery === "pvz" ? point?.address ?? null : null, address: delivery === "door" ? f.address : null }
    : { name: f.name, phone: f.phone, email: f.email }
  return (
    <div className="mt-2 flex flex-col gap-2 rounded-md border border-ui-border-base p-3 text-xs">
      <Input size="small" placeholder="Имя и фамилия" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      <Input size="small" placeholder="Телефон" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
      <Input size="small" placeholder="Почта — необязательно" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
      {cdek ? (
        <>
          <div className="flex gap-3">
            <label className="flex items-center gap-1"><input type="radio" checked={delivery === "pvz"} onChange={() => setDelivery("pvz")} />Пункт выдачи</label>
            <label className="flex items-center gap-1"><input type="radio" checked={delivery === "door"} onChange={() => setDelivery("door")} />Курьер</label>
          </div>
          <CityPick value={city} onChange={(c) => { setCity(c); setPoint(null) }} />
          {city && delivery === "pvz" && <PointPick cityCode={city.code} value={point} onChange={(p) => setPoint(p ? { code: p.code, address: p.address } : null)} />}
          {city && delivery === "door" && <Input size="small" placeholder="Улица, дом, квартира" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} />}
          <Text size="xsmall" className="text-ui-fg-muted">Другой город или способ — стоимость доставки пересчитается по тарифу СДЭК. Партнёр увидит нового получателя в кабинете.</Text>
        </>
      ) : <Text size="xsmall" className="text-ui-fg-muted">Отправка по накладной партнёра: адрес в его накладной. Если адрес другой — партнёр должен заменить накладную.</Text>}
      <div className="flex justify-end gap-2">
        <Button size="small" variant="transparent" disabled={busy} onClick={() => setOpen(false)}>Отмена</Button>
        <Button size="small" variant="secondary" disabled={busy || !ok} onClick={() => act(() => api(`/admin/wholesale/orders/${order.id}/recipient`, { method: "POST", body }), "Получатель изменён").then(() => setOpen(false))}>Сохранить</Button>
      </div>
    </div>
  )
}

const CARRIERS = ["Почта России", "Boxberry", "Яндекс Доставка", "5Post", "DPD"]

/** Отправка нашей службой (Почта России и т. п.) с ценой доставки вручную; у СДЭК — только цена */
function DropDelivery({ order, busy, act }: {
  order: Order; busy: boolean
  act: (fn: () => Promise<{ order: Order; items: Item[] } | null>, ok: string) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const cdek = order.shipping === "cdek"
  const [kind, setKind] = useState<"partner" | "ours">(order.carrier ? "ours" : "partner")
  const [carrier, setCarrier] = useState(order.carrier ?? "Почта России")
  const [cost, setCost] = useState(String(order.delivery_cost ?? 0))
  if (!open) return (
    <button type="button" className="mt-2 block text-xs text-ui-fg-interactive" disabled={busy}
      onClick={() => { setKind(order.carrier ? "ours" : "partner"); setCarrier(order.carrier ?? "Почта России"); setCost(String(order.delivery_cost ?? 0)); setOpen(true) }}>
      {cdek ? "Изменить цену доставки" : "Изменить отправку и цену доставки"}
    </button>
  )
  const c = Number(cost.replace(",", "."))
  const ok = Number.isFinite(c) && c >= 0 && (cdek || kind === "partner" || carrier.trim().length > 0)
  return (
    <div className="mt-2 flex flex-col gap-2 rounded-md border border-ui-border-base p-3 text-xs">
      {!cdek && (
        <>
          <label className="flex items-center gap-2"><input type="radio" checked={kind === "partner"} onChange={() => setKind("partner")} />Накладная партнёра</label>
          <label className="flex items-center gap-2"><input type="radio" checked={kind === "ours"} onChange={() => setKind("ours")} />Отправляем мы другой службой</label>
          {kind === "ours" && (
            <>
              <div className="flex flex-wrap gap-1">
                {CARRIERS.map((n) => <button key={n} type="button" onClick={() => setCarrier(n)} className={`rounded-full border px-2 py-0.5 ${carrier === n ? "border-ui-fg-interactive text-ui-fg-interactive" : "border-ui-border-base text-ui-fg-subtle"}`}>{n}</button>)}
              </div>
              <Input size="small" placeholder="Название службы" value={carrier} onChange={(e) => setCarrier(e.target.value)} />
            </>
          )}
        </>
      )}
      <label className="flex items-center gap-2">
        <span className="flex-1 text-ui-fg-subtle">Цена доставки, ₽</span>
        <Input size="small" className="w-28 text-right" value={cost} onChange={(e) => setCost(e.target.value.replace(/[^\d.,]/g, ""))} />
      </label>
      <Text size="xsmall" className="text-ui-fg-muted">Доставку платит {order.deferred ? "партнёр" : "покупатель"} вместе с заказом. В комиссию и депозит партнёра она не входит.</Text>
      <div className="flex justify-end gap-2">
        <Button size="small" variant="transparent" disabled={busy} onClick={() => setOpen(false)}>Отмена</Button>
        <Button size="small" variant="secondary" disabled={busy || !ok} onClick={() => act(() => api(`/admin/wholesale/orders/${order.id}/delivery`, { method: "POST", body: { carrier: !cdek && kind === "ours" ? carrier.trim() : null, cost: c } }), "Доставка сохранена").then(() => setOpen(false))}>Сохранить</Button>
      </div>
    </div>
  )
}

/** Цена для покупателя по позициям и процент партнёра — вручную: комиссия от цены продажи или скидка от нашей розницы */
function DropPricing({ order, items, busy, act }: {
  order: Order; items: Item[]; busy: boolean
  act: (fn: () => Promise<{ order: Order; items: Item[] } | null>, ok: string) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const m = dropMoney(order, items)
  const curPct = order.custom_pct ?? (order.no_commission || !m.retail ? 0 : Math.round((m.commission / m.retail) * 1000) / 10)
  const [pct, setPct] = useState(String(curPct))
  const [mode, setMode] = useState<"commission" | "discount">(order.custom_mode ?? "commission")
  const initRetail = () => Object.fromEntries(items.map((i) => [i.id, String(i.retail_price ?? i.price)]))
  const [retail, setRetail] = useState<Record<string, string>>(initRetail)
  const [base, setBase] = useState<Record<string, string>>({})
  const start = async () => {
    setPct(String(curPct)); setMode(order.custom_mode ?? "commission"); setRetail(initRetail()); setOpen(true)
    // Наша розница: в заказе «скидкой» — из цены партнёра и процента, в обычном — розница позиции, иначе — текущая из каталога
    const known: Record<string, string> = {}
    for (const i of items) {
      if (order.custom_mode === "discount" && order.custom_pct !== null && order.custom_pct < 100) known[i.id] = String(Math.round(i.price / (1 - order.custom_pct / 100)))
      else if (order.custom_pct === null && i.retail_price) known[i.id] = String(i.retail_price)
    }
    setBase(known)
    try {
      const r = await api<{ base: Record<string, number | null> }>(`/admin/wholesale/orders/${order.id}/pricing`)
      setBase((b) => ({ ...Object.fromEntries(Object.entries(r.base).filter(([, v]) => v).map(([k, v]) => [k, String(v)])), ...b }))
    } catch { /* поле можно заполнить вручную */ }
  }
  if (!open) return <button type="button" className="mt-1 block text-xs text-ui-fg-interactive" disabled={busy} onClick={start}>Изменить цену и процент партнёра</button>
  const p = Number(pct.replace(",", "."))
  const okPct = Number.isFinite(p) && p >= 0 && p <= 90
  const q = (i: Item) => i.qty - (i.returned_qty ?? 0)
  const sum = items.reduce((a, i) => a + q(i) * (Number(retail[i.id]) || 0), 0)
  const ours = okPct ? items.reduce((a, i) => a + q(i) * Math.round((mode === "discount" ? Number(base[i.id]) || 0 : Number(retail[i.id]) || 0) * (1 - p / 100) * 100) / 100, 0) : 0
  const okBase = mode === "commission" || items.every((i) => Number(base[i.id]) > 0)
  return (
    <div className="mt-2 flex flex-col gap-2 rounded-md border border-ui-border-base p-3">
      <div className="flex flex-col gap-1 text-xs">
        <span className="text-ui-fg-subtle">Процент партнёра означает:</span>
        <label className="flex items-center gap-2"><input type="radio" checked={mode === "commission"} onChange={() => setMode("commission")} />Его комиссию от цены продажи</label>
        <label className="flex items-center gap-2"><input type="radio" checked={mode === "discount"} onChange={() => setMode("discount")} />Скидку от нашей розницы — всё сверху до цены продажи партнёру</label>
      </div>
      {items.map((i) => (
        <div key={i.id} className="flex flex-col gap-1 text-xs">
          <span className="truncate text-ui-fg-subtle">{i.title}{i.size ? `, ${i.size}` : ""}</span>
          <div className="flex items-center gap-2">
            <span className="flex-1 text-ui-fg-muted">Цена для покупателя</span>
            <Input size="small" className="w-28 text-right" value={retail[i.id] ?? ""} onChange={(e) => setRetail({ ...retail, [i.id]: e.target.value.replace(/[^\d.]/g, "") })} />
          </div>
          {mode === "discount" && (
            <div className="flex items-center gap-2">
              <span className="flex-1 text-ui-fg-muted">Наша розница</span>
              <Input size="small" className="w-28 text-right" value={base[i.id] ?? ""} onChange={(e) => setBase({ ...base, [i.id]: e.target.value.replace(/[^\d.]/g, "") })} />
            </div>
          )}
        </div>
      ))}
      <label className="flex items-center gap-2 text-xs">
        <span className="flex-1 text-ui-fg-subtle">{mode === "discount" ? "Скидка партнёра от нашей розницы, %" : "Комиссия партнёра от цены покупателя, %"}</span>
        <Input size="small" className="w-28 text-right" value={pct} onChange={(e) => setPct(e.target.value.replace(/[^\d.,]/g, ""))} />
      </label>
      <Text size="xsmall" className={ours > sum ? "text-ui-fg-error" : "text-ui-fg-muted"}>Покупатель платит {rub(sum)}, нам {rub(ours)}, партнёру {rub(sum - ours)}</Text>
      <div className="flex justify-end gap-2">
        <Button size="small" variant="transparent" disabled={busy} onClick={() => setOpen(false)}>Отмена</Button>
        <Button size="small" variant="secondary" disabled={busy || !okPct || !sum || !okBase || ours > sum} onClick={() => act(() => api(`/admin/wholesale/orders/${order.id}/pricing`, { method: "POST", body: { pct: p, mode, items: items.map((i) => ({ id: i.id, retail: Number(retail[i.id]), base: Number(base[i.id]) || undefined })) } }), "Цена и процент сохранены").then(() => setOpen(false))}>Сохранить</Button>
      </div>
    </div>
  )
}

// ——— Возврат: частичный или полный, и возврат денег партнёру ———

function ReturnPanel({ order, items, busy, act }: {
  order: Order; items: Item[]; busy: boolean
  act: (fn: () => Promise<{ order: Order; items: Item[] } | null>, ok: string) => Promise<void>
}) {
  const [qty, setQty] = useState<Record<string, number>>({})
  const [reason, setReason] = useState("")
  const base = `/admin/wholesale/orders/${order.id}`
  const left = items.filter((i) => i.qty - (i.returned_qty ?? 0) > 0)
  const sum = left.reduce((a, i) => a + (qty[i.id] ?? 0) * i.price, 0)
  const canReturn = ["paid", "shipped"].includes(order.status) && left.length > 0
  const paid = order.kind === "dropship" ? Boolean(order.paid_at) : ["paid", "shipped"].includes(order.status)
  const send = (full: boolean) => act(() => api(`${base}/return`, { method: "POST", body: { full, reason, items: Object.entries(qty).map(([id, q]) => ({ id, qty: q })) } }), full ? "Полный возврат оформлен" : "Возврат оформлен").then(() => { setQty({}); setReason("") })
  return (
    <div className="px-6 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <Heading level="h3">Возврат</Heading>
        {order.returned_total > 0 && <Badge size="2xsmall" color="red">возвращено на {rub(order.returned_total)}{left.length ? "" : " · полный"}</Badge>}
        {order.returned_total > 0 && paid && (order.refunded_at
          ? <Badge size="2xsmall" color="green">деньги вернули {new Date(order.refunded_at).toLocaleDateString("ru-RU")}</Badge>
          : <>
              <Badge size="2xsmall" color="orange">партнёру вернуть {rub(order.returned_total)}</Badge>
              <Button size="small" variant="secondary" disabled={busy} onClick={() => act(() => api(`${base}/refunded`, { method: "POST", body: { done: true } }), "Отмечено")}>Деньги вернули</Button>
            </>)}
      </div>
      {canReturn && (
        <div className="mt-3 flex flex-col gap-2">
          {left.map((i) => {
            const max = i.qty - (i.returned_qty ?? 0)
            return (
              <div key={i.id} className="flex items-center gap-3 text-sm">
                <span className="flex-1 truncate">{i.brand ? `${i.brand} · ` : ""}{i.title}{i.size ? `, ${i.size}` : ""} <span className="text-ui-fg-subtle">· можно вернуть {max} шт по {rub(i.price)}</span></span>
                <Input className="w-20 text-right" placeholder="0" value={qty[i.id] || ""} onChange={(e) => setQty({ ...qty, [i.id]: Math.min(max, Number(e.target.value.replace(/\D/g, "")) || 0) })} />
              </div>
            )
          })}
          <Input placeholder="Причина возврата (необязательно)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="small" variant="secondary" disabled={busy || !sum} onClick={() => confirm(`Оформить возврат на ${rub(sum)}?`) && send(false)}>Вернуть выбранное{sum ? ` · ${rub(sum)}` : ""}</Button>
            <Button size="small" variant="danger" disabled={busy} onClick={() => confirm("Оформить полный возврат всего заказа?") && send(true)}>Полный возврат</Button>
          </div>
          <Text size="xsmall" className="text-ui-fg-muted">Сумма возврата уменьшает долг партнёра; если заказ уже оплачен — появится «партнёру вернуть». В МойСклад возврат допишется в комментарий заказа, документ «Возврат покупателя» оформите там.</Text>
        </div>
      )}
    </div>
  )
}

// ——— Заявка ———

type OFile = { id: string; kind: "label" | "receipt"; by?: "partner" | "shop"; name: string; created_at: string }

/** Чеки об оплате: от партнёра и от магазина; загрузить свой — перетащить файл или выбрать (партнёр увидит его в кабинете) */
function Receipts({ orderId, files, onChanged }: { orderId: string; files: OFile[]; onChanged: (f: OFile[]) => void }) {
  const [over, setOver] = useState(false)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const send = async (f: File | undefined) => {
    if (!f) return
    if (!["application/pdf", "image/jpeg", "image/png"].includes(f.type)) { toast.error("Нужен PDF, JPG или PNG"); return }
    if (f.size > 5 * 1024 * 1024) { toast.error("Файл больше 5 МБ"); return }
    setBusy(true)
    try {
      const data = await new Promise<string>((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = bad; r.readAsDataURL(f) })
      onChanged((await api<{ files: OFile[] }>(`/admin/wholesale/orders/${orderId}/files`, { method: "POST", body: { data, name: f.name } })).files)
      toast.success("Чек приложен — партнёр увидит его в кабинете")
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  const receipts = files.filter((f) => f.kind === "receipt")
  return (
    <div className="flex flex-col gap-2 px-6 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-ui-fg-subtle">Чеки об оплате:</span>
        {!receipts.length && <span className="text-ui-fg-muted">нет</span>}
        {receipts.map((f) => (
          <a key={f.id} className="text-ui-fg-interactive" href={`/admin/wholesale/orders/${orderId}/files/${f.id}`} target="_blank" rel="noreferrer">{f.by === "shop" ? "от нас" : "от партнёра"}: {f.name} ↗</a>
        ))}
      </div>
      <input ref={input} type="file" accept="application/pdf,image/jpeg,image/png" className="hidden" onChange={(e) => { send(e.target.files?.[0]); e.target.value = "" }} />
      <button type="button" disabled={busy} onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); send(e.dataTransfer.files?.[0]) }}
        className={`rounded-md border border-dashed px-3 py-2 text-left text-xs ${over ? "border-ui-fg-interactive bg-ui-bg-base-hover" : "border-ui-border-strong"} text-ui-fg-subtle`}>
        {busy ? "Загружаем…" : "Приложить наш чек для партнёра: перетащите файл сюда или нажмите (PDF, JPG, PNG до 5 МБ)"}
      </button>
    </div>
  )
}

function OrderView({ id, onChanged, onDeleted }: { id: string; onChanged: () => void; onDeleted?: () => void }) {
  const [d, setD] = useState<{ order: Order; items: Item[]; partner: Partner; label?: { name: string } | null; files?: OFile[] } | null>(null)
  const [rows, setRows] = useState<{ id?: string; variant_id?: string; title: string; size: string | null; qty: number; price: number; stock?: number; image?: string | null; brand?: string | null; ms?: boolean; returned?: number; cost?: number | null }[]>([])
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState("")
  const [found, setFound] = useState<Found[]>([])
  const fill = useCallback((x: { order: Order; items: Item[]; partner: Partner; label?: { name: string } | null; files?: OFile[] }) => {
    setD((prev) => ({ ...x, label: x.label !== undefined ? x.label : prev?.label ?? null, files: x.files ?? prev?.files ?? [] }))
    setRows(x.items.map((i) => ({ id: i.id, title: i.title, size: i.size, qty: i.qty, price: i.price, image: i.image, brand: i.brand, ms: !!i.ms_assortment, returned: i.returned_qty ?? 0, cost: i.cost })))
    setNote(x.order.manager_note ?? "")
  }, [])
  useEffect(() => { api<{ order: Order; items: Item[]; partner: Partner; label: { name: string } | null; files: OFile[] }>(`/admin/wholesale/orders/${id}`).then(fill).catch((e) => toast.error(e.message)) }, [id, fill])
  if (!d) return <Container className="p-6"><Text>Загрузка…</Text></Container>
  const { order, partner } = d
  const editable = ["new", "approved", "confirmed"].includes(order.status)
  const total = rows.reduce((a, r) => a + r.qty * r.price, 0)
  const dirty = JSON.stringify(rows.map((r) => [r.id, r.variant_id, r.qty, r.price])) !== JSON.stringify(d.items.map((i) => [i.id, undefined, i.qty, i.price])) || note !== (order.manager_note ?? "")

  const act = async (fn: () => Promise<{ order: Order; items: Item[]; partner?: Partner } | null>, ok: string) => {
    setBusy(true)
    try {
      const x = await fn()
      if (x) fill({ ...x, partner: x.partner ?? partner } as never)
      onChanged()
      toast.success(ok)
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  const save = () => act(() => api(`/admin/wholesale/orders/${id}`, { method: "POST", body: { items: rows.map((r) => ({ id: r.id, variant_id: r.variant_id, qty: r.qty, price: r.id ? r.price : undefined })), manager_note: note } }), "Сохранено")
  const status = (to: Status) => act(() => api(`/admin/wholesale/orders/${id}/status`, { method: "POST", body: { status: to } }), STATUS[to].label)
  const payment = (p: Pay) => act(() => api(`/admin/wholesale/orders/${id}`, { method: "POST", body: { payment: p } }), "Способ оплаты изменён")
  const ms = (action: "push" | "pull") => act(() => api(`/admin/wholesale/orders/${id}/ms`, { method: "POST", body: { action } }), action === "push" ? "Отправлено в МойСклад" : "Изменения из МойСклад забраны")
  const search = async () => setFound((await api<{ items: Found[] }>(`/admin/wholesale/search?q=${encodeURIComponent(q)}&partner_id=${order.partner_id}`)).items)
  const drop = order.kind === "dropship"
  // Дроп: предоплата — принять → оплата → отправка; отсрочка — принять → отправка, оплата потом
  const next: { to: Status; label: string } | undefined = !drop ? NEXT[order.status]
    : order.status === "new" ? { to: "approved", label: "Принять и зарезервировать" }
    : order.status === "paid" || ((order.status === "approved" || order.status === "confirmed") && (order.paid_at || order.deferred)) ? { to: "shipped", label: "Отправлено" }
    : undefined

  return (
    <Container className="divide-y p-0">
      <div className="flex flex-wrap items-start justify-between gap-3 px-6 py-4">
        <div>
          <Heading level="h2">{drop ? "Дроп-заказ" : "Заявка"} № {order.number} <Badge size="2xsmall" color={STATUS[order.status].color} className="ml-2 align-middle">{drop ? DROP_STATUS[order.status] : STATUS[order.status].label}</Badge>{order.fake && <Badge size="2xsmall" color="red" className="ml-1 align-middle">Фейк: поддельный чек</Badge>}</Heading>
          <Text size="small" className="text-ui-fg-subtle">{date(order.created_at)} · {partner.company}{partner.inn ? `, ИНН ${partner.inn}` : ""} · {partner.contact_name}, {partner.phone}, {partner.email} · {partner.city}</Text>
          {order.comment && <Text size="small" className="mt-1">Комментарий партнёра: {order.comment}</Text>}
        </div>
        <div className="flex flex-wrap gap-2">
          {next && <Button size="small" isLoading={busy} onClick={() => status(next.to)}>{next.label}</Button>}
          {order.status !== "canceled" && order.status !== "shipped" && <Button size="small" variant="danger" disabled={busy} onClick={() => confirm("Отменить заявку? Резерв в МойСклад снимется.") && status("canceled")}>Отменить</Button>}
          <Button size="small" variant="transparent" disabled={busy} onClick={async () => {
            if (!confirm(`Удалить ${drop ? "дроп-заказ" : "заявку"} № ${order.number} совсем? ${order.ms_order_id && order.status !== "canceled" ? "Заказ в МойСклад отменится, резерв снимется. " : ""}Отменить удаление нельзя.`)) return
            try { await api(`/admin/wholesale/orders/${id}`, { method: "DELETE" }); toast.success("Заказ удалён"); onDeleted ? onDeleted() : onChanged() } catch (e) { toast.error((e as Error).message) }
          }}>Удалить</Button>
          {order.fake
            ? <Button size="small" variant="transparent" disabled={busy} onClick={() => confirm("Снять отметку «Фейк»? Статус заказа не вернётся — поменяйте его сами, если нужно.") && act(() => api(`/admin/wholesale/orders/${id}/fake`, { method: "POST", body: { fake: false } }), "Отметка снята")}>Снять «Фейк»</Button>
            : order.status !== "canceled" && <Button size="small" variant="danger" disabled={busy} onClick={() => confirm(order.status === "shipped" ? "Пометить как фейк? Заказ уже отправлен — отметка об оплате снимется, партнёр будет должен." : "Пометить как фейк (поддельный чек)? Заказ отменится, резерв в МойСклад снимется.") && act(() => api(`/admin/wholesale/orders/${id}/fake`, { method: "POST", body: { fake: true } }), "Помечен как фейк")}>Фейк (поддельный чек)</Button>}
        </div>
      </div>
      {drop && <DropPanel order={order} items={d.items} partner={partner} label={d.label ?? null} busy={busy} act={act} />}
      <Receipts orderId={order.id} files={d.files ?? []} onChanged={(files) => setD((prev) => (prev ? { ...prev, files } : prev))} />
      <div className="flex flex-wrap items-center gap-3 px-6 py-3 text-sm">
        {!drop && <>
          <span className="text-ui-fg-subtle">Оплата:</span>
          <Select value={order.payment} onValueChange={(v) => payment(v as Pay)} disabled={!editable || busy}>
            <Select.Trigger className="w-64"><Select.Value /></Select.Trigger>
            <Select.Content><Select.Item value="cash">{PAY.cash}</Select.Item><Select.Item value="transfer">{PAY.transfer}</Select.Item></Select.Content>
          </Select>
        </>}
        <span className="ml-auto text-ui-fg-subtle">МойСклад:</span>
        {order.ms_order_id
          ? <a className="text-ui-fg-interactive" href={`https://online.moysklad.ru/app/#customerorder/edit?id=${order.ms_order_id}`} target="_blank" rel="noreferrer">заказ открыт ↗</a>
          : <span>{order.status === "new" ? "уйдёт после одобрения" : "не выгружен"}</span>}
        {order.ms_order_id && <Button size="small" variant="secondary" disabled={busy} onClick={() => ms("pull")}>Забрать правки из МС</Button>}
        {order.status !== "new" && <Button size="small" variant="secondary" disabled={busy} onClick={() => ms("push")}>Отправить в МС</Button>}
      </div>
      {order.ms_error && <div className="px-6 py-2"><Text size="small" className="text-ui-fg-error">МойСклад: {order.ms_error}</Text></div>}
      <div className="px-6 py-4">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-ui-fg-subtle"><th className="py-1 font-normal">Товар</th><th className="py-1 text-right font-normal">Кол-во</th><th className="py-1 text-right font-normal">Цена, ₽</th><th className="py-1 text-right font-normal">Сумма</th><th /></tr></thead>
          <tbody>
            {rows.map((r, k) => (
              <tr key={r.id ?? `new-${k}`} className="border-t border-ui-border-base">
                <td className="py-2 pr-3">
                  <div className="flex items-center gap-2">
                    {r.image && <img src={r.image} alt="" className="h-10 w-8 rounded object-contain" />}
                    <div>
                      <div>{r.brand ? `${r.brand} · ` : ""}{r.title}</div>
                      <div className="text-xs text-ui-fg-subtle">{r.size ?? ""}{r.id && !r.ms ? " · нет связи с МС" : ""}{!r.id ? " · новая позиция (цена партнёра)" : ""}{r.returned ? <span className="text-ui-fg-error"> · возвращено {r.returned} шт</span> : null}{r.id && r.cost !== undefined && !r.cost && <NoCost />}</div>
                    </div>
                  </div>
                </td>
                <td className="py-2 text-right"><Input className="ml-auto w-20 text-right" disabled={!editable} value={r.qty} onChange={(e) => setRows(rows.map((x, i) => (i === k ? { ...x, qty: Number(e.target.value.replace(/\D/g, "")) || 0 } : x)))} /></td>
                <td className="py-2 text-right"><Input className="ml-auto w-28 text-right" disabled={!editable || !r.id} value={r.price} onChange={(e) => setRows(rows.map((x, i) => (i === k ? { ...x, price: Number(e.target.value.replace(",", ".").replace(/[^\d.]/g, "")) || 0 } : x)))} /></td>
                <td className="py-2 text-right">{rub(r.qty * r.price)}</td>
                <td className="py-2 pl-2 text-right">{editable && <Button size="small" variant="transparent" onClick={() => setRows(rows.filter((_, i) => i !== k))}>✕</Button>}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr className="border-t border-ui-border-base"><td className="py-2 font-medium">Итого</td><td className="py-2 text-right">{rows.reduce((a, r) => a + r.qty, 0)} шт</td><td /><td className="py-2 text-right font-medium">{rub(total)}</td><td /></tr></tfoot>
        </table>
        {editable && (
          <div className="mt-4 flex flex-col gap-2">
            <div className="flex gap-2"><Input placeholder="Добавить товар: название или артикул" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search()} /><Button variant="secondary" onClick={search}>Найти</Button></div>
            {found.slice(0, 6).map((f) => (
              <div key={f.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="w-72 truncate">{f.brand?.name} · {f.title}</span>
                {f.sizes.map((s) => (
                  <Button key={s.variant_id} size="small" variant="secondary" onClick={() => setRows([...rows, { variant_id: s.variant_id, title: f.title, size: s.size, qty: 1, price: drop ? s.drop ?? s.cash : order.payment === "cash" ? s.cash : s.transfer, image: f.image, brand: f.brand?.name ?? null }])}>
                    {s.size} · {s.stock} шт
                  </Button>
                ))}
              </div>
            ))}
          </div>
        )}
        <div className="mt-4">
          <Label size="small">Заметка менеджера (партнёр не видит)</Label>
          <Textarea className="mt-1" value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
        </div>
        <div className="mt-3 flex justify-end"><Button disabled={!dirty} isLoading={busy} onClick={save}>Сохранить{order.ms_order_id ? " и обновить в МС" : ""}</Button></div>
      </div>
      {(["paid", "shipped"].includes(order.status) || order.returned_total > 0) && <ReturnPanel order={order} items={d.items} busy={busy} act={act} />}
      {!!order.history?.length && (
        <div className="px-6 py-4">
          <Text size="small" weight="plus">История</Text>
          <div className="mt-2 flex flex-col gap-1">
            {[...order.history].reverse().map((h, i) => <Text key={i} size="small" className="text-ui-fg-subtle">{date(h.at)} · {h.who}: {h.text}</Text>)}
          </div>
        </div>
      )}
    </Container>
  )
}

/** Открыть/закрыть строку списка; открытая строка прокручивается к верху экрана, раскрытое — сразу под ней */
function useRowToggle(open: string | null, setOpen: (v: string | null) => void) {
  return (id: string) => {
    const next = open === id ? null : id
    setOpen(next)
    if (next) requestAnimationFrame(() => document.getElementById(`row-${next}`)?.scrollIntoView({ behavior: "smooth", block: "start" }))
  }
}

function Orders({ initial }: { initial: string | null }) {
  const [orders, setOrders] = useState<Order[]>([])
  const [filter, setFilter] = useState<"" | Status>("")
  const [kind, setKind] = useState<"" | Order["kind"]>("")
  const [open, setOpen] = useState<string | null>(initial)
  const toggle = useRowToggle(open, setOpen)
  // Открыт по ссылке (из Telegram) — сразу к нему
  const scrolled = useRef(false)
  useEffect(() => {
    if (!initial || scrolled.current || !orders.length) return
    scrolled.current = true
    requestAnimationFrame(() => document.getElementById(`row-${initial}`)?.scrollIntoView({ block: "start" }))
  }, [initial, orders.length])
  const load = useCallback(() => { api<{ orders: Order[] }>("/admin/wholesale/orders").then((d) => setOrders(d.orders)).catch((e) => toast.error(e.message)) }, [])
  useEffect(load, [load])
  const list = orders.filter((o) => (!filter || o.status === filter) && (!kind || o.kind === kind))
  const counts = useMemo(() => Object.fromEntries((Object.keys(STATUS) as Status[]).map((s) => [s, orders.filter((o) => o.status === s).length])), [orders])
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Button size="small" variant={!filter ? "primary" : "secondary"} onClick={() => setFilter("")}>Все · {orders.length}</Button>
        {(Object.keys(STATUS) as Status[]).map((s) => <Button key={s} size="small" variant={filter === s ? "primary" : "secondary"} onClick={() => setFilter(s)}>{STATUS[s].label} · {counts[s]}</Button>)}
        <span className="mx-1 w-px self-stretch bg-ui-border-base" />
        <Button size="small" variant={!kind ? "primary" : "secondary"} onClick={() => setKind("")}>Опт и дроп</Button>
        <Button size="small" variant={kind === "wholesale" ? "primary" : "secondary"} onClick={() => setKind("wholesale")}>Опт</Button>
        <Button size="small" variant={kind === "dropship" ? "primary" : "secondary"} onClick={() => setKind("dropship")}>Дроп</Button>
      </div>
      <Container className="p-0">
        {!list.length && <div className="px-6 py-6"><Text size="small" className="text-ui-fg-subtle">Заявок нет</Text></div>}
        {list.map((o) => (
          <Fragment key={o.id}>
          <button id={`row-${o.id}`} type="button" onClick={() => toggle(o.id)} className={`flex w-full items-center gap-4 border-b border-ui-border-base px-6 py-3 text-left text-sm last:border-0 hover:bg-ui-bg-base-hover ${open === o.id ? "bg-ui-bg-base-hover" : ""}`}>
            <span className="w-16 font-medium">№ {o.number}</span>
            <Badge size="2xsmall" color={STATUS[o.status].color}>{STATUS[o.status].label}</Badge>
            {o.kind === "dropship" && <Badge size="2xsmall" color="purple">Дроп</Badge>}
            {o.fake && <Badge size="2xsmall" color="red">Фейк</Badge>}
            <span className="flex-1 truncate">{o.partner?.company} <span className="text-ui-fg-subtle">· {o.kind === "dropship" ? `${o.recipient?.city || "получатель"}${o.partner_ref ? ` · № ${o.partner_ref}` : ""}` : o.partner?.city}</span></span>
            <span className="text-ui-fg-subtle">{o.kind === "dropship" ? (o.paid_at ? "оплачен" : o.due_at && new Date(o.due_at) < new Date() ? "просрочена оплата" : "не оплачен") : PAY[o.payment]}</span>
            <span className="w-20 text-right text-ui-fg-subtle">{o.units} шт</span>
            <span className="w-28 text-right font-medium">{rub(o.total)}</span>
            <span className="w-32 text-right text-ui-fg-subtle">{date(o.created_at)}</span>
            {o.returned_total > 0 && <Badge size="2xsmall" color="red">возврат</Badge>}
            {o.ms_error && <Badge size="2xsmall" color="red">МС</Badge>}
          </button>
          {/* Заказ раскрывается прямо под своей строкой — не нужно листать список вниз */}
          {open === o.id && <div className="border-b border-ui-border-base bg-ui-bg-subtle p-3"><OrderView id={o.id} onChanged={load} onDeleted={() => { setOpen(null); load() }} /></div>}
          </Fragment>
        ))}
      </Container>
      {open && !list.some((o) => o.id === open) && <OrderView id={open} onChanged={load} onDeleted={() => { setOpen(null); load() }} />}
    </div>
  )
}

// ——— Партнёры ———

type DEntry = { id: string; amount: number; kind: "sale" | "buyout" | "adjust"; order_number: number | null; note: string | null; created_at: string }
const DKIND: Record<DEntry["kind"], string> = { sale: "Распродажа", buyout: "Выкуп", adjust: "Правка" }

function DepositView({ partnerId }: { partnerId: string }) {
  const [d, setD] = useState<{ balance: number; entries: DEntry[] } | null>(null)
  const [f, setF] = useState({ kind: "buyout" as "buyout" | "adjust", amount: "", note: "" })
  const load = useCallback(() => { api<{ balance: number; entries: DEntry[] }>(`/admin/wholesale/partners/${partnerId}/deposit`).then(setD).catch((e) => toast.error(e.message)) }, [partnerId])
  useEffect(load, [load])
  const add = async () => {
    try {
      setD(await api(`/admin/wholesale/partners/${partnerId}/deposit`, { method: "POST", body: { kind: f.kind, amount: Number(f.amount.replace(",", ".").replace(/[^\d.-]/g, "")), note: f.note } }))
      setF({ ...f, amount: "", note: "" }); toast.success(f.kind === "buyout" ? "Выкуп списан с депозита" : "Депозит поправлен")
    } catch (e) { toast.error((e as Error).message) }
  }
  if (!d) return <Text size="small">Загрузка…</Text>
  return (
    <div className="flex flex-col gap-3">
      <Text size="large" weight="plus">На депозите: {rub(d.balance)}</Text>
      <div className="grid grid-cols-1 gap-2 md:grid-cols-[200px_160px_1fr_auto]">
        <Select value={f.kind} onValueChange={(v) => setF({ ...f, kind: v as "buyout" | "adjust" })}>
          <Select.Trigger><Select.Value /></Select.Trigger>
          <Select.Content><Select.Item value="buyout">Выкуп (списать)</Select.Item><Select.Item value="adjust">Правка (+ или −)</Select.Item></Select.Content>
        </Select>
        <Input placeholder="Сумма, ₽" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        <Input placeholder="Что выкупили / за что" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        <Button variant="secondary" disabled={!f.amount} onClick={add}>Записать</Button>
      </div>
      {d.entries.slice(0, 50).map((e) => (
        <div key={e.id} className="flex items-center gap-3 border-t border-ui-border-base pt-2 text-sm">
          <span className="w-28 text-ui-fg-subtle">{date(e.created_at)}</span>
          <span className="w-24">{DKIND[e.kind]}</span>
          <span className="flex-1 truncate text-ui-fg-subtle">{e.order_number ? `заказ № ${e.order_number} · ` : ""}{e.note ?? ""}</span>
          <span className={`w-28 text-right font-medium ${e.amount < 0 ? "text-ui-fg-error" : ""}`}>{e.amount > 0 ? "+" : ""}{rub(e.amount)}</span>
        </div>
      ))}
    </div>
  )
}

function ImportView({ partnerId }: { partnerId: string }) {
  const [f, setF] = useState(() => { const d = new Date(); return { from: `${d.getFullYear() - 1}-${String(d.getMonth() + 1).padStart(2, "0")}-01`, to: d.toISOString().slice(0, 10), deferred: false, settled: true, refresh: false } })
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<string | null>(null)
  const run = async () => {
    setBusy(true); setRes(null)
    try {
      const r = await api<{ found: number; already: number; created: number; updated: number; empty: number; with_returns: number; preorders: number; channel: string }>(`/admin/wholesale/partners/${partnerId}/import`, { method: "POST", body: f })
      setRes(`Канал «${r.channel}»: найдено ${r.found}, загружено ${r.created}${r.updated ? `, пересчитано ${r.updated}` : ""}, уже были ${r.already}${r.with_returns ? `; с возвратами ${r.with_returns}` : ""}${r.preorders ? `; без отгрузок (предзаказ) ${r.preorders}` : ""}${r.empty ? `; пустых ${r.empty}` : ""}`)
    } catch (e) { setRes((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="flex flex-col gap-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-ui-fg-subtle">с</span><Input type="date" className="w-44" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
        <span className="text-ui-fg-subtle">по</span><Input type="date" className="w-44" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
      </div>
      <label className="flex items-center gap-2"><input type="checkbox" checked={f.deferred} onChange={(e) => setF({ ...f, deferred: e.target.checked })} />Это заказы с сайта партнёра (деньги у партнёра)</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={f.settled} onChange={(e) => setF({ ...f, settled: e.target.checked })} />Уже рассчитаны — не включать во взаимозачёт</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={f.refresh} onChange={(e) => setF({ ...f, refresh: e.target.checked })} />Пересчитать уже загруженные — по отгрузкам и возвратам (номер и отметки расчёта останутся)</label>
      <Text size="xsmall" className="text-ui-fg-muted">Состав — по отгрузкам заказа минус возвраты покупателя к ним. Заказ без отгрузок (предзаказ) — по позициям заказа, статус «принят».</Text>
      <div className="flex items-center gap-3"><Button size="small" variant="secondary" isLoading={busy} onClick={run}>Загрузить из МойСклад</Button>{res && <Text size="small">{res}</Text>}</div>
    </div>
  )
}

type Member = { id: string; email: string; name: string | null; created_at: string }

function MembersView({ partnerId }: { partnerId: string }) {
  const [list, setList] = useState<Member[]>([])
  const [f, setF] = useState({ email: "", name: "" })
  useEffect(() => { api<{ members: Member[] }>(`/admin/wholesale/partners/${partnerId}/members`).then((d) => setList(d.members)).catch((e) => toast.error(e.message)) }, [partnerId])
  const add = async () => {
    try { setList((await api<{ members: Member[] }>(`/admin/wholesale/partners/${partnerId}/members`, { method: "POST", body: f })).members); setF({ email: "", name: "" }); toast.success("Сотрудник добавлен, ему ушло письмо") } catch (e) { toast.error((e as Error).message) }
  }
  const remove = async (m: Member) => {
    if (!confirm(`Убрать доступ у ${m.email}?`)) return
    try { setList((await api<{ members: Member[] }>(`/admin/wholesale/partners/${partnerId}/members/${m.id}`, { method: "DELETE" })).members) } catch (e) { toast.error((e as Error).message) }
  }
  return (
    <div className="flex flex-col gap-2">
      {!list.length && <Text size="small" className="text-ui-fg-subtle">Сотрудников нет.</Text>}
      {list.map((m) => (
        <div key={m.id} className="flex items-center justify-between gap-3 rounded-md border border-ui-border-base px-3 py-2 text-sm">
          <span>{m.name ? <b>{m.name} </b> : null}<span className="text-ui-fg-subtle">{m.email}</span></span>
          <Button size="small" variant="transparent" onClick={() => remove(m)}>Убрать</Button>
        </div>
      ))}
      <div className="grid grid-cols-1 gap-2 md:grid-cols-[1fr_1fr_auto]">
        <Input placeholder="Почта сотрудника" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <Input placeholder="Имя — необязательно" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <Button variant="secondary" disabled={!f.email} onClick={add}>Добавить</Button>
      </div>
    </div>
  )
}

type SRow = { sale_pct: number | null; sale_own?: boolean; deposit: number; id: string; number: number; partner_ref: string | null; created_at: string; shipped_at: string | null; from_site: boolean; deferred: boolean; recipient: string | null; units: number; retail: number; drop: number; commission: number; delivery: number; due: number }
type SData = { to: string; orders: SRow[]; site_owed: number; commission: number; net: number; history?: { id: string; period_to: string; site_owed: number; commission: number; net: number; orders: number; created_at: string }[] }

/** Взаиморасчёт за период: по какую дату, список заказов, итог и кнопка «Провести взаимозачёт» */
function SettlementView({ partnerId }: { partnerId: string }) {
  // По умолчанию — по последний день прошлого месяца
  const [to, setTo] = useState(() => { const d = new Date(); d.setDate(0); return d.toISOString().slice(0, 10) })
  const [data, setData] = useState<SData | null>(null)
  const [off, setOff] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const load = useCallback(() => { api<SData>(`/admin/wholesale/partners/${partnerId}/settlement?to=${to}`).then((d) => { setData(d); setOff(new Set()) }).catch((e) => toast.error(e.message)) }, [partnerId, to])
  useEffect(load, [load])
  if (!data) return <Text size="small">Загрузка…</Text>
  const pick = data.orders.filter((o) => !off.has(o.id))
  const site = pick.filter((o) => o.deferred).reduce((a, o) => a + o.due, 0)
  const commission = pick.filter((o) => !o.deferred).reduce((a, o) => a + o.commission, 0)
  const net = site - commission
  const close = async () => {
    if (!confirm(`Провести взаимозачёт по ${pick.length} заказам? ${net >= 0 ? `Партнёр переводит ${rub(net)}` : `Переводим партнёру ${rub(-net)}`}`)) return
    setBusy(true)
    try { await api(`/admin/wholesale/partners/${partnerId}/settlement`, { method: "POST", body: { to, order_ids: pick.map((o) => o.id) } }); toast.success("Взаимозачёт проведён"); load() } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2 text-sm"><span className="text-ui-fg-subtle">Отправленные по</span><Input type="date" className="w-44" value={to} onChange={(e) => setTo(e.target.value)} /></div>
      {!data.orders.length ? <Text size="small" className="text-ui-fg-subtle">Незакрытых отправленных заказов нет.</Text> : (
        <>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-ui-fg-subtle"><th className="py-1 font-normal" /><th className="py-1 font-normal">Заказ</th><th className="py-1 font-normal">Тип</th><th className="py-1 text-right font-normal">Розница</th><th className="py-1 text-right font-normal">Цена партнёра</th><th className="py-1 text-right font-normal">СДЭК</th><th className="py-1 text-right font-normal">Партнёр должен</th><th className="py-1 text-right font-normal">Комиссия партнёру</th></tr></thead>
            <tbody>
              {data.orders.map((o) => (
                <tr key={o.id} className={`border-t border-ui-border-base ${off.has(o.id) ? "opacity-40" : ""}`}>
                  <td className="py-1.5 pr-2"><input type="checkbox" checked={!off.has(o.id)} onChange={() => { const n = new Set(off); if (n.has(o.id)) n.delete(o.id); else n.add(o.id); setOff(n) }} /></td>
                  <td className="py-1.5">№ {o.number}{o.partner_ref ? <span className="text-ui-fg-subtle"> · {o.partner_ref}</span> : null}<span className="text-ui-fg-subtle"> · {o.shipped_at ? new Date(o.shipped_at).toLocaleDateString("ru-RU") : ""}</span></td>
                  <td className="py-1.5">{o.deferred ? <Badge size="2xsmall" color="purple">с сайта</Badge> : <Badge size="2xsmall" color="blue">предоплата</Badge>}{o.sale_pct !== null && <Badge size="2xsmall" color="orange" className="ml-1">распродажа −{o.sale_pct}%</Badge>}{o.sale_own && <Badge size="2xsmall" color="orange" className="ml-1">распродажа, своя цена</Badge>}</td>
                  <td className="py-1.5 text-right">{rub(o.retail)}</td>
                  <td className="py-1.5 text-right">{rub(o.drop)}</td>
                  <td className="py-1.5 text-right">{o.delivery ? rub(o.delivery) : "—"}</td>
                  <td className="py-1.5 text-right">{o.deferred ? rub(o.due) : "—"}</td>
                  <td className="py-1.5 text-right">{o.deferred ? "—" : rub(o.commission)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-ui-border-base font-medium"><td /><td className="py-2" colSpan={5}>Итого по отмеченным: {pick.length}</td><td className="py-2 text-right">{rub(site)}</td><td className="py-2 text-right">{rub(commission)}</td></tr>
            </tfoot>
          </table>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-ui-bg-subtle px-4 py-3">
            <Text size="small">Заказы с сайта {rub(site)} − комиссия {rub(commission)} = <b>{net >= 0 ? `партнёр переводит нам ${rub(net)}` : `переводим партнёру ${rub(-net)}`}</b></Text>
            <Button size="small" isLoading={busy} disabled={!pick.length} onClick={close}>Провести взаимозачёт</Button>
          </div>
        </>
      )}
      {!!data.history?.length && (
        <div className="mt-2">
          <Text size="small" weight="plus">Проведённые взаимозачёты</Text>
          {data.history.map((h) => (
            <div key={h.id} className="flex items-center gap-3 border-t border-ui-border-base py-1.5 text-sm">
              <span className="w-28 text-ui-fg-subtle">{date(h.created_at)}</span>
              <span className="flex-1 text-ui-fg-subtle">по {h.period_to.split("-").reverse().join(".")} · {h.orders} заказ. · с сайта {rub(h.site_owed)} − комиссия {rub(h.commission)}</span>
              <span className="font-medium">{h.net >= 0 ? `партнёр перевёл ${rub(h.net)}` : `перевели партнёру ${rub(-h.net)}`}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** Блок настроек: заголовок, пояснение, содержимое */
function Group({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-ui-border-base bg-ui-bg-base p-4">
      <Text size="small" weight="plus">{title}</Text>
      {hint && <Text size="xsmall" className="text-ui-fg-subtle">{hint}</Text>}
      <div className="mt-3 flex flex-col gap-3">{children}</div>
    </div>
  )
}

/** Галочка с названием и пояснением под ним */
function Opt({ on, set, title, hint, children }: { on: boolean; set: (v: boolean) => void; title: string; hint?: string; children?: React.ReactNode }) {
  return (
    <div>
      <label className="flex cursor-pointer items-start gap-2">
        <input type="checkbox" className="mt-0.5" checked={on} onChange={(e) => set(e.target.checked)} />
        <span><Text size="small" as="span" className="block">{title}</Text>{hint && <Text size="xsmall" as="span" className="block text-ui-fg-subtle">{hint}</Text>}</span>
      </label>
      {on && children && <div className="ml-6 mt-2 flex flex-col gap-1.5">{children}</div>}
    </div>
  )
}

const Radio = ({ on, set, children }: { on: boolean; set: () => void; children: React.ReactNode }) => (
  <label className="flex cursor-pointer items-center gap-2 text-sm"><input type="radio" checked={on} onChange={set} />{children}</label>
)

/** Число с пробелами по тысячам в поле ввода */
const spaced = (v: string) => (v ? Number(v).toLocaleString("ru-RU") : "")

/** Условия дропа одной строкой — в шапке карточки партнёра */
function dropSummary(p: Partner): string[] {
  if (!p.dropship) return []
  const out = [p.drop_payment === "deferred" ? `отсрочка ${p.drop_days} дн.` : p.drop_site_deferred ? `предоплата, с сайта — отсрочка ${p.drop_days} дн.` : "предоплата"]
  if (p.drop_auto) out.push("автоприём")
  if (p.sale_own_enabled) out.push("распродажа в депозит")
  if (p.deposit_enabled) out.push(`депозит × ${p.deposit_k ?? 2}${p.deposit_k_high && p.deposit_high_from ? ` (от ${rub(p.deposit_high_from)} в месяц — × ${p.deposit_k_high})` : ""}`)
  if (p.drop_cdek) out.push("СДЭК от магазина")
  return out
}

/** Условия дропшиппинга партнёра: оплата, что можно в цене заказа, депозит, отправка и МойСклад */
function DropSettings({ p, onSaved }: { p: Partner; onSaved: () => void }) {
  const init = () => ({ site_no_commission: p.site_no_commission, sale_enabled: p.sale_enabled, deposit_enabled: p.deposit_enabled, custom_price_enabled: p.custom_price_enabled, custom_price_mode: p.custom_price_mode, deposit_k: String(p.deposit_k ?? 2), dropship: p.dropship, drop_payment: p.drop_payment, drop_days: String(p.drop_days ?? 7), drop_limit: p.drop_limit ? String(p.drop_limit) : "", drop_cdek: p.drop_cdek, drop_sender: p.drop_sender ?? "", ms_channel: p.ms_channel ?? "", drop_auto: p.drop_auto, drop_site_deferred: p.drop_site_deferred, sale_own_enabled: p.sale_own_enabled, deposit_k_high: p.deposit_k_high ? String(p.deposit_k_high) : "", deposit_high_from: p.deposit_high_from ? String(p.deposit_high_from) : "", sale_own_promo: p.sale_own_promo !== false })
  const [f, setF] = useState(init)
  // Секретный промокод активной распродажи — подтягивается сам из «Акции → Распродажа»
  const [secret, setSecret] = useState<{ code: string | null; name: string | null } | null>(null)
  useEffect(() => { api<{ code: string | null; name: string | null }>("/admin/wholesale/sale-promo").then(setSecret).catch(() => setSecret(null)) }, [])
  const [busy, setBusy] = useState(false)
  const dirty = JSON.stringify(f) !== JSON.stringify(init())
  const put = <K extends keyof typeof f>(k: K) => (v: (typeof f)[K]) => setF((cur) => ({ ...cur, [k]: v }))
  const save = async () => {
    setBusy(true)
    try {
      await api(`/admin/wholesale/partners/${p.id}`, { method: "POST", body: { ...f, deposit_k: Number(f.deposit_k.replace(",", ".")) || 0, drop_days: Number(f.drop_days) || 0, drop_limit: f.drop_limit ? Number(f.drop_limit) : null, deposit_k_high: Number(f.deposit_k_high.replace(",", ".")) || null, deposit_high_from: Number(f.deposit_high_from) || null } })
      onSaved(); toast.success("Условия сохранены")
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  const deferredAny = f.drop_payment === "deferred" || f.drop_site_deferred
  return (
    <div className="flex flex-col gap-3">
      <Opt on={f.dropship} set={put("dropship")} title="Дропшиппинг включён" hint="В кабинете партнёра появятся раздел «Дроп», фид товаров и заказы с адресом покупателя" />
      {f.dropship && (
        <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
          <Group title="Оплата" hint="Кто и когда платит за заказ">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="md:col-span-2">
                <Label size="small">Как платит</Label>
                <Select value={f.drop_payment} onValueChange={(v) => put("drop_payment")(v as Partner["drop_payment"])}>
                  <Select.Trigger className="mt-1"><Select.Value /></Select.Trigger>
                  <Select.Content><Select.Item value="prepay">Предоплата — отправляем после оплаты</Select.Item><Select.Item value="deferred">Отсрочка — все заказы</Select.Item></Select.Content>
                </Select>
              </div>
              {deferredAny && <>
                <div><Label size="small">Срок оплаты, дней</Label><Input className="mt-1" inputMode="numeric" value={f.drop_days} onChange={(e) => put("drop_days")(e.target.value.replace(/\D/g, ""))} /></div>
                <div><Label size="small">Лимит долга, ₽</Label><Input className="mt-1" inputMode="numeric" placeholder="без лимита" value={spaced(f.drop_limit)} onChange={(e) => put("drop_limit")(e.target.value.replace(/\D/g, ""))} /></div>
              </>}
            </div>
            {f.drop_payment === "prepay" && (
              <Opt on={f.drop_site_deferred} set={put("drop_site_deferred")} title="Галочка «Заказ с сайта» в заказе" hint="Покупатель уже заплатил партнёру: такие заказы — с отсрочкой, во взаимозачёт" />
            )}
            {deferredAny && (
              <div className="flex flex-col gap-1.5">
                <Text size="xsmall" className="text-ui-fg-subtle">Когда деньги у партнёра, он должен нам:</Text>
                <Radio on={!f.site_no_commission} set={() => put("site_no_commission")(false)}>свою цену дропа (розница минус его скидка)</Radio>
                <Radio on={f.site_no_commission} set={() => put("site_no_commission")(true)}>полную цену, которую заплатил покупатель (без комиссии)</Radio>
              </div>
            )}
          </Group>

          <Group title="Цена продажи" hint="Партнёр сам ставит цену продажи у каждого товара (по умолчанию — розница)">
            <Text size="small">Нам — его цена дропа, всё, что выше, — его заработок во взаимозачёт. Ниже своей цены продать нельзя.</Text>
            <Text size="xsmall" className="text-ui-fg-muted">Цена дропа задаётся во вкладке «Цены»: правило «Только дроп», например «Все товары — скидка от розницы 20%».</Text>
          </Group>

          <Group title="Распродажа в депозит" hint="Для партнёров, которые распродают остатки за депозит на выкуп">
            <Opt on={f.sale_own_enabled} set={(v) => setF((cur) => ({ ...cur, sale_own_enabled: v, deposit_enabled: v ? true : cur.deposit_enabled }))} title="Включена" hint="В заказе у каждого товара — «Распродажа» или «Обычная» (товары со скидкой на сайте — распродажа по умолчанию). Распродажа: нам — цена на сайте; продал не дороже — депозит с суммы × множитель, дороже — разница его заработок. Обычная: нам — его цена дропа, сверху — заработок">
              <Opt on={f.sale_own_promo} set={put("sale_own_promo")} title="Цена на сайте — с секретным промокодом распродажи"
                hint={secret?.code
                  ? `Сейчас: промокод ${secret.code} (${secret.name ?? "распродажа"}). «Нам» по товарам распродажи — цена по этому промокоду из таблицы, если она ниже цены на сайте. Промокод берётся сам из «Акции → Распродажа»; распродажа закончится — считаем без него.`
                  : "Сейчас секретной распродажи с промокодом нет — считаем по цене на сайте. Когда в «Акции → Распродажа» запустят распродажу с промокодом, он подтянется сам."} />
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <div><Label size="small">Депозит: сумма ×</Label><Input className="mt-1" inputMode="decimal" value={f.deposit_k} onChange={(e) => put("deposit_k")(e.target.value.replace(/[^\d.,]/g, ""))} /></div>
                <div><Label size="small">План за месяц, ₽</Label><Input className="mt-1" inputMode="numeric" placeholder="без плана" value={spaced(f.deposit_high_from)} onChange={(e) => put("deposit_high_from")(e.target.value.replace(/\D/g, ""))} /></div>
                <div><Label size="small">План выполнен: ×</Label><Input className="mt-1" inputMode="decimal" placeholder="—" disabled={!f.deposit_high_from} value={f.deposit_k_high} onChange={(e) => put("deposit_k_high")(e.target.value.replace(/[^\d.,]/g, ""))} /></div>
              </div>
              {f.deposit_high_from && f.deposit_k_high ? <Text size="small">Распродал за месяц на {spaced(f.deposit_high_from)} ₽ и больше — весь месяц × {f.deposit_k_high}, иначе × {f.deposit_k || 0}.</Text> : null}
              <Text size="xsmall" className="text-ui-fg-subtle">В план идут только отправленные заказы «Распродажа в депозит» за календарный месяц; обычные продажи не идут. Набрал план — прошлым заказам месяца доначисляем. Партнёр видит прогресс в «Расчётах».</Text>
            </Opt>
            {!f.sale_own_enabled && f.deposit_enabled && <Opt on={f.deposit_enabled} set={put("deposit_enabled")} title="Показывать депозит в кабинете" hint="Остаток депозита со старых распродаж" />}
          </Group>

          <Group title="Отправка и МойСклад">
            <Opt on={f.drop_auto} set={put("drop_auto")} title="Принимать заказы автоматически" hint="Сразу резерв и заказ в МойСклад, без ручной проверки" />
            <Opt on={f.drop_cdek} set={put("drop_cdek")} title="СДЭК от магазина" hint="Иначе партнёр прикладывает свою накладную">
              <div><Label size="small">Отправитель в накладной</Label><Input className="mt-1" placeholder={p.company} value={f.drop_sender} onChange={(e) => put("drop_sender")(e.target.value)} /></div>
            </Opt>
            <div><Label size="small">Канал продаж в МойСклад</Label><Input className="mt-1" placeholder={p.company} value={f.ms_channel} onChange={(e) => put("ms_channel")(e.target.value)} /><Text size="xsmall" className="mt-1 text-ui-fg-muted">Как в МойСклад: Справочники → Каналы продаж</Text></div>
          </Group>
        </div>
      )}
      {dirty && (
        <div className="sticky bottom-3 z-10 flex items-center justify-between gap-3 rounded-lg border border-ui-border-base bg-ui-bg-base px-4 py-2 shadow-elevation-card-rest">
          <Text size="small">Есть несохранённые изменения</Text>
          <div className="flex gap-2">
            <Button size="small" variant="secondary" disabled={busy} onClick={() => setF(init())}>Отменить</Button>
            <Button size="small" isLoading={busy} onClick={save}>Сохранить условия</Button>
          </div>
        </div>
      )}
    </div>
  )
}

type PTab = "terms" | "prices" | "money" | "team" | "ms"
let lastPTab: PTab = "terms"

function PartnerView({ p, onChanged }: { p: Partner; onChanged: () => void }) {
  const [note, setNote] = useState(p.manager_note ?? "")
  // Вкладка карточки запоминается между партнёрами
  const [tab, setTabState] = useState<PTab>(lastPTab)
  const setTab = (t: PTab) => { lastPTab = t; setTabState(t) }
  const tabs: [PTab, string][] = [["terms", "Условия"], ["prices", "Цены"], ...(p.dropship ? [["money", "Расчёты и депозит"]] as [PTab, string][] : []), ["team", "Сотрудники"], ...(p.dropship ? [["ms", "Старые заказы МС"]] as [PTab, string][] : [])]
  const cur = tabs.some(([t]) => t === tab) ? tab : "terms"
  const summary = dropSummary(p)
  const set = async (body: Record<string, unknown>, ok: string) => {
    try { await api(`/admin/wholesale/partners/${p.id}`, { method: "POST", body }); onChanged(); toast.success(ok) } catch (e) { toast.error((e as Error).message) }
  }
  return (
    <Container className="divide-y p-0">
      <div className="flex flex-wrap items-start justify-between gap-3 px-6 py-4">
        <div>
          <Heading level="h2">{p.company} <Badge size="2xsmall" color={PSTATUS[p.status].color} className="ml-2 align-middle">{PSTATUS[p.status].label}</Badge></Heading>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-sm text-ui-fg-subtle">
            <span>{p.contact_name}</span><span>{p.phone}</span><span>{p.email}</span><span>{p.city}</span><span>{p.inn ? `ИНН ${p.inn}` : "без ИНН"}</span><span>анкета от {date(p.created_at)}</span>
          </div>
          {p.links && <Text size="small" className="mt-1">Ссылки: {p.links}</Text>}
          {p.about && <Text size="small">О себе: {p.about}</Text>}
          {summary.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <Badge size="2xsmall" color="purple">Дроп</Badge>
              {summary.map((x) => <Badge key={x} size="2xsmall" color="grey">{x}</Badge>)}
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {p.status !== "approved" && <Button size="small" onClick={() => set({ status: "approved" }, "Доступ открыт, партнёру ушло письмо")}>Одобрить</Button>}
          {p.status === "pending" && <Button size="small" variant="secondary" onClick={() => set({ status: "rejected" }, "Заявка отклонена")}>Отклонить</Button>}
          {p.status === "approved" && <Button size="small" variant="secondary" onClick={async () => {
            // Окно открываем сразу (иначе браузер его заблокирует), адрес — когда придёт одноразовая ссылка
            const w = window.open("about:blank", "_blank")
            try {
              const { url } = await api<{ url: string }>(`/admin/wholesale/partners/${p.id}/login`, { method: "POST" })
              if (w) w.location.href = url; else window.location.href = url
            } catch (e) { w?.close(); toast.error((e as Error).message) }
          }}>Войти в кабинет</Button>}
          {p.status === "approved" && <Button size="small" variant="secondary" onClick={async () => {
            // Excel-прайс партнёра: его опт и дроп цены, по брендам и категориям, с фото и остатками
            try {
              const r = await fetch(`/admin/wholesale/partners/${p.id}/pricelist?format=xlsx`, { credentials: "include" })
              if (!r.ok) throw new Error(`Ошибка (ответ сервера ${r.status})`)
              const a = document.createElement("a")
              a.href = URL.createObjectURL(await r.blob())
              a.download = `Прайс ${p.company} ${new Date().toLocaleDateString("ru-RU")}.xlsx`
              a.click()
            } catch (e) { toast.error((e as Error).message) }
          }}>Прайс Excel</Button>}
          {p.status === "approved" && <Button size="small" variant="secondary" onClick={async () => {
            try {
              const { url } = await api<{ url: string }>(`/admin/wholesale/partners/${p.id}/pricelist`)
              await navigator.clipboard.writeText(url).catch(() => null)
              window.open(url, "_blank")
              toast.success("Ссылка на прайс скопирована")
            } catch (e) { toast.error((e as Error).message) }
          }}>Прайс по ссылке</Button>}
          {p.status === "approved" && <Button size="small" variant="danger" onClick={() => confirm("Закрыть доступ к опту?") && set({ status: "blocked" }, "Доступ закрыт")}>Закрыть доступ</Button>}
        </div>
      </div>
      <div className="px-6 py-3">
        <div className="flex items-start gap-2"><Textarea placeholder="Заметка менеджера — видят только сотрудники" value={note} onChange={(e) => setNote(e.target.value)} rows={1} />{note !== (p.manager_note ?? "") && <Button size="small" variant="secondary" onClick={() => set({ manager_note: note }, "Сохранено")}>Сохранить</Button>}</div>
      </div>
      <div className="flex flex-wrap gap-1 px-6 pt-3">
        {tabs.map(([t, label]) => (
          <button key={t} type="button" onClick={() => setTab(t)} className={`rounded-t-md border-b-2 px-3 py-2 text-sm ${cur === t ? "border-ui-fg-base font-medium text-ui-fg-base" : "border-transparent text-ui-fg-subtle hover:text-ui-fg-base"}`}>{label}</button>
        ))}
      </div>
      {cur === "terms" && (
        <div className="flex flex-col gap-4 bg-ui-bg-subtle px-6 py-4">
          <DropSettings key={`${p.id}-${p.dropship}-${p.drop_payment}-${p.drop_days}-${p.drop_limit}-${p.drop_cdek}-${p.drop_sender}-${p.ms_channel}-${p.drop_auto}-${p.drop_site_deferred}-${p.sale_enabled}-${p.deposit_enabled}-${p.custom_price_enabled}-${p.custom_price_mode}-${p.deposit_k}-${p.site_no_commission}-${p.sale_own_enabled}-${p.deposit_k_high}-${p.deposit_high_from}-${p.sale_own_promo}`} p={p} onSaved={onChanged} />
          <Group title="Опт: условия заказа по брендам" hint="Минимум на бренд и пропорции. Шаблоны — во вкладке «Условия» вверху страницы">
            <PartnerTerms p={p} onChanged={onChanged} />
          </Group>
        </div>
      )}
      {cur === "prices" && (
        <div className="flex flex-col gap-4 bg-ui-bg-subtle px-6 py-4">
          <Group title="Какие цены увидит партнёр" hint="Проверьте товар — покажем опт и дроп для этого партнёра"><PriceCheck partnerId={p.id} /></Group>
          <Group title="Индивидуальные цены" hint="Наценка или скидка только для этого партнёра: на всё, бренд, категорию или бренд в категории"><Rules partnerId={p.id} /></Group>
          <Group title="Скрыто только для этого партнёра" hint="Бренды, категории и товары, которых он не увидит. Скрытое для всех — во вкладке «Каталог»"><HiddenList partnerId={p.id} /></Group>
        </div>
      )}
      {cur === "money" && (
        <div className="flex flex-col gap-4 bg-ui-bg-subtle px-6 py-4">
          <Group title="Взаиморасчёт по дропу" hint="Заказы с сайта (деньги у партнёра) минус комиссия партнёру по обычным заказам (деньги у нас). Отправленные и ещё не закрытые заказы"><SettlementView partnerId={p.id} /></Group>
          {p.deposit_enabled
            ? <Group title="Депозит на выкуп" hint={`Пополняется с заказов по распродаже (сумма × ${p.deposit_k ?? 2}${p.deposit_k_high && p.deposit_high_from ? `, от ${rub(p.deposit_high_from)} в месяц — × ${p.deposit_k_high}` : ""}) после отправки. Тратится на выкуп партий`}><DepositView partnerId={p.id} /></Group>
            : <Text size="small" className="text-ui-fg-subtle">Депозит выключен — включается во вкладке «Условия».</Text>}
        </div>
      )}
      {cur === "team" && (
        <div className="bg-ui-bg-subtle px-6 py-4">
          <Group title="Сотрудники партнёра" hint={`Входят по коду на свою почту в кабинет этого партнёра. Владелец кабинета — ${p.email}, он тоже может добавлять сотрудников`}><MembersView partnerId={p.id} /></Group>
        </div>
      )}
      {cur === "ms" && (
        <div className="bg-ui-bg-subtle px-6 py-4">
          <Group title="Старые заказы из МойСклад" hint={`Заказы покупателей с каналом «${p.ms_channel || p.company}» за период — в дроп-заказы, расчёты и статистику. Уже загруженные не повторяются; в МойСклад сайт их не меняет`}><ImportView partnerId={p.id} /></Group>
        </div>
      )}
    </Container>
  )
}

function Partners() {
  const [list, setList] = useState<Partner[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const toggle = useRowToggle(open, setOpen)
  const load = useCallback(() => { api<{ partners: Partner[] }>("/admin/wholesale/partners").then((d) => setList(d.partners)).catch((e) => toast.error(e.message)) }, [])
  useEffect(load, [load])
  const cur = list.find((p) => p.id === open)
  const [q, setQ] = useState("")
  const [st, setSt] = useState<Partner["status"] | "all" | "drop">("all")
  const shown = list.filter((p) => (st === "all" || (st === "drop" ? p.dropship : p.status === st)) && `${p.company} ${p.city} ${p.contact_name} ${p.email} ${p.phone} ${p.inn ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()))
  const count = (k: typeof st) => (k === "all" ? list.length : k === "drop" ? list.filter((p) => p.dropship).length : list.filter((p) => p.status === k).length)
  return (
    <div className="flex flex-col gap-3">
      <Container className="p-0">
        {list.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-ui-border-base px-6 py-3">
            <Input size="small" type="search" className="w-64" placeholder="Название, город, почта, ИНН" value={q} onChange={(e) => setQ(e.target.value)} />
            {(["all", "pending", "approved", "drop", "blocked"] as const).map((k) => count(k) > 0 || k === "all" ? (
              <button key={k} type="button" onClick={() => setSt(k)} className={`rounded-full border px-3 py-1 text-xs ${st === k ? "border-ui-fg-base bg-ui-fg-base text-ui-bg-base" : "border-ui-border-base text-ui-fg-subtle hover:text-ui-fg-base"}`}>
                {k === "all" ? "Все" : k === "drop" ? "С дропом" : PSTATUS[k].label} · {count(k)}
              </button>
            ) : null)}
          </div>
        )}
        {!list.length && <div className="px-6 py-6"><Text size="small" className="text-ui-fg-subtle">Анкет пока нет. Партнёры регистрируются на b2b.laflamme.ru</Text></div>}
        {list.length > 0 && !shown.length && <div className="px-6 py-6"><Text size="small" className="text-ui-fg-subtle">Никого не нашли</Text></div>}
        {shown.map((p) => (
          <Fragment key={p.id}>
          <button id={`row-${p.id}`} type="button" onClick={() => toggle(p.id)} className={`flex w-full items-center gap-4 border-b border-ui-border-base px-6 py-3 text-left text-sm last:border-0 hover:bg-ui-bg-base-hover ${open === p.id ? "bg-ui-bg-base-hover" : ""}`}>
            <Badge size="2xsmall" color={PSTATUS[p.status].color}>{PSTATUS[p.status].label}</Badge>
            <span className="flex-1 truncate font-medium">{p.company} <span className="font-normal text-ui-fg-subtle">· {p.city} · {p.contact_name}</span></span>
            {p.dropship && <Badge size="2xsmall" color="purple">Дроп</Badge>}
            <span className="w-24 text-right text-ui-fg-subtle">{p.orders ?? 0} заявок</span>
            <span className="w-32 text-right" title="Оплачено всего">{p.paid_total ? rub(p.paid_total) : "—"}</span>
            <span className="w-4 text-ui-fg-muted">{open === p.id ? "▴" : "▾"}</span>
          </button>
          {cur?.id === p.id && <div className="border-b border-ui-border-base bg-ui-bg-subtle p-3"><PartnerView p={cur} onChanged={load} /></div>}
          </Fragment>
        ))}
      </Container>
    </div>
  )
}

// ——— Общие цены и настройки ———

/** Себестоимость из МойСклад — по кнопке сейчас (иначе обновляется ночью вместе с сортировкой) */
function CostRefresh() {
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<string | null>(null)
  const run = async () => {
    setBusy(true); setRes(null)
    try {
      const r = await api<{ products: number; with_cost: number }>("/admin/wholesale/costs", { method: "POST" })
      setRes(`Товаров в МойСклад: ${r.products}, с себестоимостью: ${r.with_cost}`)
    } catch (e) { setRes((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <Container className="flex flex-wrap items-center justify-between gap-3 p-6">
      <div>
        <Heading level="h3">Себестоимость из МойСклад</Heading>
        <Text size="small" className="text-ui-fg-subtle">Графа «Себестоимость» в остатках. Обновляется каждую ночь; кнопка — обновить сейчас.</Text>
        {res && <Text size="small" className="mt-1">{res}</Text>}
      </div>
      <Button variant="secondary" isLoading={busy} onClick={run}>Обновить себестоимость</Button>
    </Container>
  )
}

function Prices() {
  const [cfg, setCfg] = useState<Config | null>(null)
  useEffect(() => { api<{ config: Config }>("/admin/wholesale/config").then((d) => setCfg(d.config)).catch((e) => toast.error(e.message)) }, [])
  const save = async () => {
    try { setCfg((await api<{ config: Config }>("/admin/wholesale/config", { method: "POST", body: cfg })).config); toast.success("Сохранено") } catch (e) { toast.error((e as Error).message) }
  }
  const num = (k: keyof Config) => (e: React.ChangeEvent<HTMLInputElement>) => setCfg({ ...cfg!, [k]: Number(e.target.value.replace(",", ".")) || 0 })
  return (
    <div className="flex flex-col gap-3">
      <Container className="divide-y p-0">
        <div className="px-6 py-4"><Heading level="h2">Общие правила цен</Heading><Text size="small" className="text-ui-fg-subtle">Для всех партнёров, у кого нет своего правила на этот товар.</Text></div>
        <div className="px-6 py-4"><Rules partnerId={null} /></div>
      </Container>
      {cfg && (
        <Container className="divide-y p-0">
          <div className="px-6 py-4"><Heading level="h2">Настройки</Heading></div>
          <div className="grid grid-cols-1 gap-4 px-6 py-4 md:grid-cols-4">
            <div><Label size="small">Юрлицо, перевод на счёт, +%</Label><Input className="mt-1" value={cfg.transfer_pct} onChange={num("transfer_pct")} /><Text size="xsmall" className="mt-1 text-ui-fg-muted">Физлицо — без наценки</Text></div>
            <div><Label size="small">Нет себестоимости: скидка от розницы, %</Label><Input className="mt-1" value={cfg.no_cost_discount_pct} onChange={num("no_cost_discount_pct")} /><Text size="xsmall" className="mt-1 text-ui-fg-muted">Только для менеджера при правке заявки; партнёр видит «Требует уточнения»</Text></div>
            <div><Label size="small">Минимальная заявка, ₽</Label><Input className="mt-1" value={cfg.min_order} onChange={num("min_order")} /><Text size="xsmall" className="mt-1 text-ui-fg-muted">0 — без минимума</Text></div>
            <div><Label size="small">Округление вверх до, ₽</Label><Input className="mt-1" value={cfg.rounding} onChange={num("rounding")} /></div>
          </div>
          <div className="flex justify-end px-6 py-3"><Button onClick={save}>Сохранить</Button></div>
        </Container>
      )}
      <Container className="p-6"><Heading level="h3">Проверить цену для нового партнёра</Heading><div className="mt-2"><PriceCheck partnerId={null} /></div></Container>
      <CostRefresh />
    </div>
  )
}

// ——— Условия заказа по брендам: шаблоны ———

type BrandTerm = { brand: string; min: number | null; with_brands: string[]; with_pct: number | null; mode: "or" | "and" }
type TermsTemplate = { id: string; name: string; is_default: boolean; rules: BrandTerm[] }
type TermDraft = { brand: string; min: string; with_brands: string[]; with_pct: string; mode: "or" | "and" }

const toDraft = (r: BrandTerm): TermDraft => ({ brand: r.brand, min: r.min ? String(r.min) : "", with_brands: r.with_brands, with_pct: r.with_pct ? String(r.with_pct) : "", mode: r.mode })
const fromDraft = (d: TermDraft) => ({ brand: d.brand, min: Number(d.min) || null, with_brands: d.with_brands, with_pct: Number(d.with_pct.replace(",", ".")) || null, mode: d.mode })

function TermsEditor({ t, used, brands, onChanged }: { t: TermsTemplate; used: number; brands: { name: string }[]; onChanged: () => void }) {
  const [name, setName] = useState(t.name)
  const [rows, setRows] = useState<TermDraft[]>(t.rules.map(toDraft))
  const [busy, setBusy] = useState(false)
  const upd = (i: number, p: Partial<TermDraft>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...p } : r)))
  const call = async (fn: () => Promise<unknown>, ok: string) => { setBusy(true); try { await fn(); toast.success(ok); onChanged() } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) } }
  const save = () => call(() => api(`/admin/wholesale/terms/${t.id}`, { method: "POST", body: { name, rules: rows.filter((r) => r.brand).map(fromDraft) } }), "Шаблон сохранён")
  const opts = brands.map((b) => b.name)
  return (
    <div className="flex flex-col gap-3 px-6 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <Input size="small" className="w-64" value={name} onChange={(e) => setName(e.target.value)} />
        {t.is_default ? <Badge size="2xsmall" color="green">по умолчанию — для всех партнёров без своего шаблона</Badge> : <Button size="small" variant="transparent" disabled={busy} onClick={() => call(() => api(`/admin/wholesale/terms/${t.id}`, { method: "POST", body: { is_default: true } }), "Теперь это шаблон по умолчанию")}>Сделать по умолчанию</Button>}
        <Text size="xsmall" className="text-ui-fg-muted">партнёров: {used}</Text>
        <div className="flex-1" />
        <Button size="small" variant="transparent" disabled={busy} onClick={() => confirm(`Удалить шаблон «${t.name}»?${used ? " Его партнёры перейдут на шаблон по умолчанию." : ""}`) && call(() => api(`/admin/wholesale/terms/${t.id}`, { method: "DELETE" }), "Шаблон удалён")}>Удалить</Button>
      </div>
      {rows.map((r, i) => (
        <div key={i} className="flex flex-col gap-2 rounded-md border border-ui-border-base p-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-ui-fg-subtle">Бренд</span>
            <select className="h-8 rounded-md border border-ui-border-base bg-ui-bg-field px-2" value={r.brand} onChange={(e) => upd(i, { brand: e.target.value, with_brands: r.with_brands.filter((b) => b !== e.target.value) })}>
              <option value="">— выберите —</option>
              {opts.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            <div className="flex-1" />
            <Button size="small" variant="transparent" onClick={() => setRows(rows.filter((_, k) => k !== i))}>Убрать</Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span>Минимальный заказ бренда, ₽</span>
            <Input size="small" className="w-32 text-right" placeholder="нет" value={r.min} onChange={(e) => upd(i, { min: e.target.value.replace(/\D/g, "") })} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select className="h-8 rounded-md border border-ui-border-base bg-ui-bg-field px-2" value={r.mode} onChange={(e) => upd(i, { mode: e.target.value as "or" | "and" })}>
              <option value="or">или</option><option value="and">и обязательно</option>
            </select>
            <span>другие бренды на</span>
            <Input size="small" className="w-20 text-right" placeholder="нет" value={r.with_pct} onChange={(e) => upd(i, { with_pct: e.target.value.replace(/[^\d.,]/g, "") })} />
            <span>% от суммы {r.brand || "бренда"}</span>
          </div>
          {r.with_pct && (
            <div className="flex flex-wrap items-center gap-1 text-xs">
              <span className="text-ui-fg-subtle">Какие бренды засчитываются:</span>
              {!r.with_brands.length && <span>любые другие</span>}
              {r.with_brands.map((b) => <button key={b} type="button" className="rounded-full border border-ui-border-base px-2 py-0.5" onClick={() => upd(i, { with_brands: r.with_brands.filter((x) => x !== b) })}>{b} ×</button>)}
              <select className="h-7 rounded-md border border-ui-border-base bg-ui-bg-field px-1" value="" onChange={(e) => e.target.value && upd(i, { with_brands: [...r.with_brands, e.target.value] })}>
                <option value="">+ бренд</option>
                {opts.filter((n) => n !== r.brand && !r.with_brands.includes(n)).map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
          )}
          {r.brand && (r.min || r.with_pct) && (
            <Text size="xsmall" className="text-ui-fg-muted">
              {r.brand} можно заказать, {[r.min ? `если его в заявке от ${rub(Number(r.min))}` : null, r.with_pct ? `если вместе с ним ${r.with_brands.length ? r.with_brands.join(", ") : "другие бренды"} на ${r.with_pct}% от его суммы` : null].filter(Boolean).join(r.mode === "and" ? " и " : " или ")}
            </Text>
          )}
        </div>
      ))}
      <div className="flex justify-between gap-2">
        <Button size="small" variant="secondary" onClick={() => setRows([...rows, { brand: "", min: "", with_brands: [], with_pct: "", mode: "or" }])}>+ Условие на бренд</Button>
        <Button size="small" disabled={busy} onClick={save}>Сохранить шаблон</Button>
      </div>
    </div>
  )
}

function TermsTab() {
  const { brands } = useTaxonomy()
  const [data, setData] = useState<{ templates: TermsTemplate[]; used: Record<string, number> } | null>(null)
  const [name, setName] = useState("")
  const load = useCallback(() => { api<{ templates: TermsTemplate[]; used: Record<string, number> }>("/admin/wholesale/terms").then(setData).catch((e) => toast.error(e.message)) }, [])
  useEffect(load, [load])
  const add = async () => {
    try { await api("/admin/wholesale/terms", { method: "POST", body: { name: name.trim(), rules: [] } }); setName(""); load(); toast.success("Шаблон создан") } catch (e) { toast.error((e as Error).message) }
  }
  const usedBy = (t: TermsTemplate) => (data?.used[t.id] ?? 0) + (t.is_default ? data?.used.default ?? 0 : 0)
  return (
    <div className="flex flex-col gap-3">
      <Container className="px-6 py-4">
        <Heading level="h2">Условия заказа по брендам</Heading>
        <Text size="small" className="text-ui-fg-subtle">Для оптовых заявок. Например: C.P. Company — от 100 000 ₽ или вместе с другими брендами на 30% от суммы C.P. Company. Шаблон по умолчанию действует для всех партнёров; в карточке партнёра можно выбрать другой шаблон или «без условий». Партнёр видит условия в корзине и не может отправить заявку, пока они не выполнены. Менеджер в админке может править заявку без этих ограничений.</Text>
        <div className="mt-3 flex gap-2">
          <Input size="small" className="w-64" placeholder="Название нового шаблона" value={name} onChange={(e) => setName(e.target.value)} />
          <Button size="small" variant="secondary" disabled={!name.trim()} onClick={add}>Создать шаблон</Button>
        </div>
      </Container>
      {data?.templates.map((t) => (
        <Container key={`${t.id}-${t.is_default}-${JSON.stringify(t.rules)}-${t.name}`} className="p-0">
          <TermsEditor t={t} used={usedBy(t)} brands={brands} onChanged={load} />
        </Container>
      ))}
    </div>
  )
}

/** Выбор шаблона условий в карточке партнёра */
function PartnerTerms({ p, onChanged }: { p: Partner; onChanged: () => void }) {
  const [list, setList] = useState<TermsTemplate[]>([])
  useEffect(() => { api<{ templates: TermsTemplate[] }>("/admin/wholesale/terms").then((d) => setList(d.templates)).catch(() => null) }, [])
  const def = list.find((t) => t.is_default)
  const value = p.terms_template_id || ""
  const save = async (v: string) => {
    try { await api(`/admin/wholesale/partners/${p.id}`, { method: "POST", body: { terms_template_id: v || null } }); onChanged(); toast.success("Условия партнёра сохранены") } catch (e) { toast.error((e as Error).message) }
  }
  const cur = value === "none" ? null : list.find((t) => t.id === value) ?? def
  return (
    <div className="flex flex-col gap-2 text-sm">
      <select className="h-8 w-80 rounded-md border border-ui-border-base bg-ui-bg-field px-2" value={value} onChange={(e) => save(e.target.value)}>
        <option value="">По умолчанию{def ? ` — «${def.name}»` : " (шаблона нет)"}</option>
        {list.filter((t) => !t.is_default).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        <option value="none">Без условий</option>
      </select>
      {cur && cur.rules.length > 0 && (
        <ul className="list-disc pl-5 text-xs text-ui-fg-subtle">
          {cur.rules.map((r, i) => <li key={i}>{r.brand}: {[r.min ? `от ${rub(r.min)}` : null, r.with_pct ? `${r.with_brands.length ? r.with_brands.join(", ") : "другие бренды"} на ${r.with_pct}% от суммы` : null].filter(Boolean).join(r.mode === "and" ? " и " : " или ")}</li>)}
        </ul>
      )}
    </div>
  )
}

function CatalogTab() {
  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4"><Heading level="h2">Что не показывать партнёрам</Heading><Text size="small" className="text-ui-fg-subtle">Скрытые бренды, категории и товары не видны в оптовом кабинете и их нельзя заказать. На основном сайте всё остаётся как было.</Text></div>
      <div className="px-6 py-4"><HiddenList partnerId={null} /></div>
    </Container>
  )
}

const WholesalePage = () => {
  const params = new URLSearchParams(window.location.search)
  const initial = params.get("tab")
  const [tab, setTab] = useState<"orders" | "partners" | "prices" | "terms" | "catalog">(initial === "partners" || initial === "prices" || initial === "terms" || initial === "catalog" ? initial : "orders")
  return (
    <div className="flex flex-col gap-y-3">
      <Container className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
        <div>
          <Heading level="h1">Опт и дропшиппинг</Heading>
          <Text size="small" className="text-ui-fg-subtle">Кабинет партнёров — b2b.laflamme.ru. Опт: заявка → резерв в МойСклад → согласование → оплата → отгрузка. Дроп: заказ с адресом покупателя → резерв → оплата (или отсрочка) → отправка.</Text>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="small" variant={tab === "orders" ? "primary" : "secondary"} onClick={() => setTab("orders")}>Заявки</Button>
          <Button size="small" variant={tab === "partners" ? "primary" : "secondary"} onClick={() => setTab("partners")}>Партнёры</Button>
          <Button size="small" variant={tab === "prices" ? "primary" : "secondary"} onClick={() => setTab("prices")}>Цены</Button>
          <Button size="small" variant={tab === "terms" ? "primary" : "secondary"} onClick={() => setTab("terms")}>Условия</Button>
          <Button size="small" variant={tab === "catalog" ? "primary" : "secondary"} onClick={() => setTab("catalog")}>Каталог</Button>
        </div>
      </Container>
      {tab === "orders" && <Orders initial={params.get("order")} />}
      {tab === "partners" && <Partners />}
      {tab === "prices" && <Prices />}
      {tab === "terms" && <TermsTab />}
      {tab === "catalog" && <CatalogTab />}
    </div>
  )
}

export const config = defineRouteConfig({ label: "Опт", icon: Buildings, rank: 70 })

export default WholesalePage
