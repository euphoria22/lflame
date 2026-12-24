import { NextRequest, NextResponse } from "next/server"

/**
 * Нормализация адресов одним 301-редиректом (ТЗ, п. 7.2, 7.4, 7.9):
 * www, слеш на конце, заглавные буквы, двойные слеши, index.html, ?page=1.
 * http→https — на уровне веб-сервера (Caddy); www Caddy передаёт сюда, чтобы
 * «www + слеш + старый адрес» давали один редирект, а не цепочку из трёх.
 */
export async function proxy(req: NextRequest) {
  // Обычный URL, а не req.nextUrl: NextURL сам дописывает слеш по настройкам и даёт цикл
  const url = new URL(req.url)
  let path = url.pathname
  let changed = false

  // Оптовый кабинет — отдельный адрес b2b.<домен>; внутри сайта это страницы app/(b2b)/b2b/*
  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? url.host).split(",")[0].trim()
  const hostname = host.split(":")[0]
  if (hostname.startsWith("b2b.")) {
    const proto = req.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "")
    const public_ = new URL(`${proto}://${host}${path}${url.search}`)
    if (path === "/b2b" || path.startsWith("/b2b/")) {
      public_.pathname = path.slice(4) || "/"
      return NextResponse.redirect(public_, 301)
    }
    if (path.length > 1 && path.endsWith("/")) { public_.pathname = path.replace(/\/+$/, ""); return NextResponse.redirect(public_, 301) }
    const inner = new URL(req.url)
    inner.pathname = `/b2b${path === "/" ? "" : path}`
    return NextResponse.rewrite(inner)
  }
  // Оптовые страницы по основному адресу — на b2b.<домен>
  if (path === "/b2b" || path.startsWith("/b2b/")) {
    const proto = req.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "")
    return NextResponse.redirect(new URL(`${proto}://b2b.${host}${path.slice(4) || "/"}`), 301)
  }

  // Зеркало www — на основной домен тем же редиректом, что и остальная нормализация
  const www = hostname.startsWith("www.")
  if (www) changed = true

  const fixed = path
    .replace(/\/{2,}/g, "/")
    .replace(/\/index\.html?$/i, "/")
  if (fixed !== path) { path = fixed; changed = true }

  if (path.length > 1 && path.endsWith("/")) { path = path.replace(/\/+$/, ""); changed = true }

  // Регистр приводится только для страниц сайта (не для файлов и API)
  // Личный кабинет не трогаем: в номерах заказов есть заглавные буквы (order_01M6Y…)
  if (path !== path.toLowerCase() && !/\.[a-z0-9]+$/i.test(path) && !path.startsWith("/account/")) { path = path.toLowerCase(); changed = true }

  // Адреса прежнего сайта (Битрикс): служебные страницы. Каталог /catalog/… — app/catalog/[...path]
  const OLD: Record<string, string> = {
    "/policy": "/privacy",
    "/catalog": "/men",
    "/dostavka": "/delivery",
    "/oplata": "/payment",
    "/vozvrat-i-obmen": "/returns",
    "/o-nas": "/about",
    "/politika-konfidenczialnosti": "/privacy",
    "/publichnaya-oferta": "/offer",
    "/blog/zimnyaya-rasprodazha-v-laflamme": "/blog",
  }
  if (OLD[path]) { path = OLD[path]; changed = true }
  // Раздел Sale переименован в Outlet
  if (path === "/sale" || path.startsWith("/sale/")) { path = path.replace(/^\/sale/, "/outlet"); changed = true }

  if (["1", ""].includes(url.searchParams.get("page") ?? "-")) { url.searchParams.delete("page"); changed = true }

  // Каталог старого сайта: обработчик app/catalog/[...path] сам отвечает 301 на итоговую страницу.
  // Здесь только приводим адрес и передаём ему — иначе было бы два редиректа подряд
  if (path.startsWith("/catalog/")) {
    if (!changed) return NextResponse.next()
    const inner = new URL(req.url)
    inner.pathname = path
    return NextResponse.rewrite(inner)
  }

  if (!changed) return (await missingPage(url)) ? NextResponse.rewrite(new URL(NOT_FOUND, req.url)) : NextResponse.next()
  if (www) {
    const proto = req.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", "")
    const target = new URL(`${proto}://${host.replace(/^www\./, "")}`)
    target.pathname = path || "/"
    target.search = url.search
    return NextResponse.redirect(target, 301)
  }
  url.pathname = path || "/"
  return NextResponse.redirect(url, 301)
}

/** Адрес, которого заведомо нет: под ним сайт показывает свою страницу 404 */
const NOT_FOUND = "/men/-"

/**
 * ?page=N, которой у списка нет, — настоящий 404 (ТЗ, п. 7.4). Каталог здесь недоступен, поэтому спрашиваем
 * обработчик этого же сервера; запрос есть только у адресов с ?page=. Не ответил — страницу не блокируем.
 */
async function missingPage(url: URL): Promise<boolean> {
  const page = url.searchParams.get("page")
  if (page === null || !/^\/(men|women|brands|new|outlet|search)(\/|$)/.test(url.pathname)) return false
  if (!/^[1-9]\d*$/.test(page)) return true
  try {
    const q = new URLSearchParams(url.searchParams)
    q.set("path", url.pathname)
    const res = await fetch(`http://127.0.0.1:${process.env.PORT || 8000}/api/listing/exists?${q}`, { signal: AbortSignal.timeout(3000) })
    return res.ok && !((await res.json()) as { exists: boolean }).exists
  } catch {
    return false
  }
}

export const config = {
  // Служебные пути Next.js, картинки и файлы — без обработки
  matcher: ["/((?!_next/|api/|favicon\\.ico|icon|apple-icon|robots\\.txt|sitemap).*)"],
}
