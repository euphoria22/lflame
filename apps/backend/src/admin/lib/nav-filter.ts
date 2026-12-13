/**
 * Права сотрудника в админке и скрытие закрытых разделов меню (ТЗ, п. 9.3).
 *
 * Medusa подключает все наши страницы и виджеты при запуске админки, поэтому этот модуль выполняется
 * на любой странице с первой загрузки — в том числе на стандартных (заказы, товары, их карточки) и после
 * перезагрузки. Меню Medusa не настраивается, поэтому закрытые пункты прячем стилем.
 * Это только удобство: доступ всё равно проверяет сервер.
 * Подключается через `tabbed.tsx` (его импортируют «Главная» и разделы-вкладки), так что отдельного импорта не нужно.
 */

type Level = "none" | "view" | "edit"
export type Me = { owner: boolean; sections: Record<string, Level> }

const APP = "/app"
/** Страницы без входа: здесь права не спрашиваем, а при входе другого сотрудника всё считаем заново */
const PUBLIC = ["/login", "/reset-password", "/invite"]

/** Права текущего входа: ответ сервера или запрос в пути. Ошибку (не вошёл, сеть) не запоминаем — спросим снова */
let mePromise: Promise<Me> | null = null

const fetchMe = (): Promise<Me> => {
  if (!mePromise) {
    const p: Promise<Me> = fetch("/admin/access/me", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => ({ owner: d.owner === true, sections: d.sections ?? {} }))
    p.catch(() => { if (mePromise === p) mePromise = null })
    mePromise = p
  }
  return mePromise
}

/** Мои права; если узнать не удалось — как у сотрудника без роли (сервер всё равно проверит) */
export const loadMe = (): Promise<Me> => fetchMe().catch(() => ({ owner: false, sections: {} }))

export const canSee = (me: Me, section?: string) => !section || me.owner || (me.sections[section] ?? "edit") !== "none"

/** Пункт меню Medusa → разделы прав; пункт прячется, если закрыты все его разделы */
const NAV: [string, string[]][] = [
  ["/app/orders", ["orders"]], ["/app/products", ["products"]], ["/app/inventory", ["products"]], ["/app/customers", ["customers"]],
  ["/app/promotions", ["promo"]], ["/app/price-lists", ["promo"]], ["/app/stats", ["stats", "reports", "recon"]], ["/app/wholesale", ["wholesale"]],
  ["/app/showroom", ["merch"]], ["/app/site-settings", ["settings", "moysklad"]],
]

const STYLE_ID = "lf-nav-filter"
/** Стиль прошлой загрузки в этой вкладке — ставим сразу, чтобы закрытые пункты не мелькали, пока идёт запрос прав */
const CACHE_KEY = "lf-nav-filter"

const navCss = (me: Me) => {
  if (me.owner) return ""
  const hide = NAV.filter(([, secs]) => secs.every((s) => !canSee(me, s))).map(([href]) => `nav a[href="${href}"], aside a[href="${href}"]`)
  return hide.length ? `${hide.join(", ")} { display: none !important; }` : ""
}

const store = {
  get: () => { try { return sessionStorage.getItem(CACHE_KEY) } catch { return null } },
  set: (v: string | null) => {
    try { if (v === null) sessionStorage.removeItem(CACHE_KEY); else sessionStorage.setItem(CACHE_KEY, v) } catch { /* без хранилища — только запрос */ }
  },
}

const setStyle = (css: string) => {
  let el = document.getElementById(STYLE_ID)
  if (!el) {
    el = document.createElement("style")
    el.id = STYLE_ID
    document.head.appendChild(el)
  }
  if (el.textContent !== css) el.textContent = css
}

let applied = false
let loading = false
/** Номер входа: меняется на странице входа, чтобы ответ для прошлого сотрудника не применился */
let login = 0

const isPublic = () => {
  const path = window.location.pathname
  const rest = path.startsWith(APP) ? path.slice(APP.length) : path
  return PUBLIC.some((p) => rest === p || rest.startsWith(`${p}/`))
}

/** Вызывается при загрузке и при каждой смене адреса: права спрашиваем один раз за вход */
function refresh() {
  if (isPublic()) {
    // Вышли или ещё не вошли: следующий вход может быть другого сотрудника
    if (mePromise || applied) login++
    mePromise = null
    applied = false
    store.set(null)
    document.getElementById(STYLE_ID)?.remove()
    return
  }
  if (applied || loading) return
  loading = true
  const at = login
  fetchMe().then((me) => {
    if (at !== login) return // пока ждали ответ, сотрудник вышел
    const css = navCss(me)
    setStyle(css)
    store.set(css)
    applied = true
  })
    .catch(() => { /* не вошли или нет сети — попробуем на следующей странице; запомненный стиль не трогаем */ })
    .finally(() => {
      loading = false
      if (at !== login) refresh()
    })
}

/** Админка — по-русски (ТЗ, п. 9.8): Medusa хранит язык в cookie и localStorage «lng». Ставим один раз на браузер;
 *  если потом сотрудник выберет другой язык в профиле — его выбор не трогаем */
function forceRussian(): boolean {
  try {
    if (!localStorage.getItem("lf-lang-ru") && localStorage.getItem("lng") !== "ru") {
      localStorage.setItem("lf-lang-ru", "1")
      localStorage.setItem("lng", "ru")
      // Medusa сначала смотрит cookie «lng», потом localStorage
      document.cookie = "lng=ru; path=/; max-age=31536000; samesite=lax"
      window.location.reload()
      return true
    }
    localStorage.setItem("lf-lang-ru", "1")
  } catch { /* без хранилища — язык как есть */ }
  return false
}

declare global {
  interface Window { __lfNavFilter?: boolean }
}

function install() {
  if (typeof window === "undefined" || window.__lfNavFilter) return
  window.__lfNavFilter = true
  if (forceRussian()) return
  const cached = store.get()
  if (cached && !isPublic()) setStyle(cached)
  // Переходы внутри админки идут через history (react-router) — следим за ними, без перезагрузки страницы
  for (const m of ["pushState", "replaceState"] as const) {
    const orig = history[m]
    history[m] = function (this: History, ...args: Parameters<History["pushState"]>) {
      const r = orig.apply(this, args)
      queueMicrotask(refresh)
      return r
    }
  }
  window.addEventListener("popstate", refresh)
  refresh()
}

install()
