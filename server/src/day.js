// Игровой день. Порядок (docs/DESIGN.md, раздел 2):
// 1) аренда → 2) покупатели и продажи → 3) адаптация → 4) автоматизация → 5) следующий день.
// Весь день — одна транзакция: либо он прошёл целиком, либо не прошёл совсем.
import { withTransaction } from './db.js';
import { recordOperation, GameError } from './ledger.js';
import { createRng } from './rng.js';
import { applyDayAdaptation, reputationFactor } from './adaptation.js';
import { runAutomation } from './automation.js';
import { isUnlocked } from './config.js';

export const MAX_SIMULATE_DAYS = 60;

export async function nextDay() {
  return withTransaction(async (client) => {
    const { rows: [game] } = await client.query('select * from game where id = 1 for update');
    if (!game) throw new GameError('Игра не создана. Запустите npm run db:setup');

    const rng = createRng(game.rng_state);
    const day = game.day;

    const { rows: allProducts } = await client.query('select * from products order by id');
    const products = allProducts.filter((p) => isUnlocked(p.unlock_stage, game.stage));
    const productNames = new Map(allProducts.map((p) => [p.id, p.name]));
    const { rows: stores } = await client.query('select * from stores order by id');

    const storeReports = [];
    for (const store of stores) {
      // 1. Аренда списывается всегда, даже если касса уйдёт в минус.
      await recordOperation(client, {
        type: 'rent', source: 'sim', storeId: store.id, amount: -store.rent,
        note: `Аренда: ${store.name}, день ${day}`,
      });

      // 2. Покупатели.
      const { rows: stockRows } = await client.query(
        'select product_id, qty from stock where store_id = $1', [store.id],
      );
      const stock = new Map(stockRows.map((r) => [r.product_id, r.qty]));
      const demand = new Map(products.map((p) => [p.id, { sold: 0, lost: 0 }]));

      const customers = Math.round(
        store.base_customers * reputationFactor(store.reputation) * (0.8 + 0.4 * rng.next()),
      );
      let served = 0;
      let revenue = 0;

      for (let i = 0; i < customers; i++) {
        // Покупатель выбирает товар по популярности и хочет 1–3 шт.
        const product = rng.weighted(products.map((p) => ({ ...p, weight: p.popularity })));
        const wanted = rng.int(1, 3);
        const available = stock.get(product.id) ?? 0;
        const sold = Math.min(wanted, available); // нельзя продать больше, чем есть

        if (sold > 0) {
          await recordOperation(client, {
            type: 'sale', source: 'sim', storeId: store.id, amount: sold * product.sell_price,
            note: `Покупатель: ${product.name} × ${sold}` + (sold < wanted ? ` (хотел ${wanted})` : ''),
            items: [{ productId: product.id, qtyChange: -sold, unitPrice: product.sell_price }],
          });
          stock.set(product.id, available - sold);
          revenue += sold * product.sell_price;
        }
        if (sold === wanted) served++;

        const d = demand.get(product.id);
        d.sold += sold;
        d.lost += wanted - sold;
      }

      const soldUnits = [...demand.values()].reduce((s, d) => s + d.sold, 0);
      const lostUnits = [...demand.values()].reduce((s, d) => s + d.lost, 0);
      await client.query(
        `insert into daily_stats (day, store_id, customers, served, sold_units, lost_units, revenue)
         values ($1, $2, $3, $4, $5, $6, $7)`,
        [day, store.id, customers, served, soldUnits, lostUnits, revenue],
      );

      // 3. Адаптация по итогам дня.
      const adaptation = await applyDayAdaptation(
        client, day, { storeId: store.id, customers, served, demand }, productNames,
      );

      storeReports.push({
        storeId: store.id, name: store.name, rent: store.rent,
        customers, served, soldUnits, lostUnits, revenue, adaptation,
      });
    }

    // 4. Автоматизация (после адаптации — чтобы заказ «под прогноз» учитывал свежий прогноз).
    const automation = await runAutomation(client, day);

    // 5. Следующий день.
    const { rows: [after] } = await client.query(
      'update game set day = day + 1, rng_state = $1 where id = 1 returning day, cash',
      [rng.state],
    );

    return { day, nextDay: after.day, cash: after.cash, stores: storeReports, automation };
  });
}

// Прокрутить несколько дней подряд (каждый — своя транзакция).
export async function simulate(days) {
  const n = Number(days);
  if (!Number.isInteger(n) || n < 1 || n > MAX_SIMULATE_DAYS) {
    throw new GameError(`Количество дней: от 1 до ${MAX_SIMULATE_DAYS}`);
  }
  const totals = { days: 0, customers: 0, served: 0, soldUnits: 0, lostUnits: 0, revenue: 0, rent: 0, automation: 0 };
  let last;
  for (let i = 0; i < n; i++) {
    last = await nextDay();
    totals.days++;
    totals.automation += last.automation.length;
    for (const s of last.stores) {
      totals.customers += s.customers;
      totals.served += s.served;
      totals.soldUnits += s.soldUnits;
      totals.lostUnits += s.lostUnits;
      totals.revenue += s.revenue;
      totals.rent += s.rent;
    }
  }
  return { ...totals, fromDay: last.nextDay - n, toDay: last.nextDay - 1, cash: last.cash };
}
