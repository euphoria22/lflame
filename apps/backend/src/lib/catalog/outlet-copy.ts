import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys, ProductStatus } from "@medusajs/framework/utils"
import { updateProductsWorkflow } from "@medusajs/medusa/core-flows"
import { revalidateCatalog } from "../brands/admin"
import { applyPromoAttributes } from "./promo-attributes"

/**
 * Outlet-карточка из обычной (ТЗ, п. 2.3): бракованная вещь заведена в МойСклад отдельным товаром
 * («Пуховик X — Outlet», один размер) — на сайте это своя карточка. Кнопка «Скопировать с обычной карточки»
 * переносит то, что ведёт сайт: фото, описание, характеристики, утеплённость, — и ставит отметку Outlet.
 * Свои фото Outlet-карточки (например, фото дефекта) остаются после скопированных.
 * Название, бренд, категория, цена и остаток — по-прежнему из МойСклад.
 */
type Row = {
  id: string; handle: string; title: string; status: string; description?: string | null; thumbnail?: string | null
  metadata?: Record<string, unknown> | null; images?: { url: string; rank?: number | null }[] | null
}

const COPY_META = ["old_site_specs", "warmth"] as const

export async function copyToOutlet(container: MedusaContainer, targetId: string, sourceId: string): Promise<{ images: number; title: string }> {
  if (targetId === sourceId) throw new Error("Выберите другую карточку — это та же самая")
  const query = container.resolve(ContainerRegistrationKeys.QUERY)
  const { data } = await query.graph({
    entity: "product",
    fields: ["id", "handle", "title", "status", "description", "thumbnail", "metadata", "images.url", "images.rank"],
    filters: { id: [targetId, sourceId] },
  })
  const rows = data as Row[]
  const target = rows.find((r) => r.id === targetId)
  const source = rows.find((r) => r.id === sourceId)
  if (!target || !source) throw new Error("Товар не найден")
  const urls = (r: Row) => [...(r.images ?? [])].sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0)).map((i) => i.url)
  const fromSource = urls(source)
  const own = urls(target).filter((u) => !fromSource.includes(u))
  const images = [...fromSource, ...own]
  const meta: Record<string, unknown> = { ...(target.metadata ?? {}) }
  for (const k of COPY_META) if (source.metadata?.[k] !== undefined && source.metadata?.[k] !== null) meta[k] = source.metadata[k]
  meta.outlet = true
  // Ссылка между карточками: на Outlet — «Есть без дефекта», на обычной — «Есть с дефектом, дешевле»
  meta.outlet_of = source.handle
  await updateProductsWorkflow(container).run({
    input: {
      products: [{
        id: target.id,
        description: source.description ?? target.description ?? undefined,
        images: images.map((url) => ({ url })),
        thumbnail: images[0] ?? target.thumbnail ?? undefined,
        metadata: meta,
        // Товар без фото создаётся черновиком (п. 2.3) — с фото публикуем
        ...(images.length && target.status === ProductStatus.DRAFT ? { status: ProductStatus.PUBLISHED } : {}),
      }],
    },
  })
  await applyPromoAttributes(container, [target.id]).catch(() => null)
  await revalidateCatalog().catch(() => null)
  return { images: fromSource.length, title: source.title }
}
