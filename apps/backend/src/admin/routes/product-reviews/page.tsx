import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Star } from "@medusajs/icons"
import { Badge, Button, Container, Heading, Select, Text, Textarea, toast } from "@medusajs/ui"
import { useCallback, useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { stamp } from "../../lib/home/ui"
import { useNavFilter } from "../../lib/tabbed"

/** Отзывы на товары: проверка перед публикацией и ответ магазина (ТЗ, п. 9.9) */

type Status = "pending" | "published" | "rejected"
type Row = {
  id: string; name: string; rating: number; text: string; size_fit: "small" | "ok" | "big" | null; verified: boolean; reply: string | null
  created_at: string; status: Status; moderated_by: string | null
  product: { id: string; title: string; handle: string; thumbnail: string | null }
  customer: { id: string; email: string; name: string }
}
type Data = { count: number; pending: number; reviews: Row[] }

const FIT = { small: "Маломерит", ok: "Соответствует размеру", big: "Большемерит" }
const STATUS: Record<Status, { label: string; color: "orange" | "green" | "grey" }> = {
  pending: { label: "Ждёт проверки", color: "orange" },
  published: { label: "На сайте", color: "green" },
  rejected: { label: "Отклонён", color: "grey" },
}

const api = async <T,>(path: string, init?: { method?: string; body?: unknown }): Promise<T> => {
  const r = await fetch(`/admin/product-reviews${path}`, {
    method: init?.method ?? (init?.body === undefined ? "GET" : "POST"), credentials: "include",
    headers: init?.body === undefined ? undefined : { "Content-Type": "application/json" }, body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.message ?? `Ошибка ${r.status}`)
  return d as T
}

export const Stars = ({ n, size = "text-base" }: { n: number; size?: string }) => (
  <span className={`${size} leading-none tracking-tight`} aria-label={`${n} из 5`}>
    <span className="text-[#f5a623]">{"★".repeat(n)}</span><span className="text-ui-fg-disabled">{"★".repeat(5 - n)}</span>
  </span>
)

function Card({ r, onDone }: { r: Row; onDone: () => void }) {
  const [reply, setReply] = useState(r.reply ?? "")
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const act = async (body: Record<string, unknown>, ok: string, method?: string) => {
    setBusy(true)
    try { await api(`/${r.id}`, { body: method ? undefined : body, method }); toast.success(ok); onDone() } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="flex flex-col gap-3 border-b border-ui-border-base px-4 py-4 last:border-b-0 sm:flex-row sm:px-6">
      <Link to={`/products/${r.product.id}`} className="flex shrink-0 items-start gap-3 sm:w-48">
        {r.product.thumbnail ? <img src={r.product.thumbnail} alt="" className="h-16 w-12 rounded object-cover" /> : <div className="h-16 w-12 rounded bg-ui-bg-component" />}
        <Text size="small" className="line-clamp-3 text-ui-fg-subtle hover:text-ui-fg-base">{r.product.title}</Text>
      </Link>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Stars n={r.rating} />
          <Text size="small" weight="plus">{r.name}</Text>
          {r.verified && <Badge size="2xsmall" color="blue">Покупка подтверждена</Badge>}
          {r.size_fit && <Badge size="2xsmall">{FIT[r.size_fit]}</Badge>}
          <Badge size="2xsmall" color={STATUS[r.status].color}>{STATUS[r.status].label}</Badge>
        </div>
        <Text size="small" className="mt-2 whitespace-pre-line break-words">{r.text}</Text>
        <Text size="xsmall" className="mt-1 text-ui-fg-muted">
          {stamp(r.created_at)} · {r.customer.id ? <Link className="hover:underline" to={`/customers/${r.customer.id}`}>{r.customer.name || r.customer.email || "покупатель"}</Link> : "покупатель удалён"}
          {r.moderated_by ? ` · проверил(а): ${r.moderated_by}` : ""}
        </Text>
        {r.reply && !open && (
          <div className="mt-2 rounded-md bg-ui-bg-subtle px-3 py-2">
            <Text size="xsmall" weight="plus">Ответ магазина</Text>
            <Text size="small" className="whitespace-pre-line">{r.reply}</Text>
          </div>
        )}
        {open && (
          <div className="mt-2 flex flex-col gap-2">
            <Textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={3} placeholder="Спасибо за отзыв! …" maxLength={1000} />
            <div className="flex gap-2">
              <Button size="small" isLoading={busy} onClick={() => act({ reply }, "Ответ сохранён").then(() => setOpen(false))}>Сохранить ответ</Button>
              <Button size="small" variant="transparent" onClick={() => { setOpen(false); setReply(r.reply ?? "") }}>Отмена</Button>
            </div>
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          {r.status !== "published" && <Button size="small" isLoading={busy} onClick={() => act({ status: "published" }, "Отзыв опубликован")}>Опубликовать</Button>}
          {r.status !== "rejected" && <Button size="small" variant="secondary" disabled={busy} onClick={() => act({ status: "rejected" }, r.status === "published" ? "Отзыв снят с сайта" : "Отзыв отклонён")}>{r.status === "published" ? "Снять с сайта" : "Отклонить"}</Button>}
          {!open && <Button size="small" variant="secondary" onClick={() => setOpen(true)}>{r.reply ? "Изменить ответ" : "Ответить"}</Button>}
          <Button size="small" variant="transparent" className="text-ui-fg-error" disabled={busy}
            onClick={() => { if (confirm("Удалить отзыв насовсем?")) void act({}, "Отзыв удалён", "DELETE") }}>Удалить</Button>
        </div>
      </div>
    </div>
  )
}

const ProductReviewsPage = () => {
  useNavFilter()
  const [status, setStatus] = useState<string>("pending")
  const [rating, setRating] = useState<string>("all")
  const [offset, setOffset] = useState(0)
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const q = new URLSearchParams({ status: status === "all" ? "" : status, rating: rating === "all" ? "" : rating, offset: String(offset) })
      setData(await api<Data>(`?${q}`)); setError(null)
    } catch (e) { setError((e as Error).message) }
  }, [status, rating, offset])
  useEffect(() => { void load() }, [load])

  return (
    <Container className="divide-y p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <div>
          <Heading>Отзывы на товары</Heading>
          <Text size="small" className="text-ui-fg-subtle">Покупатели пишут отзывы на странице товара. На сайт попадают только те, что вы опубликуете.</Text>
        </div>
        {data && data.pending > 0 && <Badge color="orange">Ждут проверки: {data.pending}</Badge>}
      </div>
      <div className="flex flex-wrap gap-3 px-4 py-3 sm:px-6">
        <div className="w-full sm:w-48">
          <Select value={status} onValueChange={(v) => { setStatus(v); setOffset(0) }}>
            <Select.Trigger><Select.Value /></Select.Trigger>
            <Select.Content>
              <Select.Item value="pending">Ждут проверки</Select.Item>
              <Select.Item value="published">На сайте</Select.Item>
              <Select.Item value="rejected">Отклонённые</Select.Item>
              <Select.Item value="all">Все</Select.Item>
            </Select.Content>
          </Select>
        </div>
        <div className="w-full sm:w-40">
          <Select value={rating} onValueChange={(v) => { setRating(v); setOffset(0) }}>
            <Select.Trigger><Select.Value /></Select.Trigger>
            <Select.Content>
              <Select.Item value="all">Любая оценка</Select.Item>
              {[5, 4, 3, 2, 1].map((n) => <Select.Item key={n} value={String(n)}>{"★".repeat(n)}</Select.Item>)}
            </Select.Content>
          </Select>
        </div>
      </div>
      {error && <Text className="px-6 py-4 text-ui-fg-error">{error}</Text>}
      {data && data.reviews.length === 0 && (
        <Text className="px-6 py-10 text-center text-ui-fg-muted">{status === "pending" ? "Новых отзывов нет — всё проверено 👍" : "Отзывов нет"}</Text>
      )}
      {data && data.reviews.map((r) => <Card key={r.id} r={r} onDone={load} />)}
      {data && data.count > 50 && (
        <div className="flex items-center justify-between px-6 py-3">
          <Text size="small" className="text-ui-fg-muted">{offset + 1}–{Math.min(offset + 50, data.count)} из {data.count}</Text>
          <div className="flex gap-2">
            <Button size="small" variant="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}>Назад</Button>
            <Button size="small" variant="secondary" disabled={offset + 50 >= data.count} onClick={() => setOffset(offset + 50)}>Дальше</Button>
          </div>
        </div>
      )}
    </Container>
  )
}

export const config = defineRouteConfig({ label: "Отзывы", nested: "/products", rank: 6, icon: Star })

export default ProductReviewsPage
