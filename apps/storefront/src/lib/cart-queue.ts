/**
 * Запросы, которые меняют данные заказа, по одной корзине идут по очереди: две вкладки или двойное нажатие не создадут
 * два платежа — вторая попытка увидит платёж первой (ТЗ, п. 4.3). Очередь в памяти витрины (она одна), как счётчики в lib/rate-limit.ts.
 */
const queue = new Map<string, Promise<unknown>>()

export async function inCartQueue<T>(cartId: string, run: () => Promise<T>): Promise<T> {
  const mine = (queue.get(cartId) ?? Promise.resolve()).then(run, run)
  queue.set(cartId, mine)
  try {
    return await mine
  } finally {
    if (queue.get(cartId) === mine) queue.delete(cartId)
  }
}
