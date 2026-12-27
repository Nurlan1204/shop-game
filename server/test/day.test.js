// Тесты игровых дней, автоматизации, адаптации и развития бизнеса.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';

await import('./setup-test-db.js');
const { pool } = await import('../src/db.js');
const game = await import('../src/game.js');
const { nextDay, simulate } = await import('../src/day.js');
const automation = await import('../src/automation.js');
const adaptation = await import('../src/adaptation.js');
const { START_CASH, STORE_KINDS, FORECAST_INITIAL, REPUTATION_INITIAL } = await import('../src/config.js');

after(() => pool.end());

const STORE = 1;
async function product(code) {
  const s = await game.getState();
  return s.products.find((p) => p.code === code);
}
const stockOf = (state, productId, storeIndex = 0) =>
  state.stores[storeIndex].stock.find((s) => s.productId === productId).qty;

test('формулы адаптации', () => {
  // Прогноз: 3 + 0.3 × (13 − 3) = 6
  assert.equal(adaptation.nextForecast(3, 13), 6);
  // Репутация: всех обслужили → 50 + 10 × (1 − 0.85) = 51.5
  assert.equal(adaptation.nextReputation(50, 10, 10), 51.5);
  // Никого не обслужили → 50 − 8.5
  assert.equal(adaptation.nextReputation(50, 10, 0), 41.5);
  // Не выходит за пределы 0..100
  assert.equal(adaptation.nextReputation(100, 10, 10), 100);
  assert.equal(adaptation.nextReputation(0, 10, 0), 0);
  // Без покупателей не меняется
  assert.equal(adaptation.nextReputation(50, 0, 0), 50);
});

test('день: списывается аренда, день увеличивается', async () => {
  await game.newGame(1);
  const r = await nextDay();
  const s = await game.getState();
  assert.equal(r.day, 1);
  assert.equal(s.day, 2);
  // Склад пуст — продаж нет, только аренда.
  assert.equal(s.cash, START_CASH - STORE_KINDS.kiosk.rent);
  assert.ok(r.stores[0].customers > 0, 'покупатели пришли');
  assert.equal(r.stores[0].soldUnits, 0, 'продавать нечего');
});

test('пустой склад: покупатели уходят, репутация падает, прогноз растёт к реальному спросу', async () => {
  await game.newGame(2);
  const r = await nextDay();
  const s = await game.getState();
  const store = r.stores[0];
  assert.equal(store.served, 0);
  assert.ok(store.lostUnits > 0);
  assert.ok(s.stores[0].reputation < REPUTATION_INITIAL, 'репутация упала');

  const forecasts = store.adaptation.filter((c) => c.param === 'forecast');
  assert.ok(forecasts.length > 0, 'прогнозы изменились');
  for (const f of forecasts) {
    assert.match(f.reason, /не хватило/, 'причина записана');
  }
});

test('одинаковый seed — одинаковая игра (воспроизводимость)', async () => {
  const water = await product('water');
  const play = async () => {
    await game.newGame(777);
    await game.purchase({ storeId: STORE, productId: water.id, qty: 30 });
    await simulate(5);
    return (await game.getState()).cash;
  };
  assert.equal(await play(), await play());
});

test('автоматизация: при низком остатке заказывает товар и пишет, что сделала', async () => {
  await game.newGame(3);
  const bread = await product('bread');
  await automation.createRule({ storeId: STORE, productId: bread.id, threshold: 5, mode: 'fixed', orderQty: 20 });

  const r = await nextDay();
  assert.equal(r.automation.length, 1);
  assert.equal(r.automation[0].status, 'ordered');
  assert.match(r.automation[0].message, /остаток 0 < 5/);

  const s = await game.getState();
  assert.equal(stockOf(s, bread.id), 20, 'хлеб привезли');

  const events = await automation.listEvents();
  assert.equal(events[0].operationId, r.automation[0].operationId, 'событие связано с операцией');
});

