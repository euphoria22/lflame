import { defineWidgetConfig } from "@medusajs/admin-sdk"
import { XMark } from "@medusajs/icons"
import { Badge, Button, Container, Heading, Input, Text, Textarea, toast } from "@medusajs/ui"
import { useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { rub, stamp } from "../lib/home/ui"

/** Карточка клиента «всё в одном» (ТЗ, п. 9.5): сайт + магазин, сумма, уровень, возвраты, любимое, заметки и теги */

type Item = { title: string; brand: string | null; size: string | null; qty: number; price: number; product_id: string | null; thumbnail: string | null }
type Purchase = { id: string; source: "site" | "shop"; name: string; date: string; amount: number; status: string; return: boolean; items: Item[] | null; order_id: string | null }
type Note = { id: string; text: string; by: string; at: string }
type Card = {
  customer: { id: string; email: string; phone: string | null; name: string; created_at: string; has_account: boolean; groups: { id: string; name: string }[]; city: string | null }
  phones: string[]
  totals: { sum: number; site_sum: number; shop_sum: number; count: number; site_count: number; shop_count: number; avg: number; returns_count: number; returns_sum: number; first: string | null; last: string | null }
  loyalty: { phone: string; level: string; discount: number; total: number; manual: boolean } | null
  favourite: { brands: { name: string; qty: number }[]; sizes: { name: string; qty: number }[] }
  purchases: Purchase[]
  tags: string[]
  notes: Note[]
}

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "numeric" }) : "—")
const since = (iso: string | null) => {
  if (!iso) return ""
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86400_000)
  return d < 1 ? "сегодня" : d < 60 ? `${d} дн. назад` : `${Math.round(d / 30)} мес. назад`
}

function Fact({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="min-w-0">
      <Text size="xsmall" className="text-ui-fg-muted">{label}</Text>
      <Text size="base" weight="plus" className="truncate">{value}</Text>
      {sub && <Text size="xsmall" className="truncate text-ui-fg-subtle">{sub}</Text>}
    </div>
  )
}

const post = async (id: string, body: unknown) => {
  const r = await fetch(`/admin/customer-card/${id}`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.message ?? `Ошибка ${r.status}`)
  return d as { tags: string[]; notes: Note[] }
}

