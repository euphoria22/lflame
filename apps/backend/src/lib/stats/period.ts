/** Начало дня по Москве (UTC+3, без перехода на летнее время). */
const mskStart = (d: string) => new Date(`${d}T00:00:00+03:00`)
const DAY = 86400000

/** Период из ?from=ГГГГ-ММ-ДД&to=ГГГГ-ММ-ДД (обе даты включительно, по Москве); по умолчанию — 30 дней. Ошибка — текстом. */
export function parsePeriod(q: { from?: string; to?: string }): { from: Date; to: Date } | string {
  const re = /^\d{4}-\d{2}-\d{2}$/
  const today = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10)
  const toDay = q.to && re.test(q.to) ? q.to : today
  const fromDay = q.from && re.test(q.from) ? q.from : new Date(mskStart(toDay).getTime() - 29 * DAY + 3 * 3600000).toISOString().slice(0, 10)
  const from = mskStart(fromDay)
  const to = new Date(mskStart(toDay).getTime() + DAY)
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) return "Неверный период"
  if (to.getTime() - from.getTime() > 400 * DAY) return "Период — не больше 400 дней"
  return { from, to }
}
