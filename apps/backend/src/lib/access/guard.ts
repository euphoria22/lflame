import { MedusaContainer } from "@medusajs/framework/types"
import { MedusaNextFunction, MedusaRequest, MedusaResponse } from "@medusajs/framework/http"
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils"
import { ACCESS_MODULE } from "../../modules/access"
import AccessModuleService from "../../modules/access/service"
import { loadSettings } from "../salary/salary"
import { describe, entityOf, limitBody } from "./describe"
import { allowed, Level, PRESETS, Role, sectionOf } from "./sections"

/**
 * Права сотрудников и журнал действий в админке (ТЗ, п. 9.3).
 * Владелец (из «Зарплат») может всё. У остальных — роль; учётная запись без роли может всё, как раньше
 * (владелец видит предупреждение). Пока владелец не назначен, права не проверяются.
 * Секретные API-ключи (сайт, CMS) не проверяются и в журнал не пишутся.
 */

export type Access = { roles: Role[]; users: Record<string, string> }

export const accessSvc = (c: MedusaContainer) => c.resolve<AccessModuleService>(ACCESS_MODULE)

export async function loadAccess(c: MedusaContainer): Promise<Access> {
  const raw = await accessSvc(c).getDoc<Partial<Access>>("roles")
  const roles = (raw?.roles?.length ? raw.roles : PRESETS).map((r) =>
    // Журнал действий добавлен позже (11.12.2026): «Бэк-офису» — смотреть, остальным — нет, пока владелец не поменяет
    r.sections.journal ? r : { ...r, sections: { ...r.sections, journal: (r.id === "backoffice" || /б[еэ]к.?офис/i.test(r.name) ? "view" : "none") as Level } })
    // Сверка МС добавлена 11.12.2026 (ТЗ, п. 9.11): «Бэк-офису» — смотреть, остальным — нет, пока владелец не поменяет
    .map((r) => r.sections.recon ? r : { ...r, sections: { ...r.sections, recon: (r.id === "backoffice" || /б[еэ]к.?офис/i.test(r.name) ? "view" : "none") as Level } })
  return { roles, users: raw?.users ?? {} }
}

let cache: { at: number; access: Access; owners: string[] } | null = null
const TTL = 20_000
export const resetAccessCache = () => { cache = null }

async function current(c: MedusaContainer) {
  if (cache && Date.now() - cache.at < TTL) return cache
  const [access, s] = await Promise.all([loadAccess(c), loadSettings(c)])
  cache = { at: Date.now(), access, owners: s.owners }
  return cache
}

/** Роль пользователя: null — может всё (владелец, без роли, владелец не назначен) */
export async function roleOf(c: MedusaContainer, userId: string): Promise<{ owner: boolean; role: Role | null }> {
  const { access, owners } = await current(c)
  if (!owners.length || owners.includes(userId)) return { owner: owners.includes(userId), role: null }
  const rid = access.users[userId]
  return { owner: false, role: access.roles.find((r) => r.id === rid) ?? null }
}

const names = new Map<string, { name: string; at: number }>()
export async function nameOf(c: MedusaContainer, id: string) {
  const hit = names.get(id)
  if (hit && Date.now() - hit.at < 600_000) return hit.name
  const [u, s] = await Promise.all([
    c.resolve(Modules.USER).retrieveUser(id).catch(() => null) as Promise<{ first_name?: string | null; last_name?: string | null; email?: string } | null>,
    loadSettings(c).catch(() => null),
  ])
  // Имя из «Зарплат» (как сотрудника знают в магазине), иначе из профиля, иначе почта
  const name = s?.employees.find((e) => e.user_id === id)?.name || [u?.first_name, u?.last_name].filter(Boolean).join(" ") || u?.email || id
  names.set(id, { name, at: Date.now() })
  return name
}

/** Не пишем в журнал: настройки вида таблиц и служебное */
const SKIP_AUDIT = [/^\/admin\/segments\/run/, /^\/admin\/views/, /^\/admin\/feature-flags/, /^\/admin\/locales/, /^\/admin\/notifications/]

type Req = MedusaRequest & { auth_context?: { actor_id?: string; actor_type?: string } }

export async function accessGuard(req: MedusaRequest, res: MedusaResponse, next: MedusaNextFunction) {
  const r = req as Req
  const uid = r.auth_context?.actor_id
  if (!uid || r.auth_context?.actor_type !== "user") return next()
  const path = (req.originalUrl || req.url).split("?")[0]
  const method = req.method.toUpperCase()
  try {
    const { role } = await roleOf(req.scope, uid)
    if (role) {
      const a = allowed(role, method, path)
      if (!a.ok) {
        res.status(403).json({ type: "not_allowed", message: `Нет доступа: «${a.section.label}» (${a.level === "view" ? "смотреть" : "менять"}). Попросите владельца открыть доступ в «Сотрудниках и правах».` })
        return
      }
    }
  } catch (e) {
    // Права не прочитались (например, база недоступна) — не блокируем работу магазина
    req.scope.resolve(ContainerRegistrationKeys.LOGGER).warn(`Права: ${(e as Error).message}`)
  }
  if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS" && !SKIP_AUDIT.some((re) => re.test(path))) {
    // id созданной записи (новый товар, клиент, промокод) берём из ответа — чтобы в журнале была ссылка
    let created: string | null = null
    const json = res.json.bind(res)
    res.json = ((data: unknown) => {
      try {
        const obj = data && typeof data === "object" ? Object.values(data as Record<string, unknown>).find((v) => v && typeof v === "object" && typeof (v as { id?: unknown }).id === "string") : null
        created = obj ? (obj as { id: string }).id : null
      } catch { /* не мешаем ответу */ }
      return json(data)
    }) as typeof res.json
    res.on("finish", () => {
      // Тело читаем после ответа: парсер тела может стоять после этой проверки
      const body = req.body
      void (async () => {
        await accessSvc(req.scope).createAuditEntries({
          user_id: uid, user_name: await nameOf(req.scope, uid), method, path,
          section: sectionOf(path)?.id ?? (path.startsWith("/admin/home") ? "home" : path.startsWith("/admin/salary") ? "salary" : null),
          action: describe(method, path), entity_id: entityOf(path) ?? (created && /^(order|prod|cus|promo|plist)_/.test(created) ? created : null), status: res.statusCode,
          body: limitBody(body) as Record<string, unknown> | null,
        })
      })().catch((e: Error) => req.scope.resolve(ContainerRegistrationKeys.LOGGER).warn(`Журнал действий: ${e.message}`))
    })
  }
  next()
}
