import type { GlobalConfig } from "payload"

import { revalidateStorefront } from "../lib/revalidate"

/**
 * Страница «О магазине»: фото магазина, история по годам, оценки на картах, галерея интерьера.
 * Отзывы — вписанные здесь; если пусто — последние из обсуждения ВКонтакте (бэкенд, lib/vk/reviews.ts).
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
      admin: { description: "Пусто — стандартная история 2017–2027. Год позже текущего показывается как «в планах»" },
      fields: [
        { name: "year", type: "text", label: "Год", required: true, maxLength: 12 },
        { name: "title", type: "text", label: "Заголовок", required: true, maxLength: 60 },
        { name: "text", type: "textarea", label: "Текст", maxLength: 300 },
      ],
    },
    {
      type: "row",
      fields: [
        { name: "yandexRating", type: "number", label: "Оценка на Яндекс Картах", min: 1, max: 5, admin: { step: 0.1, width: "33%", description: "Например 4.9" } },
        { name: "yandexCount", type: "number", label: "Отзывов на Яндекс Картах", min: 0, admin: { width: "33%" } },
        { name: "yandexUrl", type: "text", label: "Ссылка на Яндекс Карты", defaultValue: "https://yandex.ru/maps/66/omsk/house/partizanskaya_ulitsa_5a_8/Y0oYdQFjTEIAQFtufXV5dXtnbQ==/", admin: { width: "34%" } },
      ],
    },
    {
      type: "row",
      fields: [
        { name: "gisRating", type: "number", label: "Оценка в 2ГИС", min: 1, max: 5, admin: { step: 0.1, width: "33%" } },
        { name: "gisCount", type: "number", label: "Отзывов в 2ГИС", min: 0, admin: { width: "33%" } },
        { name: "gisUrl", type: "text", label: "Ссылка на 2ГИС", defaultValue: "https://2gis.ru/omsk/firm/70000001092470721", admin: { width: "34%" } },
      ],
    },
    {
      name: "reviews", type: "array", label: "Отзывы покупателей", labels: { singular: "Отзыв", plural: "Отзывы" }, maxRows: 12,
      admin: { description: "Скопируйте 3–6 лучших отзывов из ВКонтакте, Яндекс Карт или 2ГИС. Пусто — последние отзывы из обсуждения ВКонтакте (если ВКонтакте подключён в админке магазина)" },
      fields: [
        { name: "text", type: "textarea", label: "Текст отзыва", required: true, maxLength: 1200 },
        {
          type: "row",
          fields: [
            { name: "name", type: "text", label: "Имя", maxLength: 40, admin: { width: "34%", description: "Например «Анна С.»" } },
            {
              name: "source", type: "select", label: "Откуда", defaultValue: "vk", admin: { width: "33%" },
              options: [{ label: "ВКонтакте", value: "vk" }, { label: "Яндекс Карты", value: "yandex" }, { label: "2ГИС", value: "2gis" }],
            },
            { name: "date", type: "date", label: "Дата", admin: { width: "33%", date: { pickerAppearance: "monthOnly", displayFormat: "MM.yyyy" } } },
          ],
        },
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
