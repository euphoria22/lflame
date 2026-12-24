import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"

import { CatalogListing, SearchParams } from "@/components/catalog-listing"
import { getCatalog, getShopOptions, getTaxonomy } from "./catalog"
import { COLOR_LANDINGS, colorBySlug, colorLinkLabel, colorTitle } from "./color-landing"
import { formatPrice, plural } from "./format"
import { hasFilterParams, LANDING_MIN_ITEMS, pageMissing, parseFilters, scopeItems, subtypes, ListingScope } from "./listing"
import { listingHref } from "./listing-href"
import { genderAdjective, GENDERS, GenderSlug, genderInfo, routes } from "./routes"
import { pageMeta } from "./seo"
import { SITE_NAME } from "./site"
import type { CatalogItem } from "./types"

/**
 * Страницы каталога по схеме адресов ТЗ (п. 6.1, 7.2): раздел, категория, категория + бренд,
 * бренд, бренд + раздел, новинки, распродажа. Шаблоны мета-тегов — п. 7.5,
 * индексация посадочных — п. 7.3 (не меньше LANDING_MIN_ITEMS товаров, без параметров фильтра).
 */

type Ctx = {
  scope: ListingScope
  basePath: string
  h1: string
  /** Заголовок для поиска; несколько вариантов — от полного к короткому, берётся первый, что помещается без обрезки */
  title: string | string[]
  description: string
  crumbs: { name: string; href: string }[]
  chips?: { label: string; href: string; active?: boolean }[]
  /** Переключатель разделов в верху фильтра (обратная связь 08.11.2026) */
  genderLinks?: { label: string; href: string; active?: boolean }[]
  intro?: string | null
  seoText?: string | null
  /** Логотип бренда картинкой (загружается в админке, раздел «Бренды») */
  logo?: string | null
  showBrandFilter?: boolean
  related?: { title: string; links: { label: string; href: string }[] }
}

/** Первое русское написание бренда: «Стон Айленд, Стоун Айленд» → «Стон Айленд» */
const ruNames = (b: { name_ru?: string | null }) => (b.name_ru ?? "").split(",").map((x) => x.trim()).filter(Boolean)
const ruName = (b: { name_ru?: string | null }) => ruNames(b)[0] ?? null

/** Абзац в конце текста о бренде: как бренд ищут по-русски и где купить — обычным предложением */
function brandWhere(b: { name: string; name_ru?: string | null }): string {
  const ru = ruNames(b).map((x) => `«${x}»`)
  const also = ru.length ? ` — его ещё ищут как ${ru.length > 1 ? `${ru.slice(0, -1).join(", ")} и ${ru.at(-1)}` : ru[0]} —` : ""
  return `Оригинальный ${b.name}${also} можно купить в магазине ${SITE_NAME} в Омске или заказать с доставкой по России.`
}

function describe(h1: string, items: CatalogItem[], ru?: string | null): string {
  const min = items.length ? Math.min(...items.map((i) => i.price)) : 0
  const count = items.length
  return `${h1}${ru ? ` (${ru})` : ""} — оригинал в ${SITE_NAME}: магазин в Омске и доставка по России. ${count} ${plural(count, ["модель", "модели", "моделей"])}${min ? ` по цене от ${formatPrice(min)}` : ""}, оплата частями.`
}

function brandChips(items: CatalogItem[], href: (brand: string) => string, activeBrand?: string) {
  const counts = new Map<string, { name: string; count: number }>()
  for (const i of items) {
    if (!i.brand) continue
    const c = counts.get(i.brand.handle) ?? { name: i.brand.name, count: 0 }
    c.count++
    counts.set(i.brand.handle, c)
  }
  return [...counts.entries()]
    .filter(([, v]) => v.count >= LANDING_MIN_ITEMS)
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 16)
    .map(([handle, v]) => ({ label: v.name, href: href(handle), active: handle === activeBrand }))
}

