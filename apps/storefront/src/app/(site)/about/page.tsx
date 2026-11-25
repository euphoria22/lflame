import type { Metadata } from "next"
import { cacheLife } from "next/cache"
import Link from "next/link"

import { Breadcrumbs } from "@/components/breadcrumbs"
import { FadeImage } from "@/components/fade-image"
import { ArrowIcon } from "@/components/icons"
import { JsonLd } from "@/components/json-ld"
import { StoreMap } from "@/components/store-map"
import { safeAbout, type AboutStep, type MapRating } from "@/lib/blog"
import { getCatalog, getVkReviews } from "@/lib/catalog"
import { plural } from "@/lib/format"
import { scopeItems } from "@/lib/listing"
import { routes } from "@/lib/routes"
import { pageMeta } from "@/lib/seo"
import { SITE_NAME, SITE_URL, SOCIAL } from "@/lib/site"

export const metadata: Metadata = pageMeta({
  title: "О магазине оригинальной брендовой одежды в Омске",
  description: "Laflamme — оригинальная одежда мировых брендов с 2017 года. Поставки напрямую от брендов и со складов партнёров. Флагманский магазин 300 м² в Омске, доставка по России.",
  path: routes.page("about"),
})

const ADDRESS = "Омск, ул. Партизанская, 5а/8"
const HOURS = "Ежедневно с 12:00 до 21:00"
const PHONE = { label: "+7 913 144-64-82", href: "tel:+79131446482" }
const MAP = "https://yandex.ru/maps/?text=" + encodeURIComponent("Омск, Партизанская улица, 5А/8")
// Магазин на карте (Партизанская, 5а/8)
const STORE = { lat: 54.98475, lon: 73.363576 }

/** История по умолчанию — пока в CMS («Страница „О магазине“») не заполнена своя */
const HISTORY: AboutStep[] = [
  { year: "2017", title: "Начало", text: "Начали возить оригинальные вещи мировых брендов — напрямую и через проверенных партнёров." },
  { year: "2021", title: "Первый магазин и сайт", text: "Открыли первую точку в Омске и запустили сайт магазина." },
  { year: "2023", title: "ТЦ «Миллениум»", text: "Переехали в торговый центр «Миллениум»: больше места и больше вещей в наличии." },
  { year: "2025", title: "Флагманский магазин", text: "Открыли основной магазин — больше 300 м² в центре города, на Партизанской, 5а/8." },
  { year: "2026", title: "Новый сайт", text: "Полностью обновили сайт и бренд-лист." },
  { year: "2027", title: "Второй магазин", text: "Откроем магазин в Барселоне, добавим бренды и расширим ассортимент." },
]

const ORIGIN = [
  ["Напрямую от брендов", "С частью брендов работаем по прямым контрактам."],
  ["Склады партнёров", "Остальное — со складов партнёров, которым доверяем и с которыми работаем годами."],
  ["Легальные поставки", "Все поставки официальные. Подделок и «реплик» у нас нет и не будет."],
]

/** Текущий год (для пометки «в планах»): в кэше на день — Next.js не даёт читать время при сборке страницы напрямую */
async function currentYear() {
  "use cache"
  cacheLife("days")
  return new Date().getFullYear()
}

const month = (d: string | null) => (d ? new Date(d).toLocaleDateString("ru-RU", { month: "long", year: "numeric" }).replace(/\s*г\.$/, "") : null)

