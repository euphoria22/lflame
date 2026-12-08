/**
 * Условия оптовой заявки по брендам — копия проверки из apps/backend/src/lib/wholesale/terms.ts (держать одинаковыми).
 * Сервер проверяет то же самое при отправке; здесь — чтобы показать партнёру, чего не хватает, ещё в корзине.
 */
export type BrandTerm = { brand: string; min: number | null; with_brands: string[]; with_pct: number | null; mode: "or" | "and" }
export type TermsProblem = { brand: string; text: string }

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase()
const rub = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} ₽`
/** Что мешает отправить заявку: по одному сообщению на бренд */
export function checkBrandTerms(rules: BrandTerm[], lines: { brand: string | null; sum: number }[]): TermsProblem[] {
  const sums = new Map<string, number>()
  let all = 0
  for (const l of lines) { sums.set(norm(l.brand), (sums.get(norm(l.brand)) ?? 0) + l.sum); all += l.sum }
  const out: TermsProblem[] = []
  for (const r of rules) {
    const sx = sums.get(norm(r.brand)) ?? 0
    if (sx <= 0) continue
    const conds: { ok: boolean; text: string }[] = []
    if (r.min) conds.push({ ok: sx >= r.min, text: `набрать ${r.brand} от ${rub(r.min)} (сейчас ${rub(sx)})` })
    if (r.with_pct) {
      const others = r.with_brands.length ? r.with_brands.reduce((a, b) => a + (sums.get(norm(b)) ?? 0), 0) : all - sx
      const need = Math.ceil((sx * r.with_pct) / 100)
      const what = r.with_brands.length ? r.with_brands.join(", ") : "другие бренды"
      conds.push({ ok: others >= need, text: `добавить ${what} на ${rub(need)} (${r.with_pct}% от суммы ${r.brand}, сейчас ${rub(others)})` })
    }
    if (!conds.length) continue
    const ok = r.mode === "and" ? conds.every((c) => c.ok) : conds.some((c) => c.ok)
    if (ok) continue
    const miss = r.mode === "and" ? conds.filter((c) => !c.ok) : conds
    out.push({ brand: r.brand, text: `${r.brand}: нужно ${miss.map((c) => c.text).join(r.mode === "and" ? " и " : " или ")}` })
  }
  return out
}
