// Правила автоматизации: «если остаток < порога — заказать».
// Описание — docs/DESIGN.md, раздел 7.
import { pool, withTransaction } from './db.js';
import { purchaseInTx } from './game.js';
import { GameError } from './ledger.js';
import { isUnlocked } from './config.js';

function intOrError(value, what, min) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min) throw new GameError(`${what}: нужно целое число не меньше ${min}`);
  return n;
}

// Сколько заказать по правилу.
export function orderQuantity(rule, currentQty, forecast) {
  if (rule.mode === 'fixed') return rule.order_qty;
  // «Под прогноз»: чтобы хватило на cover_days дней.
  return Math.max(1, Math.ceil(forecast * rule.cover_days) - currentQty);
}

export async function createRule(input) {
  const mode = input.mode === 'forecast' ? 'forecast' : 'fixed';
  const threshold = intOrError(input.threshold, 'Порог', 0);
  const orderQty = mode === 'fixed' ? intOrError(input.orderQty, 'Количество заказа', 1) : 0;
  const coverDays = mode === 'forecast' ? intOrError(input.coverDays ?? 3, 'Дней запаса', 1) : 3;

  if (!Number.isInteger(Number(input.storeId))) throw new GameError('Магазин не найден');
  if (!Number.isInteger(Number(input.productId))) throw new GameError('Товар не найден');

  return withTransaction(async (client) => {
    const { rows: [game] } = await client.query('select day, stage from game where id = 1');
    const { rows: [store] } = await client.query('select id from stores where id = $1', [input.storeId]);
    if (!store) throw new GameError('Магазин не найден');
    const { rows: [product] } = await client.query('select * from products where id = $1', [input.productId]);
    if (!product) throw new GameError('Товар не найден');
    if (!isUnlocked(product.unlock_stage, game.stage)) {
      throw new GameError(`Товар «${product.name}» откроется на следующем этапе`);
    }
    const { rows: [rule] } = await client.query(
      `insert into automation_rules (store_id, product_id, threshold, mode, order_qty, cover_days, created_day)
       values ($1, $2, $3, $4, $5, $6, $7) returning *`,
      [input.storeId, input.productId, threshold, mode, orderQty, coverDays, game.day],
    );
    return rule;
  });
}

export async function setRuleEnabled(id, enabled) {
  const { rows: [rule] } = await pool.query(
    'update automation_rules set enabled = $2 where id = $1 returning *', [id, Boolean(enabled)],
  );
  if (!rule) throw new GameError('Правило не найдено');
  return rule;
}

export async function deleteRule(id) {
  const { rowCount } = await pool.query('delete from automation_rules where id = $1', [id]);
  if (rowCount === 0) throw new GameError('Правило не найдено');
  return { message: 'Правило удалено' };
}

export async function listRules() {
  const { rows } = await pool.query(
    `select r.*, s.name as store_name, p.name as product_name, p.emoji,
            (select count(*) from automation_events e where e.rule_id = r.id)::int as fired
     from automation_rules r
     join stores s on s.id = r.store_id
     join products p on p.id = r.product_id
     order by r.id`,
  );
  return rows.map((r) => ({
    id: r.id, storeId: r.store_id, storeName: r.store_name,
    productId: r.product_id, productName: r.product_name, emoji: r.emoji,
    threshold: r.threshold, mode: r.mode, orderQty: r.order_qty, coverDays: r.cover_days,
    enabled: r.enabled, createdDay: r.created_day, fired: r.fired,
  }));
}

export async function listEvents({ limit = 100 } = {}) {
  const { rows } = await pool.query(
    `select e.*, s.name as store_name, p.name as product_name, p.emoji
     from automation_events e
     join stores s on s.id = e.store_id
     join products p on p.id = e.product_id
     order by e.id desc limit $1`,
    [limit],
  );
  return rows.map((e) => ({
    id: Number(e.id), day: e.day, ruleId: e.rule_id, storeName: e.store_name,
    productName: e.product_name, emoji: e.emoji, status: e.status,
    operationId: e.operation_id && Number(e.operation_id), message: e.message,
  }));
}

/**
 * Проверить все включённые правила в конце дня (внутри транзакции дня).
 * Каждый заказ — в своей точке сохранения (savepoint): если заказ не прошёл,
 * откатывается только он, а не весь день.
 */
export async function runAutomation(client, day) {
  const { rows: rules } = await client.query(
    `select r.*, st.qty, f.value as forecast, p.name as product_name, p.unlock_stage, s.name as store_name
     from automation_rules r
     join stores s on s.id = r.store_id
     join stock st on st.store_id = r.store_id and st.product_id = r.product_id
     join demand_forecast f on f.store_id = r.store_id and f.product_id = r.product_id
     join products p on p.id = r.product_id
     where r.enabled
     order by r.id`,
  );

  const events = [];
  for (const rule of rules) {
    if (rule.qty >= rule.threshold) continue; // запаса хватает — правило не срабатывает

    const qty = orderQuantity(rule, rule.qty, rule.forecast);
    const how = rule.mode === 'fixed'
      ? `${qty} шт. (фиксировано)`
      : `${qty} шт. (прогноз ${rule.forecast.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} × ${rule.cover_days} дн. − остаток ${rule.qty})`;
    let event;

    await client.query('savepoint auto_order');
    try {
      const result = await purchaseInTx(client, {
        storeId: rule.store_id, productId: rule.product_id, qty, source: 'auto',
      });
      await client.query('release savepoint auto_order');
      event = {
        status: result.delivered < qty ? 'partial' : 'ordered',
        operationId: result.operationId,
        message: `${rule.product_name}: остаток ${rule.qty} < ${rule.threshold}, заказано ${how}. ${result.message}`,
      };
    } catch (err) {
      await client.query('rollback to savepoint auto_order');
      if (!(err instanceof GameError)) throw err;
      event = {
        status: err.message.startsWith('Склад заполнен') ? 'no_space' : 'no_money',
        operationId: null,
        message: `${rule.product_name}: остаток ${rule.qty} < ${rule.threshold}, хотели заказать ${how}, но пропущено. ${err.message}`,
      };
    }

    await client.query(
      `insert into automation_events (day, rule_id, store_id, product_id, status, operation_id, message)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [day, rule.id, rule.store_id, rule.product_id, event.status, event.operationId, event.message],
    );
    events.push({ ruleId: rule.id, storeName: rule.store_name, ...event });
  }
  return events;
}
