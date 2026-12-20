import { cacheLife, cacheTag } from "next/cache"
import Link from "next/link"

import { GENDERS, routes } from "@/lib/routes"
import { SITE_NAME, SOCIAL, SUPPORT } from "@/lib/site"
import { TelegramIcon, VkIcon } from "./icons"
import { NewsletterForm } from "./newsletter-form"
import { getNav } from "./nav-data"
import { getShopOptions } from "@/lib/catalog"
import { LogoWordmark } from "./logo"

/** Подвал: разделы, топ-бренды, информационные страницы (ТЗ, п. 7.12), реквизиты (п. 8.7). */
export async function Footer() {
  "use cache"
  cacheTag("catalog", "settings")
  // Без своего срока шапка/подвал жили 15 минут, и по истечении посетитель ждал их сборку
  cacheLife({ stale: 60, revalidate: 86400, expire: 7 * 86400 })
  const [nav, pay] = await Promise.all([getNav(), getShopOptions()])
  const year = new Date().getFullYear()
  // Строки повыше — по ссылкам удобно попадать пальцем
  const col = "text-[13px] leading-8 text-muted"
  return (
    <footer className="mt-24 border-t border-line">
      <div className="mx-auto max-w-[1680px] px-4 pt-12 md:px-8">
        <NewsletterForm />
      </div>
      <div className="mx-auto grid max-w-[1680px] grid-cols-2 gap-10 px-4 py-14 md:grid-cols-5 md:px-8">
        <div className="col-span-2 md:col-span-1">
          <LogoWordmark className="h-5 w-auto" aria-label={SITE_NAME} />
          <p className="mt-4 max-w-xs text-[13px] leading-6 text-muted">Мультибрендовый магазин оригинальной одежды, обуви и аксессуаров.</p>
          <a href="tel:+79131446482" className="mt-4 block py-1.5 text-[13px] hover:opacity-60">+7 913 144-64-82</a>{" "}
          <a href="mailto:admin@laflamme.ru" className="block py-1.5 text-[13px] text-muted hover:text-foreground">admin@laflamme.ru</a>{" "}
          <a href={SUPPORT.telegram} target="_blank" rel="noopener" className="block py-1.5 text-[13px] text-muted hover:text-foreground">Написать в Telegram</a>
          <ul className="mt-5 flex gap-2">
            {SOCIAL.map((s) => (
              <li key={s.id}>
                <a href={s.url} target="_blank" rel="noopener noreferrer" aria-label={s.name} title={s.name}
                  className="grid size-10 place-items-center rounded-full border border-line transition-colors hover:border-foreground hover:bg-foreground hover:text-background">
                  {s.id === "vk" ? <VkIcon className="size-5" /> : <TelegramIcon className="size-[18px]" />}
                </a>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className="eyebrow mb-4">Каталог</p>
          <ul className={col}>
            <li><Link href={routes.newIn()}>Новинки</Link></li>
            {GENDERS.map((g) => <li key={g.slug}><Link href={routes.gender(g.slug)}>{g.name}</Link></li>)}
            {/* Главные категории (аудит ITB: «нет ссылок на общие категории») — в порядке меню мужского раздела */}
            {nav.genders.find((g) => g.slug === "men")?.categories.slice(0, 6).map((c) => (
              <li key={c.handle}><Link href={routes.category("men", c.handle)}>{c.name}</Link></li>
            ))}
            <li><Link href={routes.brands()}>Бренды</Link></li>
            {pay.features.outlet && <li><Link href={routes.outlet()}>Outlet</Link></li>}
          </ul>
        </div>
        <div>
          <p className="eyebrow mb-4">Бренды</p>
          <ul className={col}>
            {nav.brands.slice(0, 8).map((b) => <li key={b.handle}><Link href={routes.brand(b.handle)}>{b.name}</Link></li>)}
          </ul>
        </div>
        <div>
          <p className="eyebrow mb-4">Покупателям</p>
          <ul className={col}>
            <li><Link href={routes.page("delivery")}>Доставка</Link></li>
            <li><Link href={routes.page("payment")}>Оплата</Link></li>
            <li><Link href={routes.page("returns")}>Обмен и возврат</Link></li>
            <li><Link href={routes.page("loyalty")}>Программа лояльности</Link></li>
            {pay.gift_cards && <li><Link href="/gift-cards">Подарочные карты</Link></li>}
            <li><Link href={routes.page("faq")}>Частые вопросы</Link></li>
            <li><Link href={routes.page("contacts")}>Контакты</Link></li>
          </ul>
        </div>
        <div>
          <p className="eyebrow mb-4">О компании</p>
          <ul className={col}>
            {pay.features.blog && <li><Link href={routes.blog()}>Блог</Link></li>}
            <li><Link href={routes.page("about")}>О магазине</Link></li>
            <li><Link href="/vacancies">Вакансии</Link></li>
            {pay.affiliate && <li><Link href="/partner">Партнёрская программа</Link></li>}
            <li><Link href={routes.page("offer")}>Публичная оферта</Link></li>
            <li><Link href={routes.page("privacy")}>Политика конфиденциальности</Link></li>
          </ul>
        </div>
      </div>
      <div className="mx-auto flex max-w-[1680px] flex-col gap-2 border-t border-line px-4 py-6 text-[12px] text-subtle md:flex-row md:justify-between md:px-8">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:gap-6">
          <p>© {year} {SITE_NAME}</p>
          {/* Способы оплаты: логотипы из админки («Доставка и оплата»), без картинки — название */}
          {pay.payment_logos.length > 0 && (
            <ul aria-label="Способы оплаты" className="flex flex-wrap items-center gap-2">
              {pay.payment_logos.map((p) => (
                <li key={p.name} className="flex h-7 items-center rounded-md border border-line bg-background px-2">
                  {p.logo ? <img src={p.logo} alt={p.name} className="h-4 w-auto max-w-[64px] object-contain" loading="lazy" /> : <span className="tag-font text-[10px] uppercase text-muted">{p.name}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
        {/* ТЗ, п. 8.7: реквизиты продавца — заполнить */}
        <p>ИП Парфенов Алексей Дмитриевич · ИНН 550117485296 · ОГРНИП 320554300044865</p>
      </div>
    </footer>
  )
}
