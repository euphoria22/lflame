import { defineRouteConfig } from "@medusajs/admin-sdk"
import { PencilSquare } from "@medusajs/icons"
import { Badge, Button, Checkbox, Container, Heading, Input, Select, Text, Textarea, toast } from "@medusajs/ui"
import { useEffect, useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { Help, num, plural } from "../../lib/home/ui"

/**
 * Массовое редактирование товаров таблицей (ТЗ, п. 9.7): описание, характеристики, SEO, флажки —
 * правка прямо в ячейке или сразу у выбранных. Поля МойСклад (название, цена, бренд, вес) здесь не меняются.
 */

type Flag = "preorder" | "is_new" | "pinned" | "outlet" | "no_loyalty" | "no_discounts"
type Text_ = "description" | "specs" | "seo_title" | "seo_description" | "outlet_note"
type Row = { id: string; title: string; handle: string; thumbnail: string | null; status: string; brand: string | null; category: string | null; images: number; created_at: string; warmth: string | null; flags: Record<Flag, boolean> } & Record<Text_, string>

const FIELDS: { key: Text_; label: string; max: number; rows: number; hint: string }[] = [
  { key: "description", label: "Описание", max: 5000, rows: 5, hint: "Текст о товаре на странице товара" },
  { key: "specs", label: "Характеристики", max: 3000, rows: 5, hint: "По строке: «Состав: 100% хлопок», «Крой: oversize»" },
  { key: "seo_title", label: "SEO-заголовок", max: 70, rows: 2, hint: "Заголовок во вкладке и в Яндексе. Пусто — «Название — купить за … ₽»" },
  { key: "seo_description", label: "SEO-описание", max: 160, rows: 3, hint: "Текст под ссылкой в поиске. Пусто — по шаблону" },
  { key: "outlet_note", label: "Дефект (Outlet)", max: 300, rows: 2, hint: "Что не так с вещью — видно покупателю" },
]
const FLAG_LABEL: Record<Flag, string> = { preorder: "Предзаказ", is_new: "Новинка", pinned: "Закреплён", outlet: "Outlet", no_loyalty: "Без Club", no_discounts: "Без скидок" }
const WARMTH: [string, string][] = [["", "—"], ["warm", "утеплённая"], ["demi", "демисезон"], ["light", "лёгкая"]]
const PAGE = 50

type Edit = Partial<Record<Text_ | "warmth", string | null>>

const BulkPage = () => {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [edits, setEdits] = useState<Record<string, Edit>>({})
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [q, setQ] = useState("")
  const [brand, setBrand] = useState("")
  const [cat, setCat] = useState("")
  const [empty, setEmpty] = useState<"" | Text_>("")
  const [status, setStatus] = useState("")
  const [page, setPage] = useState(0)
  const [cell, setCell] = useState<{ id: string; key: Text_ } | null>(null)
  const [busy, setBusy] = useState(false)
  // Применить к выбранным
  const [mField, setMField] = useState<Text_ | "warmth" | Flag>("seo_title")
  const [mMode, setMMode] = useState<"replace" | "append" | "empty" | "on" | "off">("replace")
  const [mValue, setMValue] = useState("")

  const load = () => fetch("/admin/bulk", { credentials: "include" }).then((r) => r.json()).then((d) => setRows(d.products)).catch((e) => toast.error(e.message))
  useEffect(() => { load() }, [])
  useEffect(() => { setPage(0) }, [q, brand, cat, empty, status])

  const val = (r: Row, k: Text_ | "warmth") => (edits[r.id]?.[k] !== undefined ? edits[r.id][k] ?? "" : (r[k] ?? ""))
  const setVal = (id: string, k: Text_ | "warmth", v: string) => {
    const r = rows!.find((x) => x.id === id)!
    const e = { ...(edits[id] ?? {}) }
    if ((r[k] ?? "") === v) delete e[k]; else e[k] = v
    const next = { ...edits }
    if (Object.keys(e).length) next[id] = e; else delete next[id]
    setEdits(next)
  }
  const brands = useMemo(() => [...new Set((rows ?? []).map((r) => r.brand).filter(Boolean) as string[])].sort(), [rows])
  const cats = useMemo(() => [...new Set((rows ?? []).map((r) => r.category).filter(Boolean) as string[])].sort(), [rows])
  const list = useMemo(() => (rows ?? []).filter((r) =>
    (!q || `${r.title} ${r.handle}`.toLowerCase().includes(q.toLowerCase()))
    && (!brand || r.brand === brand) && (!cat || r.category === cat) && (!status || r.status === status)
    && (!empty || !String(val(r, empty)).trim())), [rows, q, brand, cat, status, empty, edits]) // eslint-disable-line react-hooks/exhaustive-deps
  const shown = list.slice(page * PAGE, page * PAGE + PAGE)
  const changed = Object.keys(edits).length

  const saveAll = async (flags?: { ids: string[]; set: Partial<Record<Flag, boolean>> }) => {
    setBusy(true)
    try {
      const r = await fetch("/admin/bulk", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ changes: Object.entries(edits).map(([id, e]) => ({ id, ...e })), flags }) })
      const d = await r.json()
      if (!r.ok) throw new Error(d.message)
      toast.success(`Сохранено: ${d.updated + d.flagged} ${plural(d.updated + d.flagged, "товар", "товара", "товаров")}`)
      setEdits({})
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const applyToSelected = () => {
    const ids = [...sel]
    if (!ids.length) return
    if (mField in FLAG_LABEL) {
      saveAll({ ids, set: { [mField]: mMode === "on" } })
      return
    }
    const next = { ...edits }
    for (const id of ids) {
      const r = rows!.find((x) => x.id === id)!
      const cur = String(val(r, mField as Text_ | "warmth"))
      const text = mValue.replace(/\{название\}/gi, r.title).replace(/\{бренд\}/gi, r.brand ?? "").replace(/\s+([—,.])/g, " $1").trim()
      const v = mField === "warmth" ? mValue : mMode === "append" ? (cur ? `${cur}${mField === "specs" || mField === "description" ? "\n" : " "}${text}` : text) : mMode === "empty" && cur.trim() ? cur : text
      if ((r[mField as Text_] ?? "") === v) continue
      next[id] = { ...(next[id] ?? {}), [mField]: v }
    }
    setEdits(next)
    toast.info("Изменения в таблице — проверьте и нажмите «Сохранить»")
  }

  if (!rows) return <Container className="px-6 py-4"><Text className="text-ui-fg-subtle">Загружаю товары…</Text></Container>
  const allOnPage = shown.length > 0 && shown.every((r) => sel.has(r.id))
  const isFlag = mField in FLAG_LABEL
  return (
    <div className="flex flex-col gap-3 pb-20">
      <div className="px-1">
        <Heading level="h1">Массовое редактирование</Heading>
        <Text size="small" className="text-ui-fg-subtle">Описание, характеристики, SEO и флажки — прямо в таблице. Название, цена, бренд и вес приходят из МойСклад, их меняйте там.</Text>
      </div>

      <Container className="flex flex-wrap items-end gap-2 px-5 py-3">
        <Input className="w-56" placeholder="Поиск по названию" value={q} onChange={(e) => setQ(e.target.value)} />
        {([["Бренд", brand, setBrand, brands], ["Категория", cat, setCat, cats]] as const).map(([l, v, set, opts]) => (
          <div key={l} className="w-44">
            <Select size="small" value={v || "all"} onValueChange={(x) => set(x === "all" ? "" : x)}>
              <Select.Trigger><Select.Value placeholder={l} /></Select.Trigger>
              <Select.Content><Select.Item value="all">{l}: все</Select.Item>{opts.map((o) => <Select.Item key={o} value={o}>{o}</Select.Item>)}</Select.Content>
            </Select>
          </div>
        ))}
        <div className="w-40">
          <Select size="small" value={status || "all"} onValueChange={(x) => setStatus(x === "all" ? "" : x)}>
            <Select.Trigger><Select.Value /></Select.Trigger>
            <Select.Content><Select.Item value="all">Все статусы</Select.Item><Select.Item value="published">На сайте</Select.Item><Select.Item value="draft">Скрыт</Select.Item></Select.Content>
          </Select>
        </div>
        <div className="w-48">
          <Select size="small" value={empty || "all"} onValueChange={(x) => setEmpty(x === "all" ? "" : (x as Text_))}>
            <Select.Trigger><Select.Value /></Select.Trigger>
            <Select.Content><Select.Item value="all">Любое заполнение</Select.Item>{FIELDS.map((f) => <Select.Item key={f.key} value={f.key}>Нет поля «{f.label}»</Select.Item>)}</Select.Content>
          </Select>
        </div>
        <Text size="small" className="pb-1.5 text-ui-fg-muted">{num(list.length)} {plural(list.length, "товар", "товара", "товаров")}</Text>
      </Container>

      {sel.size > 0 && (
        <Container className="flex flex-wrap items-end gap-2 border-ui-tag-blue-border bg-ui-tag-blue-bg px-5 py-3">
          <Text size="small" weight="plus" className="pb-1.5">Выбрано {sel.size}:</Text>
          <div className="w-48">
            <Select size="small" value={mField} onValueChange={(x) => { setMField(x as typeof mField); setMMode(x in FLAG_LABEL ? "on" : "replace"); setMValue("") }}>
              <Select.Trigger><Select.Value /></Select.Trigger>
              <Select.Content>
                {FIELDS.map((f) => <Select.Item key={f.key} value={f.key}>{f.label}</Select.Item>)}
                <Select.Item value="warmth">Утеплённость</Select.Item>
                {(Object.keys(FLAG_LABEL) as Flag[]).map((k) => <Select.Item key={k} value={k}>Флажок «{FLAG_LABEL[k]}»</Select.Item>)}
              </Select.Content>
            </Select>
          </div>
          {isFlag ? (
            <div className="w-40"><Select size="small" value={mMode} onValueChange={(x) => setMMode(x as typeof mMode)}><Select.Trigger><Select.Value /></Select.Trigger><Select.Content><Select.Item value="on">включить</Select.Item><Select.Item value="off">выключить</Select.Item></Select.Content></Select></div>
          ) : mField === "warmth" ? (
            <div className="w-40"><Select size="small" value={mValue || "none"} onValueChange={(x) => setMValue(x === "none" ? "" : x)}><Select.Trigger><Select.Value /></Select.Trigger><Select.Content>{WARMTH.map(([k, l]) => <Select.Item key={k || "none"} value={k || "none"}>{l}</Select.Item>)}</Select.Content></Select></div>
          ) : (
            <>
              <div className="w-44"><Select size="small" value={mMode} onValueChange={(x) => setMMode(x as typeof mMode)}><Select.Trigger><Select.Value /></Select.Trigger><Select.Content><Select.Item value="replace">заменить на</Select.Item><Select.Item value="append">дописать в конец</Select.Item><Select.Item value="empty">только где пусто</Select.Item></Select.Content></Select></div>
              <Input className="min-w-[240px] flex-1" placeholder="Текст. {название} и {бренд} подставятся сами" value={mValue} onChange={(e) => setMValue(e.target.value)} />
            </>
          )}
          <Button size="small" onClick={applyToSelected} isLoading={busy && isFlag}>{isFlag ? "Применить и сохранить" : "Применить"}</Button>
          <Button size="small" variant="transparent" onClick={() => setSel(new Set())}>Снять выбор</Button>
          <Help>Текст подставляется в таблицу — перед сохранением можно проверить и поправить. «{"{название}"}» и «{"{бренд}"}» заменяются на данные товара: например, SEO-заголовок «{"{название}"} — оригинал в Омске».</Help>
        </Container>
      )}

      <Container className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1100px] text-sm">
            <thead>
              <tr className="border-b border-ui-border-base text-left text-xs text-ui-fg-subtle">
                <th className="w-8 px-3 py-2"><Checkbox checked={allOnPage} onCheckedChange={() => { const s = new Set(sel); shown.forEach((r) => (allOnPage ? s.delete(r.id) : s.add(r.id))); setSel(s) }} /></th>
                <th className="px-2 font-normal">Товар</th>
                {FIELDS.map((f) => <th key={f.key} className="px-2 font-normal">{f.label}</th>)}
                <th className="px-2 font-normal">Утеплённость</th>
                <th className="px-3 font-normal">Флажки</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {shown.map((r) => (
                <tr key={r.id} className={edits[r.id] ? "bg-ui-tag-orange-bg/40" : ""}>
                  <td className="px-3 py-2 align-top"><Checkbox checked={sel.has(r.id)} onCheckedChange={() => { const s = new Set(sel); s.has(r.id) ? s.delete(r.id) : s.add(r.id); setSel(s) }} /></td>
                  <td className="w-60 px-2 py-2 align-top">
                    <div className="flex gap-2">
                      {r.thumbnail ? <img src={r.thumbnail} alt="" className="h-12 w-9 shrink-0 rounded object-cover" /> : <div className="h-12 w-9 shrink-0 rounded bg-ui-bg-component" />}
                      <div className="min-w-0">
                        <Link to={`/products/${r.id}`} className="line-clamp-2 text-sm hover:underline">{r.title}</Link>
                        <Text size="xsmall" className="truncate text-ui-fg-muted">{r.brand ?? "без бренда"} · {r.category ?? "—"}</Text>
                        {r.status !== "published" && <Badge size="2xsmall" color="grey">скрыт</Badge>}
                      </div>
                    </div>
                  </td>
                  {FIELDS.map((f) => {
                    const v = String(val(r, f.key))
                    const dirty = edits[r.id]?.[f.key] !== undefined
                    const editing = cell?.id === r.id && cell.key === f.key
                    return (
                      <td key={f.key} className="w-48 max-w-[220px] px-2 py-2 align-top">
                        {editing ? (
                          <div>
                            <Textarea autoFocus rows={f.rows} value={v} onChange={(e) => setVal(r.id, f.key, e.target.value)} onBlur={() => setCell(null)} onKeyDown={(e) => { if (e.key === "Escape") setCell(null) }} />
                            <Text size="xsmall" className={v.length > f.max ? "text-ui-fg-error" : "text-ui-fg-muted"}>{v.length}/{f.max} · {f.hint}</Text>
                          </div>
                        ) : (
                          <button type="button" onClick={() => setCell({ id: r.id, key: f.key })} title="Нажмите, чтобы изменить" className={`block w-full rounded px-1.5 py-1 text-left text-xs hover:bg-ui-bg-base-hover ${dirty ? "ring-1 ring-ui-tag-orange-border" : ""}`}>
                            {v ? <span className="line-clamp-3 whitespace-pre-line">{v}</span> : <span className="text-ui-fg-muted">—</span>}
                          </button>
                        )}
                      </td>
                    )
                  })}
                  <td className="w-32 px-2 py-2 align-top">
                    <select className={`w-full rounded border border-ui-border-base bg-ui-bg-field px-1 py-0.5 text-xs ${edits[r.id]?.warmth !== undefined ? "ring-1 ring-ui-tag-orange-border" : ""}`} value={String(val(r, "warmth") ?? "")} onChange={(e) => setVal(r.id, "warmth", e.target.value)}>
                      {WARMTH.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                  </td>
                  <td className="w-40 px-3 py-2 align-top">
                    <div className="flex flex-wrap gap-1">{(Object.keys(FLAG_LABEL) as Flag[]).filter((k) => r.flags[k]).map((k) => <Badge key={k} size="2xsmall" color={k === "outlet" ? "orange" : k === "is_new" ? "green" : "grey"}>{FLAG_LABEL[k]}</Badge>)}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {list.length > PAGE && (
          <div className="flex items-center gap-2 border-t border-ui-border-base px-5 py-2">
            <Button size="small" variant="secondary" disabled={!page} onClick={() => setPage(page - 1)}>Назад</Button>
            <Text size="small" className="text-ui-fg-subtle">{page + 1} из {Math.ceil(list.length / PAGE)}</Text>
            <Button size="small" variant="secondary" disabled={(page + 1) * PAGE >= list.length} onClick={() => setPage(page + 1)}>Дальше</Button>
            <button type="button" className="ml-2 text-xs text-ui-fg-interactive" onClick={() => setSel(new Set(list.map((r) => r.id)))}>Выбрать все {list.length} по фильтру</button>
          </div>
        )}
        {!list.length && <Text size="small" className="px-5 py-4 text-ui-fg-subtle">Ничего не найдено</Text>}
      </Container>

      {changed > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 flex flex-wrap items-center justify-end gap-2 border-t border-ui-border-base bg-ui-bg-base px-6 py-3 shadow-elevation-flyout">
          <Text size="small" className="mr-auto">Изменено {changed} {plural(changed, "товар", "товара", "товаров")} — подсвечены оранжевым</Text>
          <Button size="small" variant="secondary" onClick={() => { if (confirm("Отменить все несохранённые изменения?")) setEdits({}) }}>Отменить</Button>
          <Button size="small" isLoading={busy} onClick={() => saveAll()}>Сохранить</Button>
        </div>
      )}
    </div>
  )
}

export const config = defineRouteConfig({ label: "Массовая правка", nested: "/products", rank: 35, icon: PencilSquare })

export default BulkPage
