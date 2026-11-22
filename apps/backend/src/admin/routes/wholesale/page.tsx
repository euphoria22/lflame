import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Buildings } from "@medusajs/icons"
import { Badge, Button, Container, Heading, Input, Label, Select, Text, Textarea, toast } from "@medusajs/ui"
import { useCallback, useEffect, useMemo, useState } from "react"

/**
 * Опт: заявки партнёров (одобрение → резерв в МоёмСкладе → согласование → оплата → отгрузка),
 * партнёры (проверка анкет, индивидуальные наценки) и общие правила цен.
 */
type Status = "new" | "approved" | "confirmed" | "paid" | "shipped" | "canceled"
type Pay = "cash" | "transfer"
type Partner = {
  id: string; email: string; company: string; inn: string | null; contact_name: string; phone: string; city: string; links: string | null
  about: string | null; status: "pending" | "approved" | "rejected" | "blocked"; manager_note: string | null; created_at: string
  orders?: number; paid_total?: number; ms_counterparty_id: string | null
}
type Rule = { id: string; partner_id: string | null; brand: string | null; category: string | null; mode: "markup_cost" | "discount_retail"; value: number }
type Item = { id: string; title: string; brand: string | null; size: string | null; sku: string | null; image: string | null; qty: number; price: number; retail_price: number | null; ms_assortment: string | null; variant_id: string | null }
type Order = {
  id: string; number: number; partner_id: string; status: Status; payment: Pay; comment: string | null; manager_note: string | null
  total: number; units: number; ms_order_id: string | null; ms_error: string | null; created_at: string
  history?: { at: string; who: string; text: string }[] | null; partner?: { company: string; city: string } | null
}
type Config = { transfer_pct: number; no_cost_discount_pct: number; min_order: number; rounding: number }
type Size = { variant_id: string; size: string; sku: string | null; stock: number; retail: number; cash: number; transfer: number }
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
const PAY: Record<Pay, string> = { cash: "Наличные", transfer: "Перевод на счёт юрлица" }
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
  const [draft, setDraft] = useState({ brand: "", category: "", mode: "markup_cost" as Rule["mode"], value: "" })
  const load = useCallback(() => {
    api<{ rules: Rule[] }>(`/admin/wholesale/rules${partnerId ? `?partner_id=${partnerId}` : ""}`).then((d) => setRules(d.rules.filter((r) => (partnerId ? r.partner_id === partnerId : !r.partner_id)))).catch((e) => toast.error(e.message))
  }, [partnerId])
  useEffect(load, [load])
  const name = (list: { handle: string; name: string }[], h: string | null) => (h ? list.find((x) => x.handle === h)?.name ?? h : null)
  const add = async () => {
    try {
      await api("/admin/wholesale/rules", { method: "POST", body: { partner_id: partnerId, brand: draft.brand || null, category: draft.category || null, mode: draft.mode, value: Number(draft.value.replace(",", ".")) } })
      setDraft({ ...draft, value: "" })
      load()
      toast.success("Правило сохранено")
    } catch (e) { toast.error((e as Error).message) }
  }
  const remove = async (id: string) => { await api(`/admin/wholesale/rules/${id}`, { method: "DELETE" }); load() }
  const sorted = [...rules].sort((a, b) => Number(!!a.brand) + Number(!!a.category) - (Number(!!b.brand) + Number(!!b.category)))
  return (
    <div className="flex flex-col gap-3">
      {!sorted.length && <Text size="small" className="text-ui-fg-subtle">{partnerId ? "Своих правил нет — действуют общие." : "Общих правил нет — действует скидка 30% от розницы."}</Text>}
      {sorted.map((r) => (
        <div key={r.id} className="flex items-center justify-between gap-3 rounded-md border border-ui-border-base px-3 py-2 text-sm">
          <span>
            <b>{[name(brands, r.brand), name(cats, r.category)].filter(Boolean).join(" · ") || "Все товары"}</b>
            <span className="text-ui-fg-subtle"> — {r.mode === "markup_cost" ? `закупка + ${r.value}%` : `розница − ${r.value}%`}</span>
          </span>
          <Button size="small" variant="transparent" onClick={() => remove(r.id)}>Удалить</Button>
        </div>
      ))}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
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
          <Select.Content><Select.Item value="markup_cost">Наценка на закупку, %</Select.Item><Select.Item value="discount_retail">Скидка от розницы, %</Select.Item></Select.Content>
        </Select>
        <Input placeholder="%" inputMode="decimal" value={draft.value} onChange={(e) => setDraft({ ...draft, value: e.target.value })} />
        <Button variant="secondary" disabled={!draft.value} onClick={add}>Добавить</Button>
      </div>
      <Text size="xsmall" className="text-ui-fg-muted">
        Действует самое точное правило: {partnerId ? "правила партнёра важнее общих; " : ""}бренд + категория → бренд → категория → все товары. Цена не ниже закупки и не выше розницы.
        Если у товара нет закупки в МоёмСкладе, наценка заменяется скидкой от розницы из настроек.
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
      {items.slice(0, 8).map((i) => {
        const s = i.sizes[0]
        return (
          <div key={i.id} className="flex items-center justify-between gap-3 text-sm">
            <span className="truncate">{i.brand?.name} · {i.title}</span>
            <span className="shrink-0 text-ui-fg-subtle">
              закупка {i.cost ? rub(i.cost) : "—"} · розница {rub(s.retail)} · <b className="text-ui-fg-base">нал {rub(s.cash)}</b> · перевод {rub(s.transfer)}
            </span>
          </div>
        )
      })}
    </div>
  )
}

