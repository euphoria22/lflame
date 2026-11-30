import Image from "next/image"

/**
 * Фото товара в кабинете b2b: сжатая копия нужного размера (AVIF/WebP) вместо оригинала.
 * Те же копии, что у розницы, — пережимаются один раз и хранятся 30 дней. Оригинал — по кнопке «Открыть оригинал».
 */
export function B2bImg({ src, alt = "", sizes, priority = false }: { src: string; alt?: string; sizes: string; priority?: boolean }) {
  return (
    <span className="relative block h-full w-full">
      <Image src={src} alt={alt} fill sizes={sizes} quality={75} priority={priority} className="object-contain mix-blend-multiply" />
    </span>
  )
}
