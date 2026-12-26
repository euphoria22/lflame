import { MedusaContainer } from "@medusajs/framework"
import { ContainerRegistrationKeys } from "@medusajs/framework/utils"
import { installHistory, takeSnapshot } from "../lib/product-texts/check"

/** История текстов товара (ТЗ, п. 9.12): триггер и исходный снимок всех товаров. Сами товары не меняются. Один раз при `medusa db:migrate` */
export default async function productTextHistory({ container }: { container: MedusaContainer }) {
  await installHistory(container)
  const n = await takeSnapshot(container)
  container.resolve(ContainerRegistrationKeys.LOGGER).info(`История текстов: снимок — ${n} товаров`)
}
