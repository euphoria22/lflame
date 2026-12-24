/**
 * Один Location в ответе (ТЗ, п. 7.9). Next.js 16.4 при первом заходе на страницу с редиректом пишет заголовок дважды:
 * при сборке страницы и ещё раз из свежей записи кэша (build/templates/app-page-runtime.js, res.appendHeader).
 * Браузеры и роботы склеивают строки в «/men/obuv,/men/obuv» и попадают на 404; второй заход — уже из кэша, без ошибки.
 * По стандарту Location бывает только один, поэтому добавление второго заменяем записью поверх.
 * Проверка — infra/scripts/seo-audit/check.py; после обновления Next.js проверить, нужна ли ещё эта правка.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return
  const { ServerResponse } = await import("http")
  const append = ServerResponse.prototype.appendHeader
  ServerResponse.prototype.appendHeader = function (name, value) {
    if (name.toLowerCase() !== "location") return append.call(this, name, value)
    this.setHeader(name, Array.isArray(value) ? value[0] : value)
    return this
  }
}
