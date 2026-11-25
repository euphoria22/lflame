import type { GlobalConfig } from "payload"

import { revalidateStorefront } from "../lib/revalidate"

/**
 * Страница «О магазине»: фото магазина, история по годам, галерея интерьера.
 * Пустые поля — на сайте стартовые тексты (история 2017 → 2025), без фото блоки просто не показываются.
 */
export const About: GlobalConfig = {
  slug: "about",
  label: "Страница «О магазине»",
  admin: { group: "Контент", description: "Фото магазина и история. После «Сохранить» сайт обновится сам." },
  access: { read: () => true },
  fields: [
    {
      name: "hero", type: "upload", relationTo: "media", label: "Главное фото",
      admin: { description: "Широкое фото магазина или зала, от 2400 px по ширине. Показывается под заголовком на всю ширину" },
    },
    {
      name: "lead", type: "textarea", label: "Вступление",
      admin: { description: "Пара предложений под заголовком. Пусто — стандартный текст" },
    },
    {
      name: "timeline", type: "array", label: "История", labels: { singular: "Год", plural: "Годы" },
      admin: { description: "Пусто — стандартная история: 2017, 2021, 2023, 2025. Фото у года необязательно" },
      fields: [
        { name: "year", type: "text", label: "Год", required: true, maxLength: 12 },
        { name: "title", type: "text", label: "Заголовок", required: true, maxLength: 60 },
        { name: "text", type: "textarea", label: "Текст", maxLength: 300 },
        { name: "image", type: "upload", relationTo: "media", label: "Фото (необязательно)" },
      ],
    },
    {
      name: "gallery", type: "array", label: "Фото интерьера", labels: { singular: "Фото", plural: "Фото" },
      admin: { description: "3–7 фото зала, примерочных, деталей. Лучше вертикальные и горизонтальные вперемешку" },
      fields: [
        { name: "image", type: "upload", relationTo: "media", label: "Фото", required: true },
        { name: "caption", type: "text", label: "Подпись (необязательно)", maxLength: 80 },
      ],
    },
  ],
  hooks: {
    afterChange: [async () => { await revalidateStorefront(["about"]) }],
  },
}
