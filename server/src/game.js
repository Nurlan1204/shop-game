// Игровые действия. Каждое действие выполняется в одной транзакции.
import { pool, withTransaction } from './db.js';
import { recordOperation, GameError } from './ledger.js';
import {
  START_CASH, DELIVERY_FEE, PRODUCTS, STORE_KINDS, MAX_STORES,
  UPGRADE_TO_SHOP_COST, OPEN_STORE_COST, UPGRADE_RESERVE, OPEN_STORE_RESERVE,
  FORECAST_INITIAL, REPUTATION_INITIAL, isUnlocked,
} from './config.js';

// ---------- вспомогательные функции ----------

// Сумма для сообщений игроку: 30000 → «30 000 ₸».
const tg = (n) => `${Number(n).toLocaleString('ru-RU')} ₸`;

function positiveInt(value, what) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) {
    throw new GameError(`${what}: нужно целое число больше нуля`);
  }
  return n;
}

// Заблокировать запись игры до конца транзакции: действия выполняются строго по очереди.
async function lockGame(client) {
  const { rows: [game] } = await client.query('select * from game where id = 1 for update');
  if (!game) throw new GameError('Игра не создана. Запустите npm run db:setup');
  return game;
}

async function loadStore(client, storeId) {
  if (!Number.isInteger(Number(storeId))) throw new GameError('Магазин не найден');
  const { rows: [store] } = await client.query('select * from stores where id = $1', [storeId]);
  if (!store) throw new GameError('Магазин не найден');
  return store;
}

async function loadProduct(client, productId, stage) {
  if (!Number.isInteger(Number(productId))) throw new GameError('Товар не найден');
  const { rows: [product] } = await client.query('select * from products where id = $1', [productId]);
  if (!product) throw new GameError('Товар не найден');
  if (!isUnlocked(product.unlock_stage, stage)) {
    throw new GameError(`Товар «${product.name}» откроется на следующем этапе`);
  }
  return product;
}

async function stockQty(client, storeId, productId) {
  const { rows: [row] } = await client.query(
    'select qty from stock where store_id = $1 and product_id = $2', [storeId, productId],
  );
  return row ? row.qty : 0;
}

// Создать магазин со складом и прогнозом спроса для всех товаров.
export async function createStore(client, { name, kind, day }) {
  const params = STORE_KINDS[kind];
  const { rows: [store] } = await client.query(
    `insert into stores (name, kind, rent, capacity, base_customers, reputation, opened_day)
     values ($1, $2, $3, $4, $5, $6, $7) returning *`,
    [name, kind, params.rent, params.capacity, params.baseCustomers, REPUTATION_INITIAL, day],
  );
  await client.query(
    `insert into stock (store_id, product_id, qty) select $1, id, 0 from products`, [store.id],
  );
  await client.query(
    `insert into demand_forecast (store_id, product_id, value) select $1, id, $2 from products`,
    [store.id, FORECAST_INITIAL],
  );
  return store;
}

// ---------- новая игра ----------

