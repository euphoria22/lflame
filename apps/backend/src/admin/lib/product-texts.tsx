import { Text } from "@medusajs/ui"

/** Общее для «Описаний» и истории в карточке товара (ТЗ, п. 9.12) */
export type Texts = Record<string, unknown>
export type Rights = { batch: boolean; edit: boolean }
export const FIELD: Record<string, string> = { description: "Описание", old_site_specs: "Характеристики", seo_title: "SEO-заголовок", seo_description: "SEO-описание" }
export const SOURCE: Record<string, string> = {
  snapshot: "Исходный снимок", created: "Товар создан", card: "Карточка товара", bulk: "Массовая правка", batch: "Партия", publish: "Проверенное описание",
  rollback: "Откат", check: "Ночная сверка", other: "Служебная правка",
}

export type Facts = { title: string; brand: string; category: string; color: string; specs: string }
export const FACT: Record<keyof Facts, string> = { title: "Название", brand: "Бренд", category: "Категория", color: "Цвет", specs: "Характеристики" }
const same = (a: string, b: string) => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim()
export const factDiff = (a: Facts | null, b: Facts | null) => (a && b ? (Object.keys(FACT) as (keyof Facts)[]).filter((k) => !same(a[k], b[k])) : [])

/** Ошибка сервера вместе с тем, что он прислал для сравнения */
export class ApiError extends Error { constructor(message: string, readonly data: Record<string, unknown>) { super(message) } }

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(`/admin/product-texts${path}`, {
    method: body === undefined ? "GET" : "POST", credentials: "include",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new ApiError(d.message ?? `Ошибка ${r.status}`, d)
  return d as T
}
export const when = (iso: string) => new Date(iso).toLocaleString("ru-RU", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Omsk" })
export const show = (v: unknown) => (typeof v === "string" && v !== "" ? v : "— пусто —")

export function Compare({ was, now, wasLabel = "Было", nowLabel = "Станет" }: { was: unknown; now: unknown; wasLabel?: string; nowLabel?: string }) {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {[[wasLabel, was, "text-ui-fg-subtle"], [nowLabel, now, ""]].map(([l, v, c]) => (
        <div key={l as string}>
          <Text size="xsmall" className="text-ui-fg-muted">{l as string}</Text>
          <Text size="small" className={`whitespace-pre-wrap break-words ${c as string}`}>{show(v)}</Text>
        </div>
      ))}
    </div>
  )
}

/** Данные товара, по которым проверяют текст */
export function FactsView({ f }: { f: Facts }) {
  return (
    <div className="flex flex-col gap-0.5">
      <Text size="xsmall" className="text-ui-fg-muted">Исходные данные</Text>
      <Text size="xsmall" className="text-ui-fg-subtle">{[f.brand, f.category, f.color].filter(Boolean).join(" · ") || "—"}</Text>
      {f.specs && <Text size="xsmall" className="whitespace-pre-wrap break-words text-ui-fg-subtle">{f.specs}</Text>}
    </div>
  )
}

/** Что изменилось в данных товара с тех пор, как текст проверяли */
export function FactsDiff({ was, now }: { was: Facts; now: Facts }) {
  return (
    <div className="flex flex-col gap-3 rounded-md border border-ui-tag-orange-border bg-ui-tag-orange-bg p-3">
      <Text size="small" weight="plus">Данные товара изменились. Проверьте текст по новым</Text>
      {factDiff(was, now).map((k) => <div key={k}><Text size="xsmall" weight="plus">{FACT[k]}</Text><Compare was={was[k]} now={now[k]} wasLabel="Когда проверяли" nowLabel="Сейчас" /></div>)}
    </div>
  )
}
