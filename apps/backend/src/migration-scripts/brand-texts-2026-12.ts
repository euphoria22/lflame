import { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { BRAND_MODULE } from "../modules/brand"
import BrandModuleService from "../modules/brand/service"
import { revalidateCatalog } from "../lib/brands/admin"
import { BRAND_TEXTS } from "../lib/brands/texts-2026-12"

/**
 * Тексты 33 брендов от редактора (декабрь 2026): «О бренде», «Текст о бренде», заголовок и описание для поиска,
 * русские написания и другие написания (ТЗ, п. 7.11). Выполняется один раз при `medusa db:migrate`.
 * - Другие написания: добавляются к уже настроенным, ничего не удаляется (по ним МойСклад узнаёт бренд).
 * - Русские написания: сначала из текста редактора (первое видно на сайте), затем прежние, которых там нет.
 * - «Короткое описание» очищается: над каталогом иначе два вступления подряд (указание редактора).
 * Бренд ищется по адресу (cp-company) или по названию и написаниям без учёта точек и пробелов.
 */
const key = (s: string) => s.toLowerCase().replace(/ü/g, "u").replace(/[^a-z0-9]/g, "")
const slug = (s: string) => s.toLowerCase().replace(/ü/g, "u").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
const list = (s: string | null | undefined) => (s ?? "").split(",").map((x) => x.trim()).filter(Boolean)
const uniq = (xs: string[]) => [...new Map(xs.map((x) => [x.toLowerCase(), x])).values()]

export default async function brandTexts({ container }: { container: MedusaContainer }) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const svc = container.resolve<BrandModuleService>(BRAND_MODULE)
  const brands = await svc.listBrands({}, { take: 10000 })
  let done = 0
  for (const t of BRAND_TEXTS) {
    const keys = new Set([t.name, ...t.aliases].map(key))
    const b = brands.find((x) => x.handle === slug(t.name))
      ?? brands.find((x) => [x.name, ...(Array.isArray(x.aliases) ? (x.aliases as string[]) : [])].some((n) => keys.has(key(n))))
    if (!b) { logger.warn(`Тексты брендов: нет бренда «${t.name}» — пропущен`); continue }
    const old = Array.isArray(b.aliases) ? (b.aliases as string[]) : []
    const aliases = uniq([...old, ...t.aliases]).filter((a) => a.trim().toLowerCase() !== b.name.trim().toLowerCase())
    const nameRu = uniq([...list(t.name_ru), ...list((b as { name_ru?: string | null }).name_ru)]).join(", ")
    await svc.updateBrands({
      id: b.id,
      aliases: aliases as unknown as Record<string, unknown>,
      name_ru: nameRu || null,
      short_description: null,
      description: t.description,
      seo_text: t.seo_text,
      seo_title: t.seo_title,
      seo_description: t.seo_description,
    })
    done++
  }
  logger.info(`Тексты брендов: заполнено ${done} из ${BRAND_TEXTS.length}`)
  await revalidateCatalog()
}
