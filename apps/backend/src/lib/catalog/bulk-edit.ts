import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { updateProductsWorkflow } from "@medusajs/medusa/core-flows"
import { revalidateCatalog } from "../brands/admin"
import { Flag, FLAGS, setFlags } from "./admin-flags"

/**
 * Массовое редактирование товаров таблицей (ТЗ, п. 9.7). Только поля, которыми владеет сайт (п. 2.3):
 * описание, характеристики, SEO-заголовок и описание, утеплённость, описание дефекта Outlet, флажки.
 * Название, цена, бренд, категория, вес — из МойСклад, здесь не меняются (синхронизация всё равно перезапишет).
 */

export const TEXT_FIELDS = {
  description: { max: 5000, label: "Описание" },
  specs: { max: 3000, label: "Характеристики" },
  seo_title: { max: 120, label: "SEO-заголовок" },
  seo_description: { max: 300, label: "SEO-описание" },
  outlet_note: { max: 300, label: "Дефект (Outlet)" },
} as const
export type TextField = keyof typeof TEXT_FIELDS

export type BulkRow = {
  id: string; title: string; handle: string; thumbnail: string | null; status: string; brand: string | null; category: string | null
  images: number; created_at: string
  description: string; specs: string; seo_title: string; seo_description: string; outlet_note: string; warmth: string | null
  flags: Record<Flag, boolean>
}

type Raw = {
  id: string; title: string; handle: string; thumbnail?: string | null; status: string; created_at: string | Date; description?: string | null
  discountable?: boolean | null; metadata?: Record<string, unknown> | null; images?: { id: string }[] | null
  brand?: { name?: string | null } | null; categories?: { name?: string | null }[] | null
}

const str = (v: unknown) => (typeof v === "string" ? v : "")

export async function listBulk(c: MedusaContainer): Promise<BulkRow[]> {
  const query = c.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: ["id", "title", "handle", "thumbnail", "status", "created_at", "description", "discountable", "metadata", "images.id", "brand.name", "categories.name"],
    pagination: { take: 100000, order: { created_at: "DESC" } },
  })
  return (data as unknown as Raw[]).map((p) => {
    const m = p.metadata ?? {}
    return {
      id: p.id, title: p.title, handle: p.handle, thumbnail: p.thumbnail ?? null, status: p.status, brand: p.brand?.name ?? null, category: p.categories?.[0]?.name ?? null,
      images: p.images?.length ?? 0, created_at: new Date(p.created_at).toISOString(),
      description: p.description ?? "", specs: str(m.old_site_specs), seo_title: str(m.seo_title), seo_description: str(m.seo_description), outlet_note: str(m.outlet_note),
      warmth: ["warm", "demi", "light"].includes(str(m.warmth)) ? str(m.warmth) : null,
      flags: {
        preorder: Boolean(m.preorder), is_new: m.is_new === true, pinned: m.pinned === true, outlet: Boolean(m.outlet), no_loyalty: Boolean(m.no_loyalty),
        no_discounts: p.discountable === false,
      },
    }
  })
}

export type Change = { id: string } & Partial<Record<TextField, string>> & { warmth?: string | null }

/** Проверка и нормализация правок; ошибка — с названием поля */
export function cleanChange(raw: Record<string, unknown>): Change {
  const id = str(raw.id)
  if (!/^prod_/.test(id)) throw new Error("Неверный товар")
  const out: Change = { id }
  for (const [k, def] of Object.entries(TEXT_FIELDS) as [TextField, { max: number; label: string }][]) {
    if (raw[k] === undefined) continue
    let v = String(raw[k] ?? "").replace(/\r/g, "")
    v = k === "specs" ? v.split("\n").map((l) => l.trim()).filter(Boolean).join("\n") : k === "description" ? v.trim() : v.replace(/\s+/g, " ").trim()
    if (v.length > def.max) throw new Error(`${def.label} — не длиннее ${def.max} символов`)
    out[k] = v
  }
  if (raw.warmth !== undefined) out.warmth = ["warm", "demi", "light"].includes(str(raw.warmth)) ? str(raw.warmth) : null
  return out
}

export async function applyBulk(c: MedusaContainer, rawChanges: Record<string, unknown>[], flags?: { ids?: unknown; set?: Partial<Record<Flag, boolean>> }) {
  const changes = rawChanges.map(cleanChange)
  if (changes.length > 2000) throw new Error("Слишком много товаров за раз")
  const query = c.resolve(ContainerRegistrationKeys.QUERY)
  let updated = 0
  for (let i = 0; i < changes.length; i += 100) {
    const part = changes.slice(i, i + 100)
    const { data } = await query.graph({ entity: "product", fields: ["id", "metadata"], filters: { id: part.map((x) => x.id) } })
    const meta = new Map((data as { id: string; metadata: Record<string, unknown> | null }[]).map((p) => [p.id, p.metadata ?? {}]))
    const products = part.filter((x) => meta.has(x.id)).map((x) => {
      const m: Record<string, unknown> = { ...meta.get(x.id) }
      if (x.specs !== undefined) m.old_site_specs = x.specs || null
      for (const k of ["seo_title", "seo_description", "outlet_note"] as const) if (x[k] !== undefined) m[k] = x[k] || null
      if (x.warmth !== undefined) m.warmth = x.warmth
      return { id: x.id, metadata: m, ...(x.description !== undefined ? { description: x.description || null } : {}) }
    })
    if (products.length) await updateProductsWorkflow(c).run({ input: { products } })
    updated += products.length
  }
  let flagged = 0
  const ids = Array.isArray(flags?.ids) ? (flags!.ids as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 2000) : []
  const set = Object.fromEntries(Object.entries(flags?.set ?? {}).filter(([k, v]) => (FLAGS as readonly string[]).includes(k) && typeof v === "boolean"))
  if (ids.length && Object.keys(set).length) flagged = await setFlags(c, ids, set)
  else if (updated) await revalidateCatalog()
  return { updated, flagged }
}
