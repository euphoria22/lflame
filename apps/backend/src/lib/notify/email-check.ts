import { timingSafeEqual } from "crypto"
import { promises as dns } from "dns"
import { isIP } from "net"
import { clientIp } from "../admin/login-guard"

/**
 * Проверка email перед отправкой письма (вход по коду, подписка, «сообщить о поступлении»).
 * Боты присылают выдуманные адреса вроде «ja.i..k.o.ch.4.4@gmail.com»: письма на них возвращаются,
 * а каждый возврат портит репутацию нашего почтового адреса — и настоящие письма покупателям уходят в спам.
 */

// Адрес по RFC 5321 без кавычек: без двух точек подряд, без точки в начале и в конце имени
const LOCAL = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/
const DOMAIN = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/

export function isValidEmail(raw: string): boolean {
  const email = raw.trim().toLowerCase()
  if (email.length > 200) return false
  const at = email.lastIndexOf("@")
  if (at < 1) return false
  const local = email.slice(0, at), domain = email.slice(at + 1)
  return local.length <= 64 && LOCAL.test(local) && DOMAIN.test(domain)
}

/** Типичный адрес бота для Gmail: имя «нарезано» точками на кусочки по 1–2 буквы («j.a.i.k.o.c.h») */
function looksLikeBot(email: string): boolean {
  const [local, domain] = email.split("@")
  if (!/^(gmail|googlemail)\.com$/.test(domain)) return false
  const parts = local.split(".")
  if (parts.length < 4) return false
  return parts.filter((p) => p.length <= 2).length / parts.length >= 0.6
}

// У домена должен быть почтовый сервер. Ответы DNS запоминаем на сутки; при сбое DNS не мешаем покупателю
const mx = new Map<string, { ok: boolean; at: number }>()
async function hasMailServer(domain: string): Promise<boolean> {
  const hit = mx.get(domain)
  if (hit && Date.now() - hit.at < 86_400_000) return hit.ok
  const lookup = (d: string) => Promise.race([dns.resolveMx(d), new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), 3000))])
  let ok = true
  try {
    ok = (await lookup(domain)).length > 0
  } catch (e) {
    const code = (e as { code?: string }).code
    if (code === "ENOTFOUND" || code === "ENODATA") {
      // «Домена нет» верим, только если DNS вообще работает: иначе при сбое DNS на сервере не пустили бы и настоящих покупателей
      ok = !(await lookup("gmail.com").then((r) => r.length > 0, () => false))
      if (ok) return true // DNS не работает — ответ не запоминаем
    }
  }
  if (mx.size > 5000) mx.clear()
  mx.set(domain, { ok, at: Date.now() })
  return ok
}

/** null — адрес годится; иначе — текст ошибки для покупателя */
export async function checkEmail(raw: string): Promise<string | null> {
  const email = raw.trim().toLowerCase()
  if (!isValidEmail(email) || looksLikeBot(email)) return "Проверьте email"
  if (!(await hasMailServer(email.slice(email.lastIndexOf("@") + 1)))) return "Проверьте email: такой почты не существует"
  return null
}

/**
 * IP покупателя. Через сайт — тот, что передала витрина, и только вместе с верным секретом: иначе его можно подставить.
 * Напрямую в Medusa (её адрес открыт наружу) — тот, что поставил Caddy (ТЗ, п. 8.3)
 */
function buyerIp(headers: Record<string, unknown>, ip: string | undefined): string {
  const passed = String(headers["x-client-ip"] ?? "")
  if (process.env.STOREFRONT_REVALIDATE_SECRET && fromStorefront(headers) && isIP(passed)) return passed
  return clientIp({ headers: headers as Record<string, string | string[] | undefined>, ip })
}

// Не больше N заявок с одного IP за окно — от ботов, перебирающих адреса
const hits = new Map<string, number[]>()
export function tooManyFromIp(headers: Record<string, unknown>, ip: string | undefined, bucket: string, limit: number, windowMs = 600_000): boolean {
  const key = `${bucket}:${buyerIp(headers, ip)}`
  const now = Date.now()
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs)
  list.push(now)
  hits.set(key, list)
  if (hits.size > 20_000) hits.clear()
  return list.length > limit
}

/**
 * Запрос пришёл от нашего сайта (витрина передаёт общий секрет), а не от бота напрямую в Medusa —
 * адрес Medusa открыт наружу. Секрет не задан (локальная разработка) — пропускаем
 */
export function fromStorefront(headers: Record<string, unknown>): boolean {
  const secret = process.env.STOREFRONT_REVALIDATE_SECRET ?? ""
  if (!secret) return true
  const got = Buffer.from(String(headers["x-form-secret"] ?? ""))
  const want = Buffer.from(secret)
  return got.length === want.length && timingSafeEqual(got, want)
}
