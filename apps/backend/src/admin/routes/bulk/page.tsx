import { defineRouteConfig } from "@medusajs/admin-sdk"
import { PencilSquare } from "@medusajs/icons"
import { Badge, Button, Checkbox, Container, Heading, Input, Select, Text, Textarea, toast } from "@medusajs/ui"
import { useEffect, useMemo, useState } from "react"
import { Link } from "react-router-dom"
import { Help, num, plural } from "../../lib/home/ui"
import { api, Compare } from "../../lib/product-texts"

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
const FLAG_LABEL: Record<Flag, string> = { preorder: "Предзаказ", is_new: "Новинка", pinned: "Наверху", outlet: "Outlet", no_loyalty: "Без Club", no_discounts: "Без скидок" }
const WARMTH: [string, string][] = [["", "—"], ["warm", "утеплённая"], ["demi", "демисезон"], ["light", "лёгкая"]]
const PAGE = 50
const NO_BRAND = "__none"
const FLAG_ON: Record<Flag, string> = {
  preorder: "bg-ui-tag-orange-bg text-ui-tag-orange-text", is_new: "bg-ui-tag-green-bg text-ui-tag-green-text", pinned: "bg-ui-tag-blue-bg text-ui-tag-blue-text",
  outlet: "bg-ui-tag-red-bg text-ui-tag-red-text", no_loyalty: "bg-ui-tag-purple-bg text-ui-tag-purple-text", no_discounts: "bg-ui-tag-neutral-bg text-ui-tag-neutral-text",
}
const SORTS = {
  new: { label: "Сначала новые", cmp: (a: Row, b: Row) => b.created_at.localeCompare(a.created_at) },
  old: { label: "Сначала старые", cmp: (a: Row, b: Row) => a.created_at.localeCompare(b.created_at) },
  title: { label: "По названию", cmp: (a: Row, b: Row) => a.title.localeCompare(b.title, "ru") },
  brand: { label: "По бренду", cmp: (a: Row, b: Row) => (a.brand ?? "яяя").localeCompare(b.brand ?? "яяя", "ru") || a.title.localeCompare(b.title, "ru") },
}

type Edit = Partial<Record<Text_ | "warmth", string | null>>
/** Текст изменили, пока таблица была открыта: на сайте current, у сотрудника draft */
type Conflict = { id: string; field: string; label: string; current: string; draft: string }
const COLUMN: Record<string, Text_> = { description: "description", old_site_specs: "specs", seo_title: "seo_title", seo_description: "seo_description" }

