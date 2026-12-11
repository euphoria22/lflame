import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Funnel, Trash } from "@medusajs/icons"
import { Badge, Button, Container, Heading, IconButton, Input, Select, Text, toast } from "@medusajs/ui"
import { useCallback, useEffect, useRef, useState } from "react"
import { Link } from "react-router-dom"
import { Help, num, rub, stamp } from "../../lib/home/ui"

/** Сегменты клиентов для рассылок и акций (ТЗ, п. 9.6) */

type Opt = { name: string; people: number }
type Saved = { id: string; name: string; filters: Filters; group_id: string | null; synced_at: string | null; count: number | null }
type Options = { brands: Opt[]; categories: Opt[]; sizes: Opt[]; levels: { code: string; name: string }[]; tags: Opt[]; people: number; shop_index_at: string | null; saved: Saved[] }
type Filters = {
  brands: string[]; categories: string[]; sizes: string[]; bought_days: number
  min_sum: number; max_sum: number; min_count: number; inactive_days: number; active_days: number
  levels: string[]; tags: string[]; city: string; subscribed: "" | "yes" | "no"; source: "" | "site" | "shop" | "both"; contact: "" | "email" | "phone"
}
type Row = { key: string; name: string; email: string | null; phone: string | null; customer_id: string | null; city: string | null; tags: string[]; level: string | null; subscribed: boolean; sum: number; count: number; site: number; shop: number; last: string | null }
type Result = { count: number; with_email: number; with_phone: number; with_account: number; subscribed: number; sum: number; rows: Row[] }

const EMPTY: Filters = { brands: [], categories: [], sizes: [], bought_days: 0, min_sum: 0, max_sum: 0, min_count: 0, inactive_days: 0, active_days: 0, levels: [], tags: [], city: "", subscribed: "", source: "", contact: "" }

const api = async <T,>(path: string, body?: unknown): Promise<T> => {
  const r = await fetch(`/admin/segments${path}`, { method: body === undefined ? "GET" : "POST", credentials: "include", headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.message ?? `Ошибка ${r.status}`)
  return d as T
}

/** Выбор нескольких значений: поиск + чипы */
function Multi({ label, options, value, onChange, placeholder }: { label: string; options: Opt[]; value: string[]; onChange: (v: string[]) => void; placeholder: string }) {
  const [q, setQ] = useState("")
  const [open, setOpen] = useState(false)
  const list = options.filter((o) => !value.includes(o.name) && (!q || o.name.toLowerCase().includes(q.toLowerCase()))).slice(0, 30)
  return (
    <div className="relative">
      <Text size="xsmall" className="mb-1 text-ui-fg-muted">{label}</Text>
      <div className="flex min-h-8 flex-wrap items-center gap-1 rounded-md border border-ui-border-base bg-ui-bg-field px-1.5 py-1">
        {value.map((v) => <button key={v} type="button" onClick={() => onChange(value.filter((x) => x !== v))} className="rounded bg-ui-tag-blue-bg px-1.5 text-xs text-ui-tag-blue-text">{v} ×</button>)}
        <input className="min-w-[80px] flex-1 bg-transparent text-sm outline-none" placeholder={value.length ? "" : placeholder} value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} />
      </div>
      {open && list.length > 0 && (
        <div className="absolute z-10 mt-1 max-h-56 w-full overflow-auto rounded-md border border-ui-border-base bg-ui-bg-base shadow-elevation-flyout">
          {list.map((o) => <button key={o.name} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { onChange([...value, o.name]); setQ("") }} className="flex w-full justify-between px-3 py-1.5 text-left text-sm hover:bg-ui-bg-base-hover"><span>{o.name}</span><span className="text-xs text-ui-fg-muted">{o.people} чел.</span></button>)}
        </div>
      )}
    </div>
  )
}

const NumIn = ({ label, value, onChange, suffix }: { label: string; value: number; onChange: (n: number) => void; suffix?: string }) => (
  <div>
    <Text size="xsmall" className="mb-1 text-ui-fg-muted">{label}</Text>
    <div className="flex items-center gap-1"><Input size="small" type="number" min={0} value={value || ""} onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))} />{suffix && <Text size="xsmall" className="text-ui-fg-muted">{suffix}</Text>}</div>
  </div>
)