/** Ссылки на подразделы — только если раздел действительно делится (подразделов с товарами не меньше двух) */
function typeChips(items: CatalogItem[], g: GenderSlug, category: string, active?: string) {
  const list = subtypes(items, category)
  if (list.length < 2 && !active) return []
  return list.map((t) => ({ label: t.name, href: routes.categoryType(g, category, t.slug), active: t.slug === active }))
}

function categoryChips(items: CatalogItem[], href: (cat: string) => string, active?: string) {
  const counts = new Map<string, { name: string; count: number }>()
  for (const i of items) {
    if (!i.category) continue
    const c = counts.get(i.category.handle) ?? { name: i.category.name, count: 0 }
    c.count++
    counts.set(i.category.handle, c)
  }
  return [...counts.entries()]
    .sort((a, b) => b[1].count - a[1].count)
    .map(([handle, v]) => ({ label: v.name, href: href(handle), active: handle === active }))
}

/** Ссылки на цвета категории, где товаров достаточно для отдельной страницы. */
function colorLinks(items: CatalogItem[], g: GenderSlug, category: string, active?: string): Ctx["related"] {
  const counts = new Map<string, number>()
  for (const i of items) if (i.color) counts.set(i.color, (counts.get(i.color) ?? 0) + 1)
  const links = COLOR_LANDINGS
    .filter((c) => (counts.get(c.code) ?? 0) >= LANDING_MIN_ITEMS && c.slug !== active)
    .sort((a, b) => (counts.get(b.code) ?? 0) - (counts.get(a.code) ?? 0))
    .map((c) => ({ label: colorLinkLabel(c, category), href: routes.categoryColor(g, category, c.slug) }))
  return { title: "По цвету", links }
}

