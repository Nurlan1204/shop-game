// Журнал операций — единственное место, где меняются деньги и остатки.
// Любое действие (поставка, продажа, аренда, вывод денег) проходит через recordOperation.
// Поэтому итоги всегда можно пересчитать из журнала и сверить (см. reconcile).

export class GameError extends Error {
  constructor(message) {
    super(message);
    this.name = 'GameError';
    this.status = 400;
  }
}

/**
 * Записать операцию и применить её к кассе и складу.
 * Вызывать только внутри транзакции (client из withTransaction).
 *
 * @param client   соединение с базой внутри транзакции
 * @param op.type         purchase | delivery_fee | sale | rent | store_open | withdrawal
 * @param op.source       manual | auto | sim
 * @param op.storeId      магазин (может быть null для операций всего бизнеса)
 * @param op.amount       изменение кассы бизнеса (+ приход, − расход)
 * @param op.ownerAmount  изменение кармана владельца
 * @param op.items        [{ productId, qtyChange, unitPrice }]
 */
export async function recordOperation(client, op) {
  const { type, source, storeId = null, amount, ownerAmount = 0, note = '', items = [] } = op;

  // 1. Касса и карман владельца. update блокирует строку game до конца транзакции,
  //    поэтому два действия одновременно не испортят сумму.
  const { rows: [game] } = await client.query(
    'update game set cash = cash + $1, owner_cash = owner_cash + $2 where id = 1 returning day, cash',
    [amount, ownerAmount],
  );

  // 2. Остатки. Ограничение qty >= 0 в базе не даст уйти в минус.
  for (const item of items) {
    const { rowCount } = await client.query(
      `update stock set qty = qty + $3
       where store_id = $1 and product_id = $2 and qty + $3 >= 0`,
      [storeId, item.productId, item.qtyChange],
    );
    if (rowCount === 0) {
      throw new GameError('Недостаточно товара на складе');
    }
  }

  // 3. Сама запись в журнале.
  const { rows: [saved] } = await client.query(
    `insert into operations (day, store_id, type, source, amount, owner_amount, cash_after, note)
     values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
    [game.day, storeId, type, source, amount, ownerAmount, game.cash, note],
  );
  for (const item of items) {
    await client.query(
      `insert into operation_items (operation_id, product_id, qty_change, unit_price, amount)
       values ($1, $2, $3, $4, $5)`,
      [saved.id, item.productId, item.qtyChange, item.unitPrice, Math.abs(item.qtyChange) * item.unitPrice],
    );
  }

  return { id: Number(saved.id), cashAfter: game.cash };
}