const CustomerCard = ({ data }: { data: { id: string } }) => {
  const [card, setCard] = useState<Card | null>(null)
  const [err, setErr] = useState("")
  const [tag, setTag] = useState("")
  const [note, setNote] = useState("")
  const [open, setOpen] = useState<string | null>(null)
  const [more, setMore] = useState(false)
  useEffect(() => {
    fetch(`/admin/customer-card/${data.id}`, { credentials: "include" })
      .then(async (r) => { const d = await r.json(); if (!r.ok) throw new Error(d.message); setCard(d) })
      .catch((e) => setErr(e.message))
  }, [data.id])
  if (err) return <Container className="px-6 py-4"><Text size="small" className="text-ui-fg-subtle">Карточка клиента: {err}</Text></Container>
  if (!card) return <Container className="px-6 py-4"><Text size="small" className="text-ui-fg-subtle">Собираю покупки клиента…</Text></Container>
  const save = async (body: unknown) => {
    try {
      const r = await post(data.id, body)
      setCard({ ...card, ...r })
      return true
    } catch (e) {
      toast.error((e as Error).message)
      return false
    }
  }
  const t = card.totals
  const list = more ? card.purchases : card.purchases.slice(0, 8)
  return (
    <Container className="p-0">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-ui-border-base px-6 py-4">
        <div>
          <Heading level="h2">Карточка клиента</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {[card.customer.city, card.phones.join(", ") || "телефон не указан", card.customer.has_account ? "есть аккаунт на сайте" : "без аккаунта"].filter(Boolean).join(" · ")}
          </Text>
        </div>
        {card.loyalty ? (
          <div className="text-right">
            <Badge color="purple">{card.loyalty.level}{card.loyalty.discount ? ` · −${card.loyalty.discount}%` : ""}</Badge>
            <Text size="xsmall" className="mt-1 text-ui-fg-muted">накоплено {rub(card.loyalty.total)}{card.loyalty.manual ? " · уровень вручную" : ""}</Text>
          </div>
        ) : <Text size="xsmall" className="text-ui-fg-muted">Не в программе лояльности</Text>}
      </div>

      <div className="grid grid-cols-2 gap-4 border-b border-ui-border-base px-6 py-4 sm:grid-cols-4">
        <Fact label="Всего потратил" value={rub(t.sum)} sub={`сайт ${rub(t.site_sum)} · магазин ${rub(t.shop_sum)}`} />
        <Fact label="Покупок" value={String(t.count)} sub={`сайт ${t.site_count} · магазин ${t.shop_count}`} />
        <Fact label="Средний чек" value={t.avg ? rub(t.avg) : "—"} />
        <Fact label="Последняя покупка" value={day(t.last)} sub={t.last ? since(t.last) : undefined} />
        <Fact label="Возвраты и отмены" value={String(t.returns_count)} sub={t.returns_sum ? rub(t.returns_sum) : undefined} />
        <Fact label="Первая покупка" value={day(t.first)} />
        <div className="col-span-2 min-w-0">
          <Text size="xsmall" className="text-ui-fg-muted">Любимые бренды и размеры</Text>
          <div className="mt-1 flex flex-wrap gap-1">
            {card.favourite.brands.map((b) => <Badge key={b.name} size="2xsmall">{b.name} · {b.qty}</Badge>)}
            {card.favourite.sizes.map((s) => <Badge key={s.name} size="2xsmall" color="blue">{s.name} · {s.qty}</Badge>)}
            {!card.favourite.brands.length && !card.favourite.sizes.length && <Text size="small" className="text-ui-fg-subtle">пока нет покупок</Text>}
          </div>
        </div>
      </div>

      <div className="border-b border-ui-border-base px-6 py-3">
        <Text size="small" weight="plus">Теги</Text>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          {card.tags.map((x) => (
            <span key={x} className="inline-flex items-center gap-0.5 rounded-full bg-ui-tag-orange-bg px-2 py-0.5 text-xs text-ui-tag-orange-text">
              {x}<button type="button" title="Убрать" onClick={() => save({ tags: card.tags.filter((y) => y !== x) })}><XMark className="h-3 w-3" /></button>
            </span>
          ))}
          <form className="flex items-center gap-1" onSubmit={async (e) => { e.preventDefault(); if (tag.trim() && (await save({ tags: [...card.tags, tag] }))) setTag("") }}>
            <Input size="small" className="w-40" placeholder="vip, стилист, опт…" value={tag} onChange={(e) => setTag(e.target.value)} />
            <Button size="small" variant="secondary" type="submit">Добавить</Button>
          </form>
        </div>
      </div>

      <div className="border-b border-ui-border-base px-6 py-3">
        <Text size="small" weight="plus">Заметки сотрудников</Text>
        <Text size="xsmall" className="text-ui-fg-muted">Видны только в админке: предпочтения, договорённости, «отложить новую коллекцию»</Text>
        <div className="mt-2 flex gap-2">
          <Textarea rows={2} className="flex-1" placeholder="Например: носит oversize, ждёт куртку C.P. Company в L" value={note} onChange={(e) => setNote(e.target.value)} />
          <Button size="small" variant="secondary" disabled={!note.trim()} onClick={async () => { if (await save({ note })) setNote("") }}>Сохранить</Button>
        </div>
        {card.notes.map((n) => (
          <div key={n.id} className="mt-2 flex items-start justify-between gap-2 rounded-md bg-ui-bg-subtle px-3 py-2">
            <div className="min-w-0"><Text size="small" className="whitespace-pre-wrap">{n.text}</Text><Text size="xsmall" className="text-ui-fg-muted">{n.by} · {stamp(n.at)}</Text></div>
            <button type="button" title="Удалить заметку" className="text-ui-fg-muted" onClick={() => { if (confirm("Удалить заметку?")) save({ remove_note: n.id }) }}><XMark /></button>
          </div>
        ))}
      </div>

      <div className="px-6 pb-2 pt-3"><Text size="small" weight="plus">Покупки на сайте и в магазине</Text></div>
      <div className="divide-y">
        {list.map((p) => (
          <div key={p.id}>
            <button type="button" className="flex w-full flex-wrap items-baseline gap-x-3 px-6 py-2 text-left hover:bg-ui-bg-base-hover" onClick={() => setOpen(open === p.id ? null : p.id)}>
              <Text size="xsmall" className="w-24 shrink-0 text-ui-fg-muted">{day(p.date)}</Text>
              <Badge size="2xsmall" color={p.source === "site" ? "blue" : "green"}>{p.source === "site" ? "сайт" : "магазин"}</Badge>
              <Text size="small" className="min-w-0 flex-1 truncate">{p.name}{p.items?.length ? <span className="text-ui-fg-subtle"> · {p.items.map((i) => i.title).slice(0, 2).join(", ")}{p.items.length > 2 ? ` и ещё ${p.items.length - 2}` : ""}</span> : null}</Text>
              <Text size="small" className={p.return ? "text-ui-tag-red-text" : ""}>{rub(p.amount)}</Text>
              <Text size="xsmall" className="w-20 text-right text-ui-fg-muted">{p.status}</Text>
            </button>
            {open === p.id && (
              <div className="bg-ui-bg-subtle px-6 py-2">
                {p.items?.length ? p.items.map((i, k) => (
                  <div key={k} className="flex items-center gap-2 py-1">
                    {i.thumbnail ? <img src={i.thumbnail} alt="" className="h-9 w-7 rounded object-cover" /> : <div className="h-9 w-7 rounded bg-ui-bg-component" />}
                    <Text size="small" className="min-w-0 flex-1 truncate">{i.product_id ? <Link to={`/products/${i.product_id}`} className="hover:underline">{i.title}</Link> : i.title}<span className="text-ui-fg-subtle">{i.size ? ` · ${i.size}` : ""}{i.brand ? ` · ${i.brand}` : ""}</span></Text>
                    <Text size="xsmall" className="text-ui-fg-subtle">{i.qty} × {rub(i.price)}</Text>
                  </div>
                )) : <Text size="xsmall" className="text-ui-fg-subtle">Состав не загружен (старая покупка или МойСклад недоступен)</Text>}
                {p.order_id && <Link to={`/orders/${p.order_id}`} className="text-xs text-ui-fg-interactive hover:underline">Открыть заказ</Link>}
              </div>
            )}
          </div>
        ))}
        {!list.length && <Text size="small" className="px-6 py-3 text-ui-fg-subtle">Покупок пока нет</Text>}
      </div>
      {card.purchases.length > 8 && !more && <button type="button" className="w-full border-t border-ui-border-base px-6 py-2 text-left text-xs text-ui-fg-interactive" onClick={() => setMore(true)}>Показать все ({card.purchases.length})</button>}
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "customer.details.after" })

export default CustomerCard