const BulkPage = () => {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [edits, setEdits] = useState<Record<string, Edit>>({})
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [q, setQ] = useState("")
  const [brand, setBrand] = useState("")
  const [cat, setCat] = useState("")
  // Заполненность карточки: без фото, мало фото, нет описания, нет поля…
  const [card, setCard] = useState("")
  const [flag, setFlag] = useState("") // "preorder" — включён, "-preorder" — выключен
  const [sort, setSort] = useState<keyof typeof SORTS>("new")
  const [status, setStatus] = useState("")
  const [page, setPage] = useState(0)
  const [cell, setCell] = useState<{ id: string; key: Text_ } | null>(null)
  const [busy, setBusy] = useState(false)
  const [conflicts, setConflicts] = useState<Conflict[]>([])
  // Применить к выбранным
  const [mField, setMField] = useState<Text_ | "warmth" | Flag>("seo_title")
  const [mMode, setMMode] = useState<"replace" | "append" | "empty" | "on" | "off">("replace")
  const [mValue, setMValue] = useState("")

  const load = () => fetch("/admin/bulk", { credentials: "include" }).then((r) => r.json()).then((d) => setRows(d.products)).catch((e) => toast.error(e.message))
  useEffect(() => { load() }, [])
  useEffect(() => { setPage(0) }, [q, brand, cat, card, status, flag, sort])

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
  const list = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    const has = (r: Row, k: Text_) => !!String(val(r, k)).trim()
    return (rows ?? []).filter((r) =>
      (!words.length || words.every((w) => `${r.title} ${r.brand ?? ""} ${r.handle}`.toLowerCase().includes(w)))
      && (!brand || (brand === NO_BRAND ? !r.brand : r.brand === brand)) && (!cat || r.category === cat) && (!status || r.status === status)
      && (!flag || r.flags[flag.replace("-", "") as Flag] === !flag.startsWith("-"))
      && (!card
        || (card === "incomplete" && (!has(r, "description") || r.images <= 2))
        || (card === "no_photos" && r.images === 0)
        || (card === "few_photos" && r.images >= 1 && r.images <= 2)
        || (card.startsWith("no:") && !has(r, card.slice(3) as Text_))))
      .sort(SORTS[sort].cmp)
  }, [rows, q, brand, cat, status, card, flag, sort, edits])
  const shown = list.slice(page * PAGE, page * PAGE + PAGE)
  const changed = Object.keys(edits).length

  /** Тексты, поверх которых правили: сервер сверит их с тем, что на сайте сейчас */
  const baseOf = (id: string, e: Edit) => {
    const r = rows!.find((x) => x.id === id)
    return Object.fromEntries(FIELDS.filter((f) => e[f.key] !== undefined).map((f) => [f.key, r?.[f.key] ?? ""]))
  }
  const settle = async (x: Conflict, mine: boolean) => {
    if (mine) setVal(x.id, COLUMN[x.field], x.draft)
    else {
      const h = await api<{ drafts: { id: string; field: string; text: string }[] }>(`/products/${x.id}`).catch(() => null)
      const d = h?.drafts.find((y) => y.field === x.field && y.text === x.draft)
      if (d) await api(`/products/${x.id}/drafts/${d.id}`, { action: "drop" }).catch((e) => toast.error((e as Error).message))
    }
    setConflicts((all) => all.filter((y) => y !== x))
  }

  const saveAll = async (flags?: { ids: string[]; set: Partial<Record<Flag, boolean>> }) => {
    setBusy(true)
    try {
      const r = await fetch("/admin/bulk", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ changes: Object.entries(edits).map(([id, e]) => ({ id, ...e, base: baseOf(id, e) })), flags }) })
      const d = await r.json()
      if (!r.ok) throw new Error(d.message)
      const lost = (d.conflicts ?? []) as Conflict[]
      setConflicts((all) => [...all.filter((x) => !lost.some((y) => y.id === x.id && y.field === x.field)), ...lost])
      if (lost.length) toast.error(`Не сохранено текстов: ${lost.length}. Их изменили, пока таблица была открыта — сравните варианты вверху страницы`)
      if (d.updated + d.flagged > 0 || !lost.length) toast.success(`Сохранено: ${d.updated + d.flagged} ${plural(d.updated + d.flagged, "товар", "товара", "товаров")}`)
      setEdits({})
      await load()
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  /** Флажок в строке: сразу сохраняется (как переключатель в карточке товара) */
  const toggleFlag = async (r: Row, k: Flag) => {
    const value = !r.flags[k]
    try {
      const res = await fetch("/admin/bulk", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ changes: [], flags: { ids: [r.id], set: { [k]: value } } }) })
      if (!res.ok) throw new Error((await res.json()).message)
      setRows((all) => all!.map((x) => (x.id === r.id ? { ...x, flags: { ...x.flags, [k]: value } } : x)))
      toast.success(`«${FLAG_LABEL[k]}» ${value ? "включено" : "выключено"} — на сайте через минуту`)
    } catch (e) {
      toast.error((e as Error).message)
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
        <Heading level="h1">Массовое редактирование товаров</Heading>
        <Text size="small" className="text-ui-fg-subtle">Описание, характеристики, SEO и флажки сайта (предзаказ, новинка, Outlet…) — прямо в таблице или сразу у выбранных. Нажмите на флажок в строке, чтобы включить или выключить. Название, цена, бренд и вес приходят из МойСклад — их меняйте там.</Text>
      </div>

      {conflicts.length > 0 && (
        <Container className="flex flex-col gap-4 px-5 py-4">
          <Heading level="h2">Текст изменили, пока таблица была открыта: {conflicts.length}</Heading>
          {conflicts.map((x) => (
            <div key={`${x.id} ${x.field}`} className="flex flex-col gap-2 border-t border-ui-border-base pt-4">
              <Text size="small" weight="plus">{rows.find((r) => r.id === x.id)?.title ?? x.id} · {x.label}</Text>
              <Compare was={x.current} now={x.draft} wasLabel="Сейчас на сайте" nowLabel="Ваш вариант (не сохранён)" />
              <div className="flex flex-wrap gap-2">
                <Button size="small" variant="secondary" onClick={() => settle(x, false)}>Оставить как на сайте</Button>
                <Button size="small" variant="secondary" onClick={() => settle(x, true)}>Вернуть мой вариант в таблицу</Button>
              </div>
            </div>
          ))}
        </Container>
      )}

      <Container className="flex flex-wrap items-end gap-2 px-5 py-3">
        <Input className="w-full sm:w-56" placeholder="Название, бренд" value={q} onChange={(e) => setQ(e.target.value)} />
        {([["Бренд", brand, setBrand, brands], ["Категория", cat, setCat, cats]] as const).map(([l, v, set, opts]) => (
          <div key={l} className="w-full sm:w-44">
            <Select size="small" value={v || "all"} onValueChange={(x) => set(x === "all" ? "" : x)}>
              <Select.Trigger><Select.Value placeholder={l} /></Select.Trigger>
              <Select.Content><Select.Item value="all">{l}: все</Select.Item>{l === "Бренд" && <Select.Item value={NO_BRAND}>Без бренда</Select.Item>}{opts.map((o) => <Select.Item key={o} value={o}>{o}</Select.Item>)}</Select.Content>
            </Select>
          </div>
        ))}
        <div className="w-full sm:w-40">
          <Select size="small" value={status || "all"} onValueChange={(x) => setStatus(x === "all" ? "" : x)}>
            <Select.Trigger><Select.Value /></Select.Trigger>
            <Select.Content><Select.Item value="all">Все статусы</Select.Item><Select.Item value="published">На сайте</Select.Item><Select.Item value="draft">Скрыт</Select.Item></Select.Content>
          </Select>
        </div>
        <div className="w-full sm:w-52">
          <Select size="small" value={card || "all"} onValueChange={(x) => setCard(x === "all" ? "" : x)}>
            <Select.Trigger><Select.Value /></Select.Trigger>
            <Select.Content>
              <Select.Item value="all">Любая карточка</Select.Item>
              <Select.Item value="incomplete">Нужно дополнить</Select.Item>
              <Select.Item value="no_photos">Без фото</Select.Item>
              <Select.Item value="few_photos">Мало фото (1–2)</Select.Item>
              {FIELDS.map((f) => <Select.Item key={f.key} value={`no:${f.key}`}>Нет поля «{f.label}»</Select.Item>)}
            </Select.Content>
          </Select>
        </div>
        <div className="w-full sm:w-52">
          <Select size="small" value={flag || "all"} onValueChange={(x) => setFlag(x === "all" ? "" : x)}>
            <Select.Trigger><Select.Value /></Select.Trigger>
            <Select.Content>
              <Select.Item value="all">Любые флажки</Select.Item>
              {(Object.keys(FLAG_LABEL) as Flag[]).flatMap((k) => [<Select.Item key={k} value={k}>{FLAG_LABEL[k]}: включён</Select.Item>, <Select.Item key={`-${k}`} value={`-${k}`}>{FLAG_LABEL[k]}: выключен</Select.Item>])}
            </Select.Content>
          </Select>
        </div>
        <div className="w-full sm:w-44">
          <Select size="small" value={sort} onValueChange={(x) => setSort(x as keyof typeof SORTS)}>
            <Select.Trigger><Select.Value /></Select.Trigger>
            <Select.Content>{Object.entries(SORTS).map(([k, v]) => <Select.Item key={k} value={k}>{v.label}</Select.Item>)}</Select.Content>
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
        <div className="hidden overflow-x-auto sm:block">
          <table className="w-full min-w-[1100px] text-sm">
            <thead>
              <tr className="border-b border-ui-border-base text-left text-xs text-ui-fg-subtle">
                <th className="w-8 px-3 py-2"><Checkbox checked={allOnPage} onCheckedChange={() => { const s = new Set(sel); shown.forEach((r) => (allOnPage ? s.delete(r.id) : s.add(r.id))); setSel(s) }} /></th>
                <th className="px-2 font-normal">Товар</th>
                {FIELDS.map((f) => <th key={f.key} className="px-2 font-normal">{f.label}</th>)}
                <th className="px-2 font-normal">Утеплённость</th>
                <th className="px-3 font-normal">Флажки на сайте</th>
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
                  <td className="w-56 px-3 py-2 align-top">
                    <div className="flex flex-wrap gap-1">
                      {(Object.keys(FLAG_LABEL) as Flag[]).map((k) => (
                        <button key={k} type="button" title={r.flags[k] ? "Нажмите, чтобы выключить" : "Нажмите, чтобы включить"} onClick={() => toggleFlag(r, k)}
                          className={`rounded px-1.5 py-0.5 text-[11px] leading-4 ${r.flags[k] ? FLAG_ON[k] : "text-ui-fg-disabled hover:bg-ui-bg-base-hover hover:text-ui-fg-subtle"}`}>{FLAG_LABEL[k]}</button>
                      ))}
                      {r.images === 0 ? <Badge size="2xsmall" color="red">без фото</Badge> : r.images <= 2 ? <Badge size="2xsmall" color="grey">фото: {r.images}</Badge> : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {/* Телефон: карточки вместо широкой таблицы — нажмите на поле, чтобы изменить */}
        <div className="divide-y sm:hidden">
          {shown.map((r) => (
            <div key={r.id} className={`flex flex-col gap-2 px-4 py-3 ${edits[r.id] ? "bg-ui-tag-orange-bg/40" : ""}`}>
              <div className="flex items-start gap-2">
                <Checkbox className="mt-1" checked={sel.has(r.id)} onCheckedChange={() => { const s = new Set(sel); s.has(r.id) ? s.delete(r.id) : s.add(r.id); setSel(s) }} />
                {r.thumbnail ? <img src={r.thumbnail} alt="" className="h-14 w-11 shrink-0 rounded object-cover" /> : <div className="h-14 w-11 shrink-0 rounded bg-ui-bg-component" />}
                <div className="min-w-0 flex-1">
                  <Link to={`/products/${r.id}`} className="line-clamp-2 text-sm hover:underline">{r.title}</Link>
                  <Text size="xsmall" className="truncate text-ui-fg-muted">{r.brand ?? "без бренда"} · {r.category ?? "—"}{r.status !== "published" ? " · скрыт" : ""}</Text>
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                {(Object.keys(FLAG_LABEL) as Flag[]).map((k) => (
                  <button key={k} type="button" onClick={() => toggleFlag(r, k)} className={`rounded px-2 py-1 text-xs ${r.flags[k] ? FLAG_ON[k] : "border border-ui-border-base text-ui-fg-muted"}`}>{FLAG_LABEL[k]}</button>
                ))}
                {r.images === 0 ? <Badge size="2xsmall" color="red">без фото</Badge> : r.images <= 2 ? <Badge size="2xsmall" color="grey">фото: {r.images}</Badge> : null}
              </div>
              {FIELDS.map((f) => {
                const v = String(val(r, f.key))
                const editing = cell?.id === r.id && cell.key === f.key
                return (
                  <div key={f.key}>
                    <Text size="xsmall" className="text-ui-fg-muted">{f.label}</Text>
                    {editing ? (
                      <div>
                        <Textarea autoFocus rows={f.rows} value={v} onChange={(e) => setVal(r.id, f.key, e.target.value)} onBlur={() => setCell(null)} />
                        <Text size="xsmall" className={v.length > f.max ? "text-ui-fg-error" : "text-ui-fg-muted"}>{v.length}/{f.max}</Text>
                      </div>
                    ) : (
                      <button type="button" onClick={() => setCell({ id: r.id, key: f.key })} className={`block w-full rounded border border-ui-border-base px-2 py-1.5 text-left text-sm ${edits[r.id]?.[f.key] !== undefined ? "ring-1 ring-ui-tag-orange-border" : ""}`}>
                        {v ? <span className="line-clamp-3 whitespace-pre-line">{v}</span> : <span className="text-ui-fg-muted">не заполнено</span>}
                      </button>
                    )}
                  </div>
                )
              })}
              <div>
                <Text size="xsmall" className="text-ui-fg-muted">Утеплённость</Text>
                <select className="w-full rounded border border-ui-border-base bg-ui-bg-field px-2 py-1.5 text-sm" value={String(val(r, "warmth") ?? "")} onChange={(e) => setVal(r.id, "warmth", e.target.value)}>
                  {WARMTH.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </div>
            </div>
          ))}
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
