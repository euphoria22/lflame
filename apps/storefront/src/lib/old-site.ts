import type { CatalogItem, Taxonomy } from "./types"
import { listingHref } from "./listing-href"
import { routes, type GenderSlug } from "./routes"

/**
 * Переезд со старого сайта (Битрикс, laflamme.ru/catalog/…): куда вести старый адрес (ТЗ, п. 7.14).
 * Товар — по ссылке из поля МС «Ссылка на товар», иначе по названию в адресе (с поправкой на транслитерацию:
 * старый сайт писал «khudi», новый — «hudi»). Нет товара — категория с брендом из адреса, затем категория.
 * Нечёткое сходство не используется: оно путает цвета, и покупатель попал бы на чужой товар.
 */
export function slugKey(s: string): string {
  return s.toLowerCase().replace(/kh/g, "h").replace(/yeezy[-_]x[-_]gap/g, "yeezy-gap").replace(/[^a-z0-9]/g, "")
}

const OLD_CATEGORY: Record<string, string> = { cumki_i_ryukzaki: "sumki-i-ryukzaki", khudi_i_svitshoty: "hudi-i-svitshoty" }
const OLD_BRAND: Record<string, string> = { "yeezy-x-gap": "yeezy-gap", carhartt: "carhartt-wip" }

export function oldSiteTarget(path: string, items: CatalogItem[], taxonomy: Taxonomy): string {
  const parts = path.replace(/^\/+|\/+$/g, "").split("/").slice(1) // без «catalog»
  const cats = new Set(taxonomy.categories.map((c) => c.handle))
  // Только бренды, товары которых сейчас есть на сайте: пустая страница бренда хуже общего списка
  const present = new Set(items.filter((i) => i.in_stock).map((i) => i.brand?.handle).filter(Boolean))
  const brands = taxonomy.brands.map((b) => b.handle).filter((h) => present.has(h))
  // Фильтр «для кого» старого сайта: /catalog/filter/dlya_kogo-is-zhenskoe-…/apply — женский раздел
  const g: GenderSlug = /zhensk/.test(path) && !/muzhsk/.test(path) ? "women" : "men"
  if (!parts.length) return routes.gender(g)

  // Бренд: /catalog/brand-stone-island
  if (parts[0].startsWith("brand-")) {
    const slug = parts[0].slice("brand-".length)
    const handle = OLD_BRAND[slug] ?? slug
    return brands.includes(handle) ? routes.brand(handle) : routes.brands()
  }

  // Категория: /catalog/khudi_i_svitshoty
  const cat = OLD_CATEGORY[parts[0]] ?? parts[0].replace(/_/g, "-")
  const category = cats.has(cat) ? cat : null

  // Товар: /catalog/<категория>/product/<slug>
  if (parts[1] === "product" && parts[2]) {
    const full = `/catalog/${parts.join("/")}`
    const byField = items.find((i) => i.old_path && i.old_path.replace(/\/+$/, "") === full)
    if (byField) return routes.product(byField.handle)
    const key = slugKey(parts[2])
    const byName = items.find((i) => slugKey(i.handle) === key)
    if (byName) return routes.product(byName.handle)
    // Бренд из адреса — самый длинный совпавший, чтобы «calvin-klein-jeans» не стал «calvin-klein»
    const slug = `-${parts[2].replace(/_/g, "-")}-`
    const brand = brands.filter((b) => slug.includes(`-${b}-`) || slugKey(slug).includes(slugKey(b))).sort((a, b) => b.length - a.length)[0]
    if (category) return listingHref(items, g, { category, brand })
    return brand ? routes.brand(brand) : routes.gender(g)
  }
  return category ? listingHref(items, g, { category }) : routes.gender(g)
}

/**
 * Товара с таким адресом на сайте нет (удалён, скрыт или пересоздан под другим адресом): куда вести 301 (ТЗ, п. 7.6).
 * Адрес товара — «{тип}-{бренд}-{модель}-{цвет}»: бренд и тип берём из него. Цель — «пол + категория + бренд»,
 * где сейчас есть товары того же типа и бренда; иначе категория по типу; иначе страница бренда.
 * null — в адресе нет ни бренда, ни известного типа: настоящий 404.
 */
export function goneProductTarget(handle: string, all: CatalogItem[], taxonomy: Taxonomy): string | null {
  const h = handle.toLowerCase().replace(/[^a-z0-9-]/g, "")
  if (!h) return null
  // Только товары в наличии: редирект на пустую страницу бесполезен и дал бы второй переход
  const items = all.filter((i) => i.in_stock)
  const present = new Set(items.map((i) => i.brand?.handle).filter(Boolean))
  const brand = taxonomy.brands.map((b) => b.handle).filter((b) => present.has(b) && `-${h}-`.includes(`-${b}-`))
    .sort((a, b) => b.length - a.length)[0]
  // Тип товара — слова до бренда («shapka», «uteplennaya-kurtka»); без бренда — первое слово
  const type = brand ? h.slice(0, Math.max(0, `-${h}-`.indexOf(`-${brand}-`) - 1)) : h.split("-")[0]
  // Самая частая пара «пол + категория» среди похожих товаров
  const top = (list: CatalogItem[]) => {
    const n = new Map<string, number>()
    for (const i of list) if (i.category) {
      const k = `${i.gender === "women" ? "women" : "men"}|${i.category.handle}`
      n.set(k, (n.get(k) ?? 0) + 1)
    }
    const best = [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
    return best ? (best.split("|") as [GenderSlug, string]) : null
  }
  if (type) {
    const sameType = items.filter((i) => i.handle.startsWith(`${type}-`))
    const withBrand = brand ? top(sameType.filter((i) => i.brand?.handle === brand)) : null
    if (withBrand) return routes.categoryBrand(withBrand[0], withBrand[1], brand!)
    const cat = top(sameType)
    if (cat) {
      const has = brand && items.some((i) => i.brand?.handle === brand && i.category?.handle === cat[1] && (i.gender === "women" ? "women" : "men") === cat[0])
      return has ? routes.categoryBrand(cat[0], cat[1], brand!) : routes.category(cat[0], cat[1])
    }
  }
  return brand ? routes.brand(brand) : null
}
