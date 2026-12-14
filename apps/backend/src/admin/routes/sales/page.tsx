import { defineRouteConfig } from "@medusajs/admin-sdk"
import { Badge, Button, Container, Heading, Input, Label, Text, toast } from "@medusajs/ui"
import { useCallback, useEffect, useRef, useState } from "react"

/**
 * Акции (распродажа по таблице): загрузить таблицу → настроить → проверить, что получится → запустить сразу или с даты.
 * Цены до акции запоминаются: в дату окончания (или кнопкой) всё возвращается как было. Таблица сохраняется в акции —
 * прошедшую можно повторить.
 */
type Settings = {
  markup_pct: number; rounding: "10" | "90"; min_discount_pct: number; exclude_brands: string[]
  loyalty: "stack" | "max" | "none"; promo_codes: boolean; b2b: "sale" | "regular"; strike: boolean; preorders: boolean
  promo_code: string; brand_pct: Record<string, number>; label: string
}
const DEFAULTS: Settings = { markup_pct: 0, rounding: "10", min_discount_pct: 0, exclude_brands: [], loyalty: "stack", promo_codes: false, b2b: "sale", strike: true, promo_code: "", brand_pct: {}, label: "Финальная распродажа", preorders: false }
type Row = { title: string; brand: string; old: number; price: number }
type Campaign = {
  id: string; name: string; status: "scheduled" | "active" | "ended"; starts_at: string | null; ends_at: string | null; ended_at: string | null; created_at: string
  settings: Settings | null; source: { file: string | null; rows: number } | null
  stats: { products: number; variants: number; unmatched: string[]; skipped?: string[]; brand_only?: string[]; capped?: string[]; banned?: string[]; errors?: string[]; end_errors?: string[]; ending?: boolean; same: number; rows: number } | null
}
type Preview = {
  rows?: Row[]; brand_pct?: Record<string, number>; count: number; products: number; variants: number; same: number; avg_discount: number; brands: string[]; unmatched: string[]; skipped: string[]; brand_only: string[]; capped: string[]; banned?: string[]
  public_variants: number; promo_variants: number; avg_promo: number; sample: { title: string; old: number; price: number; promo: number | null }[]
}

