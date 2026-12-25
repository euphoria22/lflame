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

/** Абзацы «Описания»: описание товара плюс текст из характеристик без подписи (если его ещё нет в описании). */
export function productText(description: string | null | undefined, specs: string | null | undefined): string[] {
  const paras = (description ?? "").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
  const all = paras.join(" ")
  const extra = specLines(specs).filter((l) => !SPEC_LINE.test(l) && !isComposition(l) && !all.includes(l))
  return [...paras, ...extra]
}

/**
 * Описание для товарных выгрузок: текст со страницы товара, по целым предложениям. Предел: Яндекс — 3000 знаков, Google — 5000.
 * Подпись «Таблица размеров» убирается; кроме названия почти ничего нет — это не описание: null, выгрузка подставит свою строку.
 */
export function feedText(text: string, title: string, max: number): string | null {
  const t = text.replace(/Таблица размеров\.?/gi, "").trim()
  if (t.replace(title, "").trim().length < 40 || /^Оригинальный товар/i.test(t)) return null
  if (t.length <= max) return t
  const cut = t.slice(0, max)
  return cut.slice(0, Math.max(cut.lastIndexOf(". ") + 1, cut.lastIndexOf("\n")) || max).trim()
}
