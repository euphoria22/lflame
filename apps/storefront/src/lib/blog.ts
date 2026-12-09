import "server-only"
import { cacheLife, cacheTag } from "next/cache"

/** Кэш живёт сутки: свежими данные держат сбросы по событиям из Medusa и CMS и фоновое обновление раз в 10 минут.
 * Короткий срок давал подлагивания: по его истечении очередной посетитель ждал загрузку данных заново */
const DAY = 86400
const WEEK = 7 * 86400

/**
 * Блог: статьи из CMS Payload (ТЗ, п. 1.3, 6.1). Кэш сбрасывается тегом "blog" при публикации в CMS.
 * Ошибки CMS не кэшируются; страницы при недоступной CMS показывают пустой список.
 */
export const CMS_URL = (process.env.CMS_URL || "http://localhost:3001").replace(/\/+$/, "")

export type Media = { url: string; alt: string; width?: number; height?: number }
export type BlogCategory = { id: number | string; name: string; slug: string }
export type LexicalNode = {
  type: string
  tag?: string
  text?: string
  format?: number | string
  listType?: string
  url?: string
  fields?: { url?: string; newTab?: boolean; linkType?: string; doc?: unknown }
  value?: { url?: string; alt?: string; width?: number; height?: number; sizes?: Record<string, { url?: string }> }
  children?: LexicalNode[]
}
export type Post = {
  id: number | string
  title: string
  slug: string
  excerpt: string | null
  publishedAt: string | null
  category: BlogCategory | null
  cover: Media | null
  content: { root: LexicalNode } | null
  products: string[]
  seo: { title: string | null; description: string | null }
}

type RawMedia = { url?: string; alt?: string; width?: number; height?: number; sizes?: Record<string, { url?: string | null; width?: number; height?: number }> }
type RawPost = Omit<Post, "cover" | "category" | "products" | "seo"> & {
  cover?: RawMedia | null
  category?: BlogCategory | null
  products?: string | null
  seo?: { title?: string | null; description?: string | null } | null
}

export const absMedia = (url: string | undefined | null) => (!url ? null : url.startsWith("http") ? url : `${CMS_URL}${url}`)

function media(m: RawMedia | null | undefined, size: "card" | "large"): Media | null {
  const url = absMedia(m?.sizes?.[size]?.url || m?.url)
  return url ? { url, alt: m?.alt ?? "", width: m?.sizes?.[size]?.width ?? m?.width, height: m?.sizes?.[size]?.height ?? m?.height } : null
}

