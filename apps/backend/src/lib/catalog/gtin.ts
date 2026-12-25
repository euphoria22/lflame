/**
 * Штрихкод производителя (GTIN) для поисковиков (ТЗ, п. 7.7): 8, 12, 13 или 14 цифр с верной контрольной суммой.
 * Внутренние коды (МойСклад сам создаёт штрихкоды с «2» в начале) и купонные не подходят: ошибочный GTIN хуже, чем никакого.
 */
export function realGtin(code: string | null | undefined): string | null {
  const s = (code ?? "").trim()
  if (!/^(\d{8}|\d{12,14})$/.test(s) || /^0+$/.test(s)) return null
  const sum = [...s].reverse().slice(1).reduce((a, d, i) => a + Number(d) * (i % 2 ? 1 : 3), 0)
  if ((10 - (sum % 10)) % 10 !== Number(s[s.length - 1])) return null
  // EAN-8: внутренние — на 0 и 2; остальные — по 13-значному виду: 02, 04, 2x — внутренние, 05, 98, 99 — купоны
  if (s.length === 8) return /^[02]/.test(s) ? null : s
  return /^(2|0[245]|9[89])/.test(s.padStart(14, "0").slice(1)) ? null : s
}
