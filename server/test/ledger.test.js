// Тесты денег и остатков. Работают с отдельной базой shop_game_test,
// чтобы не трогать вашу игру.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

await import('./setup-test-db.js');
const { pool } = await import('../src/db.js');
const game = await import('../src/game.js');
const { START_CASH, DELIVERY_FEE } = await import('../src/config.js');

let water; // { id, buyPrice, sellPrice }
let cheese;
const STORE = 1;

before(async () => {
  await game.newGame(42);
  const state = await game.getState();
  water = state.products.find((p) => p.code === 'water');
  cheese = state.products.find((p) => p.code === 'cheese');
});

after(() => pool.end());

const stockOf = (state, productId) =>
  state.stores[0].stock.find((s) => s.productId === productId).qty;

test('новая игра: 5 000 ₸ в кассе, пустой склад', async () => {
  const s = await game.getState();
  assert.equal(s.cash, START_CASH);
  assert.equal(s.ownerCash, 0);
  assert.equal(stockOf(s, water.id), 0);
});

test('поставка: запас растёт, деньги уменьшаются на товар + доставку', async () => {
  const r = await game.purchase({ storeId: STORE, productId: water.id, qty: 10 });
  const s = await game.getState();
  assert.equal(r.delivered, 10);
  assert.equal(stockOf(s, water.id), 10);
  assert.equal(s.cash, START_CASH - 10 * water.buyPrice - DELIVERY_FEE);
});

test('продажа: запас уменьшается, деньги растут', async () => {
  const before = await game.getState();
  await game.sell({ storeId: STORE, productId: water.id, qty: 3 });
  const s = await game.getState();
  assert.equal(stockOf(s, water.id), 7);
  assert.equal(s.cash, before.cash + 3 * water.sellPrice);
});

test('нельзя продать больше, чем есть на складе', async () => {
  const before = await game.getState();
  await assert.rejects(
    game.sell({ storeId: STORE, productId: water.id, qty: 100 }),
    /только 7/,
  );
  const s = await game.getState();
  assert.equal(stockOf(s, water.id), 7, 'остаток не изменился');
  assert.equal(s.cash, before.cash, 'деньги не изменились');
});

test('забрать себе: деньги уходят из кассы в карман владельца', async () => {
  const before = await game.getState();
  await game.withdraw({ amount: before.cash - 100 }); // в кассе остаётся 100 ₸
  const s = await game.getState();
  assert.equal(s.cash, 100);
  assert.equal(s.ownerCash, before.cash - 100);
});

test('нельзя забрать больше, чем есть в кассе', async () => {
  await assert.rejects(game.withdraw({ amount: 1000 }), /только 100/);
});

test('не хватает денег: заказ отклоняется целиком, ничего не меняется', async () => {
  const before = await game.getState();
  // 1 вода = 80 ₸ + доставка 200 ₸ = 280 ₸, а в кассе 100 ₸.
  await assert.rejects(
    game.purchase({ storeId: STORE, productId: water.id, qty: 1 }),
    /Не хватает 180 ₸/,
  );
  const s = await game.getState();
  assert.equal(s.cash, before.cash);
  assert.equal(stockOf(s, water.id), stockOf(before, water.id));
});

test('товар следующего этапа недоступен в ларьке', async () => {
  await assert.rejects(
    game.sell({ storeId: STORE, productId: cheese.id, qty: 1 }),
    /откроется на следующем этапе/,
  );
});

test('склад не переполняется: привозят только то, что помещается', async () => {
  await game.newGame(7);
  // В ларьке вместимость 40. Заказываем 50 — должно приехать 40.
  const r = await game.purchase({ storeId: STORE, productId: water.id, qty: 50 }).catch((e) => e);
  // 40 × 80 + 300 = 3 500 ₸ — денег хватает (5 000).
  assert.equal(r.delivered, 40);
  assert.match(r.message, /40 из 50/);
  await assert.rejects(
    game.purchase({ storeId: STORE, productId: water.id, qty: 1 }),
    /Склад заполнен/,
  );
});

test('сверка: итоги сходятся с журналом операций', async () => {
  await game.sell({ storeId: STORE, productId: water.id, qty: 5 });
  await game.withdraw({ amount: 100 });
  const r = await game.reconcile();
  assert.equal(r.cash.ok, true, JSON.stringify(r.cash));
  assert.equal(r.ownerCash.ok, true, JSON.stringify(r.ownerCash));
  assert.equal(r.stock.ok, true, JSON.stringify(r.stock.mismatches));
  assert.equal(r.ok, true);
});
