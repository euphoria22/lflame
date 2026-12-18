import { container } from "@medusajs/framework"
import { Modules } from "@medusajs/framework/utils"

/**
 * Куда слать оповещения сайта: чат и тема (форум в Telegram). Тему выбирают командой /opovesheniya в нужной теме
 * (lib/shifts/bot.ts), хранится в metadata магазина: telegram_notify. Без выбора — TELEGRAM_CHAT_ID из .env, без темы.
 */
export type NotifyTarget = { chat_id: string; thread_id: number | null; title: string; set_at: string }
let cached: { at: number; value: NotifyTarget | null } | null = null

export async function loadNotifyTarget(): Promise<NotifyTarget | null> {
  if (cached && Date.now() - cached.at < 60_000) return cached.value
  let value: NotifyTarget | null = null
  try {
    const stores = (await container.resolve(Modules.STORE).listStores({}, { take: 1 })) as { metadata?: Record<string, unknown> | null }[]
    const t = stores[0]?.metadata?.telegram_notify as NotifyTarget | undefined
    value = t?.chat_id ? t : null
  } catch { value = cached?.value ?? null }
  cached = { at: Date.now(), value }
  return value
}

export async function saveNotifyTarget(t: NotifyTarget | null): Promise<void> {
  const store = container.resolve(Modules.STORE)
  const [s] = (await store.listStores({}, { take: 1 })) as { id: string; metadata?: Record<string, unknown> | null }[]
  if (!s) throw new Error("Магазин не найден")
  await store.updateStores(s.id, { metadata: { ...(s.metadata ?? {}), telegram_notify: t } })
  cached = { at: Date.now(), value: t }
}

/** Чат и тема для оповещения; тема удалена — сообщение уйдёт в общий чат */
async function target(): Promise<{ chat: string; thread: number | null } | null> {
  const t = await loadNotifyTarget()
  if (t) return { chat: t.chat_id, thread: t.thread_id }
  return process.env.TELEGRAM_CHAT_ID ? { chat: process.env.TELEGRAM_CHAT_ID, thread: null } : null
}
const threadGone = (m: string) => /thread not found|TOPIC_DELETED|TOPIC_CLOSED/i.test(m)

/**
 * Уведомления магазину в Telegram (ТЗ, п. 6.6): бот @BotFather, TELEGRAM_BOT_TOKEN и TELEGRAM_CHAT_ID в .env.
 * Без них сообщения печатаются в журнал сервера.
 */
export async function sendTelegram(text: string, log: { info: (m: string) => void; warn: (m: string) => void } = console): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN
  const to = await target()
  if (!token || !to) {
    log.info(`[Telegram не настроен] ${text}`)
    return
  }
  // TELEGRAM_API_URL — посредник, если api.telegram.org недоступен с сервера (в РФ бывает заблокирован)
  // Адрес можно записать и без https:// — допишем сами
  const raw = (process.env.TELEGRAM_API_URL || "https://api.telegram.org").trim().replace(/\/+$/, "")
  const api = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
  // Токен не должен попадать в журнал вместе с текстом ошибки
  const hide = (m: string) => m.split(token).join("***")
  const post = (thread: number | null) => fetch(`${api}/bot${token}/sendMessage`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        // Секрет посредника (infra/telegram-relay): без него посредник не пропустит сообщение
        ...(process.env.TELEGRAM_RELAY_SECRET ? { "X-Relay-Secret": process.env.TELEGRAM_RELAY_SECRET } : {}),
      },
      body: JSON.stringify({ chat_id: to.chat, ...(thread ? { message_thread_id: thread } : {}), text, parse_mode: "HTML", disable_web_page_preview: true }),
      // Недоступный Telegram не должен задерживать заказы и задачи
      signal: AbortSignal.timeout(10_000),
    })
  try {
    let res = await post(to.thread)
    let body = res.ok ? "" : await res.text().catch(() => "")
    // Тему удалили или закрыли — не теряем оповещение, шлём в общий чат
    if (!res.ok && to.thread && threadGone(body)) {
      log.warn("Telegram: тема оповещений не найдена — сообщение ушло в общий чат. Выберите тему заново командой /opovesheniya")
      res = await post(null)
      body = res.ok ? "" : await res.text().catch(() => "")
    }
    if (!res.ok) log.warn(hide(`Telegram: ${res.status} ${body}`))
  } catch (e) {
    log.warn(hide(`Telegram недоступен: ${(e as Error).message}`))
  }
}