/** Адреса товаров: ссылки вида https://…/product/handle или просто handle. */
function handles(text: string | null | undefined): string[] {
  return (text ?? "")
    .split(/\s+/)
    .map((s) => s.trim().replace(/\/+$/, "").split("/product/").pop() ?? "")
    .map((s) => s.split(/[?#]/)[0])
    .filter((s) => /^[a-z0-9-]+$/.test(s))
    .slice(0, 12)
}

function toPost(p: RawPost, size: "card" | "large"): Post {
  return {
    id: p.id,
    title: p.title,
    slug: p.slug,
    excerpt: p.excerpt ?? null,
    publishedAt: p.publishedAt ?? null,
    category: p.category && typeof p.category === "object" ? { id: p.category.id, name: p.category.name, slug: p.category.slug } : null,
    cover: media(p.cover, size),
    content: p.content ?? null,
    products: handles(p.products),
    seo: { title: p.seo?.title ?? null, description: p.seo?.description ?? null },
  }
}

async function cms<T>(path: string): Promise<T> {
  const res = await fetch(`${CMS_URL}/api${path}`, { headers: { accept: "application/json" } })
  if (!res.ok) throw new Error(`CMS ${res.status} ${path}`)
  return res.json() as Promise<T>
}

const PUBLISHED = "where[_status][equals]=published"

export async function getPosts(): Promise<Post[]> {
  "use cache"
  cacheTag("blog")
  cacheLife({ stale: 60, revalidate: DAY, expire: WEEK })
  const { docs } = await cms<{ docs: RawPost[] }>(`/posts?${PUBLISHED}&sort=-publishedAt&limit=200&depth=1&select[content]=false`)
  return docs.map((d) => toPost(d, "card"))
}

export async function getPost(slug: string): Promise<Post | null> {
  "use cache"
  cacheTag("blog", `blog:${slug}`)
  cacheLife({ stale: 60, revalidate: DAY, expire: WEEK })
  const { docs } = await cms<{ docs: RawPost[] }>(`/posts?${PUBLISHED}&where[slug][equals]=${encodeURIComponent(slug)}&limit=1&depth=2`)
  return docs[0] ? toPost(docs[0], "large") : null
}

/** Без падения страницы, если CMS недоступна. */
export async function safePosts(): Promise<Post[]> {
  try {
    return await getPosts()
  } catch {
    return []
  }
}

export const postDate = (s: string | null) => (s ? new Date(s).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" }) : "")

/* ---------- Информационные страницы ---------- */

export type InfoPage = { title: string; slug: string; intro: string | null; content: { root: LexicalNode } | null; seo: { title: string | null; description: string | null } }

/** Страница из CMS (доставка, оплата, оферта…). Кэш сбрасывается тегом "pages" при сохранении в CMS. */
export async function getInfoPage(slug: string): Promise<InfoPage | null> {
  "use cache"
  cacheTag("pages", `page:${slug}`)
  cacheLife({ stale: 60, revalidate: DAY, expire: WEEK })
  const { docs } = await cms<{ docs: (InfoPage & { seo?: InfoPage["seo"] | null })[] }>(`/pages?where[slug][equals]=${encodeURIComponent(slug)}&limit=1&depth=1`)
  const d = docs[0]
  return d ? { title: d.title, slug: d.slug, intro: d.intro ?? null, content: d.content ?? null, seo: { title: d.seo?.title ?? null, description: d.seo?.description ?? null } } : null
}

/** Адреса всех страниц — для карты сайта. */
export async function listInfoPages(): Promise<string[]> {
  "use cache"
  cacheTag("pages")
  cacheLife({ stale: 60, revalidate: DAY, expire: WEEK })
  const { docs } = await cms<{ docs: { slug: string }[] }>(`/pages?limit=100&depth=0&select[slug]=true`)
  return docs.map((d) => d.slug)
}

/* ---------- Плашка с акциями над шапкой ---------- */

export type Announcement = { theme: "dark" | "sale" | "light"; items: { text: string; link: string | null; linkLabel: string | null }[] }

export async function getAnnouncement(): Promise<Announcement | null> {
  "use cache"
  cacheTag("announcement")
  cacheLife({ stale: 60, revalidate: DAY, expire: WEEK })
  const g = await cms<{ enabled?: boolean; theme?: Announcement["theme"]; items?: { text: string; link?: string | null; linkLabel?: string | null }[] }>("/globals/announcement?depth=0")
  const items = (g.items ?? []).filter((i) => i.text?.trim()).map((i) => ({ text: i.text.trim(), link: i.link?.trim() || null, linkLabel: i.linkLabel?.trim() || null }))
  return g.enabled && items.length ? { theme: g.theme ?? "dark", items } : null
}

export async function safeAnnouncement(): Promise<Announcement | null> {
  try {
    return await getAnnouncement()
  } catch {
    return null
  }
}

/* ---------- Главная: баннер-кампания ---------- */

export type HomeHero = {
  /** Видео (mp4/webm) или GIF поверх фото */
  video: { url: string; type: string } | null
  image: Media
  imageMobile: Media | null
  eyebrow: string | null
  title: string | null
  textColor: "light" | "dark"
  focus: "top" | "center" | "bottom"
  buttons: { label: string; link: string }[]
}

type RawHero = {
  enabled?: boolean; image?: RawMedia | null; video?: (RawMedia & { mimeType?: string }) | null; imageMobile?: RawMedia | null; eyebrow?: string | null; title?: string | null
  textColor?: "light" | "dark" | null; focus?: "top" | "center" | "bottom" | null; buttons?: { label: string; link: string }[] | null
}

/** Баннер первого экрана из CMS. null — выключен или нет фото (тогда на главной карточки разделов). */
export async function getHomeHero(): Promise<HomeHero | null> {
  "use cache"
  cacheTag("home")
  cacheLife({ stale: 60, revalidate: DAY, expire: WEEK })
  const g = await cms<{ hero?: RawHero }>("/globals/home?depth=1")
  const h = g.hero
  const image = media(h?.image, "large")
  const videoUrl = absMedia(h?.video?.url)
  if (!h?.enabled || !image) return null
  return {
    video: videoUrl ? { url: videoUrl, type: h?.video?.mimeType ?? "video/mp4" } : null,
    image,
    imageMobile: media(h.imageMobile, "card"),
    eyebrow: h.eyebrow?.trim() || null,
    title: h.title?.trim() || null,
    textColor: h.textColor === "dark" ? "dark" : "light",
    focus: h.focus === "top" || h.focus === "bottom" ? h.focus : "center",
    buttons: (h.buttons ?? []).filter((b) => b.label && b.link).slice(0, 3),
  }
}

export async function safeHomeHero(): Promise<HomeHero | null> {
  try {
    return await getHomeHero()
  } catch {
    return null
  }
}

/* ---------- Меню: плитки с фото ---------- */

export type MenuTileSetting = { category: string; label: string | null; image: string | null }
export type MenuSettings = { men: MenuTileSetting[]; women: MenuTileSetting[] }

type RawTile = { category?: string | null; label?: string | null; image?: RawMedia | null }

/** Плитки выпадающего меню из CMS. Пустой раздел — плитки по умолчанию. */
export async function getMenuSettings(): Promise<MenuSettings> {
  "use cache"
  cacheTag("menu")
  cacheLife({ stale: 60, revalidate: DAY, expire: WEEK })
  const g = await cms<{ men?: RawTile[] | null; women?: RawTile[] | null }>("/globals/menu?depth=1")
  const list = (x: RawTile[] | null | undefined) =>
    (x ?? []).filter((t) => t.category).slice(0, 3).map((t) => ({
      category: String(t.category),
      label: t.label?.trim() || null,
      image: media(t.image, "card")?.url ?? null,
    }))
  return { men: list(g.men), women: list(g.women) }
}

export async function safeMenuSettings(): Promise<MenuSettings> {
  try {
    return await getMenuSettings()
  } catch {
    return { men: [], women: [] }
  }
}

/* ---------- Таблицы размеров ---------- */

export type SizeChart = {
  title: string
  gender: "men" | "women" | "all"
  categories: string[]
  brands: string[]
  sections: { title: string | null; rows: string[][] }[]
  image: Media | null
  note: string | null
  order: number
}

type RawChart = {
  title: string; gender?: string | null; categories?: string[] | null; brands?: string | null
  sections?: { title?: string | null; table?: string | null }[] | null; image?: RawMedia | null; note?: string | null; order?: number | null
}

/** Ячейки — через Tab (вставка из Excel) или «;», строки — с новой строки. */
const parseTable = (t: string) =>
  t.split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim()).map((l) => l.split(l.includes("\t") ? "\t" : ";").map((c) => c.trim()))

export async function getSizeCharts(): Promise<SizeChart[]> {
  "use cache"
  cacheTag("size-charts")
  cacheLife({ stale: 60, revalidate: DAY, expire: WEEK })
  const d = await cms<{ docs: RawChart[] }>("/size-charts?limit=100&depth=1&sort=order")
  return d.docs.map((c) => ({
    title: c.title,
    gender: c.gender === "women" ? "women" : c.gender === "all" ? "all" : "men",
    categories: c.categories ?? [],
    brands: (c.brands ?? "").split(",").map((b) => b.trim().toLowerCase()).filter(Boolean),
    sections: (c.sections ?? []).filter((s) => s.table?.trim()).map((s) => ({ title: s.title?.trim() || null, rows: parseTable(s.table!) })),
    image: media(c.image, "large"),
    note: c.note?.trim() || null,
    order: c.order ?? 0,
  }))
}

/**
 * Таблица для товара: раздел (мужское / женское; «унисекс» — мужская), категория;
 * таблица конкретного бренда важнее общей. Нет подходящей — null (ссылки не будет).
 */
export async function sizeChartFor(p: { gender: string; category: string | null; brand: string | null }): Promise<SizeChart | null> {
  if (!p.category) return null
  const charts = await getSizeCharts().catch(() => [] as SizeChart[])
  const g = p.gender === "women" ? "women" : "men"
  const fit = charts.filter((c) => (c.gender === g || c.gender === "all") && c.categories.includes(p.category!))
  const brand = p.brand?.toLowerCase() ?? ""
  return fit.find((c) => brand && c.brands.includes(brand)) ?? fit.find((c) => !c.brands.length) ?? null
}

/* ---------- Страница «О магазине» ---------- */

export type AboutStep = { year: string; title: string; text: string | null }
export type AboutReview = { id: string; text: string; name: string | null; source: "vk" | "yandex" | "2gis"; date: string | null }
export type MapRating = { rating: number | null; count: number | null; url: string | null }
export type AboutPage = { hero: Media | null; lead: string | null; timeline: AboutStep[]; gallery: { image: Media; caption: string | null }[]; reviews: AboutReview[]; yandex: MapRating; gis: MapRating }

type RawAbout = {
  hero?: RawMedia | null; lead?: string | null
  timeline?: { year?: string; title?: string; text?: string | null }[] | null
  reviews?: { id?: string; text?: string; name?: string | null; source?: string | null; date?: string | null }[] | null
  gallery?: { image?: RawMedia | null; caption?: string | null }[] | null
  yandexRating?: number | null; yandexCount?: number | null; yandexUrl?: string | null
  gisRating?: number | null; gisCount?: number | null; gisUrl?: string | null
}

const YANDEX_URL = "https://yandex.ru/maps/66/omsk/house/partizanskaya_ulitsa_5a_8/Y0oYdQFjTEIAQFtufXV5dXtnbQ==/"
const GIS_URL = "https://2gis.ru/omsk/firm/70000001092470721"
const num = (n: unknown) => (typeof n === "number" && n > 0 ? n : null)

/** Фото и история из CMS (глобальный раздел «Страница „О магазине“»). Пустые поля — стартовые тексты на странице */
export async function getAbout(): Promise<AboutPage> {
  "use cache"
  cacheTag("about")
  cacheLife({ stale: 60, revalidate: DAY, expire: WEEK })
  const g = await cms<RawAbout>("/globals/about?depth=1")
  return {
    hero: media(g.hero, "large"),
    lead: g.lead?.trim() || null,
    timeline: (g.timeline ?? []).filter((s) => s.year && s.title).map((s) => ({
      year: String(s.year), title: String(s.title), text: s.text?.trim() || null,
    })),
    reviews: (g.reviews ?? []).filter((r) => r.text?.trim()).map((r, i) => ({
      id: r.id ?? String(i), text: r.text!.trim(), name: r.name?.trim() || null,
      source: r.source === "yandex" || r.source === "2gis" ? r.source : "vk", date: r.date ?? null,
    })),
    gallery: (g.gallery ?? []).flatMap((x) => {
      const image = media(x.image, "large")
      return image ? [{ image, caption: x.caption?.trim() || null }] : []
    }),
    yandex: { rating: num(g.yandexRating), count: num(g.yandexCount), url: g.yandexUrl?.trim() || YANDEX_URL },
    gis: { rating: num(g.gisRating), count: num(g.gisCount), url: g.gisUrl?.trim() || GIS_URL },
  }
}

export async function safeAbout(): Promise<AboutPage> {
  try {
    return await getAbout()
  } catch {
    return { hero: null, lead: null, timeline: [], gallery: [], reviews: [], yandex: { rating: null, count: null, url: YANDEX_URL }, gis: { rating: null, count: null, url: GIS_URL } }
  }
}