async function resolve(kind: string, p: Record<string, string>): Promise<Ctx | null> {
  const [items, taxonomy] = await Promise.all([getCatalog(), getTaxonomy()])
  const g = p.gender ? genderInfo(p.gender) : undefined
  if (p.gender && !g) return null
  const cat = p.category ? taxonomy.categories.find((c) => c.handle === p.category) : undefined
  if (p.category && !cat) return null
  const brand = p.brand ? taxonomy.brands.find((b) => b.handle === p.brand) : undefined
  // Третья часть адреса /men/<раздел>/<…> — бренд или подраздел (худи, свитшоты, пуховики…)
  // «мужские» / «мужская» (обувь) — по роду раздела
  const adj = g && cat ? genderAdjective(g, cat.handle) : ""
  const type = p.brand && !brand && cat ? subtypes(items, cat.handle).find((t) => t.slug === p.brand) : undefined
  if (p.brand && !brand && !(kind === "categoryBrand" && type)) return null

  switch (kind) {
    case "gender": {
      const scope = { gender: g!.slug }
      const scoped = scopeItems(items, scope)
      return {
        scope, basePath: routes.gender(g!.slug), h1: g!.name,
        title: `${g!.name === "Мужское" ? "Мужская" : "Женская"} одежда, обувь и аксессуары — купить`,
        description: describe(`${g!.name === "Мужское" ? "Мужская" : "Женская"} одежда`, scoped),
        crumbs: [{ name: g!.name, href: routes.gender(g!.slug) }],
        // Категории выбираются в фильтре; сверху — популярные бренды раздела (обратная связь 08.11.2026)
        chips: brandChips(scoped, (b) => routes.brandGender(b, g!.slug)),
        genderLinks: GENDERS.map((x) => ({ label: x.name, href: routes.gender(x.slug), active: x.slug === g!.slug })),
      }
    }
    case "category": {
      const scope = { gender: g!.slug, category: cat!.handle }
      const scoped = scopeItems(items, scope)
      const h1 = `${cat!.name} ${adj}`
      return {
        scope, basePath: routes.category(g!.slug, cat!.handle), h1,
        title: [cat!.seo_title ?? `${cat!.name} ${g!.forWhom} — купить в интернет-магазине`, `${cat!.name} ${g!.forWhom} — купить`, `${cat!.name} ${g!.forWhom}`],
        description: cat!.seo_description ?? describe(h1, scoped),
        crumbs: [{ name: g!.name, href: routes.gender(g!.slug) }, { name: cat!.name, href: routes.category(g!.slug, cat!.handle) }],
        // Сначала подразделы (если раздел поделён), затем популярные бренды
        chips: [...typeChips(scoped, g!.slug, cat!.handle), ...brandChips(scoped, (b) => routes.categoryBrand(g!.slug, cat!.handle, b))],
        genderLinks: GENDERS.map((x) => ({ label: x.name, href: listingHref(items, x.slug, { category: cat!.handle }), active: x.slug === g!.slug })),
        intro: cat!.description, seoText: cat!.seo_text,
        related: colorLinks(scoped, g!.slug, cat!.handle),
      }
    }
    case "categoryColor": {
      const color = colorBySlug(p.color ?? "")
      if (!color) return null
      const scope = { gender: g!.slug, category: cat!.handle, color: color.code }
      const scoped = scopeItems(items, scope)
      // Нет товаров этого цвета — страницы нет (пустая посадочная хуже 404)
      if (!scoped.length) return null
      const h1 = colorTitle(color, cat!.handle, cat!.name, adj)
      const parent = scopeItems(items, { gender: g!.slug, category: cat!.handle })
      return {
        scope, basePath: routes.categoryColor(g!.slug, cat!.handle, color.slug), h1,
        title: [`${h1} — купить оригинал`, h1],
        description: describe(h1, scoped),
        crumbs: [
          { name: g!.name, href: routes.gender(g!.slug) },
          { name: cat!.name, href: routes.category(g!.slug, cat!.handle) },
          { name: colorLinkLabel(color, cat!.handle), href: routes.categoryColor(g!.slug, cat!.handle, color.slug) },
        ],
        chips: brandChips(scoped, (b) => routes.categoryBrand(g!.slug, cat!.handle, b)),
        genderLinks: GENDERS.map((x) => ({ label: x.name, href: listingHref(items, x.slug, { category: cat!.handle, color: color.code }), active: x.slug === g!.slug })),
        related: colorLinks(parent, g!.slug, cat!.handle, color.slug),
      }
    }
    case "categoryBrand": {
      if (type) {
        const scope = { gender: g!.slug, category: cat!.handle, type: type.slug }
        const scoped = scopeItems(items, scope)
        if (!scoped.length) return null
        const parent = scopeItems(items, { gender: g!.slug, category: cat!.handle })
        const h1 = `${type.name} ${adj}`
        return {
          scope, basePath: routes.categoryType(g!.slug, cat!.handle, type.slug), h1,
          title: [`${type.name} ${g!.forWhom} — купить оригинал в интернет-магазине`, `${type.name} ${g!.forWhom} — купить оригинал`, `${type.name} ${g!.forWhom}`],
          description: describe(h1, scoped),
          crumbs: [
            { name: g!.name, href: routes.gender(g!.slug) },
            { name: cat!.name, href: routes.category(g!.slug, cat!.handle) },
            { name: type.name, href: routes.categoryType(g!.slug, cat!.handle, type.slug) },
          ],
          chips: [{ label: `Все: ${cat!.name.toLowerCase()}`, href: routes.category(g!.slug, cat!.handle) }, ...typeChips(parent, g!.slug, cat!.handle, type.slug)],
          genderLinks: GENDERS.map((x) => ({ label: x.name, href: listingHref(items, x.slug, { category: cat!.handle, type: type.slug }), active: x.slug === g!.slug })),
        }
      }
      const scope = { gender: g!.slug, category: cat!.handle, brand: brand!.handle }
      const scoped = scopeItems(items, scope)
      // Товары этого бренда в разделе кончились — страницы нет, временно в раздел (ТЗ, п. 7.9)
      if (!scoped.length) return null
      const h1 = `${cat!.name} ${brand!.name}`
      const parent = scopeItems(items, { gender: g!.slug, category: cat!.handle })
      return {
        scope, basePath: routes.categoryBrand(g!.slug, cat!.handle, brand!.handle), h1,
        title: [`${cat!.name} ${brand!.name} ${adj} — купить оригинал`, `${cat!.name} ${brand!.name} ${adj}`],
        description: describe(`${h1} ${adj}`, scoped),
        crumbs: [
          { name: g!.name, href: routes.gender(g!.slug) },
          { name: cat!.name, href: routes.category(g!.slug, cat!.handle) },
          { name: brand!.name, href: routes.categoryBrand(g!.slug, cat!.handle, brand!.handle) },
        ],
        chips: brandChips(parent, (b) => routes.categoryBrand(g!.slug, cat!.handle, b), brand!.handle),
        genderLinks: GENDERS.map((x) => ({ label: x.name, href: listingHref(items, x.slug, { category: cat!.handle, brand: brand!.handle }), active: x.slug === g!.slug })),
        showBrandFilter: false,
      }
    }
    case "brand": {
      const scope = { brand: brand!.handle }
      const scoped = scopeItems(items, scope)
      return {
        scope, basePath: routes.brand(brand!.handle), h1: brand!.name,
        title: [brand!.seo_title ?? `${brand!.name} — одежда и обувь, купить`, `${brand!.name} — одежда и обувь, купить`],
        description: brand!.seo_description ?? describe(brand!.name, scoped, ruName(brand!)),
        crumbs: [{ name: "Бренды", href: routes.brands() }, { name: brand!.name, href: routes.brand(brand!.handle) }],
        genderLinks: [
          { label: "Все", href: routes.brand(brand!.handle), active: true },
          ...GENDERS.filter((x) => scopeItems(scoped, { gender: x.slug }).length).map((x) => ({ label: x.name, href: routes.brandGender(brand!.handle, x.slug) })),
        ],
        intro: brand!.short_description, seoText: [brand!.seo_text ?? brand!.description, brandWhere(brand!)].filter(Boolean).join("\n\n"), logo: brand!.logo_url,
        showBrandFilter: false,
      }
    }
    case "brandGender": {
      const scope = { brand: brand!.handle, gender: g!.slug }
      const scoped = scopeItems(items, scope)
      const h1 = `${brand!.name} ${g!.forWhom}`
      return {
        scope, basePath: routes.brandGender(brand!.handle, g!.slug), h1,
        title: `${brand!.name} ${g!.forWhom} — купить`,
        description: describe(h1, scoped),
        crumbs: [
          { name: "Бренды", href: routes.brands() },
          { name: brand!.name, href: routes.brand(brand!.handle) },
          { name: g!.name, href: routes.brandGender(brand!.handle, g!.slug) },
        ],
        chips: categoryChips(scoped, (c) => routes.categoryBrand(g!.slug, c, brand!.handle)),
        genderLinks: [
          { label: "Все", href: routes.brand(brand!.handle) },
          ...GENDERS.filter((x) => x.slug === g!.slug || scopeItems(items, { brand: brand!.handle, gender: x.slug }).length).map((x) => ({ label: x.name, href: routes.brandGender(brand!.handle, x.slug), active: x.slug === g!.slug })),
        ],
        logo: brand!.logo_url,
        showBrandFilter: false,
      }
    }
    case "new":
    case "outlet": {
      const isOutlet = kind === "outlet"
      const scope = { gender: g?.slug, onlyNew: !isOutlet, onlyOutlet: isOutlet }
      const scoped = scopeItems(items, scope)
      const base = isOutlet ? "Outlet" : "Новинки"
      const link = (x?: GenderSlug) => (isOutlet ? routes.outlet(x) : routes.newIn(x))
      const h1 = g ? `${base}: ${g.name.toLowerCase()}` : base
      return {
        scope, basePath: link(g?.slug), h1,
        title: isOutlet
          ? [`${h1} — оригинальные вещи с небольшими дефектами по сниженной цене`, `${h1} — вещи с небольшими дефектами по сниженной цене`, `${h1} — вещи с небольшими дефектами`]
          : `${h1} — новые поступления`,
        description: describe(h1, scoped),
        ...(isOutlet ? { intro: "Оригинальные вещи с небольшими дефектами — затяжкой, следами примерки, повреждённой упаковкой — по сниженной цене. Что именно с вещью, написано в её карточке." } : {}),
        crumbs: [
          { name: base, href: link() },
          ...(g ? [{ name: g.name, href: link(g.slug) }] : []),
        ],
        genderLinks: [
          { label: "Все", href: link(), active: !g },
          ...GENDERS.filter((x) => x.slug === g?.slug || scopeItems(items, { ...scope, gender: x.slug }).length).map((x) => ({ label: x.name, href: link(x.slug), active: x.slug === g?.slug })),
        ],
      }
    }
  }
  return null
}

