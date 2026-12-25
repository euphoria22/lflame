/**
 * Размер из ссылки ?size=… (карточка каталога, микроразметка, выгрузки). Закончившийся тоже выбирается:
 * покупатель видит то же, что при нажатии на размер, — «Сообщить о поступлении», а не «В корзину».
 */
export function variantFromLink<T extends { size: string; available: number }>(variants: T[], search: string): T | undefined {
  const size = new URLSearchParams(search).get("size")
  if (!size) return undefined
  const same = variants.filter((v) => v.size === size)
  return same.find((v) => v.available > 0) ?? same[0]
}
