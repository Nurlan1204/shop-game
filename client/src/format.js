export const money = (n) => `${Math.round(n).toLocaleString('ru-RU')} ₸`;
export const signedMoney = (n) => (n > 0 ? `+${money(n)}` : n < 0 ? `−${money(-n)}` : money(0));
export const num = (n, digits = 1) => Number(n).toLocaleString('ru-RU', { maximumFractionDigits: digits });

export const TYPE_NAMES = {
  purchase: 'Поставка',
  delivery_fee: 'Доставка',
  sale: 'Продажа',
  rent: 'Аренда',
  store_open: 'Расширение',
  withdrawal: 'Забрал себе',
};

export const SOURCE_NAMES = {
  manual: 'Игрок',
  auto: 'Автоматизация',
  sim: 'Покупатели',
};

export const STAGES = [
  { id: 'kiosk', name: 'Ларёк', icon: '🛖' },
  { id: 'shop', name: 'Магазин', icon: '🏪' },
  { id: 'network', name: 'Сеть', icon: '🏬' },
];

export const STATUS_NAMES = {
  ordered: 'Заказано',
  partial: 'Заказано частично',
  no_money: 'Нет денег',
  no_space: 'Нет места',
};

// Сколько дней хватит товара по прогнозу.
export function daysLeft(qty, forecast) {
  if (qty === 0) return 'нет в наличии';
  if (!forecast || forecast < 0.05) return 'спроса нет';
  const d = qty / forecast;
  if (d < 1) return 'кончится сегодня';
  return `хватит на ~${Math.floor(d)} дн.`;
}