export type ListingKind = "gender" | "category" | "categoryColor" | "categoryBrand" | "brand" | "brandGender" | "new" | "outlet"

type RouteProps = { params: Promise<Record<string, string>>; searchParams: Promise<SearchParams> }

/** Фабрика страницы: default + generateMetadata для одного вида листинга. */
export function listingPage(kind: ListingKind, fixed: Record<string, string> = {}) {
  async function load(params: Promise<Record<string, string>>) {
    const p = { ...(await params), ...fixed }
    return resolve(kind, p)
  }

  async function generateMetadata({ params, searchParams }: RouteProps): Promise<Metadata> {
    const ctx = await load(params)
    if (!ctx) return {}
    const filters = parseFilters(await searchParams)
    const count = scopeItems(await getCatalog(), ctx.scope).length
    return pageMeta({
      title: ctx.title,
      description: ctx.description,
      path: ctx.basePath,
      page: filters.page,
      index: !hasFilterParams(filters) && count >= LANDING_MIN_ITEMS,
    })
  }

  async function Page({ params, searchParams }: RouteProps) {
    const ctx = await load(params)
    if (!ctx) {
      // Посадочная «раздел + цвет» или «раздел + бренд» без товаров (кончились) — временно в сам раздел:
      // страница вернётся с поступлением, а поисковик не выкинет адрес, как при 404
      const p = { ...(await params), ...fixed }
      // Только для настоящего цвета или бренда — выдуманный адрес остаётся 404 (ТЗ, п. 7.9)
      const [tx, items] = await Promise.all([getTaxonomy(), getCatalog()])
      const known = kind === "categoryColor"
        ? Boolean(colorBySlug(p.color ?? ""))
        : kind === "categoryBrand" && (tx.brands.some((b) => b.handle === p.brand) || subtypes(items, p.category).some((t) => t.slug === p.brand))
      if (known && p.gender && genderInfo(p.gender) && tx.categories.some((c) => c.handle === p.category)) {
        redirect(listingHref(items, p.gender as GenderSlug, { category: p.category }))
      }
      notFound()
    }
    // Outlet выключен в «Настройках сайта» — раздела нет
    if (kind === "outlet" && !(await getShopOptions()).features.outlet) notFound()
    return <CatalogListing {...ctx} searchParams={searchParams} />
  }

  return { generateMetadata, Page }
}

