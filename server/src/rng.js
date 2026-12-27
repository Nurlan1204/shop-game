// Генератор случайных чисел с сохраняемым состоянием (алгоритм mulberry32).
// Состояние хранится в базе (game.rng_state), поэтому одна и та же игра
// с одним и тем же начальным seed всегда даёт одинаковых покупателей.

export function createRng(seed) {
  let a = Number(seed) >>> 0;
  return {
    // Случайное число от 0 (включительно) до 1 (не включительно).
    next() {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    // Целое число от min до max включительно.
    int(min, max) {
      return min + Math.floor(this.next() * (max - min + 1));
    },
    // Выбрать элемент с учётом весов: [{ weight }, ...].
    weighted(items) {
      const total = items.reduce((sum, item) => sum + item.weight, 0);
      let r = this.next() * total;
      for (const item of items) {
        r -= item.weight;
        if (r < 0) return item;
      }
      return items[items.length - 1];
    },
    get state() {
      return a;
    },
  };
}
