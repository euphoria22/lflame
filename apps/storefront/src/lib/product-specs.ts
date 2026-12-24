/** Характеристики товара — строки «Ключ: значение» из карточки (ТЗ, п. 6.3) */
export const specLines = (specs: string | null | undefined) => (specs ?? "").split(/\n+/).map((l) => l.trim()).filter(Boolean)
export const SPEC_LINE = /^([^:]{1,40}):\s*(.+)$/
export const isComposition = (l: string) => /\d\s*%/.test(l)

/**
 * «Состав: 100% хлопок» → ключ и значение; строка без подписи с процентами — «Состав».
 * Остальные строки без подписи — это текст о товаре (на старом сайте он бывал внутри характеристик), он идёт в «Описание».
 */
export function specRows(specs: string | null | undefined): { key: string; value: string }[] {
  return specLines(specs).flatMap((l) => {
    const m = SPEC_LINE.exec(l)
    if (m) return [{ key: m[1].trim(), value: m[2].trim() }]
    return isComposition(l) ? [{ key: "Состав", value: l }] : []
  })
}
