import { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/**
 * Порог бесплатной доставки в текстах категорий и брендов: 12 000 → 20 000 ₽, как в настройках магазина (ТЗ, п. 8.4).
 * Меняются только фразы о бесплатной доставке; обычный и неразрывный пробел — оба варианта.
 * Выполняется один раз при `medusa db:migrate`.
 */
const SP = "[ \u00a0\u202f]"
const fix = (col: string) =>
  `regexp_replace(regexp_replace(${col}, '(бесплатн[а-яё]*[^.\\\\]{0,60}от${SP})12(${SP})000', '\\120\\2000', 'gi'), '(от${SP})12(${SP})000(${SP}₽${SP}*[—–-]{0,1}${SP}*бесплатн)', '\\120\\2000\\3', 'gi')`

export default async function freeShippingTexts({ container }: { container: MedusaContainer }) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const like = `~ '12${SP}000'`
  const cols = ["seo_text", "description", "short_description", "seo_description"]
  const brands = await pg.raw(`update brand set ${cols.map((c) => `${c} = ${fix(c)}`).join(", ")} where concat(${cols.join(", ")}) ${like}`)
  const cats = await pg.raw(
    `update product_category set description = ${fix("description")}, metadata = (${fix("metadata::text")})::jsonb where concat(description, metadata::text) ${like}`,
  )
  logger.info(`Порог бесплатной доставки 20 000 ₽ в текстах: брендов ${brands.rowCount ?? 0}, категорий ${cats.rowCount ?? 0}`)
}
