/** «Нужно описание» (ТЗ, п. 9.12): какие товары показать и почему. Чистые функции — без базы */

export type Facts = { title: string; brand: string; category: string; color: string; specs: string }
export const FACT_LABELS: Record<keyof Facts, string> = { title: "название", brand: "бренд", category: "категория", color: "цвет", specs: "характеристики" }

export type QueueRow = Facts & { id: string; handle: string; description: string | null; thumbnail: string | null; created_at: string }
export type Review = { description: string; facts: Facts }
export type QueueItem = { id: string; handle: string; title: string; thumbnail: string | null; description: string; reasons: string[]; reviewed: boolean }

/** Короче — просим посмотреть. Проверенный человеком текст любой длины сюда не возвращается */
export const SHORT = 80
const norm = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim()
export const isService = (d: string) => /Оригинальный товар( бренда .+?)?\.?$/i.test(d) || /^Оригинальный товар/i.test(d)

/** Цена, остатки, фото, артикул на текст не влияют — их здесь нет */
export const factsOf = (r: Facts): Facts => ({ title: norm(r.title), brand: norm(r.brand), category: norm(r.category), color: norm(r.color), specs: norm(r.specs) })
export const changedFacts = (a: Facts, b: Facts) => (Object.keys(FACT_LABELS) as (keyof Facts)[]).filter((k) => norm(a[k]) !== norm(b[k]))

const short = (s: string) => (s ? `«${s}»` : "пусто")
/** «цвет: «Чёрный» → «Зелёный»»; характеристики длинные — только название поля, сами строки покажет экран */
export const describeFacts = (was: Facts, now: Facts) =>
  changedFacts(was, now).map((k) => (k === "specs" ? FACT_LABELS[k] : `${FACT_LABELS[k]}: ${short(norm(was[k]))} → ${short(norm(now[k]))}`)).join("; ")

/** Данные, которые человек видел, когда согласовывал текст. Не все поля — null: сверять не с чем */
export function readFacts(v: unknown): Facts | null {
  if (!v || typeof v !== "object") return null
  const o = v as Record<string, unknown>
  return (Object.keys(FACT_LABELS) as (keyof Facts)[]).every((k) => typeof o[k] === "string") ? factsOf(o as unknown as Facts) : null
}

export function needsText(rows: QueueRow[], reviews: Map<string, Review>): QueueItem[] {
  const count = new Map<string, number>()
  for (const r of rows) { const d = norm(r.description); if (d) count.set(d, (count.get(d) ?? 0) + 1) }
  const out: QueueItem[] = []
  for (const r of rows) {
    const d = norm(r.description), rev = reviews.get(r.id), reviewed = Boolean(rev && d && norm(rev.description) === d)
    const reasons: string[] = []
    if (reviewed) {
      const f = changedFacts(rev!.facts, r)
      if (f.length) reasons.push(`Изменились исходные данные: ${f.map((k) => FACT_LABELS[k]).join(", ")}`)
    } else if (!d) reasons.push("Описания нет")
    else if (isService(d)) reasons.push("Служебный текст")
    else {
      const n = count.get(d)!
      if (n > 1) reasons.push(`Один текст у ${n} товаров`)
      if (d.length < SHORT) reasons.push(`Короткий текст: ${d.length} знаков`)
    }
    if (reasons.length) out.push({ id: r.id, handle: r.handle, title: r.title, thumbnail: r.thumbnail, description: r.description ?? "", reasons, reviewed })
  }
  return out
}
