import type { NextConfig } from "next"
import path from "path"
import { fileURLToPath } from "url"

const dirname = path.dirname(fileURLToPath(import.meta.url))

function imageHosts() {
  // Medusa (фото товаров), CDN и CMS (обложки блога)
  // CMS_PUBLIC_URL — публичный адрес CMS (фото баннеров и блога), если витрина ходит в CMS по внутреннему адресу
  const urls = [process.env.MEDUSA_BACKEND_URL || "http://localhost:9000", process.env.IMAGES_CDN_URL, process.env.CMS_URL || "http://localhost:3001", process.env.CMS_PUBLIC_URL].filter(Boolean) as string[]
  return urls.map((u) => {
    const url = new URL(u)
    return { protocol: url.protocol.replace(":", "") as "http" | "https", hostname: url.hostname, port: url.port, pathname: "/**" }
  })
}

const nextConfig: NextConfig = {
  // ТЗ, п. 7.2: адреса без слеша на конце. Встроенный редирект Next.js отдаёт 308,
  // поэтому он выключен, а 301 делает src/proxy.ts
  trailingSlash: false,
  skipTrailingSlashRedirect: true,
  poweredByHeader: false,
  // Страна посетителя для статистики (src/lib/geo.ts): пакет читает свою базу с диска — его не собираем в бандл
  serverExternalPackages: ["geoip-country"],
  // Номер сборки (BUILD_ID из deploy.sh): открытая вкладка после обновления сайта сама перезагружается,
  // а не падает на файлах, которых в новой сборке уже нет
  deploymentId: process.env.BUILD_ID || undefined,
  // "use cache" + cacheTag: страницы каталога обновляются по событию из Medusa и CMS (ТЗ, п. 7.1)
  cacheComponents: true,
  // Кэш данных в памяти: каталог, страницы товаров, шапка. Стандартных 50 МБ мало — записи вытесняли друг друга,
  // и посетитель ждал повторную загрузку каталога. Память сервера позволяет больше
  cacheMaxMemorySize: 256 * 1024 * 1024,
  // partialPrefetching не включать: с ним Next.js 16.4 на первом переходе к товару вне 200 заранее собранных
  // отдаёт общую заготовку страницы без содержимого — браузер падает на «This page couldn’t load»
  // (React #412, Connection closed), а после обновления страница открывается.
  // Сборка на сервере магазина: меньше параллельных запросов к Medusa (иначе она не выдерживает пика),
  // упавшую страницу — пересобрать ещё раз
  experimental: {
    cpus: 2,
    staticGenerationMaxConcurrency: 4,
    staticGenerationRetryCount: 2,
  },
  images: {
    // Только WebP: AVIF чуть легче, но сжимается в разы дольше (секунды на фото) и грузит процессор сервера —
    // новые фото открывались с задержкой или не открывались, а сайт подтормаживал. Готовые копии хранятся
    // в отдельном томе и переживают выкладки (infra/docker-compose.prod.yml, sfimages): пережатие каждого фото — один раз
    formats: ["image/webp"],
    // Фото товаров не меняются (у нового фото — новое имя файла): готовую копию храним 30 дней
    minimumCacheTTL: 60 * 60 * 24 * 30,
    // Фото товаров: бэкенд Medusa (локально) и S3/CDN (production) — адреса из переменных
    remotePatterns: imageHosts(),
    // Фото на белом фоне сжимаются хорошо; 75 — баланс качества и веса (ТЗ, п. 7.10)
    qualities: [75, 85],
    // Локально фото отдаёт Medusa с localhost; на production — публичный CDN, там запрет остаётся
    dangerouslyAllowLocalIP: process.env.NODE_ENV !== "production",
  },
  turbopack: {
    root: path.resolve(dirname, "../.."),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
}

export default nextConfig
