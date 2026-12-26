import { Text } from "@medusajs/ui"

/** Общее для «Описаний» и истории в карточке товара (ТЗ, п. 9.12) */
export type Texts = Record<string, unknown>
export type Rights = { batch: boolean; edit: boolean }
export const FIELD: Record<string, string> = { description: "Описание", old_site_specs: "Характеристики", seo_title: "SEO-заголовок", seo_description: "SEO-описание" }
export const SOURCE: Record<string, string> = {
  snapshot: "Исходный снимок", created: "Товар создан", card: "Карточка товара", bulk: "Массовая правка", batch: "Партия", publish: "Проверенное описание",
  rollback: "Откат", check: "Ночная сверка", other: "Служебная правка",
}

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(`/admin/product-texts${path}`, {
    method: body === undefined ? "GET" : "POST", credentials: "include",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.message ?? `Ошибка ${r.status}`)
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