function Pick<T extends string>({ label, value, onChange, items }: { label: string; value: T; onChange: (v: T) => void; items: [T, string][] }) {
  return (
    <div>
      <Text size="xsmall" className="mb-1 text-ui-fg-muted">{label}</Text>
      <Select size="small" value={value || "any"} onValueChange={(v) => onChange((v === "any" ? "" : v) as T)}>
        <Select.Trigger><Select.Value /></Select.Trigger>
        <Select.Content>{items.map(([k, l]) => <Select.Item key={k || "any"} value={k || "any"}>{l}</Select.Item>)}</Select.Content>
      </Select>
    </div>
  )
}

const QUICK: [string, Partial<Filters>][] = [
  ["Не покупали 90 дней", { inactive_days: 90 }],
  ["Постоянные (3+ покупки)", { min_count: 3 }],
  ["Купили за месяц", { active_days: 30 }],
  ["Только магазин", { source: "shop", contact: "email" }],
  ["Потратили от 50 000 ₽", { min_sum: 50000 }],
]

const SegmentsPage = () => {
  const [o, setO] = useState<Options | null>(null)
  const [f, setF] = useState<Filters>(EMPTY)
  const [res, setRes] = useState<Result | null>(null)
  const [busy, setBusy] = useState(false)
  const [cur, setCur] = useState<Saved | null>(null)
  const [name, setName] = useState("")
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const loadOptions = useCallback((refresh = false) => api<Options>(refresh ? "?refresh=1" : "").then(setO).catch((e) => toast.error(e.message)), [])
  useEffect(() => { loadOptions() }, [loadOptions])
  useEffect(() => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      setBusy(true)
      api<Result>("/run", { filters: f }).then(setRes).catch((e) => toast.error(e.message)).finally(() => setBusy(false))
    }, 350)
  }, [f])
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setF({ ...f, [k]: v })
  const open = (s: Saved) => { setCur(s); setName(s.name); setF({ ...EMPTY, ...s.filters }) }
  const save = async () => {
    try {
      const r = await api<{ saved: Saved[] }>("", { id: cur?.id, name, filters: f })
      setO(o && { ...o, saved: r.saved })
      setCur(r.saved.find((s) => s.name === name.trim()) ?? null)
      toast.success("Сегмент сохранён")
    } catch (e) { toast.error((e as Error).message) }
  }
  const group = async (s: Saved) => {
    try {
      const r = await api<{ segment: Saved }>("/group", { id: s.id })
      setO(o && { ...o, saved: o.saved.map((x) => (x.id === s.id ? r.segment : x)) })
      setCur(r.segment)
      toast.success(`Группа «Сегмент: ${s.name}» — ${r.segment.count} клиентов`)
    } catch (e) { toast.error((e as Error).message) }
  }
  const csv = async () => {
    const r = await fetch("/admin/segments/run?format=csv", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ filters: f }) })
    const url = URL.createObjectURL(await r.blob())
    const a = document.createElement("a"); a.href = url; a.download = `${(name || "segment").replace(/[^\p{L}\p{N}_-]+/gu, "_")}.csv`; a.click(); URL.revokeObjectURL(url)
  }
  const refreshIndex = async () => {
    try { const r = await api<{ docs: number }>("/index", {}); toast.success(`Чеков магазина: ${r.docs}`); loadOptions() } catch (e) { toast.error((e as Error).message) }
  }
  if (!o) return <Container className="px-6 py-4"><Text className="text-ui-fg-subtle">Собираю клиентов сайта и магазина…</Text></Container>
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-3 px-1">
        <div>
          <Heading level="h1">Сегменты клиентов</Heading>
          <Text size="small" className="text-ui-fg-subtle">Кому отправить рассылку или дать акцию: {num(o.people)} клиентов сайта и магазина, склеены по телефону и email</Text>
        </div>
        <div className="flex gap-2">
          <Button size="small" variant="transparent" onClick={refreshIndex}>Обновить покупки магазина</Button>
          <Button size="small" variant="secondary" onClick={() => loadOptions(true)}>Пересчитать</Button>
        </div>
      </div>

      {o.saved.length > 0 && (
        <div className="flex flex-wrap gap-1.5 px-1">
          {o.saved.map((s) => <button key={s.id} type="button" onClick={() => open(s)} className={`rounded-full border px-3 py-1 text-sm ${cur?.id === s.id ? "border-ui-fg-base bg-ui-bg-base" : "border-ui-border-base text-ui-fg-subtle"}`}>{s.name}{s.group_id ? " · группа" : ""}</button>)}
          <button type="button" onClick={() => { setCur(null); setName(""); setF(EMPTY) }} className="rounded-full px-3 py-1 text-sm text-ui-fg-interactive">+ новый</button>
        </div>
      )}

      <Container className="p-0">
        <div className="flex flex-wrap gap-1.5 border-b border-ui-border-base px-5 py-3">
          <Text size="small" className="mr-1 text-ui-fg-subtle">Быстро:</Text>
          {QUICK.map(([l, q]) => <button key={l} type="button" onClick={() => setF({ ...EMPTY, ...q })} className="rounded-md bg-ui-bg-component px-2 py-0.5 text-xs hover:bg-ui-bg-component-hover">{l}</button>)}
          <button type="button" onClick={() => setF(EMPTY)} className="px-2 py-0.5 text-xs text-ui-fg-muted">сбросить</button>
        </div>
        <div className="grid grid-cols-1 gap-4 px-5 py-4 md:grid-cols-3">
          <div className="flex flex-col gap-3">
            <Text size="small" weight="plus">Что покупал <Help>Условия по товару действуют вместе в одной вещи: «Stone Island» + «M» — купил Stone Island размера M. Покупки в магазине берутся из чеков МойСклад (обновляются ночью).</Help></Text>
            <Multi label="Бренд" options={o.brands} value={f.brands} onChange={(v) => set("brands", v)} placeholder="любой" />
            <Multi label="Категория" options={o.categories} value={f.categories} onChange={(v) => set("categories", v)} placeholder="любая" />
            <Multi label="Размер" options={o.sizes} value={f.sizes} onChange={(v) => set("sizes", v)} placeholder="любой" />
            <NumIn label="…за последние (0 — за всё время)" value={f.bought_days} onChange={(n) => set("bought_days", n)} suffix="дн." />
          </div>
          <div className="flex flex-col gap-3">
            <Text size="small" weight="plus">Когда и сколько</Text>
            <div className="grid grid-cols-2 gap-2">
              <NumIn label="Не покупал" value={f.inactive_days} onChange={(n) => set("inactive_days", n)} suffix="дн." />
              <NumIn label="Покупал за" value={f.active_days} onChange={(n) => set("active_days", n)} suffix="дн." />
              <NumIn label="Потратил от" value={f.min_sum} onChange={(n) => set("min_sum", n)} suffix="₽" />
              <NumIn label="до" value={f.max_sum} onChange={(n) => set("max_sum", n)} suffix="₽" />
              <NumIn label="Покупок от" value={f.min_count} onChange={(n) => set("min_count", n)} />
            </div>
            <Pick label="Где покупает" value={f.source} onChange={(v) => set("source", v)} items={[["", "где угодно"], ["site", "только на сайте"], ["shop", "только в магазине"], ["both", "и там, и там"]]} />
          </div>
          <div className="flex flex-col gap-3">
            <Text size="small" weight="plus">Кто</Text>
            <Multi label="Уровень лояльности" options={o.levels.map((l) => ({ name: l.code, people: 0 }))} value={f.levels} onChange={(v) => set("levels", v)} placeholder="любой" />
            <Multi label="Теги (из карточки клиента)" options={o.tags} value={f.tags} onChange={(v) => set("tags", v)} placeholder="любые" />
            <div><Text size="xsmall" className="mb-1 text-ui-fg-muted">Город</Text><Input size="small" value={f.city} onChange={(e) => set("city", e.target.value)} placeholder="любой" /></div>
            <div className="grid grid-cols-2 gap-2">
              <Pick label="Подписан на рассылку" value={f.subscribed} onChange={(v) => set("subscribed", v)} items={[["", "неважно"], ["yes", "да"], ["no", "нет"]]} />
              <Pick label="Контакт" value={f.contact} onChange={(v) => set("contact", v)} items={[["", "любой"], ["email", "есть email"], ["phone", "есть телефон"]]} />
            </div>
          </div>
        </div>
      </Container>

      <Container className="p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ui-border-base px-5 py-3">
          <div>
            <Heading level="h2">{busy ? "Считаю…" : `${num(res?.count ?? 0)} клиентов`}</Heading>
            {res && <Text size="small" className="text-ui-fg-subtle">email {num(res.with_email)} · телефон {num(res.with_phone)} · аккаунт на сайте {num(res.with_account)} · подписаны {num(res.subscribed)} · потратили {rub(res.sum)}</Text>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input size="small" className="w-48" placeholder="Название сегмента" value={name} onChange={(e) => setName(e.target.value)} />
            <Button size="small" variant="secondary" onClick={save} disabled={!name.trim()}>{cur ? "Сохранить изменения" : "Сохранить"}</Button>
            {cur && <Button size="small" variant="secondary" onClick={() => group(cur)}>{cur.group_id ? "Обновить группу" : "Сделать группой клиентов"}</Button>}
            <Button size="small" onClick={csv} disabled={!res?.count}>Выгрузить CSV</Button>
            {cur && <IconButton size="small" variant="transparent" title="Удалить сегмент" onClick={async () => { if (!confirm(`Удалить сегмент «${cur.name}»? Группа клиентов останется.`)) return; const r = await api<{ saved: Saved[] }>("", { id: cur.id, remove: true }); setO({ ...o, saved: r.saved }); setCur(null); setName("") }}><Trash /></IconButton>}
          </div>
        </div>
        {cur?.group_id && <Text size="xsmall" className="border-b border-ui-border-base px-5 py-2 text-ui-fg-subtle">Группа «Сегмент: {cur.name}» — {cur.count} клиентов с аккаунтом, обновлена {stamp(cur.synced_at)}, дальше обновляется каждую ночь. Используйте её в промокоде («Условия → группа клиентов») или прайс-листе.</Text>}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead><tr className="border-b border-ui-border-base text-left text-xs text-ui-fg-subtle"><th className="px-5 py-2 font-normal">Клиент</th><th className="px-2 font-normal">Контакты</th><th className="px-2 font-normal">Уровень</th><th className="px-2 text-right font-normal">Потратил</th><th className="px-2 text-right font-normal">Покупок</th><th className="px-5 font-normal">Последняя</th></tr></thead>
            <tbody className="divide-y">
              {res?.rows.map((r) => (
                <tr key={r.key}>
                  <td className="px-5 py-2">
                    {r.customer_id ? <Link to={`/customers/${r.customer_id}`} className="hover:underline">{r.name || r.email || r.phone}</Link> : <span>{r.name || r.phone || r.email}</span>}
                    <div className="flex flex-wrap gap-1">{r.city && <Text size="xsmall" className="text-ui-fg-muted">{r.city}</Text>}{r.tags.map((t) => <Badge key={t} size="2xsmall" color="orange">{t}</Badge>)}</div>
                  </td>
                  <td className="px-2 text-xs text-ui-fg-subtle">{r.email ?? "—"}{r.subscribed ? " ✉" : ""}<br />{r.phone ?? ""}</td>
                  <td className="px-2 text-xs">{r.level ?? "—"}</td>
                  <td className="px-2 text-right">{rub(r.sum)}</td>
                  <td className="px-2 text-right text-xs">{r.count}<span className="text-ui-fg-muted"> ({r.site} сайт · {r.shop} магазин)</span></td>
                  <td className="px-5 text-xs text-ui-fg-subtle">{r.last ? new Date(r.last).toLocaleDateString("ru-RU") : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {res && res.count > res.rows.length && <Text size="xsmall" className="px-5 py-2 text-ui-fg-muted">Показаны первые {res.rows.length} по сумме покупок — все в CSV</Text>}
          {res && !res.count && <Text size="small" className="px-5 py-4 text-ui-fg-subtle">Никто не подходит — ослабьте условия</Text>}
        </div>
      </Container>
      <Text size="xsmall" className="px-1 text-ui-fg-muted">Покупки магазина из МойСклад: {o.shop_index_at ? `обновлены ${stamp(o.shop_index_at)}` : "ещё не загружались"}. CSV можно загрузить в сервис рассылок; отписавшихся не забудьте исключить фильтром «Подписан — да».</Text>
    </div>
  )
}

export const config = defineRouteConfig({ label: "Сегменты", nested: "/customers", rank: 5, icon: Funnel })

export default SegmentsPage