/**
 * Есть ли у списка страница ?page=N (ТЗ, п. 7.4). Решает proxy.ts до начала ответа: сама страница узнаёт номер,
 * когда шапка сайта уже отправлена с кодом 200, и настоящий 404 отдать не может. Не список — true (пусть решает страница).
 */
export async function listingPageExists(path: string, sp: SearchParams): Promise<boolean> {
  const [a, b, c, d, ...rest] = path.split("/").filter(Boolean)
  if (rest.length) return true
  const filters = parseFilters(sp)
  const kinds: [boolean, ListingKind | null, Record<string, string>][] = [
    [a === "search" && !b, null, {}],
    [Boolean(genderInfo(a)) && !b, "gender", { gender: a }],
    [Boolean(genderInfo(a)) && !c, "category", { gender: a, category: b }],
    [Boolean(genderInfo(a)) && c === "color" && Boolean(d), "categoryColor", { gender: a, category: b, color: d }],
    [Boolean(genderInfo(a)) && !d, "categoryBrand", { gender: a, category: b, brand: c }],
    [a === "brands" && Boolean(b) && !c, "brand", { brand: b }],
    [a === "brands" && Boolean(c) && !d, "brandGender", { brand: b, gender: c }],
    [(a === "new" || a === "outlet") && !c, a as ListingKind, b ? { gender: b } : {}],
  ]
  const hit = kinds.find(([ok]) => ok)
  if (!hit) return true
  const q = String(sp.q ?? "").trim().slice(0, 100)
  const scope = hit[1] ? (await resolve(hit[1], hit[2]))?.scope : q ? { q } : null
  return !scope || !pageMissing(await getCatalog(), scope, filters)
}