export async function newGame(seed = Date.now()) {
  return withTransaction(async (client) => {
    await client.query(`
      truncate game, products, stores, stock, operations, operation_items,
               automation_rules, automation_events, demand_forecast,
               adaptation_log, daily_stats
      restart identity cascade`);

    for (const p of PRODUCTS) {
      await client.query(
        `insert into products (code, name, emoji, buy_price, sell_price, unlock_stage, popularity)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [p.code, p.name, p.emoji, p.buyPrice, p.sellPrice, p.unlockStage, p.popularity],
      );
    }
    await client.query(
      'insert into game (id, day, stage, cash, owner_cash, rng_state) values (1, 1, $1, $2, 0, $3)',
      ['kiosk', START_CASH, seed % 2 ** 32],
    );
    await createStore(client, { name: 'Ларёк №1', kind: 'kiosk', day: 1 });
  });
}

// ---------- поставка ----------

export async function purchase({ storeId, productId, qty, source = 'manual' }) {
  return withTransaction((client) => purchaseInTx(client, { storeId, productId, qty, source }));
}

// Вынесено отдельно, чтобы автоматизация могла вызывать поставку внутри своей транзакции.
export async function purchaseInTx(client, { storeId, productId, qty, source }) {
  const requested = positiveInt(qty, 'Количество');
  const game = await lockGame(client);
  const store = await loadStore(client, storeId);
  const product = await loadProduct(client, productId, game.stage);

  // Не больше, чем помещается на склад.
  const current = await stockQty(client, store.id, product.id);
  const free = store.capacity - current;
  if (free <= 0) {
    throw new GameError(`Склад заполнен: ${product.name} ${current} из ${store.capacity} шт.`);
  }
  const delivered = Math.min(requested, free);

  // Хватает ли денег на товар и доставку? Если нет — заказ отклоняется целиком.
  const goodsCost = delivered * product.buy_price;
  const totalCost = goodsCost + DELIVERY_FEE;
  if (game.cash < totalCost) {
    throw new GameError(
      `Не хватает ${tg(totalCost - game.cash)}: заказ стоит ${tg(totalCost)} ` +
      `(товар ${tg(goodsCost)} + доставка ${tg(DELIVERY_FEE)}), в кассе ${tg(game.cash)}`,
    );
  }

  const op = await recordOperation(client, {
    type: 'purchase', source, storeId: store.id, amount: -goodsCost,
    note: `Поставка: ${product.name} × ${delivered}`,
    items: [{ productId: product.id, qtyChange: delivered, unitPrice: product.buy_price }],
  });
  const fee = await recordOperation(client, {
    type: 'delivery_fee', source, storeId: store.id, amount: -DELIVERY_FEE,
    note: `Доставка заказа #${op.id}`,
  });

  const message = delivered < requested
    ? `Привезли ${delivered} из ${requested} шт.: на складе было место только для ${free}`
    : `Привезли ${delivered} шт. ${product.name}`;
  return { operationId: op.id, requested, delivered, totalCost, cashAfter: fee.cashAfter, message };
}

// ---------- продажа ----------

export async function sell({ storeId, productId, qty, source = 'manual' }) {
  return withTransaction(async (client) => {
    const wanted = positiveInt(qty, 'Количество');
    const game = await lockGame(client);
    const store = await loadStore(client, storeId);
    const product = await loadProduct(client, productId, game.stage);

    const current = await stockQty(client, store.id, product.id);
    if (current < wanted) {
      throw new GameError(`Нельзя продать ${wanted} шт.: на складе ${product.name} только ${current}`);
    }

    const amount = wanted * product.sell_price;
    const op = await recordOperation(client, {
      type: 'sale', source, storeId: store.id, amount,
      note: `Продажа: ${product.name} × ${wanted}`,
      items: [{ productId: product.id, qtyChange: -wanted, unitPrice: product.sell_price }],
    });
    return { operationId: op.id, sold: wanted, amount, cashAfter: op.cashAfter,
      message: `Продано ${wanted} шт. ${product.name} на ${tg(amount)}` };
  });
}

// ---------- забрать деньги себе ----------

export async function withdraw({ amount }) {
  return withTransaction(async (client) => {
    const sum = positiveInt(amount, 'Сумма');
    const game = await lockGame(client);
    if (game.cash < sum) {
      throw new GameError(`В кассе только ${tg(game.cash)}, нельзя забрать ${tg(sum)}`);
    }
    const op = await recordOperation(client, {
      type: 'withdrawal', source: 'manual', amount: -sum, ownerAmount: sum,
      note: `Владелец забрал ${tg(sum)}`,
    });
    return { operationId: op.id, cashAfter: op.cashAfter, message: `Вы забрали себе ${tg(sum)}` };
  });
}

// ---------- развитие: ларёк → магазин → сеть ----------

// Что игрок может сделать дальше и почему (для кнопки в интерфейсе).
export function nextStageInfo(game, storeCount) {
  if (game.stage !== 'kiosk' && storeCount >= MAX_STORES) {
    return { action: null, title: 'Сеть построена', available: false, reason: `Максимум ${MAX_STORES} магазинов` };
  }
  const upgrade = game.stage === 'kiosk';
  const cost = upgrade ? UPGRADE_TO_SHOP_COST : OPEN_STORE_COST;
  const reserve = upgrade ? UPGRADE_RESERVE : OPEN_STORE_RESERVE;
  const need = cost + reserve;
  const available = game.cash >= need;
  return {
    action: upgrade ? 'upgrade' : 'open',
    title: upgrade ? 'Перестроить ларёк в магазин' : `Открыть магазин №${storeCount + 1}`,
    cost,
    reserve,
    gives: upgrade
      ? `+4 товара, склад ${STORE_KINDS.shop.capacity} шт., ~${STORE_KINDS.shop.baseCustomers} покупателей в день, аренда ${tg(STORE_KINDS.shop.rent)}`
      : `ещё один магазин со своим складом и покупателями, аренда ${tg(STORE_KINDS.shop.rent)}`,
    available,
    reason: available ? null
      : `Нужно ${tg(need)} в кассе (${tg(cost)} на расширение + ${tg(reserve)} на первую закупку), сейчас ${tg(game.cash)}`,
  };
}

export async function upgradeToShop() {
  return withTransaction(async (client) => {
    const game = await lockGame(client);
    if (game.stage !== 'kiosk') throw new GameError('Ларёк уже перестроен');
    const info = nextStageInfo(game, 1);
    if (!info.available) throw new GameError(info.reason);
    const { rows: [store] } = await client.query('select * from stores order by id limit 1');
    await recordOperation(client, {
      type: 'store_open', source: 'manual', storeId: store.id, amount: -UPGRADE_TO_SHOP_COST,
      note: 'Ларёк перестроен в магазин',
    });
    const shop = STORE_KINDS.shop;
    await client.query(
      `update stores set kind = 'shop', name = 'Магазин №1', rent = $2, capacity = $3, base_customers = $4
       where id = $1`,
      [store.id, shop.rent, shop.capacity, shop.baseCustomers],
    );
    await client.query(`update game set stage = 'shop' where id = 1`);
    return { message: 'Ларёк стал магазином! Открылись новые товары: молоко, кофе, яблоки, сыр' };
  });
}

export async function openStore() {
  return withTransaction(async (client) => {
    const game = await lockGame(client);
    if (game.stage === 'kiosk') throw new GameError('Сначала перестройте ларёк в магазин');
    const { rows: [{ count }] } = await client.query('select count(*)::int as count from stores');
    const info = nextStageInfo(game, count);
    if (!info.available) throw new GameError(info.reason);
    const name = `Магазин №${count + 1}`;
    const store = await createStore(client, { name, kind: 'shop', day: game.day });
    await recordOperation(client, {
      type: 'store_open', source: 'manual', storeId: store.id, amount: -OPEN_STORE_COST,
      note: `Открыт ${name}`,
    });
    await client.query(`update game set stage = 'network' where id = 1`);
    return { storeId: store.id, message: `Открыт ${name}. Теперь у вас сеть! Склад нового магазина пуст — закажите товар` };
  });
}

// ---------- состояние игры ----------

export async function getState() {
  const { rows: [game] } = await pool.query('select day, stage, cash, owner_cash from game where id = 1');
  if (!game) throw new GameError('Игра не создана. Запустите npm run db:setup');

  const { rows: products } = await pool.query(
    'select id, code, name, emoji, buy_price, sell_price, unlock_stage from products order by id',
  );
  const { rows: stores } = await pool.query('select * from stores order by id');
  const { rows: stock } = await pool.query(
    `select s.store_id, s.product_id, s.qty, f.value as forecast
     from stock s join demand_forecast f using (store_id, product_id)`,
  );

  return {
    day: game.day,
    stage: game.stage,
    cash: game.cash,
    ownerCash: game.owner_cash,
    deliveryFee: DELIVERY_FEE,
    nextStage: nextStageInfo(game, stores.length),
    products: products.map((p) => ({
      id: p.id, code: p.code, name: p.name, emoji: p.emoji,
      buyPrice: p.buy_price, sellPrice: p.sell_price,
      unlockStage: p.unlock_stage, unlocked: isUnlocked(p.unlock_stage, game.stage),
    })),
    stores: stores.map((s) => ({
      id: s.id, name: s.name, kind: s.kind, rent: s.rent, capacity: s.capacity,
      reputation: Math.round(s.reputation * 10) / 10,
      stock: stock
        .filter((row) => row.store_id === s.id)
        .map((row) => ({ productId: row.product_id, qty: row.qty, forecast: Math.round(row.forecast * 10) / 10 })),
    })),
  };
}

// ---------- сверка ----------
// Пересчитать всё из журнала операций и сравнить с текущим состоянием.

export async function reconcile() {
  const { rows: [game] } = await pool.query('select cash, owner_cash from game where id = 1');
  const { rows: [sums] } = await pool.query(
    `select coalesce(sum(amount), 0)::int as cash_change,
            coalesce(sum(owner_amount), 0)::int as owner_change,
            count(*)::int as operations
     from operations`,
  );
  const { rows: stockRows } = await pool.query(
    `select s.store_id, s.product_id, p.name, s.qty as actual,
            coalesce(m.expected, 0)::int as expected
     from stock s
     join products p on p.id = s.product_id
     left join (
       select o.store_id, i.product_id, sum(i.qty_change) as expected
       from operation_items i join operations o on o.id = i.operation_id
       group by o.store_id, i.product_id
     ) m on m.store_id = s.store_id and m.product_id = s.product_id
     order by s.store_id, s.product_id`,
  );

  const cashExpected = START_CASH + sums.cash_change;
  const stockMismatches = stockRows.filter((r) => r.actual !== r.expected);

  return {
    operations: sums.operations,
    cash: { actual: game.cash, expected: cashExpected, ok: game.cash === cashExpected },
    ownerCash: { actual: game.owner_cash, expected: sums.owner_change, ok: game.owner_cash === sums.owner_change },
    stock: { checked: stockRows.length, mismatches: stockMismatches, ok: stockMismatches.length === 0 },
    ok: game.cash === cashExpected && game.owner_cash === sums.owner_change && stockMismatches.length === 0,
  };
}
