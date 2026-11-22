/**
 * Своя статистика посещаемости (раздел «Статистика» в админке): визит, страницы, товары, корзина, оформление, заказ, поиск.
 * Данные уходят только на наш сервер. Без согласия на cookie постоянного номера посетителя нет:
 * визит живёт в пределах вкладки, а посетителя сервер узнаёт по суточному хешу, который нельзя связать с человеком.
 */
type Ev =
  | { t: "pv"; path: string }
  | { t: "pr"; h: string }
  | { t: "ac"; h: string }
  | { t: "co" }
  | { t: "or"; n: string }
  | { t: "sr"; q: string }
  | { t: "hb" }

type Start = { ref: string | null; landing: string; utm_source?: string; utm_medium?: string; utm_campaign?: string; yclid?: boolean }
type Visit = { sid: string; last: number; start: Start }

const VISIT_KEY = "lf_visit"
const VISITOR_KEY = "lf_vid"
const IDLE = 30 * 60 * 1000

const consented = () => {
  try { return localStorage.getItem("lf_cookie_consent") === "all" } catch { return false }
}
/** После согласия — постоянное хранилище (визит переживает новые вкладки), без него — только эта вкладка */
const store = (): Storage | null => {
  try { return consented() ? localStorage : sessionStorage } catch { return null }
}
const rid = () => (crypto.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9-]/g, "")

function visitorId(): string | null {
  if (!consented()) return null
  try {
    let v = localStorage.getItem(VISITOR_KEY)
    if (!v) { v = rid(); localStorage.setItem(VISITOR_KEY, v) }
    return v
  } catch { return null }
}

let memo: Visit | null = null

/** Текущий визит или новый, если посетитель пропадал больше 30 минут */
function visit(): Visit {
  const now = Date.now()
  const s = store()
  let v = memo
  if (!v) { try { v = JSON.parse(s?.getItem(VISIT_KEY) ?? "null") as Visit | null } catch { v = null } }
  if (!v || now - v.last > IDLE) {
    const u = new URLSearchParams(location.search)
    const get = (k: string) => u.get(k)?.slice(0, 100) || undefined
    v = {
      sid: rid(), last: now,
      start: {
        ref: document.referrer || null, landing: location.pathname,
        utm_source: get("utm_source"), utm_medium: get("utm_medium"), utm_campaign: get("utm_campaign"), yclid: u.has("yclid") || undefined,
      },
    }
  }
  v.last = now
  memo = v
  try { s?.setItem(VISIT_KEY, JSON.stringify(v)) } catch { /* приватный режим */ }
  return v
}

const queue: Ev[] = []
let timer: ReturnType<typeof setTimeout> | null = null
let bound = false

function flush(final = false) {
  if (timer) { clearTimeout(timer); timer = null }
  if (!queue.length && !final) return
  // Одна отметка «ушёл» без событий не должна начинать новый визит
  if (!queue.length && (!memo || Date.now() - memo.last > IDLE)) return
  const v = visit()
  const events = queue.splice(0, 100)
  if (final) events.push({ t: "hb" })
  const body = JSON.stringify({ sid: v.sid, vid: visitorId(), start: v.start, events })
  try {
    if (!navigator.sendBeacon?.("/api/s", new Blob([body], { type: "application/json" }))) {
      void fetch("/api/s", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => null)
    }
  } catch {
    // статистика не должна мешать сайту
  }
}

const recent = new Map<string, number>()

function push(e: Ev) {
  if (typeof window === "undefined") return
  // Одно и то же событие повторно за секунду — повтор (двойной вызов эффекта, повторная отрисовка)
  const key = JSON.stringify(e), now = Date.now()
  if (now - (recent.get(key) ?? 0) < 1000) return
  recent.set(key, now)
  if (recent.size > 50) for (const [k, t] of recent) if (now - t > 1000) recent.delete(k)
  queue.push(e)
  if (!bound) {
    bound = true
    // Уход со страницы — отметка времени: так считается время на сайте и отказы
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(true) })
    window.addEventListener("pagehide", () => flush(true))
  }
  if (e.t === "or" || e.t === "co" || queue.length >= 30) flush()
  else if (!timer) timer = setTimeout(flush, 300)
}

export const statPage = (path: string) => push({ t: "pv", path })
export const statProduct = (handle: string) => push({ t: "pr", h: handle })
export const statCart = (handle: string) => push({ t: "ac", h: handle })
export const statCheckout = () => push({ t: "co" })
export const statOrder = (n: string) => push({ t: "or", n })
export const statSearch = (q: string) => push({ t: "sr", q })
