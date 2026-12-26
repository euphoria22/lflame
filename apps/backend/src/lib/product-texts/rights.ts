import { MedusaContainer } from "@medusajs/framework/types"
import { loadAccess } from "../access/guard"
import { Role } from "../access/sections"
import { loadSettings } from "../salary/salary"

/**
 * Права на тексты товаров (ТЗ, п. 9.12) — строже общих прав админки (п. 9.3). Там учётная запись без роли может всё,
 * а сбой чтения прав не блокирует. Здесь наоборот: нужно явное право, нет роли — нет права, права не прочитались — отказ.
 * Кэш прав не используем: снятая роль перестаёт действовать сразу.
 */
export type TextRights = { batch: boolean; edit: boolean }

export function textRights(uid: string | undefined, actorType: string | undefined, owners: string[], role: Role | null): TextRights {
  if (!uid || actorType !== "user") return { batch: false, edit: false }
  const owner = owners.includes(uid)
  return { batch: owner, edit: owner || role?.sections?.products === "edit" }
}

export async function rightsOf(c: MedusaContainer, auth: { actor_id?: string; actor_type?: string } | undefined): Promise<TextRights> {
  const [access, s] = await Promise.all([loadAccess(c), loadSettings(c)])
  const rid = auth?.actor_id ? access.users[auth.actor_id] : undefined
  return textRights(auth?.actor_id, auth?.actor_type, s.owners, access.roles.find((r) => r.id === rid) ?? null)
}
