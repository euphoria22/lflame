/** Подмена next/headers в тестах: у покупателя одна корзина; остальные cookie тест кладёт и читает в globalThis.testCookies */
const jar = () => ((globalThis as { testCookies?: Map<string, string> }).testCookies ??= new Map())

export const cookies = async () => ({
  get: (name: string) => {
    const value = name === "lf_cart" ? "cart_1" : jar().get(name)
    return value === undefined ? undefined : { value }
  },
  set: (name: string, value: string) => void jar().set(name, value),
  delete: (name: string) => void jar().delete(name),
})
