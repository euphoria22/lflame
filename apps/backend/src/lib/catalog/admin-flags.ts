import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { updateProductsWorkflow } from "@medusajs/medusa/core-flows"
import { revalidateCatalog } from "../brands/admin"
import { applyNewFlag } from "./new-flag"
import { applyPromoAttributes } from "./promo-attributes"
import { withoutTexts } from "../product-texts/fields"

/** Флажки товара для сайта, хранятся в metadata (синхронизация с МС их не трогает). */
/** no_discounts — не флажок в metadata, а поле товара Medusa «Скидки» (discountable): выключено — не действуют акции, промокоды и Club */
export const FLAGS = ["preorder", "is_new", "pinned", "outlet", "no_loyalty", "no_discounts"] as const
export type Flag = (typeof FLAGS)[number]

export type SiteProductRow = {
  id: string; title: string; handle: string; thumbnail: string | null; status: string
  brand: string | null; category: string | null; created_at: string
  flags: Record<Flag, boolean>
  /** Есть текст о товаре: описание или текст без подписи в характеристиках (на сайте он идёт в «Описание») */
  has_description: boolean
  images: number
}

type Raw = {
  id: string; title: string; handle: string; thumbnail?: string | null; status: string; created_at: string | Date
  description?: string | null; images?: { id: string }[] | null
  metadata?: Record<string, unknown> | null; brand?: { name?: string | null } | null; categories?: { name?: string | null }[] | null
  discountable?: boolean | null
}

const flagsOf = (m: Record<string, unknown>, discountable: boolean | null | undefined): Record<Flag, boolean> => ({
  preorder: Boolean(m.preorder), is_new: m.is_new === true, pinned: m.pinned === true, outlet: Boolean(m.outlet), no_loyalty: Boolean(m.no_loyalty),
  no_discounts: discountable === false,
})

/** Строка характеристик без подписи «Ключ:» и без процентов — это текст о товаре (как на сайте). */
const specsHaveText = (v: unknown) =>
  typeof v === "string" && v.split("\n").some((l) => l.trim() && !/^[^:]{1,40}:\s*.+$/.test(l.trim()) && !/\d\s*%/.test(l))

/** Все товары с флажками — для страницы массовой правки (фильтры и сортировка — в админке). */
export async function listSiteProducts(container: MedusaContainer): Promise<SiteProductRow[]> {
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: ["id", "title", "handle", "thumbnail", "status", "created_at", "metadata", "discountable", "description", "images.id", "brand.name", "categories.name"],
    pagination: { take: 100000 },
  })
  return (data as unknown as Raw[]).map((p) => ({
    id: p.id, title: p.title, handle: p.handle, thumbnail: p.thumbnail ?? null, status: p.status,
    brand: p.brand?.name ?? null, category: p.categories?.[0]?.name ?? null,
    created_at: new Date(p.created_at).toISOString(),
    flags: flagsOf(p.metadata ?? {}, p.discountable),
    has_description: Boolean(p.description?.trim()) || specsHaveText(p.metadata?.old_site_specs),
    images: p.images?.length ?? 0,
  }))
}

/** Включить или выключить флажки у выбранных товаров. Остальные данные товара не меняются. */
export async function setFlags(container: MedusaContainer, ids: string[], set: Partial<Record<Flag, boolean>>): Promise<number> {
  const patch = Object.fromEntries(Object.entries(set).filter(([k, v]) => (FLAGS as readonly string[]).includes(k) && typeof v === "boolean"))
  if (!ids.length || !Object.keys(patch).length) return 0
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  let done = 0
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await query.graph({ entity: "product", fields: ["id", "metadata"], filters: { id: ids.slice(i, i + 100) } })
    const { no_discounts: noDiscounts, ...metaPatch } = patch
    const products = (data as { id: string; metadata: Record<string, unknown> | null }[]).map((p) => {
      const { is_new: isNew, ...rest } = metaPatch as Record<string, boolean>
      const meta: Record<string, unknown> = { ...withoutTexts(p.metadata), ...rest }
      // «Новинка» — 45 дней с момента отметки (new-flag.ts)
      if (typeof isNew === "boolean") applyNewFlag(meta, isNew)
      // Сняли предзаказ — дата больше не нужна
      if (patch.preorder === false) meta.preorder_date = null
      // Массовая отметка предзаказа — на все размеры
      if (typeof patch.preorder === "boolean") meta.preorder_sizes = null
      return { id: p.id, metadata: meta, ...(typeof noDiscounts === "boolean" ? { discountable: !noDiscounts } : {}) }
    })
    if (products.length) await updateProductsWorkflow(container).run({ input: { products } })
    done += products.length
  }
  await applyPromoAttributes(container, ids).catch(() => null)
  await revalidateCatalog()
  return done
}