/** Все посадочные страницы с товарами: для generateStaticParams и sitemap (п. 7.8). */
export async function listingPaths(): Promise<{ path: string; count: number }[]> {
  const [items, taxonomy] = await Promise.all([getCatalog(), getTaxonomy()])
  const out: { path: string; count: number }[] = []
  const add = (path: string, scope: ListingScope) => out.push({ path, count: scopeItems(items, scope).length })
  for (const g of GENDERS) {
    add(routes.gender(g.slug), { gender: g.slug })
    add(routes.newIn(g.slug), { gender: g.slug, onlyNew: true })
    add(routes.outlet(g.slug), { gender: g.slug, onlyOutlet: true })
    for (const c of taxonomy.categories) {
      add(routes.category(g.slug, c.handle), { gender: g.slug, category: c.handle })
      for (const b of taxonomy.brands) {
        add(routes.categoryBrand(g.slug, c.handle, b.handle), { gender: g.slug, category: c.handle, brand: b.handle })
      }
      for (const t of subtypes(items, c.handle)) add(routes.categoryType(g.slug, c.handle, t.slug), { gender: g.slug, category: c.handle, type: t.slug })
      for (const col of COLOR_LANDINGS) {
        add(routes.categoryColor(g.slug, c.handle, col.slug), { gender: g.slug, category: c.handle, color: col.code })
      }
    }
    for (const b of taxonomy.brands) add(routes.brandGender(b.handle, g.slug), { gender: g.slug, brand: b.handle })
  }
  for (const b of taxonomy.brands) add(routes.brand(b.handle), { brand: b.handle })
  add(routes.newIn(), { onlyNew: true })
  add(routes.outlet(), { onlyOutlet: true })
  return out.filter((x) => x.count > 0)
}

export type { GenderSlug }

/** Параметры для generateStaticParams: только страницы с товарами (п. 7.3). */
export async function staticParams(pattern: RegExp, names: string[]): Promise<Record<string, string>[]> {
  const paths = await listingPaths()
  const params = paths
    .map((p) => p.path.match(pattern))
    .filter((m): m is RegExpMatchArray => Boolean(m))
    .map((m) => Object.fromEntries(names.map((n, i) => [n, m[i + 1]])))
  // Пустой каталог (первый запуск сервера): Next.js требует хотя бы один адрес — заглушка отдаёт 404
  return params.length ? params : [Object.fromEntries(names.map((n) => [n, "_"]))]
}
