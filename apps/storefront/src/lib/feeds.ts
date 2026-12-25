import "server-only"

import { getCatalog, getFeedDetails, type FeedDetails } from "./catalog"
import { rssXml, yandexXml } from "./feed-xml"

/** Товарные выгрузки (ТЗ, п. 7.13): данные из кэша каталога, сам XML — lib/feed-xml.ts. */

/** Не отдались описания и штрихкоды — выгрузка выходит без них, а не ошибкой */
const feedData = () => Promise.all([getCatalog(), getFeedDetails().catch((): FeedDetails => ({}))])

export const yandexFeed = async () => yandexXml(...(await feedData()))
export const googleFeed = async () => rssXml(...(await feedData()), "google")
export const metaFeed = async () => rssXml(...(await feedData()), "meta")
