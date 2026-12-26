/** Тексты товара, у которых есть история (ТЗ, п. 9.12): описание — поле товара, остальное — в metadata */
export const TEXT_KEYS = ["description", "old_site_specs", "seo_title", "seo_description"] as const
export type TextKey = (typeof TEXT_KEYS)[number]
export const LABELS: Record<TextKey, string> = { description: "Описание", old_site_specs: "Характеристики", seo_title: "SEO-заголовок", seo_description: "SEO-описание" }

/** Ключа нет — у товара нет такого поля; null — поле пустое. Откат возвращает именно это различие */
export type Texts = Partial<Record<TextKey, unknown>>

export function textsOf(p: { description: string | null; metadata: Record<string, unknown> | null }): Texts {
  const t: Texts = { description: p.description ?? null }
  for (const k of TEXT_KEYS) if (k !== "description" && p.metadata && k in p.metadata) t[k] = p.metadata[k]
  return t
}

const at = (t: Texts, k: TextKey) => (k in t ? JSON.stringify(t[k] ?? null) : undefined)
export const sameText = (a: Texts, b: Texts, k: TextKey) => at(a, k) === at(b, k)
export const changedKeys = (a: Texts, b: Texts, keys: readonly TextKey[] = TEXT_KEYS): TextKey[] => keys.filter((k) => !sameText(a, b, k))
export const isKey = (k: unknown): k is TextKey => (TEXT_KEYS as readonly unknown[]).includes(k)

/** Пустое поле, null и «нет ключа» для читателя одно и то же; переносы строк браузер присылает по-своему */
export const plain = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").trim() : "")
export const samePlain = (a: unknown, b: unknown) => plain(a) === plain(b)

/**
 * metadata для записи, где тексты не меняются: свои ключи не отправляем. Medusa сливает metadata по ключам, поэтому поле останется как есть,
 * а прочитанный раньше текст не ляжет поверх более поздней правки сотрудника (синхронизация, флажки, фото для постов и т. п.)
 */
export function withoutTexts(m: Record<string, unknown> | null | undefined): Record<string, unknown> {
  return Object.fromEntries(Object.entries(m ?? {}).filter(([k]) => !isKey(k)))
}

export const DESCRIPTION_MAX = 5000
export function cleanDescription(v: unknown): string {
  const t = typeof v === "string" ? v.replace(/\r\n?/g, "\n").trim() : ""
  if (!t) throw new Error("Описание пустое")
  if (t.length > DESCRIPTION_MAX) throw new Error(`Описание — не длиннее ${DESCRIPTION_MAX} символов`)
  return t
}
