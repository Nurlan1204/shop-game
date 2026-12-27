// Адаптация: прогноз спроса и репутация магазина.
// Описание правил — docs/DESIGN.md, раздел 8.
import { pool, withTransaction } from './db.js';
import {
  FORECAST_ALPHA, FORECAST_INITIAL,
  REPUTATION_INITIAL, REPUTATION_TARGET, REPUTATION_SPEED,
} from './config.js';

const round2 = (x) => Math.round(x * 100) / 100;

/**
 * Прогноз спроса: экспоненциальное сглаживание.
 * новый = старый + α × (спрос_за_день − старый)
 * Спрос = продано + не хватило (сколько хотели купить).
 */
export function nextForecast(old, demand) {
  return round2(old + FORECAST_ALPHA * (demand - old));
}

/**
 * Репутация: растёт, если обслужили больше 85% покупателей, падает — если меньше.
 * Без покупателей не меняется. Всегда в пределах 0..100.
 */
export function nextReputation(old, customers, served) {
  if (customers === 0) return old;
  const share = served / customers;
  const value = old + REPUTATION_SPEED * (share - REPUTATION_TARGET);
  return round2(Math.min(100, Math.max(0, value)));
}

// Множитель числа покупателей от репутации: 50 → ×1.0, 100 → ×1.5, 0 → ×0.5.
export function reputationFactor(reputation) {
  return 0.5 + reputation / 100;
}

/**
 * Обновить параметры адаптации по итогам дня (внутри транзакции дня).
 * dayResult: { storeId, customers, served, demand: Map(productId → { sold, lost }) }
 */
export async function applyDayAdaptation(client, day, dayResult, productNames) {
  const changes = [];

  // Прогноз по каждому товару, который был в продаже.
  for (const [productId, { sold, lost }] of dayResult.demand) {
    const { rows: [row] } = await client.query(
      'select value from demand_forecast where store_id = $1 and product_id = $2',
      [dayResult.storeId, productId],
    );
    const demand = sold + lost;
    const value = nextForecast(row.value, demand);
    if (value === row.value) continue;

    await client.query(
      'update demand_forecast set value = $3 where store_id = $1 and product_id = $2',
      [dayResult.storeId, productId, value],
    );
    const reason = lost > 0
      ? `спрос ${demand} шт.: продано ${sold}, не хватило ${lost}`
      : `спрос ${demand} шт.: продано ${sold}`;
    await client.query(
      `insert into adaptation_log (day, param, store_id, product_id, old_value, new_value, reason)
       values ($1, 'forecast', $2, $3, $4, $5, $6)`,
      [day, dayResult.storeId, productId, row.value, value, reason],
    );
    changes.push({ param: 'forecast', productId, name: productNames.get(productId), old: row.value, value, reason });
  }

  // Репутация магазина.
  const { rows: [store] } = await client.query('select reputation from stores where id = $1', [dayResult.storeId]);
  const reputation = nextReputation(store.reputation, dayResult.customers, dayResult.served);
  if (reputation !== store.reputation) {
    await client.query('update stores set reputation = $2 where id = $1', [dayResult.storeId, reputation]);
    const percent = Math.round((dayResult.served / dayResult.customers) * 100);
    const reason = `обслужено ${dayResult.served} из ${dayResult.customers} покупателей (${percent}%, цель ${REPUTATION_TARGET * 100}%)`;
    await client.query(
      `insert into adaptation_log (day, param, store_id, old_value, new_value, reason)
       values ($1, 'reputation', $2, $3, $4, $5)`,
      [day, dayResult.storeId, store.reputation, reputation, reason],
    );
    changes.push({ param: 'reputation', old: store.reputation, value: reputation, reason });
  }

  return changes;
}

// Текущие параметры адаптации и последние изменения.
export async function getAdaptation({ limit = 100 } = {}) {
  const { rows: forecasts } = await pool.query(
    `select f.store_id, f.product_id, p.name, p.emoji, f.value
     from demand_forecast f join products p on p.id = f.product_id
     order by f.store_id, f.product_id`,
  );
  const { rows: stores } = await pool.query('select id, name, reputation from stores order by id');
  const { rows: log } = await pool.query(
    `select l.id, l.day, l.param, l.store_id, s.name as store_name, p.name as product_name,
            l.old_value, l.new_value, l.reason
     from adaptation_log l
     left join stores s on s.id = l.store_id
     left join products p on p.id = l.product_id
     order by l.id desc limit $1`,
    [limit],
  );
  return {
    initial: { forecast: FORECAST_INITIAL, reputation: REPUTATION_INITIAL },
    rules: {
      forecast: `новый = старый + ${FORECAST_ALPHA} × (спрос за день − старый)`,
      reputation: `репутация += ${REPUTATION_SPEED} × (доля обслуженных − ${REPUTATION_TARGET}), от 0 до 100`,
      customers: 'покупателей в день = база × (0.5 + репутация / 100)',
    },
    stores: stores.map((s) => ({
      id: s.id, name: s.name, reputation: s.reputation,
      forecasts: forecasts.filter((f) => f.store_id === s.id)
        .map((f) => ({ productId: f.product_id, name: f.name, emoji: f.emoji, value: f.value })),
    })),
    log: log.map((l) => ({
      id: Number(l.id), day: l.day, param: l.param, storeName: l.store_name,
      productName: l.product_name, old: l.old_value, value: l.new_value, reason: l.reason,
    })),
  };
}

// Сбросить адаптацию к начальным значениям. Проведённые операции не меняются.
export async function resetAdaptation() {
  return withTransaction(async (client) => {
    const { rows: [game] } = await client.query('select day from game where id = 1 for update');
    await client.query('update demand_forecast set value = $1', [FORECAST_INITIAL]);
    await client.query('update stores set reputation = $1', [REPUTATION_INITIAL]);
    await client.query(
      `insert into adaptation_log (day, param, reason) values ($1, 'reset', $2)`,
      [game.day, `сброс: прогноз ${FORECAST_INITIAL} шт./день, репутация ${REPUTATION_INITIAL}`],
    );
    return { message: 'Адаптация сброшена к начальным значениям' };
  });
}
