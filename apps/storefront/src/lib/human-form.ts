/**
 * Защита форм, которые отправляют письма (вход по коду, подписка, «сообщить о поступлении»), от ботов:
 * скрытое поле-ловушка (человек его не видит и не заполняет) и время на форме (человек вводит почту хотя бы пару секунд).
 * Ботам отвечаем «ок», но письмо не отправляем — чтобы не подсказывать, что их поймали.
 */
export type HumanFields = { hp?: unknown; ts?: unknown }

export function looksLikeBot(body: HumanFields): boolean {
  if (typeof body.hp === "string" && body.hp.trim() !== "") return true
  const ts = Number(body.ts)
  if (!Number.isFinite(ts)) return true
  const elapsed = Date.now() - ts
  return elapsed < 1000 || elapsed > 86_400_000
}
