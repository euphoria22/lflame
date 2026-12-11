import { ArrowPath, ArrowUpRightMini, CheckCircleSolid, TriangleDownMini, TriangleRightMini } from "@medusajs/icons"
import { Badge, Button, Container, Heading, Select, Text } from "@medusajs/ui"
import { ReactElement, ReactNode, useCallback, useEffect, useMemo, useState } from "react"
import { canSee, loadMe } from "./tabbed"
import { Segmented, store } from "./home/ui"

/** Сверка МойСклад (ТЗ, п. 9.11): ошибки учёта за месяц / квартал / год / всё время. Только смотреть — исправляют в МС. */

export type Severity = "error" | "warn" | "info"
export type Issue = { code: string; doc: { type: string; id: string; name: string; moment: string; agent?: string }; text: string; amount: number }
export type Group = { code: string; title: string; hint: string; severity: Severity; count: number; amount: number; items?: Issue[] }
export type Recon = { label: string; checked_at: string; docs: { orders: number; demands: number; returns: number; payments: number; products: number }; groups: Group[] }
type Kind = "month" | "quarter" | "year" | "all"

export const SEV: Record<Severity, { label: string; color: "red" | "orange" | "grey" }> = {
  error: { label: "Ошибка", color: "red" },
  warn: { label: "Проверить", color: "orange" },
  info: { label: "К сведению", color: "grey" },
}
const MS_TYPE: Record<string, string> = { product: "good", variant: "feature" }
const msUrl = (d: Issue["doc"]) => `https://online.moysklad.ru/app/#${MS_TYPE[d.type] ?? d.type}/edit?id=${d.id}`
const DOC: Record<string, string> = {
  customerorder: "Заказ", demand: "Отгрузка", salesreturn: "Возврат", retailsalesreturn: "Возврат в кассе", paymentin: "Платёж", cashin: "ПКО", product: "Товар", variant: "Модификация",
}
const rub = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} ₽`
const day = (m: string) => (m ? new Date(`${m.slice(0, 19).replace(" ", "T")}+03:00`).toLocaleDateString("ru-RU", { day: "numeric", month: "short", year: "2-digit" }) : "")
const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"]

export async function loadRecon(q: Record<string, string>): Promise<Recon> {
  const r = await fetch(`/admin/moysklad/recon?${new URLSearchParams(q)}`, { credentials: "include" })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.message ?? `Ошибка (ответ сервера ${r.status})`)
  return d as Recon
}

/** Варианты периода: последние 24 месяца, 8 кварталов, 4 года */
function options(kind: Kind): [string, string][] {
  const now = new Date(Date.now() + 3 * 3600000)
  const y = now.getUTCFullYear(), m = now.getUTCMonth()
  if (kind === "month") return Array.from({ length: 24 }, (_, i) => { const d = new Date(Date.UTC(y, m - i, 1)); return [d.toISOString().slice(0, 7), `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`] })
  if (kind === "quarter") return Array.from({ length: 8 }, (_, i) => { const q0 = Math.floor(m / 3) - i; const yy = y + Math.floor(q0 / 4); const q = ((q0 % 4) + 4) % 4 + 1; return [`${yy}-Q${q}`, `${q} квартал ${yy}`] })
  if (kind === "year") return Array.from({ length: 4 }, (_, i) => [String(y - i), `${y - i} год`])
  return []
}

function GroupCard({ g, open, toggle }: { g: Group; open: boolean; toggle: () => void }) {
  const [all, setAll] = useState(false)
  const items = g.items ?? []
  const shown = all ? items : items.slice(0, 30)
  return (
    <Container className="overflow-hidden p-0">
      <button type="button" onClick={toggle} className="flex w-full items-start gap-3 px-5 py-3 text-left hover:bg-ui-bg-base-hover">
        <span className="mt-0.5 text-ui-fg-muted">{open ? <TriangleDownMini /> : <TriangleRightMini />}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Text size="small" weight="plus">{g.title}</Text>
            <Badge size="2xsmall" color={SEV[g.severity].color}>{g.count}</Badge>
          </div>
          <Text size="xsmall" className="text-ui-fg-subtle">{g.hint}</Text>
        </div>
        {g.amount > 0 && <Text size="small" className="shrink-0 tabular-nums">{rub(g.amount)}</Text>}
      </button>
      {open && (
        <div className="border-t border-ui-border-base">
          {shown.map((i, n) => (
            <a key={`${i.doc.id}-${n}`} href={msUrl(i.doc)} target="_blank" rel="noreferrer"
              className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 border-b border-ui-border-base px-5 py-2 last:border-b-0 hover:bg-ui-bg-base-hover sm:grid-cols-[170px_1fr_auto]">
              <span className="flex items-center gap-1 text-sm">
                <span className="text-ui-fg-muted">{DOC[i.doc.type] ?? "Документ"}</span>
                <span className="truncate font-medium">{i.doc.type === "product" || i.doc.type === "variant" ? "" : i.doc.name}</span>
                <ArrowUpRightMini className="shrink-0 text-ui-fg-muted" />
              </span>
              <span className="order-3 col-span-2 min-w-0 text-sm sm:order-none sm:col-span-1">
                {(i.doc.type === "product" || i.doc.type === "variant") && <span className="font-medium">{i.doc.name} · </span>}
                {i.text}
                <span className="text-ui-fg-muted">{[i.doc.agent, day(i.doc.moment)].filter(Boolean).map((x) => ` · ${x}`).join("")}</span>
              </span>
              <span className="text-right text-sm tabular-nums text-ui-fg-subtle">{i.amount > 0 ? rub(i.amount) : ""}</span>
            </a>
          ))}
          {items.length > shown.length && (
            <div className="px-5 py-2"><Button size="small" variant="transparent" onClick={() => setAll(true)}>Показать все ({items.length})</Button></div>
          )}
          {g.count > items.length && <Text size="xsmall" className="px-5 py-2 text-ui-fg-muted">Показаны первые {items.length} из {g.count}. Выберите период покороче.</Text>}
        </div>
      )}
    </Container>
  )
}

export function ReconPage() {
  const [kind, setKind] = useState<Kind>(() => (store.get("recon-kind") as Kind) || "month")
  const [at, setAt] = useState<string>(() => options("month")[0][0])
  const [sev, setSev] = useState<"all" | Severity>("all")
  const [data, setData] = useState<Recon | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState<Record<string, boolean>>({})

  const opts = useMemo(() => options(kind), [kind])
  const load = useCallback(async (fresh = false) => {
    setBusy(true); setError(null)
    try { setData(await loadRecon({ period: kind, at, ...(fresh ? { fresh: "1" } : {}) })) } catch (e) { setError((e as Error).message); setData(null) } finally { setBusy(false) }
  }, [kind, at])
  useEffect(() => { void load() }, [load])

  const pickKind = (k: Kind) => { setKind(k); store.set("recon-kind", k); setAt(options(k)[0]?.[0] ?? ""); setOpen({}) }
  const groups = data?.groups ?? []
  const bad = groups.filter((g) => g.count > 0 && (sev === "all" || g.severity === sev))
  const ok = groups.filter((g) => g.count === 0)
  const count = (s: Severity) => groups.filter((g) => g.severity === s).reduce((n, g) => n + g.count, 0)
  const unpaid = groups.find((g) => g.code === "unpaid")?.amount ?? 0

  return (
    <div className="flex flex-col gap-3">
      <Container className="flex flex-col gap-3 px-6 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <Heading level="h1">Сверка МойСклад</Heading>
            <Text size="small" className="text-ui-fg-subtle">Ошибки учёта: заказы, отгрузки, возвраты, оплаты, себестоимость. Нажмите на строку — документ откроется в МойСклад, исправляйте там.</Text>
          </div>
          <Button size="small" variant="secondary" isLoading={busy} onClick={() => load(true)}><ArrowPath />Проверить заново</Button>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Segmented value={kind} onChange={pickKind} items={[["month", "Месяц"], ["quarter", "Квартал"], ["year", "Год"], ["all", "Всё время"]]} />
          {kind !== "all" && (
            <div className="w-48">
              <Select size="small" value={at} onValueChange={setAt}>
                <Select.Trigger><Select.Value /></Select.Trigger>
                <Select.Content>{opts.map(([v, l]) => <Select.Item key={v} value={v}>{l}</Select.Item>)}</Select.Content>
              </Select>
            </div>
          )}
          {data && <Text size="xsmall" className="text-ui-fg-muted">Проверено {new Date(data.checked_at).toLocaleString("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · заказов {data.docs.orders}, отгрузок {data.docs.demands}, возвратов {data.docs.returns}, платежей {data.docs.payments}</Text>}
        </div>
      </Container>

      {error && <Container className="px-6 py-4"><Text size="small" className="text-ui-fg-error">Не загрузилось: {error}</Text></Container>}
      {!data && !error && <Container className="px-6 py-8"><Text size="small" className="text-ui-fg-muted">Проверяем документы в МойСклад… За год или всё время — до минуты.</Text></Container>}

      {data && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {([["error", "Ошибки"], ["warn", "Проверить"], ["info", "К сведению"]] as [Severity, string][]).map(([s, l]) => (
              <button key={s} type="button" onClick={() => setSev(sev === s ? "all" : s)}
                className={`rounded-lg border px-4 py-3 text-left shadow-elevation-card-rest ${sev === s ? "border-ui-fg-interactive bg-ui-bg-base" : "border-transparent bg-ui-bg-base"}`}>
                <Text size="xsmall" className="text-ui-fg-subtle">{l}</Text>
                <Text size="xlarge" weight="plus" className={count(s) ? (s === "error" ? "text-ui-fg-error" : s === "warn" ? "text-ui-tag-orange-text" : "") : "text-ui-fg-muted"}>{count(s)}</Text>
              </button>
            ))}
            <div className="rounded-lg bg-ui-bg-base px-4 py-3 shadow-elevation-card-rest">
              <Text size="xsmall" className="text-ui-fg-subtle">Отгружено, не оплачено</Text>
              <Text size="xlarge" weight="plus" className="tabular-nums">{rub(unpaid)}</Text>
            </div>
          </div>

          {bad.length === 0 && (
            <Container className="flex items-center gap-2 px-6 py-6">
              <CheckCircleSolid className="text-ui-tag-green-icon" />
              <Text size="small">{sev === "all" ? `За ${data.label} ошибок не найдено.` : "В этой группе ничего нет."}</Text>
            </Container>
          )}
          {bad.map((g) => <GroupCard key={g.code} g={g} open={!!open[g.code]} toggle={() => setOpen((o) => ({ ...o, [g.code]: !o[g.code] }))} />)}

          {ok.length > 0 && sev === "all" && (
            <Container className="px-6 py-3">
              <Text size="xsmall" className="text-ui-fg-muted">Без ошибок: {ok.map((g) => g.title.toLowerCase()).join(" · ")}</Text>
            </Container>
          )}
        </>
      )}
    </div>
  )
}

/** Блок на «Главной»: ошибки МС за текущий месяц — владельцу и тем, кому открыта «Сверка МойСклад» */
export function ReconHomeBlock({ Block }: { Block: (p: { title: string; count?: number; tone?: "red" | "orange" | "green" | "grey" | "blue"; help?: string; to?: string; toLabel?: string; children: ReactNode }) => ReactElement }) {
  const [d, setD] = useState<Recon | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    let off = false
    loadMe().then((me) => {
      // Раздел новый: у старых ролей его может не быть в правах — тогда не показываем
      if (off || !canSee(me, "recon") || (!me.owner && !me.sections.recon)) return
      return loadRecon({ period: "month", summary: "1" }).then((r) => { if (!off) setD(r) })
    }).catch((e) => { if (!off) setErr((e as Error).message) })
    return () => { off = true }
  }, [])
  if (err) return <Block title="Сверка МойСклад"><Text size="small" className="px-5 py-3 text-ui-fg-error">Не загрузилось: {err}</Text></Block>
  if (!d) return null
  const list = d.groups.filter((g) => g.count > 0 && g.severity !== "info")
  const errors = list.filter((g) => g.severity === "error").reduce((n, g) => n + g.count, 0)
  const total = list.reduce((n, g) => n + g.count, 0)
  return (
    <Block title="Сверка МойСклад" count={total} tone={errors ? "red" : "orange"} to="/stats?tab=recon" toLabel="Все ошибки"
      help={`Ошибки учёта в МойСклад за ${d.label}: отгрузки без заказа, расхождения сумм, неоплаченные, возвраты без отгрузки, нет себестоимости. Обновляется раз в 20 минут.`}>
      {list.length === 0
        ? <Text size="small" className="px-5 py-3 text-ui-fg-subtle">За {d.label} ошибок нет 👍</Text>
        : (
          <div className="divide-y">
            {list.slice(0, 6).map((g) => (
              <div key={g.code} className="flex items-center justify-between gap-3 px-5 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Badge size="2xsmall" color={SEV[g.severity].color}>{g.count}</Badge>
                  <Text size="small" className="truncate">{g.title}</Text>
                </div>
                {g.amount > 0 && <Text size="small" className="shrink-0 tabular-nums text-ui-fg-subtle">{rub(g.amount)}</Text>}
              </div>
            ))}
          </div>
        )}
    </Block>
  )
}
