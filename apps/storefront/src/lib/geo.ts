import geoip from "geoip-country"

/**
 * Страна посетителя по IP — для статистики посещаемости (страны по источникам). Двухбуквенный код ISO или null.
 * Сохраняется только страна, сам IP — нигде. База — GeoLite2 от MaxMind (пакет geoip-country, обновляется с выкладкой).
 */
export function countryOf(ip: string): string | null {
  try {
    const c = geoip.lookup(ip.replace(/^::ffff:/, ""))?.country
    return c && /^[A-Z]{2}$/.test(c) ? c : null
  } catch {
    return null
  }
}
