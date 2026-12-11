import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Star } from "@medusajs/icons"
import { Badge, Button, Checkbox, Container, Heading, Input, Label, Select, Text, Textarea, toast } from "@medusajs/ui"
import { useCallback, useEffect, useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { stamp } from "../../lib/home/ui"
import { useNavFilter } from "../../lib/tabbed"

/** Отзывы на товары: проверка перед публикацией, ответ магазина, добавление и правка вручную (ТЗ, п. 9.9) */

type Status = "pending" | "published" | "rejected"
type Row = {
  id: string; name: string; rating: number; text: string; size_fit: "small" | "ok" | "big" | null; verified: boolean; reply: string | null
  created_at: string; status: Status; moderated_by: string | null; manual?: boolean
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


type Product = { id: string; title: string; thumbnail: string | null }
const moscowDay = (iso: string) => new Date(new Date(iso).getTime() + 3 * 3600000).toISOString().slice(0, 10)

/** Поиск товара для нового отзыва */
function ProductPick({ value, onPick }: { value: Product | null; onPick: (p: Product | null) => void }) {
  const [q, setQ] = useState("")
  const [list, setList] = useState<Product[]>([])
  useEffect(() => {
    if (q.trim().length < 2) { setList([]); return }
    const t = setTimeout(() => {
      fetch(`/admin/products?q=${encodeURIComponent(q.trim())}&limit=8&fields=id,title,thumbnail`, { credentials: "include" })
        .then((r) => r.json()).then((d: { products?: Product[] }) => setList(d.products ?? [])).catch(() => setList([]))
    }, 300)
    return () => clearTimeout(t)
  }, [q])
  if (value) return (
    <div className="flex items-center gap-3 rounded-md border border-ui-border-base px-3 py-2">
      {value.thumbnail ? <img src={value.thumbnail} alt="" className="h-10 w-8 rounded object-cover" /> : <div className="h-10 w-8 rounded bg-ui-bg-component" />}
      <Text size="small" className="flex-1">{value.title}</Text>
      <Button size="small" variant="transparent" onClick={() => onPick(null)}>Другой товар</Button>
    </div>
  )
  return (
    <div className="relative">
      <Input placeholder="Название, бренд или артикул товара" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
      {list.length > 0 && (
        <div className="absolute z-10 mt-1 w-full overflow-hidden rounded-md border border-ui-border-base bg-ui-bg-base shadow-elevation-flyout">
          {list.map((p) => (
            <button key={p.id} type="button" onClick={() => { onPick(p); setQ("") }} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-ui-bg-base-hover">
              {p.thumbnail ? <img src={p.thumbnail} alt="" className="h-10 w-8 rounded object-cover" /> : <div className="h-10 w-8 rounded bg-ui-bg-component" />}
              <Text size="small">{p.title}</Text>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

type Draft = { name: string; rating: number; text: string; size_fit: string; date: string; verified: boolean; status: Status; reply: string }

/** Форма отзыва: добавить новый (с выбором товара) или исправить существующий */
function ReviewForm({ r, product: fixed, onDone, onCancel }: { r?: Row; product?: Product | null; onDone: () => void; onCancel: () => void }) {
  const [product, setProduct] = useState<Product | null>(fixed ?? null)
  const [d, setD] = useState<Draft>(() => ({
    name: r?.name ?? "", rating: r?.rating ?? 5, text: r?.text ?? "", size_fit: r?.size_fit ?? "none",
    date: r ? moscowDay(r.created_at) : moscowDay(new Date().toISOString()), verified: r?.verified ?? false, status: r?.status ?? "published", reply: r?.reply ?? "",
  }))
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }))
  const save = async () => {
    if (!r && !product) { toast.error("Выберите товар"); return }
    setBusy(true)
    try {
      const body = { name: d.name, rating: d.rating, text: d.text, size_fit: d.size_fit === "none" ? null : d.size_fit, date: d.date, verified: d.verified }
      if (r) await api(`/${r.id}`, { body })
      else await api("", { body: { ...body, product_id: product!.id, status: d.status, reply: d.reply } })
      toast.success(r ? "Отзыв исправлен" : "Отзыв добавлен")
      onDone()
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="flex flex-col gap-3">
      {!r && <div><Label size="small">Товар</Label><div className="mt-1"><ProductPick value={product} onPick={setProduct} /></div></div>}
      <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
        <div><Label size="small">Имя на сайте</Label><Input className="mt-1" value={d.name} maxLength={40} placeholder="Анна К." onChange={(e) => set("name", e.target.value)} /></div>
        <div>
          <Label size="small">Оценка</Label>
          <div className="mt-1 flex h-8 items-center gap-0.5">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" aria-label={`${n} из 5`} onClick={() => set("rating", n)} className={`text-2xl leading-none ${n <= d.rating ? "text-[#f5a623]" : "text-ui-fg-disabled"}`}>★</button>
            ))}
          </div>
        </div>
        <div><Label size="small">Дата</Label><Input className="mt-1 w-40" type="date" value={d.date} max={moscowDay(new Date().toISOString())} onChange={(e) => set("date", e.target.value)} /></div>
      </div>
      <div><Label size="small">Текст</Label><Textarea className="mt-1" rows={4} maxLength={2000} value={d.text} onChange={(e) => set("text", e.target.value)} /></div>
      <div className="flex flex-wrap items-end gap-4">
        <div className="w-full sm:w-56">
          <Label size="small">Как сел размер</Label>
          <Select value={d.size_fit} onValueChange={(v) => set("size_fit", v)}>
            <Select.Trigger className="mt-1"><Select.Value /></Select.Trigger>
            <Select.Content>
              <Select.Item value="none">Не указано</Select.Item>
              {(Object.keys(FIT) as (keyof typeof FIT)[]).map((k) => <Select.Item key={k} value={k}>{FIT[k]}</Select.Item>)}
            </Select.Content>
          </Select>
        </div>
        {!r && (
          <div className="w-full sm:w-48">
            <Label size="small">Статус</Label>
            <Select value={d.status} onValueChange={(v) => set("status", v as Status)}>
              <Select.Trigger className="mt-1"><Select.Value /></Select.Trigger>
              <Select.Content>
                <Select.Item value="published">Сразу на сайт</Select.Item>
                <Select.Item value="pending">Пока не публиковать</Select.Item>
              </Select.Content>
            </Select>
          </div>
        )}
        <label className="flex h-8 items-center gap-2"><Checkbox checked={d.verified} onCheckedChange={(v) => set("verified", v === true)} /><Text size="small">Покупка подтверждена</Text></label>
      </div>
      {!r && <div><Label size="small">Ответ магазина — необязательно</Label><Textarea className="mt-1" rows={2} maxLength={1000} value={d.reply} onChange={(e) => set("reply", e.target.value)} /></div>}
      <div className="flex gap-2">
        <Button size="small" isLoading={busy} onClick={save}>{r ? "Сохранить" : "Добавить отзыв"}</Button>
        <Button size="small" variant="transparent" onClick={onCancel}>Отмена</Button>
      </div>
    </div>
  )
}

function Card({ r, onDone }: { r: Row; onDone: () => void }) {
  const [reply, setReply] = useState(r.reply ?? "")
  const [open, setOpen] = useState(false)
  const [edit, setEdit] = useState(false)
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
      {edit ? <div className="min-w-0 flex-1"><ReviewForm r={r} onDone={() => { setEdit(false); onDone() }} onCancel={() => setEdit(false)} /></div> : <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Stars n={r.rating} />
          <Text size="small" weight="plus">{r.name}</Text>
          {r.verified && <Badge size="2xsmall" color="blue">Покупка подтверждена</Badge>}
          {r.size_fit && <Badge size="2xsmall">{FIT[r.size_fit]}</Badge>}
          <Badge size="2xsmall" color={STATUS[r.status].color}>{STATUS[r.status].label}</Badge>
        </div>
        <Text size="small" className="mt-2 whitespace-pre-line break-words">{r.text}</Text>
        <Text size="xsmall" className="mt-1 text-ui-fg-muted">
          {stamp(r.created_at)} · {r.customer.id ? <Link className="hover:underline" to={`/customers/${r.customer.id}`}>{r.customer.name || r.customer.email || "покупатель"}</Link> : r.manual ? "добавлен вручную" : "покупатель удалён"}
          {r.moderated_by ? ` · ${r.manual ? "добавил(а)" : "проверил(а)"}: ${r.moderated_by}` : ""}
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
          <Button size="small" variant="secondary" onClick={() => setEdit(true)}>Редактировать</Button>
          <Button size="small" variant="transparent" className="text-ui-fg-error" disabled={busy}
            onClick={() => { if (confirm("Удалить отзыв насовсем?")) void act({}, "Отзыв удалён", "DELETE") }}>Удалить</Button>
        </div>
      </div>}
    </div>
  )
}

const ProductReviewsPage = () => {
  useNavFilter()
  const [params, setParams] = useSearchParams()
  const productId = params.get("product") ?? ""
  const [product, setProduct] = useState<Product | null>(null)
  const [status, setStatus] = useState<string>(productId ? "all" : "pending")
  const [q, setQ] = useState("")
  const [search, setSearch] = useState("")
  const [adding, setAdding] = useState(params.get("add") === "1")
  const [rating, setRating] = useState<string>("all")
  const [offset, setOffset] = useState(0)
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ status: status === "all" ? "" : status, rating: rating === "all" ? "" : rating, offset: String(offset), product_id: productId, q: search })
      setData(await api<Data>(`?${qs}`)); setError(null)
    } catch (e) { setError((e as Error).message) }
  }, [status, rating, offset, productId, search])
  useEffect(() => { void load() }, [load])
  useEffect(() => { const t = setTimeout(() => { setSearch(q.trim()); setOffset(0) }, 400); return () => clearTimeout(t) }, [q])
  // Открыли из карточки товара — фильтр по нему и он же в форме «Добавить»
  useEffect(() => {
    if (!productId) { setProduct(null); return }
    fetch(`/admin/products/${productId}?fields=id,title,thumbnail`, { credentials: "include" })
      .then((r) => r.json()).then((d: { product?: Product }) => setProduct(d.product ?? null)).catch(() => setProduct(null))
  }, [productId])

  return (
    <Container className="divide-y p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
        <div>
          <Heading>Отзывы на товары</Heading>
          <Text size="small" className="text-ui-fg-subtle">Покупатели пишут отзывы на странице товара — на сайт попадают только те, что вы опубликуете. Можно добавить отзыв вручную и исправить любой.</Text>
        </div>
        <div className="flex items-center gap-2">
          {data && data.pending > 0 && <button type="button" onClick={() => { setStatus("pending"); setOffset(0) }}><Badge color="orange">Ждут проверки: {data.pending}</Badge></button>}
          {!adding && <Button size="small" onClick={() => setAdding(true)}>Добавить отзыв</Button>}
        </div>
      </div>
      {adding && (
        <div className="px-4 py-4 sm:px-6">
          <Heading level="h2" className="mb-3">Новый отзыв</Heading>
          <ReviewForm key={product?.id ?? "new"} product={product} onCancel={() => setAdding(false)} onDone={() => { setAdding(false); setStatus("all"); setOffset(0); void load() }} />
        </div>
      )}
      {productId && (
        <div className="flex items-center gap-3 px-4 py-3 sm:px-6">
          <Text size="small" className="text-ui-fg-subtle">Отзывы товара: <span className="text-ui-fg-base">{product?.title ?? "…"}</span></Text>
          <Button size="small" variant="transparent" onClick={() => { params.delete("product"); params.delete("add"); setParams(params) }}>Все товары</Button>
        </div>
      )}
      <div className="flex flex-wrap gap-3 px-4 py-3 sm:px-6">
        <div className="w-full sm:w-64"><Input type="search" placeholder="Поиск по тексту или имени" value={q} onChange={(e) => setQ(e.target.value)} /></div>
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
        <Text className="px-6 py-10 text-center text-ui-fg-muted">{status === "pending" && !search ? "Новых отзывов нет — всё проверено 👍" : "Отзывов нет"}</Text>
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
