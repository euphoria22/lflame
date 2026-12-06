import { defineRouteConfig } from "@medusajs/admin-sdk"
import { CogSixTooth } from "@medusajs/icons"
import { Badge, Container, Heading, Switch, Text, toast } from "@medusajs/ui"
import { useEffect, useState } from "react"

import { HubCards } from "../../lib/hub"

/**
 * «Настройки сайта»: выключатели разделов в одном месте и переходы ко всем настройкам магазина.
 * Выключенный раздел пропадает из меню и подвала сайта, его страницы отвечают «не найдено».
 */
type Switches = {
  blog: boolean; outlet: boolean; vk_reviews: boolean; b2b_apply: boolean
  newsletter: boolean; gift_cards: boolean; split: boolean; affiliate: boolean
}
type Data = { switches: Switches; split_configured: boolean }

const api = async <T,>(body?: unknown): Promise<T> => {
  const r = await fetch("/admin/site-settings", {
    method: body === undefined ? "GET" : "POST", credentials: "include",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d.message ?? `Ошибка (ответ сервера ${r.status})`)
  return d as T
}

type Row = { key: keyof Switches; title: string; on: string; off: string }
const GROUPS: { title: string; rows: Row[] }[] = [
  {
    title: "Разделы магазина",
    rows: [
      { key: "outlet", title: "Outlet", on: "Раздел, ссылка в меню и блок на главной", off: "Раздела нет; товары с отметкой «Outlet» продаются как обычные" },
      { key: "blog", title: "Блог", on: "Раздел, блок на главной и ссылка в подвале", off: "Раздела и блока на главной нет" },
      { key: "gift_cards", title: "Подарочные карты", on: "Продаются на сайте, ссылка в подвале", off: "Купить нельзя; уже купленные карты действуют" },
      { key: "vk_reviews", title: "Отзывы ВКонтакте", on: "Отзывы из обсуждения ВК на странице «О магазине»", off: "Только отзывы, вписанные вручную в CMS" },
    ],
  },
  {
    title: "Покупателям",
    rows: [
      { key: "newsletter", title: "Подписка на рассылку", on: "Форма в подвале сайта (и промокод, если задан в «Рассылке»)", off: "Формы нет" },
      { key: "split", title: "Оплата частями — Яндекс Сплит", on: "Способ оплаты при оформлении и плашки в карточках", off: "Сплита на сайте нет" },
    ],
  },
  {
    title: "Партнёрам",
    rows: [
      { key: "affiliate", title: "Партнёрская программа", on: "Страница на сайте, ссылки и промокоды партнёров, начисления", off: "Страницы нет, ссылки и промокоды не действуют; начисленное сохраняется" },
      { key: "b2b_apply", title: "Приём заявок в оптовый кабинет", on: "Новые компании могут оставить заявку на b2b", off: "Новым — «приём заявок закрыт»; одобренные партнёры работают как раньше" },
    ],
  },
]

const SiteSettingsPage = () => {
  const [d, setD] = useState<Data | null>(null)
  const [busy, setBusy] = useState<keyof Switches | null>(null)
  useEffect(() => { api<Data>().then(setD).catch((e) => toast.error(e.message)) }, [])
  const set = async (key: keyof Switches, value: boolean) => {
    setBusy(key)
    try { setD(await api<Data>({ [key]: value })); toast.success(value ? "Включено — на сайте через несколько секунд" : "Выключено — на сайте через несколько секунд") }
    catch (e) { toast.error((e as Error).message) } finally { setBusy(null) }
  }
  return (
    <div className="flex flex-col gap-y-3">
      <Container className="px-6 py-4">
        <Heading level="h1">Настройки сайта</Heading>
        <Text size="small" className="text-ui-fg-subtle">Какие разделы есть на сайте и где настраивается остальное. Выключенный раздел пропадает из меню и подвала, его страницы — «не найдено».</Text>
      </Container>
      {d && GROUPS.map((g) => (
        <Container key={g.title} className="divide-y p-0">
          <div className="px-6 py-3"><Heading level="h2">{g.title}</Heading></div>
          {g.rows.map((r) => {
            const on = d.switches[r.key]
            const blocked = r.key === "split" && !d.split_configured
            return (
              <label key={r.key} className="flex cursor-pointer items-center justify-between gap-4 px-6 py-3">
                <span className="flex flex-col">
                  <span className="flex items-center gap-2"><Text weight="plus">{r.title}</Text>{blocked && <Badge size="2xsmall" color="orange">нет ключа Яндекс Пэй на сервере</Badge>}</span>
                  <Text size="small" className="text-ui-fg-subtle">{on ? r.on : r.off}</Text>
                </span>
                <Switch checked={on} disabled={busy !== null || (blocked && !on)} onCheckedChange={(v) => set(r.key, v)} />
              </label>
            )
          })}
        </Container>
      ))}
      <Container className="px-6 py-4">
        <HubCards title="Другие настройки" items={[
          { to: "/sales", title: "Акции", text: "Распродажа по таблице Excel: цены на время акции, наценка, даты, откат" },
          { to: "/delivery", title: "Доставка и оплата", text: "Бесплатная доставка, СДЭК, Почта, курьер, способы оплаты, вес посылок" },
          { to: "/moysklad", title: "МойСклад", text: "Синхронизация каталога, остатков и заказов" },
          { to: "/loyalty", title: "Лояльность", text: "LAFLAMME Club: уровни, скидки, бонусы" },
          { to: "/newsletter", title: "Рассылка", text: "Подписчики, промокод за подписку, письма о брошенной корзине" },
          { to: "/gift-cards", title: "Подарочные карты", text: "Номиналы, срок действия, проданные карты" },
          { to: "/affiliate", title: "Партнёрская программа", text: "Партнёры, ставки, начисления и выплаты" },
          { to: "/sorting", title: "Сортировка", text: "Порядок товаров в каталоге" },
          { to: "/telegram", title: "Соцсети", text: "Публикации в Telegram и ВКонтакте" },
          { to: "/wholesale", title: "Опт и дропшиппинг", text: "Кабинет b2b: партнёры, цены, заказы" },
        ]} />
      </Container>
    </div>
  )
}

export const config = defineRouteConfig({ label: "Настройки сайта", icon: CogSixTooth, rank: 90 })

export default SiteSettingsPage
