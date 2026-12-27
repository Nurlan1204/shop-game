// Журнал операций с поиском и фильтрами, отчёт за период и статистика по дням.
import { pool } from './db.js';

const TYPES = ['purchase', 'delivery_fee', 'sale', 'rent', 'store_open', 'withdrawal'];
const SOURCES = ['manual', 'auto', 'sim'];

function optionalInt(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  return Number.isInteger(n) ? n : null;
}

// Собрать условие WHERE из фильтров. Значения передаются параметрами ($1, $2…),
// а не вставляются в текст запроса — это защита от SQL-инъекций.
function buildFilter(f) {
  const where = [];
  const params = [];
  const add = (sql, value) => {
    params.push(value);
    where.push(sql.replace('?', `$${params.length}`));
  };

  if (TYPES.includes(f.type)) add('o.type = ?', f.type);
  if (SOURCES.includes(f.source)) add('o.source = ?', f.source);
  const storeId = optionalInt(f.storeId);
  if (storeId) add('o.store_id = ?', storeId);
  const productId = optionalInt(f.productId);
  if (productId) add('exists (select 1 from operation_items i where i.operation_id = o.id and i.product_id = ?)', productId);
  const dayFrom = optionalInt(f.dayFrom);
  if (dayFrom) add('o.day >= ?', dayFrom);
  const dayTo = optionalInt(f.dayTo);
  if (dayTo) add('o.day <= ?', dayTo);
  if (f.q && String(f.q).trim()) add('o.note ilike ?', `%${String(f.q).trim()}%`);

  return { sql: where.length ? `where ${where.join(' and ')}` : '', params };
}

export async function listOperations(filters = {}) {
  const limit = Math.min(Math.max(optionalInt(filters.limit) ?? 50, 1), 500);
  const offset = Math.max(optionalInt(filters.offset) ?? 0, 0);
  const { sql, params } = buildFilter(filters);

  const { rows } = await pool.query(
    `select o.id, o.day, o.store_id, s.name as store_name, o.type, o.source, o.amount,
            o.owner_amount, o.cash_after, o.note,
            coalesce(json_agg(json_build_object(
              'productId', i.product_id, 'name', p.name, 'emoji', p.emoji,
              'qtyChange', i.qty_change, 'unitPrice', i.unit_price, 'amount', i.amount
            )) filter (where i.id is not null), '[]') as items
     from operations o
     left join stores s on s.id = o.store_id
     left join operation_items i on i.operation_id = o.id
     left join products p on p.id = i.product_id
     ${sql}
     group by o.id, s.name
     order by o.id desc
     limit ${limit} offset ${offset}`,
    params,
  );

  // Итоги по всем найденным операциям (не только по текущей странице).
  const { rows: [totals] } = await pool.query(
    `select count(*)::int as count,
            coalesce(sum(o.amount) filter (where o.amount > 0), 0)::int as income,
            coalesce(sum(o.amount) filter (where o.amount < 0), 0)::int as expense,
            coalesce(sum(o.amount), 0)::int as net
     from operations o ${sql}`,
    params,
  );

  return {
    rows: rows.map((r) => ({
      id: Number(r.id), day: r.day, storeId: r.store_id, storeName: r.store_name,
      type: r.type, source: r.source, amount: r.amount, ownerAmount: r.owner_amount,
      cashAfter: r.cash_after, note: r.note, items: r.items,
    })),
    total: totals.count,
    totals: { income: totals.income, expense: totals.expense, net: totals.net },
    limit,
    offset,
  };
}

// Отчёт за период: из чего сложился результат.
export async function periodReport({ dayFrom, dayTo, storeId } = {}) {
  const { sql, params } = buildFilter({ dayFrom, dayTo, storeId });
  const { rows } = await pool.query(
    `select o.type, coalesce(sum(o.amount), 0)::int as amount, count(*)::int as count
     from operations o ${sql} group by o.type`,
    params,
  );
  const by = Object.fromEntries(TYPES.map((t) => [t, { amount: 0, count: 0 }]));
  for (const r of rows) by[r.type] = { amount: r.amount, count: r.count };

  const revenue = by.sale.amount;
  const goods = -by.purchase.amount;
  const delivery = -by.delivery_fee.amount;
  const rent = -by.rent.amount;
  const expansion = -by.store_open.amount;
  const withdrawn = -by.withdrawal.amount;
  const profit = revenue - goods - delivery - rent; // операционная прибыль

  return {
    period: { dayFrom: optionalInt(dayFrom), dayTo: optionalInt(dayTo), storeId: optionalInt(storeId) },
    revenue, goods, delivery, rent, profit, expansion, withdrawn,
    cashChange: revenue - goods - delivery - rent - expansion - withdrawn,
    counts: Object.fromEntries(TYPES.map((t) => [t, by[t].count])),
    explanation: 'Прибыль = выручка − закупка товара − доставка − аренда. ' +
      'Расширение (стройка магазинов) — это вложения, а не расходы периода. ' +
      'Деньги, которые владелец забрал себе, в прибыль и расходы не входят.',
  };
}

// По дням: покупатели, продажи, упущенные продажи, выручка (для графика).
export async function dailyStats({ storeId } = {}) {
  const id = optionalInt(storeId);
  const { rows } = await pool.query(
    `select day, sum(customers)::int as customers, sum(served)::int as served,
            sum(sold_units)::int as sold, sum(lost_units)::int as lost, sum(revenue)::int as revenue
     from daily_stats ${id ? 'where store_id = $1' : ''}
     group by day order by day`,
    id ? [id] : [],
  );
  return rows;
}
