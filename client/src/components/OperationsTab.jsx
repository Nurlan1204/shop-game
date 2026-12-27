import { useEffect, useState } from 'react';
import { api, query } from '../api.js';
import { useLoad } from '../useLoad.js';
import { money, signedMoney, TYPE_NAMES, SOURCE_NAMES } from '../format.js';

const PAGE = 50;
const EMPTY = { q: '', type: '', source: '', storeId: '', productId: '', dayFrom: '', dayTo: '' };

// Журнал операций с поиском, фильтрами и итогами.
export default function OperationsTab({ state, version }) {
  const [filters, setFilters] = useState(EMPTY);
  const [search, setSearch] = useState(''); // поле поиска; в фильтр попадает с задержкой
  const [offset, setOffset] = useState(0);

  // Поиск отправляется через 300 мс после последнего нажатия, а не на каждую букву.
  useEffect(() => {
    const t = setTimeout(() => {
      setFilters((f) => ({ ...f, q: search }));
      setOffset(0);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const set = (key) => (e) => {
    setFilters((f) => ({ ...f, [key]: e.target.value }));
    setOffset(0);
  };

  const { data, loading, error } = useLoad(
    () => api.get(`/operations${query({ ...filters, limit: PAGE, offset })}`),
    [filters, offset, version],
  );

  const hasFilters = Object.values(filters).some(Boolean);

  return (
    <section className="card">
      <div className="card-head">
        <h3>📒 Журнал операций</h3>
        {hasFilters && (
          <button className="link" onClick={() => { setFilters(EMPTY); setSearch(''); setOffset(0); }}>
            Сбросить фильтры
          </button>
        )}
      </div>

      <div className="filters">
        <label>Поиск по описанию
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="например, хлеб" />
        </label>
        <label>Тип
          <select value={filters.type} onChange={set('type')}>
            <option value="">Все</option>
            {Object.entries(TYPE_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label>Кто провёл
          <select value={filters.source} onChange={set('source')}>
            <option value="">Все</option>
            {Object.entries(SOURCE_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label>Магазин
          <select value={filters.storeId} onChange={set('storeId')}>
            <option value="">Все</option>
            {state.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label>Товар
          <select value={filters.productId} onChange={set('productId')}>
            <option value="">Все</option>
            {state.products.map((p) => <option key={p.id} value={p.id}>{p.emoji} {p.name}</option>)}
          </select>
        </label>
        <label>День с
          <input type="number" min={1} value={filters.dayFrom} onChange={set('dayFrom')} />
        </label>
        <label>по
          <input type="number" min={1} value={filters.dayTo} onChange={set('dayTo')} />
        </label>
      </div>

      {error && <div className="preview bad">Не удалось загрузить: {error}</div>}

      {data && (
        <div className="totals">
          <span>Найдено: <b>{data.total}</b></span>
          <span>Приход: <b className="income">{signedMoney(data.totals.income)}</b></span>
          <span>Расход: <b className="expense">{signedMoney(data.totals.expense)}</b></span>
          <span>Итог: <b>{signedMoney(data.totals.net)}</b></span>
          {loading && <span className="muted">обновляю…</span>}
        </div>
      )}

      {!data && loading && <div className="state-box">Загружаю операции…</div>}

      {data && data.rows.length === 0 && (
        <div className="state-box">
          <div className="big">🗒</div>
          {hasFilters ? 'По этим фильтрам ничего не найдено.' : 'Операций пока нет. Закажите товар или начните день.'}
        </div>
      )}

      {data && data.rows.length > 0 && (
        <>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>№</th>
                  <th>День</th>
                  <th>Магазин</th>
                  <th>Тип</th>
                  <th>Товары</th>
                  <th className="num">Сумма</th>
                  <th className="num">Касса после</th>
                  <th>Описание</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((op) => (
                  <tr key={op.id}>
                    <td className="muted mono">{op.id}</td>
                    <td className="mono">{op.day}</td>
                    <td>{op.storeName ?? '—'}</td>
                    <td>
                      {TYPE_NAMES[op.type]}
                      <div className="muted small">{SOURCE_NAMES[op.source]}</div>
                    </td>
                    <td>
                      <div className="items">
                        {op.items.map((it, i) => (
                          <span key={i} className="mono">
                            {it.emoji} {it.name} {it.qtyChange > 0 ? `+${it.qtyChange}` : `−${-it.qtyChange}`} × {money(it.unitPrice)}
                          </span>
                        ))}
                        {op.items.length === 0 && <span className="muted">—</span>}
                      </div>
                    </td>
                    <td className={`num ${op.amount > 0 ? 'income' : op.amount < 0 ? 'expense' : ''}`}>
                      {signedMoney(op.amount)}
                      {op.ownerAmount !== 0 && <div className="small muted">в карман {signedMoney(op.ownerAmount)}</div>}
                    </td>
                    <td className="num">{money(op.cashAfter)}</td>
                    <td className="small">{op.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pager">
            <span className="muted small">
              {offset + 1}–{offset + data.rows.length} из {data.total}
            </span>
            <div className="form-row">
              <button onClick={() => setOffset(Math.max(0, offset - PAGE))} disabled={offset === 0}>← Новее</button>
              <button onClick={() => setOffset(offset + PAGE)} disabled={offset + PAGE >= data.total}>Старее →</button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
