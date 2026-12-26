import { defineRouteConfig } from "@medusajs/admin-sdk"
import { DocumentText } from "@medusajs/icons"
import { Badge, Button, Checkbox, Container, Heading, Text, Textarea, toast, usePrompt } from "@medusajs/ui"
import { useCallback, useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { api, ApiError, Compare, factDiff, Facts, FactsDiff, FactsView, Rights, when } from "../../lib/product-texts"
import { Tabbed } from "../../lib/tabbed"

/** Описания товаров (ТЗ, п. 9.12): «Нужно описание» и партии старого каталога */

type Status = "pending" | "applied" | "skipped" | "error" | "reverted" | "recheck"
type Item = { id: string; product_id: string; title: string; handle: string; expected: string | null; current: string | null; next: string; status: Status; reason: string | null; needs_approval: boolean; facts: Facts | null; now_facts: Facts | null }
type Batch = { id: string; name: string; revision: number; approved_revision: number | null; approved_by: string | null; approved_at: string | null; created_at: string }
type Line = { id: string; title: string; reason: string | null }
type Report = { applied: Line[]; skipped: Line[]; errors: Line[]; untouched: Line[] }
type Need = { id: string; title: string; thumbnail: string | null; description: string; reasons: string[]; head: string | null; facts: Facts; checked: Facts | null }

const STATUS: Record<Status, [string, "grey" | "green" | "orange" | "red" | "blue"]> = {
  pending: ["Черновик", "grey"], applied: ["На сайте", "green"], skipped: ["Пропущен", "orange"], error: ["Ошибка", "red"], reverted: ["Возвращён", "blue"], recheck: ["Проверить заново", "orange"],
}
const fail = (e: unknown) => toast.error((e as Error).message)

function ReportView({ r }: { r: Report }) {
  const parts: [string, Line[]][] = [["Записано", r.applied], ["Пропущено", r.skipped], ["Ошибки", r.errors], ["Уже было готово", r.untouched]]
  return (
    <Container className="flex flex-col gap-2 p-6">
      <Heading level="h2">Отчёт</Heading>
      {parts.map(([label, list]) => (
        <div key={label}>
          <Text size="small" weight="plus">{label}: {list.length}</Text>
          {(label === "Пропущено" || label === "Ошибки") && list.map((l) => <Text key={l.id} size="small" className="text-ui-fg-subtle">{l.title} — {l.reason}</Text>)}
        </div>
      ))}
    </Container>
  )
}

function BatchView({ id, rights, back }: { id: string; rights: Rights; back: () => void }) {
  const [b, setB] = useState<(Batch & { items: Item[] }) | null>(null)
  const [report, setReport] = useState<Report | null>(null)
  const [picked, setPicked] = useState<string[]>([])
  const [edit, setEdit] = useState<{ id: string; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const ask = usePrompt()
  const load = useCallback(() => api<{ batch: Batch & { items: Item[] } }>(`/batches/${id}`).then((d) => setB(d.batch)).catch(fail), [id])
  useEffect(() => { load() }, [load])
  if (!b) return null
  const n = (s: Status) => b.items.filter((i) => i.status === s).length
  const waiting = b.items.filter((i) => i.needs_approval).length, approved = b.approved_revision === b.revision && !waiting, left = n("pending") + n("error")
  const run = async (title: string, description: string, path: string, body: unknown) => {
    if (!await ask({ title, description, confirmText: "Да", cancelText: "Отмена" })) return
    setBusy(true)
    try { const d = await api<{ report?: Report }>(`/batches/${id}${path}`, body); if (d.report) setReport(d.report); setPicked([]) } catch (e) { fail(e) } finally { setBusy(false); load() }
  }
  /** Правка строки или «текст верен и с новыми данными»: дальше владелец согласует её заново */
  const save = async (i: Item, next: string) => {
    setBusy(true)
    try { await api(`/batches/${id}/items/${i.id}`, { next, seen: i.current, seen_facts: i.now_facts }); setEdit(null) } catch (e) { fail(e) } finally { setBusy(false); load() }
  }
  return (
    <div className="flex flex-col gap-3">
      <Container className="flex flex-col gap-3 p-6">
        <div><Button size="small" variant="transparent" onClick={back}>← Все партии</Button></div>
        <Heading level="h1">{b.name}</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          Товаров: {b.items.length}. На сайте: {n("applied")}, пропущено: {n("skipped")}, проверить заново: {n("recheck")}, ошибок: {n("error")}, возвращено: {n("reverted")}.
          {b.approved_at ? ` Согласовано: ${b.approved_by}, ${when(b.approved_at)}.` : ""}{waiting > 0 && b.approved_at ? ` После согласования изменились строки: ${waiting}.` : ""}
        </Text>
        {rights.batch ? (
          <div className="flex flex-wrap gap-2">
            {waiting > 0 && <Button size="small" isLoading={busy} onClick={() => run("Согласовать партию?", `Строк к согласованию: ${waiting}. На сайт они пока не попадут.`, "/approve", { revision: b.revision })}>Согласовать: {waiting}</Button>}
            {approved && left > 0 && <Button size="small" isLoading={busy} onClick={() => run("Опубликовать партию?", `На сайт попадут описания: ${left}. Если с тех пор изменились текст или данные товара, он не публикуется.`, "/publish", { revision: b.revision })}>Опубликовать: {left}</Button>}
            {picked.length > 0 && <Button size="small" variant="secondary" isLoading={busy} onClick={() => run("Вернуть выбранные?", `Прежние описания вернутся у товаров: ${picked.length}.`, "/rollback", { item_ids: picked })}>Вернуть выбранные: {picked.length}</Button>}
            {n("applied") > 0 && <Button size="small" variant="danger" isLoading={busy} onClick={() => run("Вернуть всю партию?", `Прежние описания вернутся у товаров: ${n("applied")}. Более поздние правки сотрудников останутся.`, "/rollback", {})}>Вернуть всю партию</Button>}
          </div>
        ) : <Text size="small" className="text-ui-fg-subtle">Согласует, публикует и откатывает партию только владелец.</Text>}
      </Container>
      {report && <ReportView r={report} />}
      {b.items.map((i) => (
        <Container key={i.id} className="flex flex-col gap-3 p-6">
          <div className="flex flex-wrap items-center gap-2">
            {rights.batch && i.status === "applied" && <Checkbox checked={picked.includes(i.id)} onCheckedChange={(v) => setPicked((p) => (v === true ? [...p, i.id] : p.filter((x) => x !== i.id)))} />}
            <Link to={`/products/${i.product_id}`} className="hover:underline"><Text size="small" weight="plus">{i.title}</Text></Link>
            <Badge size="2xsmall" color={STATUS[i.status][1]}>{STATUS[i.status][0]}</Badge>
            {i.needs_approval && b.approved_at && <Badge size="2xsmall" color="orange">Изменено после согласования</Badge>}
            {rights.batch && i.status !== "applied" && edit?.id !== i.id && <Button size="small" variant="transparent" className="ml-auto" onClick={() => setEdit({ id: i.id, text: i.next })}>Править</Button>}
          </div>
          {i.status !== "applied" && i.status !== "reverted" && i.facts && i.now_facts && (factDiff(i.facts, i.now_facts).length ? <FactsDiff was={i.facts} now={i.now_facts} /> : <FactsView f={i.now_facts} />)}
          {i.reason && <Text size="small" className="text-ui-fg-error">{i.reason}</Text>}
          {edit?.id === i.id ? (
            <div className="flex flex-col gap-2">
              <Text size="xsmall" className="text-ui-fg-muted">Сейчас на сайте</Text><Text size="small" className="whitespace-pre-wrap text-ui-fg-subtle">{i.current || "— пусто —"}</Text>
              <Textarea rows={5} value={edit.text} onChange={(e) => setEdit({ id: i.id, text: e.target.value })} />
              <div className="flex gap-2"><Button size="small" isLoading={busy} onClick={() => save(i, edit.text)}>Сохранить черновик</Button><Button size="small" variant="secondary" onClick={() => setEdit(null)}>Отмена</Button></div>
            </div>
          ) : <Compare was={i.status === "recheck" ? i.current : i.expected} now={i.next} />}
          {rights.batch && i.status === "recheck" && edit?.id !== i.id && <div><Button size="small" variant="secondary" isLoading={busy} onClick={() => save(i, i.next)}>Текст верен и с новыми данными</Button></div>}
        </Container>
      ))}
    </div>
  )
}

function Batches() {
  const [d, setD] = useState<{ batches: (Batch & { counts: Partial<Record<Status, number>> })[]; rights: Rights } | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const load = useCallback(() => api<typeof d>("/batches").then(setD).catch(fail), [])
  useEffect(() => { if (!open) load() }, [load, open])
  if (!d) return null
  if (open) return <BatchView id={open} rights={d.rights} back={() => setOpen(null)} />
  const upload = async (f: File | undefined) => {
    if (!f) return
    try { const j = JSON.parse(await f.text()); const r = await api<{ batch: Batch }>("/batches", { name: j.name, items: j.items }); setOpen(r.batch.id) }
    catch (e) { toast.error(e instanceof SyntaxError ? "Это не файл партии" : (e as Error).message) }
  }
  const source = async () => {
    try {
      const url = URL.createObjectURL(new Blob([JSON.stringify(await api("/source"), null, 1)], { type: "application/json" }))
      const a = Object.assign(document.createElement("a"), { href: url, download: `opisaniya-ishodnye-${new Date().toISOString().slice(0, 10)}.json` })
      a.click(); URL.revokeObjectURL(url)
    } catch (e) { fail(e) }
  }
  return (
    <Container className="divide-y p-0">
      <div className="flex flex-wrap items-center gap-3 px-6 py-4">
        <div className="mr-auto"><Heading level="h1">Партии описаний</Heading><Text size="small" className="text-ui-fg-subtle">Загруженная партия — черновик. На сайт она попадает после согласования и публикации.</Text></div>
        {d.rights.batch && <Button size="small" variant="secondary" onClick={source}>Выгрузить исходные описания</Button>}
        {d.rights.batch && <label className="cursor-pointer rounded-md border border-ui-border-base px-3 py-1.5 text-sm hover:bg-ui-bg-base-hover">Загрузить партию<input type="file" accept="application/json,.json" className="hidden" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = "" }} /></label>}
      </div>
      {!d.batches.length && <div className="px-6 py-4"><Text size="small" className="text-ui-fg-subtle">Партий пока нет.</Text></div>}
      {d.batches.map((b) => (
        <button key={b.id} type="button" onClick={() => setOpen(b.id)} className="flex w-full flex-wrap items-center gap-2 px-6 py-4 text-left hover:bg-ui-bg-base-hover">
          <span className="mr-auto"><Text size="small" weight="plus">{b.name}</Text><Text size="xsmall" className="text-ui-fg-subtle">{when(b.created_at)}</Text></span>
          {(Object.keys(STATUS) as Status[]).filter((s) => b.counts[s]).map((s) => <Badge key={s} size="2xsmall" color={STATUS[s][1]}>{STATUS[s][0]}: {b.counts[s]}</Badge>)}
        </button>
      ))}
    </Container>
  )
}