// ——— Заявка ———

function OrderView({ id, onChanged }: { id: string; onChanged: () => void }) {
  const [d, setD] = useState<{ order: Order; items: Item[]; partner: Partner } | null>(null)
  const [rows, setRows] = useState<{ id?: string; variant_id?: string; title: string; size: string | null; qty: number; price: number; stock?: number; image?: string | null; brand?: string | null; ms?: boolean }[]>([])
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState("")
  const [found, setFound] = useState<Found[]>([])
  const fill = useCallback((x: { order: Order; items: Item[]; partner: Partner }) => {
    setD(x)
    setRows(x.items.map((i) => ({ id: i.id, title: i.title, size: i.size, qty: i.qty, price: i.price, image: i.image, brand: i.brand, ms: !!i.ms_assortment })))
    setNote(x.order.manager_note ?? "")
  }, [])
  useEffect(() => { api<{ order: Order; items: Item[]; partner: Partner }>(`/admin/wholesale/orders/${id}`).then(fill).catch((e) => toast.error(e.message)) }, [id, fill])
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
  const ms = (action: "push" | "pull") => act(() => api(`/admin/wholesale/orders/${id}/ms`, { method: "POST", body: { action } }), action === "push" ? "Отправлено в МойСклад" : "Изменения из МоегоСклада забраны")
  const search = async () => setFound((await api<{ items: Found[] }>(`/admin/wholesale/search?q=${encodeURIComponent(q)}&partner_id=${order.partner_id}`)).items)
  const next = NEXT[order.status]

  return (
    <Container className="divide-y p-0">
      <div className="flex flex-wrap items-start justify-between gap-3 px-6 py-4">
        <div>
          <Heading level="h2">Заявка № {order.number} <Badge size="2xsmall" color={STATUS[order.status].color} className="ml-2 align-middle">{STATUS[order.status].label}</Badge></Heading>
          <Text size="small" className="text-ui-fg-subtle">{date(order.created_at)} · {partner.company}{partner.inn ? `, ИНН ${partner.inn}` : ""} · {partner.contact_name}, {partner.phone}, {partner.email} · {partner.city}</Text>
          {order.comment && <Text size="small" className="mt-1">Комментарий партнёра: {order.comment}</Text>}
        </div>
        <div className="flex flex-wrap gap-2">
          {next && <Button size="small" isLoading={busy} onClick={() => status(next.to)}>{next.label}</Button>}
          {order.status !== "canceled" && order.status !== "shipped" && <Button size="small" variant="danger" disabled={busy} onClick={() => confirm("Отменить заявку? Резерв в МоёмСкладе снимется.") && status("canceled")}>Отменить</Button>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 px-6 py-3 text-sm">
        <span className="text-ui-fg-subtle">Оплата:</span>
        <Select value={order.payment} onValueChange={(v) => payment(v as Pay)} disabled={!editable || busy}>
          <Select.Trigger className="w-64"><Select.Value /></Select.Trigger>
          <Select.Content><Select.Item value="cash">{PAY.cash}</Select.Item><Select.Item value="transfer">{PAY.transfer}</Select.Item></Select.Content>
        </Select>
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
                      <div className="text-xs text-ui-fg-subtle">{r.size ?? ""}{r.id && !r.ms ? " · нет связи с МС" : ""}{!r.id ? " · новая позиция (цена партнёра)" : ""}</div>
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
                  <Button key={s.variant_id} size="small" variant="secondary" onClick={() => setRows([...rows, { variant_id: s.variant_id, title: f.title, size: s.size, qty: 1, price: order.payment === "cash" ? s.cash : s.transfer, image: f.image, brand: f.brand?.name ?? null }])}>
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

function Orders({ initial }: { initial: string | null }) {
  const [orders, setOrders] = useState<Order[]>([])
  const [filter, setFilter] = useState<"" | Status>("")
  const [open, setOpen] = useState<string | null>(initial)
  const load = useCallback(() => { api<{ orders: Order[] }>("/admin/wholesale/orders").then((d) => setOrders(d.orders)).catch((e) => toast.error(e.message)) }, [])
  useEffect(load, [load])
  const list = orders.filter((o) => !filter || o.status === filter)
  const counts = useMemo(() => Object.fromEntries((Object.keys(STATUS) as Status[]).map((s) => [s, orders.filter((o) => o.status === s).length])), [orders])
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Button size="small" variant={!filter ? "primary" : "secondary"} onClick={() => setFilter("")}>Все · {orders.length}</Button>
        {(Object.keys(STATUS) as Status[]).map((s) => <Button key={s} size="small" variant={filter === s ? "primary" : "secondary"} onClick={() => setFilter(s)}>{STATUS[s].label} · {counts[s]}</Button>)}
      </div>
      <Container className="p-0">
        {!list.length && <div className="px-6 py-6"><Text size="small" className="text-ui-fg-subtle">Заявок нет</Text></div>}
        {list.map((o) => (
          <button key={o.id} type="button" onClick={() => setOpen(open === o.id ? null : o.id)} className={`flex w-full items-center gap-4 border-b border-ui-border-base px-6 py-3 text-left text-sm last:border-0 hover:bg-ui-bg-base-hover ${open === o.id ? "bg-ui-bg-base-hover" : ""}`}>
            <span className="w-16 font-medium">№ {o.number}</span>
            <Badge size="2xsmall" color={STATUS[o.status].color}>{STATUS[o.status].label}</Badge>
            <span className="flex-1 truncate">{o.partner?.company} <span className="text-ui-fg-subtle">· {o.partner?.city}</span></span>
            <span className="text-ui-fg-subtle">{PAY[o.payment]}</span>
            <span className="w-20 text-right text-ui-fg-subtle">{o.units} шт</span>
            <span className="w-28 text-right font-medium">{rub(o.total)}</span>
            <span className="w-32 text-right text-ui-fg-subtle">{date(o.created_at)}</span>
            {o.ms_error && <Badge size="2xsmall" color="red">МС</Badge>}
          </button>
        ))}
      </Container>
      {open && <OrderView id={open} onChanged={load} />}
    </div>
  )
}

// ——— Партнёры ———

function PartnerView({ p, onChanged }: { p: Partner; onChanged: () => void }) {
  const [note, setNote] = useState(p.manager_note ?? "")
  const set = async (body: Record<string, unknown>, ok: string) => {
    try { await api(`/admin/wholesale/partners/${p.id}`, { method: "POST", body }); onChanged(); toast.success(ok) } catch (e) { toast.error((e as Error).message) }
  }
  return (
    <Container className="divide-y p-0">
      <div className="flex flex-wrap items-start justify-between gap-3 px-6 py-4">
        <div>
          <Heading level="h2">{p.company} <Badge size="2xsmall" color={PSTATUS[p.status].color} className="ml-2 align-middle">{PSTATUS[p.status].label}</Badge></Heading>
          <Text size="small" className="text-ui-fg-subtle">{p.inn ? `ИНН ${p.inn} · ` : "Без ИНН · "}{p.contact_name}, {p.phone}, {p.email} · {p.city} · анкета от {date(p.created_at)}</Text>
          {p.links && <Text size="small">Ссылки: {p.links}</Text>}
          {p.about && <Text size="small">О себе: {p.about}</Text>}
        </div>
        <div className="flex flex-wrap gap-2">
          {p.status !== "approved" && <Button size="small" onClick={() => set({ status: "approved" }, "Доступ открыт, партнёру ушло письмо")}>Одобрить</Button>}
          {p.status === "pending" && <Button size="small" variant="secondary" onClick={() => set({ status: "rejected" }, "Заявка отклонена")}>Отклонить</Button>}
          {p.status === "approved" && <Button size="small" variant="danger" onClick={() => confirm("Закрыть доступ к опту?") && set({ status: "blocked" }, "Доступ закрыт")}>Закрыть доступ</Button>}
        </div>
      </div>
      <div className="px-6 py-4">
        <Label size="small">Заметка менеджера</Label>
        <div className="mt-1 flex gap-2"><Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} /><Button variant="secondary" disabled={note === (p.manager_note ?? "")} onClick={() => set({ manager_note: note }, "Сохранено")}>Сохранить</Button></div>
      </div>
      <div className="px-6 py-4">
        <Heading level="h3">Индивидуальные цены</Heading>
        <Text size="small" className="mb-3 text-ui-fg-subtle">Наценка или скидка только для этого партнёра: на всё, на бренд, на категорию или на бренд в категории.</Text>
        <Rules partnerId={p.id} />
      </div>
      <div className="px-6 py-4">
        <Heading level="h3">Скрыто только для этого партнёра</Heading>
        <Text size="small" className="mb-3 text-ui-fg-subtle">Бренды, категории и товары, которых он не увидит в кабинете. Скрытое для всех — на вкладке «Каталог».</Text>
        <HiddenList partnerId={p.id} />
      </div>
      <div className="px-6 py-4">
        <Heading level="h3">Какие цены увидит партнёр</Heading>
        <div className="mt-2"><PriceCheck partnerId={p.id} /></div>
      </div>
    </Container>
  )
}

function Partners() {
  const [list, setList] = useState<Partner[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const load = useCallback(() => { api<{ partners: Partner[] }>("/admin/wholesale/partners").then((d) => setList(d.partners)).catch((e) => toast.error(e.message)) }, [])
  useEffect(load, [load])
  const cur = list.find((p) => p.id === open)
  return (
    <div className="flex flex-col gap-3">
      <Container className="p-0">
        {!list.length && <div className="px-6 py-6"><Text size="small" className="text-ui-fg-subtle">Анкет пока нет. Партнёры регистрируются на b2b.laflamme.ru</Text></div>}
        {list.map((p) => (
          <button key={p.id} type="button" onClick={() => setOpen(open === p.id ? null : p.id)} className={`flex w-full items-center gap-4 border-b border-ui-border-base px-6 py-3 text-left text-sm last:border-0 hover:bg-ui-bg-base-hover ${open === p.id ? "bg-ui-bg-base-hover" : ""}`}>
            <Badge size="2xsmall" color={PSTATUS[p.status].color}>{PSTATUS[p.status].label}</Badge>
            <span className="flex-1 truncate font-medium">{p.company} <span className="font-normal text-ui-fg-subtle">· {p.city} · {p.contact_name}</span></span>
            <span className="text-ui-fg-subtle">{p.orders ?? 0} заявок</span>
            <span className="w-32 text-right">{p.paid_total ? rub(p.paid_total) : "—"}</span>
          </button>
        ))}
      </Container>
      {cur && <PartnerView p={cur} onChanged={load} />}
    </div>
  )
}

// ——— Общие цены и настройки ———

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
            <div><Label size="small">Перевод на счёт юрлица, +%</Label><Input className="mt-1" value={cfg.transfer_pct} onChange={num("transfer_pct")} /><Text size="xsmall" className="mt-1 text-ui-fg-muted">Наличные — без наценки</Text></div>
            <div><Label size="small">Нет закупки: скидка от розницы, %</Label><Input className="mt-1" value={cfg.no_cost_discount_pct} onChange={num("no_cost_discount_pct")} /></div>
            <div><Label size="small">Минимальная заявка, ₽</Label><Input className="mt-1" value={cfg.min_order} onChange={num("min_order")} /><Text size="xsmall" className="mt-1 text-ui-fg-muted">0 — без минимума</Text></div>
            <div><Label size="small">Округление вверх до, ₽</Label><Input className="mt-1" value={cfg.rounding} onChange={num("rounding")} /></div>
          </div>
          <div className="flex justify-end px-6 py-3"><Button onClick={save}>Сохранить</Button></div>
        </Container>
      )}
      <Container className="p-6"><Heading level="h3">Проверить цену для нового партнёра</Heading><div className="mt-2"><PriceCheck partnerId={null} /></div></Container>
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
  const [tab, setTab] = useState<"orders" | "partners" | "prices" | "catalog">(initial === "partners" || initial === "prices" || initial === "catalog" ? initial : "orders")
  return (
    <div className="flex flex-col gap-y-3">
      <Container className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
        <div>
          <Heading level="h1">Опт</Heading>
          <Text size="small" className="text-ui-fg-subtle">Кабинет партнёров — b2b.laflamme.ru. Заявка → одобрение и резерв в МоёмСкладе → согласование → оплата → отгрузка.</Text>
        </div>
        <div className="flex gap-2">
          <Button size="small" variant={tab === "orders" ? "primary" : "secondary"} onClick={() => setTab("orders")}>Заявки</Button>
          <Button size="small" variant={tab === "partners" ? "primary" : "secondary"} onClick={() => setTab("partners")}>Партнёры</Button>
          <Button size="small" variant={tab === "prices" ? "primary" : "secondary"} onClick={() => setTab("prices")}>Цены</Button>
          <Button size="small" variant={tab === "catalog" ? "primary" : "secondary"} onClick={() => setTab("catalog")}>Каталог</Button>
        </div>
      </Container>
      {tab === "orders" && <Orders initial={params.get("order")} />}
      {tab === "partners" && <Partners />}
      {tab === "prices" && <Prices />}
      {tab === "catalog" && <CatalogTab />}
    </div>
  )
}

export const config = defineRouteConfig({ label: "Опт", icon: Buildings })

export default WholesalePage
