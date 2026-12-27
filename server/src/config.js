// Все игровые числа в одном месте. Подробное описание — docs/DESIGN.md.

export const START_CASH = 5000;
export const DELIVERY_FEE = 200; // за каждый заказ поставщику
export const MAX_STORES = 5;

export const STAGES = ['kiosk', 'shop', 'network'];
export const STAGE_NAMES = { kiosk: 'Ларёк', shop: 'Магазин', network: 'Сеть' };

// Параметры точек продаж по типу.
export const STORE_KINDS = {
  kiosk: { rent: 500, capacity: 40, baseCustomers: 15 },
  shop: { rent: 1500, capacity: 150, baseCustomers: 35 },
};

export const UPGRADE_TO_SHOP_COST = 20000;
export const OPEN_STORE_COST = 60000;
// Сколько денег должно остаться после расширения — на первую закупку товара.
// Без этого игрок может потратить всё на стройку и обанкротиться: нечем закупать,
// покупатели уходят, репутация падает.
export const UPGRADE_RESERVE = 10000;
export const OPEN_STORE_RESERVE = 20000;

// popularity — скрытая популярность на рынке (вес при выборе товара покупателем).
export const PRODUCTS = [
  { code: 'water', name: 'Вода', emoji: '🥤', buyPrice: 80, sellPrice: 150, unlockStage: 'kiosk', popularity: 3 },
  { code: 'bread', name: 'Хлеб', emoji: '🍞', buyPrice: 100, sellPrice: 160, unlockStage: 'kiosk', popularity: 3 },
  { code: 'chips', name: 'Чипсы', emoji: '🍟', buyPrice: 150, sellPrice: 250, unlockStage: 'kiosk', popularity: 2 },
  { code: 'gum', name: 'Жвачка', emoji: '🍬', buyPrice: 50, sellPrice: 100, unlockStage: 'kiosk', popularity: 1 },
  { code: 'milk', name: 'Молоко', emoji: '🥛', buyPrice: 250, sellPrice: 380, unlockStage: 'shop', popularity: 3 },
  { code: 'coffee', name: 'Кофе', emoji: '☕', buyPrice: 300, sellPrice: 500, unlockStage: 'shop', popularity: 2 },
  { code: 'apples', name: 'Яблоки', emoji: '🍎', buyPrice: 400, sellPrice: 650, unlockStage: 'shop', popularity: 2 },
  { code: 'cheese', name: 'Сыр', emoji: '🧀', buyPrice: 900, sellPrice: 1400, unlockStage: 'shop', popularity: 1 },
];

// Адаптация
export const FORECAST_INITIAL = 3; // шт. в день
export const FORECAST_ALPHA = 0.3; // скорость подстройки прогноза
export const REPUTATION_INITIAL = 50; // 0..100
export const REPUTATION_TARGET = 0.85; // доля обслуженных, при которой репутация не меняется
export const REPUTATION_SPEED = 10;

// Товар доступен, если его этап не позже текущего этапа игры.
export function isUnlocked(productStage, gameStage) {
  return STAGES.indexOf(productStage) <= STAGES.indexOf(gameStage);
}
