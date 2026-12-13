import { MedusaContainer } from "@medusajs/framework"
import { Modules } from "@medusajs/framework/utils"

/**
 * Карточка заказа: «Комментарий покупателя» — первым в основной колонке, «Доставка» — первой в боковой
 * (иначе новые блоки админка ставит в самый низ). Это вид страницы по умолчанию для всех; сотрудник может
 * переставить блоки у себя. Уже сохранённые настройки вида не трогаем. Выполняется один раз при `medusa db:migrate`.
 */
const ZONE = "order.details"
const WIDGETS: Record<string, { order: number }> = {
  "widget:order-comment": { order: -2 },
  "widget:order-delivery": { order: -1 },
}

export default async function orderLayoutWidgets({ container }: { container: MedusaContainer }) {
  const settings = container.resolve(Modules.SETTINGS) as unknown as {
    getSystemDefaultLayoutConfiguration(zone: string): Promise<{ configuration?: { widgets?: Record<string, unknown> } } | null>
    setSystemDefaultLayoutConfiguration(zone: string, configuration: { widgets: Record<string, unknown> }): Promise<unknown>
  }
  const cur = await settings.getSystemDefaultLayoutConfiguration(ZONE).catch(() => null)
  const widgets = { ...(cur?.configuration?.widgets ?? {}) }
  for (const [id, pref] of Object.entries(WIDGETS)) if (!(id in widgets)) widgets[id] = pref
  await settings.setSystemDefaultLayoutConfiguration(ZONE, { widgets })
}
