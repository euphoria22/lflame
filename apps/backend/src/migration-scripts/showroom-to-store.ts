import { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/**
 * «Шоурум» → «магазин» в текстах брендов и категорий, уже записанных в базу (так называем точку в Омске).
 * Выполняется один раз при `medusa db:migrate`.
 */
const FORMS: [string, string][] = [
  ["шоурумом", "магазином"], ["шоурума", "магазина"], ["шоуруме", "магазине"], ["шоуруму", "магазину"],
  ["шоурум", "магазин"], ["Шоурум", "Магазин"],
]
const fix = (col: string) => FORMS.reduce((sql, [a, b]) => `replace(${sql}, '${a}', '${b}')`, col)

export default async function showroomToStore({ container }: { container: MedusaContainer }) {
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER)
  const pg = container.resolve(ContainerRegistrationKeys.PG_CONNECTION)
  const cols = ["seo_text", "description", "short_description", "seo_title", "seo_description"]
  const brands = await pg.raw(
    `update brand set ${cols.map((c) => `${c} = ${fix(c)}`).join(", ")} where concat(${cols.join(", ")}) ilike '%шоурум%'`,
  )
  const cats = await pg.raw(
    `update product_category set description = ${fix("description")}, metadata = (${fix("metadata::text")})::jsonb
     where concat(description, metadata::text) ilike '%шоурум%'`,
  )
  logger.info(`«Шоурум» → «магазин»: брендов ${brands.rowCount ?? 0}, категорий ${cats.rowCount ?? 0}`)
}
