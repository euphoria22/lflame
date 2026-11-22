import { NextRequest, NextResponse } from "next/server"

/**
 * Нормализация адресов одним 301-редиректом (ТЗ, п. 7.2, 7.4, 7.9):
 * слеш на конце, заглавные буквы, двойные слеши, index.html, ?page=1.
 * http→https и www→без www — на уровне веб-сервера (nginx).
 */
export function proxy(req: NextRequest) {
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

  if (url.searchParams.get("page") === "1") { url.searchParams.delete("page"); changed = true }

  if (!changed) return NextResponse.next()
  url.pathname = path || "/"
  return NextResponse.redirect(url, 301)
}

export const config = {
  // Служебные пути Next.js, картинки и файлы — без обработки
  matcher: ["/((?!_next/|api/|favicon\\.ico|icon|apple-icon|robots\\.txt|sitemap).*)"],
}
