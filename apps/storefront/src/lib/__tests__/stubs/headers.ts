/** Подмена next/headers в тестах: у покупателя одна корзина, входа нет */
export const cookies = async () => ({
  get: (name: string) => (name === "lf_cart" ? { value: "cart_1" } : undefined),
  set: () => undefined,
  delete: () => undefined,
})