const api = async <T,>(path: string, body?: unknown): Promise<T> => {
  const r = await fetch(`/admin/sale-campaigns${path}`, {
    method: body === undefined ? "GET" : "POST", credentials: "include",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.message ?? `Ошибка (ответ сервера ${r.status})`)
  return d as T
}
const rub = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} ₽`
const day = (s: string | null) => (s ? new Date(s).toLocaleString("ru-RU", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—")
const readFile = (f: File) => new Promise<string>((ok, fail) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => fail(r.error); r.readAsDataURL(f) })
const today = () => new Date().toISOString().slice(0, 10)
const STATUS = { scheduled: { label: "запланирована", color: "blue" }, active: { label: "идёт", color: "green" }, ended: { label: "завершена", color: "grey" } } as const
const LOYALTY = { stack: "Суммируется: Club считается от цены акции", max: "Большая из двух: Club от цены до акции или цена акции — что выгоднее", none: "Не действует на товары акции" }

function Radio<T extends string>({ value, options, onChange }: { value: T; options: Record<T, string>; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-col gap-1">
      {(Object.keys(options) as T[]).map((k) => (
        <label key={k} className="flex items-center gap-2 text-sm"><input type="radio" checked={value === k} onChange={() => onChange(k)} />{options[k]}</label>
      ))}
    </div>
  )
}

/** Что не применилось: не нашлись на сайте, без скидки (с причиной), ошибки записи цен */
function Problems({ unmatched = [], skipped = [], errors = [], endErrors = [], brandOnly = [], capped = [], banned = [] }: { unmatched?: string[]; skipped?: string[]; errors?: string[]; endErrors?: string[]; brandOnly?: string[]; capped?: string[]; banned?: string[] }) {
  const block = (title: string, list: string[], hint: string, tone = "text-ui-fg-subtle") => list.length > 0 && (
    <details className="text-sm">
      <summary className={`cursor-pointer ${tone}`}>{title} ({list.length}) — {hint}</summary>
      <div className="mt-1 max-h-72 overflow-auto rounded-md border border-ui-border-base px-3 py-2 text-ui-fg-subtle">{list.map((u, i) => <div key={i} className="py-0.5">{u}</div>)}</div>
    </details>
  )
  return (
    <div className="flex flex-col gap-2">
      {block("Ошибки при возврате цен", endErrors, "цены этих размеров не вернулись, повторим через час", "text-ui-fg-error")}
      {block("Ошибки при записи цен", errors, "у этих размеров цена акции не встала, повторим через час", "text-ui-fg-error")}
      {block("Акция не применилась", skipped, "товар есть на сайте, но цена не снижена — причина в каждой строке")}
      {block("Не нашлись на сайте", unmatched, "нет в продаже на сайте или название отличается от таблицы")}
      {block("Без скидки по правилам магазина", banned, "предзаказы и товары с выключенными скидками в акции не участвуют", "text-ui-fg-muted")}
      {block("Скидка бренда ограничена таблицей", capped, "в таблице скидка меньше (своя скидка 0% или защита от продажи ниже себестоимости) — в каталоге цена из таблицы, промокод не дешевле", "text-ui-fg-muted")}
      {block("Только скидка бренда", brandOnly, "своей скидки в таблице нет — по промокоду та же цена, что в каталоге; это нормально", "text-ui-fg-muted")}
    </div>
  )
}

const CampaignsPage = () => {
  const [list, setList] = useState<Campaign[]>([])
  const [file, setFile] = useState<string | null>(null)
  const [rows, setRows] = useState<Row[] | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [settings, setSettings] = useState<Settings>(DEFAULTS)
  const [dirty, setDirty] = useState(false)
  const [name, setName] = useState("Распродажа")
  const [starts, setStarts] = useState(today())
  const [ends, setEnds] = useState("")
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const load = useCallback(() => { api<{ campaigns: Campaign[] }>("").then((d) => setList(d.campaigns)).catch((e) => toast.error(e.message)) }, [])
  useEffect(load, [load])
  const current = list.find((c) => c.status === "active" || c.status === "scheduled")
  // Цены ставятся в фоне: пока акция «начинается сейчас», обновляем статус каждые 5 секунд
  const applyingNow = current?.status === "scheduled" && current.starts_at && new Date(current.starts_at).getTime() <= Date.now()
  useEffect(() => { if (!applyingNow) return; const t = setInterval(load, 5000); return () => clearInterval(t) }, [applyingNow, load])
  const set = (patch: Partial<Settings>) => { setSettings({ ...settings, ...patch }); setDirty(true) }

  const pick = async (f?: File) => {
    if (!f) return
    setBusy(true); setPreview(null); setRows(null)
    try {
      const d = await api<Preview>("/preview", { data: await readFile(f), settings })
      setFile(f.name); setRows(d.rows ?? null); setPreview(d); setDirty(false)
      // Скидки брендов из таблицы (лист «Параметры») — для каталога, если цены таблицы будут по промокоду
      if (d.brand_pct && Object.keys(d.brand_pct).length) setSettings((s) => ({ ...s, brand_pct: d.brand_pct! }))
      setName(f.name.replace(/\.xlsx$/i, "").replace(/_/g, " "))
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  const recount = async () => {
    if (!rows) return
    setBusy(true)
    try { setPreview(await api<Preview>("/preview", { rows, settings })); setDirty(false) } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  const start = async () => {
    if (!rows || !preview) return
    const later = starts > today()
    if (!confirm(`${later ? `Запланировать акцию с ${new Date(starts).toLocaleDateString("ru-RU")}` : "Поставить цены акции на сайте сейчас"}: ${preview.variants} размеров (${preview.products} моделей)? ${ends ? `Цены вернутся ${new Date(ends).toLocaleDateString("ru-RU")} в 23:59` : "Без даты окончания — вернуть можно кнопкой"}.`)) return
    setBusy(true)
    try {
      const r = await api<{ products: number; variants: number }>("", { rows, file, name, starts_at: starts, ends_at: ends || null, settings })
      toast.success(later ? "Акция запланирована" : `Акция запускается: ${r.products} моделей, ${r.variants} размеров — цены ставятся несколько минут`)
      setFile(null); setRows(null); setPreview(null); load()
    } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  const end = async (c: Campaign) => {
    if (!confirm(c.status === "scheduled" ? `Отменить запланированную акцию «${c.name}»?` : `Вернуть цены, которые были до акции «${c.name}»?`)) return
    setBusy(true)
    try { await api(`/${c.id}/end`, {}); toast.success(c.status === "scheduled" ? "Акция отменена" : "Цены возвращены"); load() } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }
  const repeat = async (c: Campaign) => {
    const until = prompt(`Повторить «${c.name}» с теми же таблицей и настройками сейчас. До какой даты? (ГГГГ-ММ-ДД, пусто — без даты)`, "")
    if (until === null) return
    setBusy(true)
    try { await api("", { from: c.id, name: c.name, starts_at: today(), ends_at: until.trim() || null }); toast.success("Акция запущена"); load() } catch (e) { toast.error((e as Error).message) } finally { setBusy(false) }
  }

  return (
    <div className="flex flex-col gap-y-3">
      <Container className="px-6 py-4">
        <Heading level="h1">Распродажа по таблице</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          Распродажа по таблице Excel: на листах брендов столбцы «Модель», «Цена сейчас», «Цена со скидкой». Цены акции ставятся на сайте, цены до акции запоминаются —
          в дату окончания или кнопкой всё возвращается как было. Пока идёт акция, МойСклад цены на сайте не перезаписывает. Цены в МойСклад и в шоуруме акция не меняет.
        </Text>
      </Container>

      {current && (
        <Container className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
          <div>
            <Text weight="plus">{current.name} <Badge size="2xsmall" color={applyingNow ? "orange" : STATUS[current.status].color} className="ml-2 align-middle">{applyingNow ? "ставим цены… (несколько минут)" : STATUS[current.status].label}</Badge></Text>
            <Text size="small" className="text-ui-fg-subtle">
              {current.status === "scheduled" ? `Начнётся ${day(current.starts_at)}` : `С ${day(current.starts_at ?? current.created_at)}`} · до {current.ends_at ? day(current.ends_at) : "без даты"} · {current.stats?.products ?? 0} моделей, {current.stats?.variants ?? 0} размеров
              {current.settings?.markup_pct ? ` · наценка ${current.settings.markup_pct}%` : ""}{current.settings?.promo_code ? ` · цены таблицы по промокоду ${current.settings.promo_code}` : ""}{current.source?.file ? ` · ${current.source.file}` : ""}
            </Text>
          </div>
          <Button variant="danger" isLoading={busy} onClick={() => end(current)}>{current.status === "scheduled" ? "Отменить" : current.stats?.ending ? "Вернуть цены ещё раз" : "Вернуть цены сейчас"}</Button>
          <div className="w-full"><Problems unmatched={current.stats?.unmatched} skipped={current.stats?.skipped} errors={current.stats?.errors} endErrors={current.stats?.end_errors} brandOnly={current.stats?.brand_only} capped={current.stats?.capped} banned={current.stats?.banned} /></div>
        </Container>
      )}

      {!current && (
        <Container className="flex flex-col gap-4 px-6 py-4">
          <Heading level="h2">Новая акция</Heading>
          <input ref={input} type="file" accept=".xlsx" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = "" }} />
          <button type="button" disabled={busy} onClick={() => input.current?.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files?.[0]) }}
            className="rounded-md border border-dashed border-ui-border-strong px-4 py-5 text-left text-sm text-ui-fg-subtle hover:bg-ui-bg-base-hover">
            {busy && !preview ? "Читаем таблицу…" : file ? `Таблица: ${file} — заменить` : "Таблица распродажи (.xlsx): перетащите сюда или нажмите"}
          </button>

          {preview && (
            <>
              <div className="flex flex-col gap-3 rounded-md border border-ui-border-base p-4">
                <Text size="small" weight="plus">Секретная акция по промокоду</Text>
                <Text size="xsmall" className="text-ui-fg-muted">Промокод задан — цены из таблицы действуют только по нему (например, для подписчиков Telegram), а в каталоге видны общие скидки брендов. Пусто — цены таблицы сразу в каталоге.</Text>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div><Label size="small">Промокод</Label><Input className="mt-1" placeholder="например, TGSALE" value={settings.promo_code} onChange={(e) => set({ promo_code: e.target.value.toUpperCase().replace(/\s+/g, "") })} /></div>
                  <div><Label size="small">Название акции в постах Telegram</Label><Input className="mt-1" value={settings.label} onChange={(e) => set({ label: e.target.value })} /></div>
                </div>
                {settings.promo_code && (
                  <>
                    <Text size="xsmall" className="text-ui-fg-subtle">Подпись поста: «3 000 ₽ <s>10 000 ₽</s> — скидка 70% по акции «{settings.label || "…"}»{ends ? ` до ${new Date(ends).toLocaleDateString("ru-RU", { day: "numeric", month: "long" })}` : ""} по промокоду {settings.promo_code}»</Text>
                    <div>
                      <Text size="xsmall" className="mb-1 text-ui-fg-subtle">Скидки брендов в каталоге, % (из таблицы; «Прочие» — для брендов, которых нет в списке)</Text>
                      <div className="grid grid-cols-2 gap-x-4 gap-y-1 md:grid-cols-4">
                        {[...new Set([...Object.keys(settings.brand_pct), ...preview.brands, "Прочие"])].map((b) => (
                          <label key={b} className="flex items-center justify-between gap-2 text-sm">
                            <span className="truncate">{b}</span>
                            <input className="h-7 w-14 rounded border border-ui-border-base bg-ui-bg-field px-2 text-right" inputMode="decimal" value={String(settings.brand_pct[b] ?? "")} placeholder="0"
                              onChange={(e) => set({ brand_pct: { ...settings.brand_pct, [b]: Number(e.target.value.replace(",", ".").replace(/[^\d.]/g, "")) || 0 } })} />
                          </label>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </div>

              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <div className="flex flex-col gap-3">
                  <Text size="small" weight="plus">Цены{settings.promo_code ? " по промокоду (из таблицы)" : ""}</Text>
                  <div className="grid grid-cols-2 gap-3">
                    <div><Label size="small">Наценка на цены таблицы, %</Label><Input className="mt-1" inputMode="decimal" value={String(settings.markup_pct)} onChange={(e) => set({ markup_pct: Number(e.target.value.replace(",", ".").replace(/[^\d.]/g, "")) || 0 })} /></div>
                    <div><Label size="small">Минимальная скидка, %</Label><Input className="mt-1" inputMode="decimal" value={String(settings.min_discount_pct)} onChange={(e) => set({ min_discount_pct: Number(e.target.value.replace(",", ".").replace(/[^\d.]/g, "")) || 0 })} /></div>
                  </div>
                  <Text size="xsmall" className="text-ui-fg-muted">Наценка не поднимет цену выше цены до акции. Если скидка получилась меньше минимальной, товар в акцию не попадает.</Text>
                  <Radio value={settings.rounding} options={{ "10": "Округлять до 10 ₽ (2 796 → 2 800)", "90": "Округлять «на 90» (2 796 → 2 790)" }} onChange={(v) => set({ rounding: v })} />
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.strike} onChange={(e) => set({ strike: e.target.checked })} />Показывать цену до акции зачёркнутой</label>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.preorders} onChange={(e) => set({ preorders: e.target.checked })} />Скидка на предзаказы (по умолчанию предзаказы в акции не участвуют)</label>
                  {preview.brands.length > 1 && (
                    <details className="text-sm">
                      <summary className="cursor-pointer">Бренды в акции: {preview.brands.length - settings.exclude_brands.length} из {preview.brands.length}</summary>
                      <div className="mt-2 grid grid-cols-2 gap-1">
                        {preview.brands.map((b) => (
                          <label key={b} className="flex items-center gap-2"><input type="checkbox" checked={!settings.exclude_brands.includes(b)} onChange={(e) => set({ exclude_brands: e.target.checked ? settings.exclude_brands.filter((x) => x !== b) : [...settings.exclude_brands, b] })} />{b}</label>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
                <div className="flex flex-col gap-3">
                  <Text size="small" weight="plus">Другие скидки на товары акции</Text>
                  <div><Text size="xsmall" className="mb-1 text-ui-fg-subtle">Скидка LAFLAMME Club</Text><Radio value={settings.loyalty} options={LOYALTY} onChange={(v) => set({ loyalty: v })} /></div>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={settings.promo_codes} onChange={(e) => set({ promo_codes: e.target.checked })} />Промокоды действуют на товары акции</label>
                  <div><Text size="xsmall" className="mb-1 text-ui-fg-subtle">Цены партнёров b2b</Text><Radio value={settings.b2b} options={{ sale: "От цены акции (опт и дроп дешевле на время акции)", regular: "От обычной цены (акция только для покупателей сайта)" }} onChange={(v) => set({ b2b: v })} /></div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 rounded-md bg-ui-bg-subtle px-3 py-2 text-sm">
                <span>
                  В таблице {preview.count} моделей → на сайте <b>{preview.products}</b> моделей.{" "}
                  {settings.promo_code && !dirty
                    ? <>В каталоге со скидкой бренда: <b>{preview.public_variants}</b> размеров (в среднем −{preview.avg_discount}%). По промокоду <b>{settings.promo_code}</b> дешевле: <b>{preview.promo_variants}</b> размеров (в среднем −{preview.avg_promo}% от цены до акции).</>
                    : <><b>{preview.variants}</b> размеров получат цену акции, средняя скидка <b>{preview.avg_discount}%</b>.</>}
                  {preview.same ? ` Без скидки: ${preview.same} размеров.` : ""}{preview.unmatched.length ? ` Не нашлось на сайте: ${preview.unmatched.length}.` : ""}
                </span>
                {dirty && <Button size="small" variant="secondary" isLoading={busy} onClick={recount}>Пересчитать с настройками</Button>}
              </div>
              {!dirty && (
                <div className="rounded-md border border-ui-border-base text-sm">
                  {preview.sample.map((s, i) => <div key={i} className="flex justify-between gap-3 border-b border-ui-border-base px-3 py-1.5 last:border-0"><span className="truncate">{s.title}</span><span className="shrink-0"><s className="text-ui-fg-muted">{rub(s.old)}</s> → <b>{rub(s.price)}</b> <span className="text-ui-fg-muted">−{Math.round((1 - s.price / s.old) * 100)}%</span>{s.promo !== null && <> · по промокоду <b>{rub(s.promo)}</b> <span className="text-ui-fg-muted">−{Math.round((1 - s.promo / s.old) * 100)}%</span></>}</span></div>)}
                </div>
              )}
              {!dirty && <Problems unmatched={preview.unmatched} skipped={preview.skipped} brandOnly={preview.brand_only} capped={preview.capped} banned={preview.banned} />}

              <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                <div><Label size="small">Название</Label><Input className="mt-1" value={name} onChange={(e) => setName(e.target.value)} /></div>
                <div><Label size="small">Начало</Label><Input className="mt-1" type="date" value={starts} min={today()} onChange={(e) => setStarts(e.target.value)} /></div>
                <div><Label size="small">Вернуть цены после (включительно)</Label><Input className="mt-1" type="date" value={ends} min={starts} onChange={(e) => setEnds(e.target.value)} /></div>
                <div className="flex items-end"><Button isLoading={busy} disabled={!preview.variants || dirty} onClick={start}>{starts > today() ? "Запланировать" : "Запустить акцию"}</Button></div>
              </div>
              {dirty && <Text size="xsmall" className="text-ui-fg-muted">Настройки изменились — нажмите «Пересчитать», чтобы увидеть цены перед запуском.</Text>}
            </>
          )}
        </Container>
      )}

      {list.filter((c) => c.status === "ended").length > 0 && (
        <Container className="divide-y p-0">
          <div className="px-6 py-3"><Heading level="h2">Прошедшие</Heading><Text size="small" className="text-ui-fg-subtle">Таблица и настройки сохраняются — акцию можно повторить.</Text></div>
          {list.filter((c) => c.status === "ended").map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-6 py-2 text-sm">
              <span>{c.name} <span className="text-ui-fg-subtle">· {c.stats?.products ?? 0} моделей{c.settings?.markup_pct ? ` · наценка ${c.settings.markup_pct}%` : ""}{c.source?.file ? ` · ${c.source.file}` : ""}</span></span>
              <span className="flex items-center gap-3 text-ui-fg-subtle">{day(c.starts_at ?? c.created_at)} — {day(c.ended_at)}{!current && c.source?.rows ? <Button size="small" variant="secondary" disabled={busy} onClick={() => repeat(c)}>Повторить</Button> : null}</span>
            </div>
          ))}
        </Container>
      )}
    </div>
  )
}

export const config = defineRouteConfig({ label: "Распродажа", nested: "/promotions", rank: 5 })

export default CampaignsPage