/** «О магазине»: история, откуда вещи, фото магазина, бренды, адрес и реквизиты. Фото и история — из CMS */
export default async function AboutPage() {
  const [about, items, vk] = await Promise.all([safeAbout(), getCatalog(), getVkReviews()])
  const all = scopeItems(items, {})
  const brands = new Map<string, { name: string; count: number }>()
  for (const i of all) {
    if (!i.brand) continue
    const b = brands.get(i.brand.handle) ?? { name: i.brand.name, count: 0 }
    b.count++
    brands.set(i.brand.handle, b)
  }
  const brandList = [...brands.entries()].sort((a, b) => b[1].count - a[1].count)
  const history = about.timeline.length ? about.timeline : HISTORY
  // Годы позже текущего — планы: показываем светлее, с пометкой «в планах»
  const thisYear = await currentYear()
  const planned = (s: AboutStep) => Number.parseInt(s.year, 10) > thisYear
  // Шкала сплошная до последнего прошедшего года, дальше — пунктир
  const firstPlan = history.findIndex(planned) < 0 ? history.length : history.findIndex(planned)
  // Отзывы, вписанные в CMS; если их нет — последние из обсуждения ВКонтакте
  const SOURCE = { vk: "ВКонтакте", yandex: "Яндекс Карты", "2gis": "2ГИС" } as const
  const reviews = about.reviews.length
    ? about.reviews.slice(0, 6).map((r) => ({ id: r.id, text: r.text, sign: [r.name, SOURCE[r.source], month(r.date)].filter(Boolean).join(" · ") }))
    : (vk?.items ?? []).slice(0, 6).map((r) => ({ id: String(r.id), text: r.text, sign: [r.name, "ВКонтакте", month(r.date)].filter(Boolean).join(" · ") }))
  const maps: { name: string; r: MapRating; hint: string }[] = [
    { name: "Яндекс Карты", r: about.yandex, hint: "Отзывы на Яндекс Картах" },
    { name: "2ГИС", r: about.gis, hint: "Отзывы в 2ГИС" },
  ]
  const facts: [string, string][] = [
    ["1000+", "отзывов покупателей"],
    ["300+ м²", "флагманский магазин в Омске"],
    [String(brandList.length), `${plural(brandList.length, ["бренд", "бренда", "брендов"])} в наличии`],
    [all.length.toLocaleString("ru-RU"), `${plural(all.length, ["модель", "модели", "моделей"])} на сайте и в магазине`],
  ]

  return (
    <div className="pb-24">
      <div className="mx-auto max-w-[1680px] px-4 pt-6 md:px-8">
        <Breadcrumbs items={[{ name: "О магазине", href: routes.page("about") }]} />
        <p className="eyebrow mt-10 text-muted">О магазине</p>
        <h1 className="mt-4 max-w-5xl text-[34px] leading-[1.05] tracking-tight md:text-[64px]">Оригинальная одежда мировых брендов. В Омске и с доставкой по России</h1>
        <p className="mt-6 max-w-2xl text-[16px] leading-relaxed text-muted md:text-[18px]">
          {about.lead ?? `${SITE_NAME} — мультибрендовый магазин одежды, обуви и аксессуаров. С 2017 года мы привозим вещи, которые сами носим и любим: Stone Island, C.P. Company, Carhartt WIP, Calvin Klein и ещё десятки брендов. Только оригинал.`}
        </p>
      </div>

      {about.hero && (
        <div className="mt-10 px-2 md:px-4">
          <div className="relative aspect-[4/3] overflow-hidden rounded-[28px] bg-surface md:aspect-[21/9]">
            <FadeImage src={about.hero.url} alt={about.hero.alt || `Магазин ${SITE_NAME} в Омске`} fill priority sizes="100vw" className="object-cover" />
          </div>
        </div>
      )}

      {/* Цифры */}
      <section className="mx-auto mt-16 max-w-[1680px] px-4 md:px-8">
        <dl className="grid grid-cols-2 border-t border-line md:grid-cols-4">
          {facts.map(([n, label], i) => (
            <div key={label} className={`border-b border-line py-8 md:border-b-0 md:pr-6 ${i % 2 ? "pl-4 md:pl-6" : "pr-4"} ${i ? "md:border-l md:pl-6" : ""}`}>
              <dt className="text-[40px] leading-none tracking-tighter md:text-[64px]">{n}</dt>
              <dd className="eyebrow mt-4 text-muted">{label}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Откуда вещи */}
      <section className="mx-auto mt-20 grid max-w-[1680px] gap-10 px-4 md:mt-28 md:grid-cols-[1fr_2fr] md:px-8">
        <div>
          <p className="eyebrow text-muted">Только оригинал</p>
          <h2 className="mt-4 text-[28px] leading-tight tracking-tight md:text-[40px]">Откуда вещи</h2>
        </div>
        <ol className="divide-y divide-line border-y border-line">
          {ORIGIN.map(([title, text], i) => (
            <li key={title} className="grid gap-2 py-7 md:grid-cols-[80px_1fr_1.4fr] md:gap-6">
              <span className="eyebrow text-muted">0{i + 1}</span>
              <h3 className="text-[20px] tracking-tight md:text-[22px]">{title}</h3>
              <p className="text-[15px] leading-relaxed text-muted">{text}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* История: годы крупными цифрами над полосой-прогрессом; планы — контуром и пунктиром */}
      <section className="mx-auto mt-20 max-w-[1680px] px-4 md:mt-28 md:px-8">
        <p className="eyebrow text-muted">История</p>
        <h2 className="mt-4 text-[28px] leading-tight tracking-tight md:text-[40px]">От первой поставки до магазина 300+ м² в центре города</h2>
        <ol className="mt-10 grid gap-x-2 md:mt-14" style={{ gridTemplateColumns: `repeat(${history.length}, minmax(0, 1fr))` }}>
          {history.map((s, i) => {
            const plan = planned(s)
            const now = i === firstPlan - 1
            return (
              <li key={`${s.year}-${i}`} className="col-span-full border-t border-line py-6 first:border-t-0 md:col-span-1 md:border-t-0 md:py-0">
                <div className="grid grid-cols-[92px_1fr] gap-4 md:block">
                  <p className={`text-[40px] leading-none tracking-tighter md:text-[44px] xl:text-[60px] ${plan ? "year-outline" : ""}`}>{s.year}</p>
                  <div className="md:mt-5">
                    <div aria-hidden className={`hidden h-[3px] rounded-full md:block ${plan ? "border-t-2 border-dashed border-muted/50" : "bg-foreground"}`} />
                    {/* «Сейчас» и «В планах»; у прошедших лет — пустая строка, чтобы заголовки стояли ровно */}
                    <p className={`eyebrow text-muted md:mt-4 ${now || plan ? "" : "hidden md:block"}`}>{now ? "Сейчас" : plan ? "В планах" : "\u00a0"}</p>
                    <p className={`mt-1 text-[16px] leading-snug tracking-tight md:text-[17px] ${plan ? "text-muted" : ""}`}>{s.title}</p>
                    {s.text && <p className="mt-1.5 text-[13px] leading-snug text-muted md:pr-4">{s.text}</p>}
                  </div>
                </div>
              </li>
            )
          })}
        </ol>
      </section>

      {/* Фото магазина */}
      {about.gallery.length > 0 && (
        <section className="mt-20 px-2 md:mt-28 md:px-4">
          <h2 className="mx-2 mb-8 text-[28px] leading-tight tracking-tight md:mx-4 md:text-[40px]">Магазин</h2>
          <div className="grid grid-cols-2 gap-2 md:auto-rows-[340px] md:grid-cols-4">
            {about.gallery.map((g, i) => (
              // Первое фото — большое; если справа остаётся одно фото без пары, оно растягивается на две колонки
              <figure key={g.image.url} className={`relative overflow-hidden rounded-[22px] bg-surface ${i === 0 ? "col-span-2 aspect-[4/3] md:row-span-2 md:aspect-auto" : i === about.gallery.length - 1 && i % 2 === 1 ? "col-span-2 aspect-[16/9] md:aspect-auto" : "aspect-[4/5] md:aspect-auto"}`}>
                <FadeImage src={g.image.url} alt={g.image.alt || g.caption || `Магазин ${SITE_NAME}`} fill sizes={i === 0 ? "(min-width: 768px) 50vw, 100vw" : "(min-width: 768px) 25vw, 50vw"} className="object-cover" />
                {g.caption && <figcaption className="glass absolute bottom-3 left-3 rounded-full px-3 py-1.5 text-[12px]">{g.caption}</figcaption>}
              </figure>
            ))}
          </div>
        </section>
      )}

      {/* Отзывы: оценки на картах и отзывы из ВКонтакте */}
      <section className="mx-auto mt-20 max-w-[1680px] px-4 md:mt-28 md:px-8">
        <p className="eyebrow text-muted">Отзывы</p>
        <h2 className="mt-4 text-[28px] leading-tight tracking-tight md:text-[40px]">Что говорят покупатели</h2>
        <div className="mt-10 grid gap-2 sm:grid-cols-3">
          {maps.map(({ name, r, hint }) => r.url && (
            <a key={name} href={r.url} target="_blank" rel="noopener" className="group flex flex-col justify-between gap-6 rounded-[22px] bg-surface p-6 transition-colors hover:bg-surface-2 md:p-8">
              <p className="eyebrow text-muted">{name}</p>
              {r.rating ? (
                <p className="text-[44px] leading-none tracking-tighter md:text-[56px]">{r.rating.toLocaleString("ru-RU", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}<span className="ml-2 align-middle text-[18px] text-muted">из 5</span></p>
              ) : <p className="text-[22px] leading-tight tracking-tight">{hint}</p>}
              <p className="flex items-center gap-2 text-[14px] text-muted group-hover:text-foreground">
                {r.count ? `${r.count.toLocaleString("ru-RU")} ${plural(r.count, ["отзыв", "отзыва", "отзывов"])}` : "Читать отзывы"} <ArrowIcon className="size-3.5" />
              </p>
            </a>
          ))}
          {vk && (
            <a href={vk.url} target="_blank" rel="noopener" className="group flex flex-col justify-between gap-6 rounded-[22px] bg-surface p-6 transition-colors hover:bg-surface-2 md:p-8">
              <p className="eyebrow text-muted">ВКонтакте</p>
              {vk.total ? <p className="text-[44px] leading-none tracking-tighter md:text-[56px]">{vk.total.toLocaleString("ru-RU")}</p> : <p className="text-[22px] leading-tight tracking-tight">Обсуждение «Отзывы»</p>}
              <p className="flex items-center gap-2 text-[14px] text-muted group-hover:text-foreground">
                {vk.total ? `${plural(vk.total, ["отзыв", "отзыва", "отзывов"])} в сообществе` : "Читать отзывы"} <ArrowIcon className="size-3.5" />
              </p>
            </a>
          )}
        </div>
        {reviews.length > 0 && (
          <ul className="mt-2 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {reviews.map((r) => (
              <li key={r.id} className="flex flex-col justify-between gap-6 rounded-[22px] border border-line p-6 md:p-8">
                <p className="line-clamp-[8] whitespace-pre-line text-[15px] leading-relaxed">{r.text}</p>
                <p className="eyebrow text-muted">{r.sign}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Бренды */}
      {brandList.length > 0 && (
        <section className="mt-20 border-y border-line px-4 py-12 md:mt-28 md:px-8 md:py-16">
          <p className="eyebrow mb-6 text-muted">Бренды в наличии</p>
          <ul className="flex flex-wrap items-baseline gap-x-6 gap-y-2 text-[26px] leading-tight tracking-tight md:text-[40px]">
            {brandList.map(([handle, b]) => (
              <li key={handle}><Link href={routes.brand(handle)} className="transition-opacity hover:opacity-40">{b.name}</Link></li>
            ))}
          </ul>
        </section>
      )}

      {/* Где магазин: карта и карточка с адресом (на телефоне карточка под картой) */}
      <section className="mt-20 px-2 md:mt-28 md:px-4">
        <div className="relative overflow-hidden rounded-[28px] border border-line bg-surface">
          <div className="relative h-[340px] md:h-[560px]">
            <StoreMap lat={STORE.lat} lon={STORE.lon} label={SITE_NAME} />
          </div>
          <div className="relative z-[1000] bg-background p-6 md:absolute md:left-5 md:top-5 md:w-[420px] md:rounded-[22px] md:p-8 md:shadow-[0_8px_30px_rgba(0,0,0,0.12)]">
            <p className="eyebrow text-muted">Флагманский магазин</p>
            <h2 className="mt-3 text-[30px] leading-[1.05] tracking-tight md:text-[40px]">Приходите примерить</h2>
            <p className="mt-5 text-[16px] leading-relaxed">{ADDRESS}<br />{HOURS}</p>
            <p className="mt-2 text-[14px] leading-relaxed text-muted">Поможем с размером и соберём образ. Заказ с сайта можно бесплатно забрать здесь и сразу примерить.</p>
            <div className="mt-6 flex flex-wrap gap-2">
              <a href={MAP} target="_blank" rel="noopener" className="inline-flex items-center gap-2 rounded-full bg-foreground px-5 py-2.5 text-[14px] text-background">Построить маршрут <ArrowIcon className="size-3.5" /></a>
              <a href={PHONE.href} className="rounded-full border border-line px-5 py-2.5 text-[14px] hover:border-foreground">{PHONE.label}</a>
              {SOCIAL.map((x) => (
                <a key={x.id} href={x.url} target="_blank" rel="noopener" className="rounded-full border border-line px-5 py-2.5 text-[14px] hover:border-foreground">{x.name}</a>
              ))}
            </div>
          </div>
        </div>
      </section>

      <JsonLd data={{
        "@context": "https://schema.org",
        "@type": "ClothingStore",
        name: SITE_NAME,
        url: SITE_URL,
        foundingDate: "2017",
        telephone: "+79131446482",
        openingHours: "Mo-Su 12:00-21:00",
        address: { "@type": "PostalAddress", addressLocality: "Омск", streetAddress: "ул. Партизанская, 5а/8", addressCountry: "RU" },
        geo: { "@type": "GeoCoordinates", latitude: STORE.lat, longitude: STORE.lon },
        ...(about.hero ? { image: about.hero.url } : {}),
        sameAs: SOCIAL.map((s) => s.url),
      }} />
    </div>
  )
}
