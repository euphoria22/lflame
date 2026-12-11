import { MedusaContainer } from "@medusajs/framework/types"
import { Modules } from "@medusajs/framework/utils"
import { loadSettings } from "../salary/salary"
import { accessSvc, loadAccess, resetAccessCache, Access } from "./guard"
import { Level, PRESETS, Role, SECTIONS } from "./sections"

/** Страница «Сотрудники и права» (ТЗ, п. 9.3): роли, кому какая, журнал действий */

const LEVELS: Level[] = ["none", "view", "edit"]

export async function accessView(c: MedusaContainer) {
  const [access, s, users] = await Promise.all([
    loadAccess(c), loadSettings(c),
    c.resolve(Modules.USER).listUsers({}, { take: 200 }) as Promise<{ id: string; email: string; first_name?: string | null; last_name?: string | null }[]>,
  ])
  return {
    sections: SECTIONS.map(({ id, label, hint }) => ({ id, label, hint })),
    roles: access.roles,
    presets: PRESETS,
    users: users.map((u) => ({
      id: u.id, email: u.email, name: [u.first_name, u.last_name].filter(Boolean).join(" "),
      owner: s.owners.includes(u.id), role: access.users[u.id] ?? null,
      employee: s.employees.find((e) => e.user_id === u.id)?.name ?? null,
    })),
    owners_set: s.owners.length > 0,
  }
}

export async function saveAccess(c: MedusaContainer, patch: Partial<Access>) {
  const cur = await loadAccess(c)
  const next: Access = { ...cur }
  if (patch.roles) {
    next.roles = patch.roles.map((r) => {
      const name = String(r.name ?? "").trim().slice(0, 40)
      if (!name) throw new Error("У роли нет названия")
      const sections: Record<string, Level> = {}
      for (const sec of SECTIONS) sections[sec.id] = LEVELS.includes(r.sections?.[sec.id] as Level) ? (r.sections[sec.id] as Level) : "none"
      return { id: String(r.id || "").trim().slice(0, 40) || `role${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, name, sections } as Role
    })
    if (!next.roles.length) throw new Error("Нужна хотя бы одна роль")
  }
  if (patch.users) {
    const ids = new Set(next.roles.map((r) => r.id))
    next.users = Object.fromEntries(Object.entries(patch.users).filter(([, rid]) => rid && ids.has(rid)))
  } else {
    // Роль удалили — снимаем её с людей (они получат полный доступ, владелец увидит предупреждение)
    const ids = new Set(next.roles.map((r) => r.id))
    next.users = Object.fromEntries(Object.entries(next.users).filter(([, rid]) => ids.has(rid)))
  }
  await accessSvc(c).putDoc("roles", next)
  resetAccessCache()
  return next
}

export type LogQuery = { user?: string; section?: string; q?: string; from?: string; to?: string; entity?: string; offset?: number }

export async function auditLog(c: MedusaContainer, q: LogQuery) {
  const filters: Record<string, unknown> = {}
  if (q.user) filters.user_id = q.user
  if (q.section) filters.section = q.section
  if (q.entity) filters.entity_id = q.entity
  const range: Record<string, Date> = {}
  if (q.from && /^\d{4}-\d{2}-\d{2}$/.test(q.from)) range.$gte = new Date(`${q.from}T00:00:00+06:00`)
  if (q.to && /^\d{4}-\d{2}-\d{2}$/.test(q.to)) range.$lt = new Date(Date.parse(`${q.to}T00:00:00+06:00`) + 86400_000)
  if (Object.keys(range).length) filters.created_at = range
  if (q.q) filters.$or = [{ action: { $ilike: `%${q.q}%` } }, { path: { $ilike: `%${q.q}%` } }, { user_name: { $ilike: `%${q.q}%` } }]
  const [rows, count] = await accessSvc(c).listAndCountAuditEntries(filters, { take: 100, skip: Math.max(0, q.offset ?? 0), order: { created_at: "DESC" } })
  return { rows, count }
}

/** Журнал хранится 180 дней */
export async function cleanupAudit(c: MedusaContainer) {
  const old = await accessSvc(c).listAuditEntries({ created_at: { $lt: new Date(Date.now() - 180 * 86400_000) } }, { take: 5000, select: ["id"] })
  if (old.length) await accessSvc(c).deleteAuditEntries(old.map((r) => r.id))
  return old.length
}
