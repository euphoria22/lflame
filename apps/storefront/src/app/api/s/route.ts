import { createHash } from "node:crypto"

import { NextRequest, NextResponse } from "next/server"

import { countryOf } from "@/lib/geo"
import { clientIp, rateLimit } from "@/lib/rate-limit"
import { storeFetch } from "@/lib/store-api"

/**
 * Статистика посещаемости: события из браузера → сервер магазина. Здесь же — устройство, система и браузер по User-Agent,
 * отсев роботов и номер посетителя без cookie: хеш IP и браузера с секретом, меняется каждые сутки. Страна — по IP (lib/geo.ts).
 * IP никуда не сохраняется.
 */
const BOT = /bot|crawl|spider|slurp|lighthouse|headless|pagespeed|preview|facebookexternalhit|facebot|meta-externalagent|python|curl|wget|phantom|monitor/i

function device(ua: string) {
  if (/iPad|Tablet|Android(?!.*Mobile)/i.test(ua)) return "tablet"
  if (/Mobi|iPhone|iPod|Android/i.test(ua)) return "mobile"
  return "desktop"
}
function os(ua: string) {
  if (/iPhone|iPad|iPod/.test(ua)) return "iOS"
  if (/Android/.test(ua)) return "Android"
  if (/Windows/.test(ua)) return "Windows"
  if (/Macintosh|Mac OS X/.test(ua)) return "macOS"
  if (/Linux/.test(ua)) return "Linux"
  return null
}
function browser(ua: string) {
  if (/YaBrowser|YaSearchBrowser|YandexSearch/.test(ua)) return "Яндекс Браузер"
  if (/Edg\//.test(ua)) return "Edge"
  if (/OPR\/|Opera/.test(ua)) return "Opera"
  if (/SamsungBrowser/.test(ua)) return "Samsung"
  if (/Firefox|FxiOS/.test(ua)) return "Firefox"
  if (/Chrome|CriOS/.test(ua)) return "Chrome"
  if (/Safari/.test(ua)) return "Safari"
  return null
}

export async function POST(req: NextRequest) {
  const limited = rateLimit(req, "stats", 120, 60)
  if (limited) return new NextResponse(null, { status: 204 })
  const ua = req.headers.get("user-agent") ?? ""
  if (!ua || BOT.test(ua)) return new NextResponse(null, { status: 204 })
  const body = (await req.json().catch(() => null)) as { sid?: unknown; vid?: unknown; start?: unknown; events?: unknown } | null
  if (!body || typeof body.sid !== "string" || !Array.isArray(body.events)) return new NextResponse(null, { status: 204 })

  const day = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10)
  const vid = typeof body.vid === "string" && /^[A-Za-z0-9-]{8,64}$/.test(body.vid) ? body.vid
    : "h" + createHash("sha256").update(`${process.env.REVALIDATE_SECRET ?? ""}|${day}|${clientIp(req)}|${ua}`).digest("hex").slice(0, 31)
  await storeFetch("/store/site-stats", {
    method: "POST",
    body: { sid: body.sid, vid, device: device(ua), os: os(ua), browser: browser(ua), country: countryOf(clientIp(req)), start: body.start ?? {}, events: body.events.slice(0, 100) },
  }).catch(() => null)
  return new NextResponse(null, { status: 204 })
}