function Queue() {
  const [d, setD] = useState<{ products: Need[]; rights: Rights; history: { trigger: boolean } } | null>(null)
  const [edit, setEdit] = useState<{ id: string; text: string; head: string | null; facts: Facts; was?: Facts } | null>(null)
  const [busy, setBusy] = useState(false)
  const [max, setMax] = useState(50)
  const load = useCallback(() => api<typeof d>("/queue").then(setD).catch(fail), [])
  useEffect(() => { load() }, [load])
  if (!d) return null
  const publish = async (p: Need) => {
    setBusy(true)
    try { await api(`/products/${p.id}/publish`, { description: edit!.text, head: edit!.head, facts: edit!.facts }); toast.success("Опубликовано и отмечено проверенным"); setEdit(null) }
    catch (e) {
      fail(e)
      // Данные товара изменились: текст в форме остаётся, показываем расхождение, публикация — вторым осознанным нажатием
      const x = e instanceof ApiError ? (e.data as { was?: Facts; now?: Facts }) : {}
      if (x.now) {
        const fresh = await api<{ versions: { id: string }[] }>(`/products/${p.id}`).catch(() => null)
        setEdit((s) => s && { ...s, facts: x.now!, was: x.was ?? undefined, head: fresh?.versions[0]?.id ?? s.head })
      }
    } finally { setBusy(false); load() }
  }
  return (
    <Container className="divide-y p-0">
      <div className="px-6 py-4">
        <Heading level="h1">Нужно описание: {d.products.length}</Heading>
        <Text size="small" className="text-ui-fg-subtle">Проверенный текст любой длины сюда не возвращается, пока не изменятся название, бренд, категория, цвет или характеристики.</Text>
        {!d.history.trigger && <Text size="small" className="text-ui-fg-error">История изменений не работает: публикация остановлена. Сообщите владельцу.</Text>}
      </div>
      {d.products.slice(0, max).map((p) => (
        <div key={p.id} className="flex flex-col gap-2 px-6 py-4">
          <div className="flex items-start gap-3">
            {p.thumbnail && <img src={p.thumbnail} alt="" loading="lazy" className="h-14 w-11 rounded object-cover" />}
            <div className="mr-auto min-w-0">
              <Link to={`/products/${p.id}`} className="hover:underline"><Text size="small" weight="plus">{p.title}</Text></Link>
              <Text size="xsmall" className="text-ui-fg-subtle">{p.reasons.join(". ")}</Text>
            </div>
            {d.rights.edit && edit?.id !== p.id && <Button size="small" variant="secondary" className="shrink-0" onClick={() => setEdit({ id: p.id, text: p.description, head: p.head, facts: p.facts, was: p.checked ?? undefined })}>Проверить</Button>}
          </div>
          {edit?.id === p.id && (
            <div className="flex flex-col gap-2">
              {edit.was && factDiff(edit.was, edit.facts).length > 0 ? <FactsDiff was={edit.was} now={edit.facts} /> : <FactsView f={edit.facts} />}
              <Textarea rows={5} value={edit.text} onChange={(e) => setEdit({ ...edit, text: e.target.value })} />
              <Text size="xsmall" className="text-ui-fg-subtle">Сверьте с вещью: состав с бирки, посадка, цвет, детали. Спорное не пишите.</Text>
              <div className="flex gap-2"><Button size="small" isLoading={busy} disabled={!edit.text.trim()} onClick={() => publish(p)}>Факты проверены, опубликовать</Button><Button size="small" variant="secondary" onClick={() => setEdit(null)}>Отмена</Button></div>
            </div>
          )}
        </div>
      ))}
      {d.products.length > max && <div className="px-6 py-3"><Button size="small" variant="transparent" onClick={() => setMax(max + 100)}>Показать ещё</Button></div>}
    </Container>
  )
}

const ProductTextsPage = () => <Tabbed tabs={[{ id: "queue", label: "Нужно описание", page: Queue, section: "products" }, { id: "batches", label: "Партии", page: Batches, section: "products" }]} />

export const config = defineRouteConfig({ label: "Описания", nested: "/products", rank: 36, icon: DocumentText })

export default ProductTextsPage