export const esc = (s: unknown) => String(s ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!)

/** Адрес Telegram API (или посредника) и заголовки — общие для уведомлений и постов в канал */
function apiBase() {
  const raw = (process.env.TELEGRAM_API_URL || "https://api.telegram.org").trim().replace(/\/+$/, "")
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`
}

export class TelegramError extends Error {
  constructor(message: string, readonly code: number, readonly retryAfter?: number) { super(message) }
}

/**
 * Вызов метода Bot API (sendMediaGroup, editMessageCaption…). Ошибка — TelegramError с понятным текстом,
 * токен в текст не попадает. При «слишком часто» Telegram сообщает, через сколько секунд повторить.
 */
/** body — JSON-поля или FormData (загрузка файлов: фото альбома) */
export async function telegramApi<T = unknown>(method: string, body: Record<string, unknown> | FormData): Promise<T> {
  const token = process.env.TELEGRAM_BOT_TOKEN
  if (!token) throw new TelegramError("Telegram не настроен: нет TELEGRAM_BOT_TOKEN", 0)
  const hide = (m: string) => m.split(token).join("***")
  let res: Response
  try {
    res = await fetch(`${apiBase()}/bot${token}/${method}`, {
      method: "POST",
      headers: {
        // У FormData заголовок с границей частей ставит fetch сам
        ...(body instanceof FormData ? {} : { "Content-Type": "application/json" }),
        ...(process.env.TELEGRAM_RELAY_SECRET ? { "X-Relay-Secret": process.env.TELEGRAM_RELAY_SECRET } : {}),
      },
      body: body instanceof FormData ? body : JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    })
  } catch (e) {
    throw new TelegramError(hide(`Telegram недоступен: ${(e as Error).message}`), 0)
  }
  const d = (await res.json().catch(() => null)) as { ok?: boolean; result?: T; description?: string; error_code?: number; parameters?: { retry_after?: number } } | null
  if (!res.ok || !d?.ok) {
    // Посредник не пропустил метод — значит, его код в Cloudflare старый
    if (res.status === 404 && !d) throw new TelegramError("Посредник Telegram не пропускает этот запрос — обновите код Worker в Cloudflare (infra/telegram-relay/worker.js)", 404)
    if (res.status === 403 && !d) throw new TelegramError("Посредник Telegram отклонил запрос: проверьте TELEGRAM_RELAY_SECRET", 403)
    throw new TelegramError(hide(`Telegram: ${d?.description ?? res.status}`), d?.error_code ?? res.status, d?.parameters?.retry_after)
  }
  return d.result as T
}


/**
 * Файл в чат магазина (накладная, чек об оплате) — отдельным сообщением с подписью.
 * Без настроек Telegram — запись в журнал; ошибка не мешает заказу.
 */
/** true — файл дошёл. false — не отправился (например, прокси Telegram не пропускает файлы): тогда шлём хотя бы текст */
export async function sendTelegramFile(file: { name: string; mime: string; data: Buffer }, caption: string, log: { info: (m: string) => void; warn: (m: string) => void } = console): Promise<boolean> {
  const to = await target()
  if (!process.env.TELEGRAM_BOT_TOKEN || !to) {
    log.info(`[Telegram не настроен] файл ${file.name}: ${caption}`)
    return false
  }
  const form = (thread: number | null) => {
    const f = new FormData()
    f.append("chat_id", to.chat)
    if (thread) f.append("message_thread_id", String(thread))
    f.append("caption", caption.slice(0, 1000))
    f.append("parse_mode", "HTML")
    f.append("document", new Blob([new Uint8Array(file.data)], { type: file.mime }), file.name)
    return f
  }
  try {
    try {
      await telegramApi("sendDocument", form(to.thread))
    } catch (e) {
      if (!to.thread || !threadGone((e as Error).message)) throw e
      await telegramApi("sendDocument", form(null))
    }
    return true
  } catch (e) {
    log.warn(`Telegram: файл ${file.name} не отправлен: ${(e as Error).message}`)
    return false
  }
}
