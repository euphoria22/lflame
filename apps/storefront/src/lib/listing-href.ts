import { colorByCode } from "./color-landing"
import { ListingScope, scopeItems } from "./listing"
import { GenderSlug, routes } from "./routes"
import type { CatalogItem } from "./types"

/**
 * Ссылка на раздел, где точно есть товары (ТЗ, п. 7.12): сначала самый точный — «раздел + цвет», подраздел
 * или «раздел + бренд», — если он пуст, то раздел, если пуст и он — «Мужское» / «Женское».
 * Так ссылки сайта и редиректы не ведут на пустые страницы и не дают двух переходов подряд.
 */
export function listingHref(items: CatalogItem[], g: GenderSlug, scope: Omit<ListingScope, "gender">): string {
  const has = (s: ListingScope) => scopeItems(items, { ...s, gender: g }).length > 0
  const { category, type, brand, color } = scope
  if (!category) return brand && has({ brand }) ? routes.brandGender(brand, g) : routes.gender(g)
  if (type && has({ category, type })) return routes.categoryType(g, category, type)
  if (brand && has({ category, brand })) return routes.categoryBrand(g, category, brand)
  const landing = colorByCode(color)
  if (landing && has({ category, color })) return routes.categoryColor(g, category, landing.slug)
  return has({ category }) ? routes.category(g, category) : routes.gender(g)
}
