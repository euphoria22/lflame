import { MedusaContainer } from "@medusajs/framework/types"
import { processPending } from "../lib/photo-bg"

/** Раз в час: первое фото новых товаров (и заменённых руками) — на фон фотографа */
export default async function photoBg(container: MedusaContainer) {
  await processPending(container)
}

export const config = {
  name: "photo-bg",
  schedule: "17 * * * *",
}
