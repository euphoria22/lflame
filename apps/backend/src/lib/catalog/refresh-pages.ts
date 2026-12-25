import { fetchError, resetStorefrontCache } from "../brands/admin"

/** Карточка, с которой должна пропасть прошедшая дата предзаказа */
export type StalePage = { handle: string; date: string }

/** Паузы между попытками: сервер мог перезапускаться, а страница — ещё собираться */
const RESET_WAITS = [2_000, 5_000]
const PAGE_WAITS = [500, 1_000, 2_000, 4_000, 8_000, 15_000]
const PARALLEL = 4

/**
 * Дата ещё обещана на странице: в плашке (data-arrival — components/product-info.tsx витрины) или в микроразметке.
 * Ищем именно эти места: то же число может встретиться в отзыве или в описании.
 */
export const showsDate = (html: string, date: string): boolean =>
  html.includes(`data-arrival="${date}"`) || new RegExp(`availabilityStarts\\\\*"\\s*:\\s*\\\\*"${date}`).test(html)

/** null — даты нет; строка — почему страница не готова */
async function problem(base: string, p: StalePage): Promise<string | null> {
  try {
    const res = await fetch(`${base}/product/${encodeURIComponent(p.handle)}`, { signal: AbortSignal.timeout(20_000) })
    const html = await res.text()
    // Товар за это время сняли с продажи — показывать нечего
    if (res.status === 404 || res.status === 410) return null
    if (!res.ok) return `HTTP ${res.status}`
    return showsDate(html, p.date) ? "ещё видна прошедшая дата" : null
  } catch (e) {
    return fetchError(e)
  }
}

/**
 * Сбросить кэш витрины и дождаться, что прошедшая дата пропала с каждой страницы. Один запрос после сброса мало что значит:
 * Next отдаёт прежнюю страницу, пока собирает новую, — поэтому открываем, пока не увидим свежую.
 * Возвращает страницы, которые обновить не удалось, с причиной.
 */
export async function refreshPages<T extends StalePage>(pages: T[], opts: { checkFirst?: boolean; wait?: (ms: number) => Promise<unknown> } = {}): Promise<{ page: T; reason: string }[]> {
  const base = process.env.STOREFRONT_URL?.replace(/\/+$/, "")
  if (!pages.length || !base || !process.env.STOREFRONT_REVALIDATE_SECRET) return []
  const wait = opts.wait ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)))

  const check = async (list: T[]) => {
    const bad: { page: T; reason: string }[] = []
    for (let i = 0; i < list.length; i += PARALLEL) {
      const part = list.slice(i, i + PARALLEL)
      const reasons = await Promise.all(part.map((p) => problem(base, p)))
      reasons.forEach((reason, n) => { if (reason) bad.push({ page: part[n], reason }) })
    }
    return bad
  }

  // Повторный запуск: страницы могло обновить фоновое обновление каталога — тогда кэш лишний раз не сбрасываем
  let left = pages
  if (opts.checkFirst) {
    left = (await check(pages)).map((b) => b.page)
    if (!left.length) return []
  }

  let error = await resetStorefrontCache()
  for (const ms of RESET_WAITS) {
    if (!error) break
    await wait(ms)
    error = await resetStorefrontCache()
  }
  if (error) return left.map((page) => ({ page, reason: `кэш не сброшен: ${error}` }))

  let bad = await check(left)
  for (const ms of PAGE_WAITS) {
    if (!bad.length) break
    await wait(ms)
    bad = await check(bad.map((b) => b.page))
  }
  return bad
}