test('автоматизация: нет денег — заказ пропущен, а день всё равно прошёл', async () => {
  await game.newGame(4);
  const chips = await product('chips');
  await game.withdraw({ amount: START_CASH }); // касса пуста
  await automation.createRule({ storeId: STORE, productId: chips.id, threshold: 5, mode: 'fixed', orderQty: 10 });

  const r = await nextDay();
  assert.equal(r.automation[0].status, 'no_money');
  assert.match(r.automation[0].message, /Не хватает/);
  const s = await game.getState();
  assert.equal(s.day, 2);
  assert.equal(stockOf(s, chips.id), 0);
});

test('автоматизация «под прогноз»: количество = прогноз × дни − остаток', () => {
  const rule = { mode: 'forecast', cover_days: 3 };
  assert.equal(automation.orderQuantity(rule, 2, 6.5), 18); // ceil(19.5) − 2
  assert.equal(automation.orderQuantity({ mode: 'fixed', order_qty: 25 }, 0, 100), 25);
});

test('сброс адаптации возвращает начальные значения и пишет об этом в журнал', async () => {
  await game.newGame(5);
  await simulate(3);
  await adaptation.resetAdaptation();
  const a = await adaptation.getAdaptation();
  assert.equal(a.stores[0].reputation, REPUTATION_INITIAL);
  assert.ok(a.stores[0].forecasts.every((f) => f.value === FORECAST_INITIAL));
  assert.equal(a.log[0].param, 'reset');
});

test('развитие: магазин недоступен без денег, затем открывается', async () => {
  await game.newGame(6);
  let s = await game.getState();
  assert.equal(s.nextStage.action, 'upgrade');
  assert.equal(s.nextStage.available, false);
  await assert.rejects(game.upgradeToShop(), /на первую закупку/);
  await assert.rejects(game.openStore(), /Сначала перестройте/);

  // Добавим денег напрямую, чтобы не играть 30 дней (только для теста).
  await pool.query('update game set cash = cash + 200000');
  // Сверка поймает такую «левую» правку — это и есть её задача.
  assert.equal((await game.reconcile()).cash.ok, false);
  await pool.query('update game set cash = cash - 200000');

  // Честный путь: несколько продаж через журнал.
  const water = await product('water');
  await pool.query('update products set sell_price = 20000 where id = $1', [water.id]);
  await game.purchase({ storeId: STORE, productId: water.id, qty: 10 });
  await game.sell({ storeId: STORE, productId: water.id, qty: 10 });

  await game.upgradeToShop();
  s = await game.getState();
  assert.equal(s.stage, 'shop');
  assert.equal(s.stores[0].capacity, STORE_KINDS.shop.capacity);
  assert.ok(s.products.find((p) => p.code === 'cheese').unlocked);

  await game.purchase({ storeId: STORE, productId: water.id, qty: 10 });
  await game.sell({ storeId: STORE, productId: water.id, qty: 10 });
  await game.openStore();
  s = await game.getState();
  assert.equal(s.stage, 'network');
  assert.equal(s.stores.length, 2);
  assert.equal(stockOf(s, water.id, 1), 0, 'склад нового магазина пуст');
  assert.equal((await game.reconcile()).ok, true);
});

test('большой поток: 30 дней с автозаказом — итоги сходятся с журналом', async () => {
  await game.newGame(8);
  const s0 = await game.getState();
  for (const p of s0.products.filter((p) => p.unlocked)) {
    await automation.createRule({ storeId: STORE, productId: p.id, threshold: 4, mode: 'forecast', coverDays: 2 });
  }
  const total = await simulate(30);
  assert.equal(total.days, 30);
  assert.ok(total.soldUnits > 100, `продано ${total.soldUnits} шт.`);

  const r = await game.reconcile();
  assert.ok(r.operations > 300, `операций: ${r.operations}`);
  assert.equal(r.ok, true, JSON.stringify(r));
});
