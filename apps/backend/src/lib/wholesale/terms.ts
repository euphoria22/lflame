import { MedusaContainer } from "@medusajs/framework/types"
import { MedusaError } from "@medusajs/framework/utils"

import { PartnerRow, ws } from "./core"

/**
 * Условия оптового заказа по брендам.
 * Правило на бренд X действует, только если X есть в корзине:
 *  — min: сумма X в корзине не меньше min, ₽;
 *  — with_pct: к X добавлены другие бренды (with_brands; пусто — любые другие) на with_pct % от суммы X.
 * mode "or" — хватает любого из условий (минимум ИЛИ другие бренды), "and" — нужны оба.
 * Бренды — по названию (как в корзине), без учёта регистра.
 * Копия проверки — в витрине: apps/storefront/src/lib/b2b-terms.ts (держать одинаковыми).
 */
export type BrandTerm = { brand: string; min: number | null; with_brands: string[]; with_pct: number | null; mode: "or" | "and" }
export type TermsTemplate = { id: string; name: string; is_default: boolean; rules: BrandTerm[] }
export type TermsProblem = { brand: string; text: string }

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase()
const rub = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} ₽`
const pos = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null }

export function cleanTerms(input: unknown): BrandTerm[] {
  if (!Array.isArray(input)) return []
  const out: BrandTerm[] = []
  for (const r of input as Partial<BrandTerm>[]) {
    const brand = String(r?.brand ?? "").trim().slice(0, 120)
    if (!brand) continue
    const min = pos(r.min)
    const pct = pos(r.with_pct)
    const with_brands = [...new Set((Array.isArray(r.with_brands) ? r.with_brands : []).map((b) => String(b).trim().slice(0, 120)).filter((b) => b && norm(b) !== norm(brand)))]
    if (min === null && pct === null) continue
    out.push({ brand, min, with_brands, with_pct: pct === null ? null : Math.min(pct, 1000), mode: r.mode === "and" ? "and" : "or" })
  }
  return out
}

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

const toTemplate = (r: { id: string; name: string; is_default: boolean; rules: unknown }): TermsTemplate => ({ id: r.id, name: r.name, is_default: r.is_default, rules: cleanTerms(r.rules) })

export async function listTemplates(container: MedusaContainer): Promise<TermsTemplate[]> {
  const rows = await ws(container).listWholesaleTermsTemplates({}, { take: 500, order: { created_at: "ASC" } })
  return rows.map((r) => toTemplate(r as never))
}

/** Условия партнёра: его шаблон, иначе шаблон по умолчанию; "none" — без условий */
export async function termsFor(container: MedusaContainer, partner: Pick<PartnerRow, "terms_template_id">): Promise<{ template: string | null; rules: BrandTerm[] }> {
  if (partner.terms_template_id === "none") return { template: null, rules: [] }
  const all = await listTemplates(container)
  const t = all.find((x) => x.id === partner.terms_template_id) ?? all.find((x) => x.is_default)
  return t ? { template: t.name, rules: t.rules } : { template: null, rules: [] }
}

/** Проверка оптовой заявки перед отправкой */
export async function assertBrandTerms(container: MedusaContainer, partner: PartnerRow, items: { brand: string | null; qty: number; price: number }[]) {
  const { rules } = await termsFor(container, partner)
  if (!rules.length) return
  const problems = checkBrandTerms(rules, items.map((i) => ({ brand: i.brand, sum: i.qty * i.price })))
  if (problems.length) throw new MedusaError(MedusaError.Types.INVALID_DATA, problems.map((p) => p.text).join(". "))
}
