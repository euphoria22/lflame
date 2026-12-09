import { MedusaContainer } from "@medusajs/framework/types"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"

/**
 * Фоновое обновление кэша витрины раз в 10 минут (страховка, если событие об изменении потерялось).
 * Сброс «мягкий»: посетитель сразу получает готовую страницу, свежие данные собираются в фоне.
 * Само время жизни кэша на витрине — сутки: иначе по его истечении очередной посетитель
 * ждал загрузку всего каталога (~5 с) — сайт «подлагивал» через раз.
 */
export default async function storefrontRefresh(container: MedusaContainer) {
  const url = process.env.STOREFRONT_URL
  const secret = process.env.STOREFRONT_REVALIDATE_SECRET
  if (!url || !secret) return
  try {
    const res = await fetch(`${url.replace(/\/+$/, "")}/api/revalidate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-revalidate-secret": secret },
      body: JSON.stringify({ tags: ["catalog", "settings", "reviews", "menu", "home", "announcement", "blog", "pages", "size-charts", "about"], soft: true }),
    })
    if (!res.ok) container.resolve(ContainerRegistrationKeys.LOGGER).warn(`Витрина: фоновое обновление кэша вернуло ${res.status}`)
  } catch (e) {
    container.resolve(ContainerRegistrationKeys.LOGGER).warn(`Витрина: фоновое обновление кэша не удалось: ${(e as Error).message}`)
  }
}

export const config = { name: "storefront-refresh", schedule: "*/10 * * * *" }
