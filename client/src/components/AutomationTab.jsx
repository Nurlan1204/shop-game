import { useState } from 'react';
import { api } from '../api.js';
import { useLoad } from '../useLoad.js';
import { STATUS_NAMES } from '../format.js';

const STATUS_CLASS = { ordered: 'good', partial: 'warn', no_money: 'bad', no_space: 'warn' };

export default function AutomationTab({ state, run, busy, version }) {
  const rules = useLoad(() => api.get('/rules'), [version]);
  const events = useLoad(() => api.get('/automation/events'), [version]);

  return (
    <div className="two-col">
      <div>
        <RuleForm state={state} run={run} busy={busy} />
        <section className="card">
          <h3>Правила</h3>
          {rules.error && <div className="preview bad">{rules.error}</div>}
          {rules.data?.length === 0 && (
            <div className="state-box"><div className="big">⚙️</div>Правил пока нет. Создайте первое — например, для хлеба.</div>
          )}
          {rules.data?.length > 0 && (
            <ul className="rule-list">
              {rules.data.map((r) => (
                <li key={r.id} className={`rule ${r.enabled ? '' : 'off'}`}>
                  <span style={{ fontSize: 22 }} aria-hidden>{r.emoji}</span>
                  <div className="rule-text">
                    <b>{r.storeName}:</b> если {r.productName} меньше <b>{r.threshold}</b> шт. →{' '}
                    {r.mode === 'fixed'
                      ? <>заказать <b>{r.orderQty}</b> шт.</>
                      : <>заказать <b>под прогноз на {r.coverDays} дн.</b></>}
                    <div className="muted small">сработало {r.fired} раз · создано в день {r.createdDay}</div>
                  </div>
                  <label className="toggle">
                    <input
                      type="checkbox" checked={r.enabled} disabled={busy}
                      onChange={(e) => run(() => api.patch(`/rules/${r.id}`, { enabled: e.target.checked }))}
                    />
                    вкл.
                  </label>
                  <button className="danger" disabled={busy} onClick={() => run(() => api.del(`/rules/${r.id}`))} aria-label="Удалить правило">✕</button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="card">
        <h3>Журнал срабатываний</h3>
        <p className="hint" style={{ marginTop: -6, marginBottom: 12 }}>
          Правила проверяются в конце каждого дня, после продаж.
        </p>
        {events.error && <div className="preview bad">{events.error}</div>}
        {events.data?.length === 0 && (
          <div className="state-box">Правила ещё ни разу не срабатывали.</div>
        )}
        {events.data?.length > 0 && (
          <ul className="events">
            {events.data.map((e) => (
              <li key={e.id}>
                <span className="mono muted">д.{e.day}</span>
                <span className={`badge ${STATUS_CLASS[e.status]}`}>{STATUS_NAMES[e.status]}</span>
                <span>
                  {state.stores.length > 1 && <b>{e.storeName} · </b>}
                  {e.message}
                  {e.operationId && <span className="muted"> (операция №{e.operationId})</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function RuleForm({ state, run, busy }) {
  const products = state.products.filter((p) => p.unlocked);
  const [storeId, setStoreId] = useState(state.stores[0].id);
  const [productId, setProductId] = useState(products[0].id);
  const [threshold, setThreshold] = useState(5);
  const [mode, setMode] = useState('fixed');
  const [orderQty, setOrderQty] = useState(20);
  const [coverDays, setCoverDays] = useState(3);

  const submit = (e) => {
    e.preventDefault();
    run(() => api.post('/rules', {
      storeId: Number(storeId), productId: Number(productId),
      threshold: Number(threshold), mode, orderQty: Number(orderQty), coverDays: Number(coverDays),
    }).then((r) => ({ ...r, message: 'Правило создано — проверится в конце дня' })));
  };

  return (
    <form className="card" onSubmit={submit}>
      <h3>Новое правило автозаказа</h3>
      <div className="form-row">
        {state.stores.length > 1 && (
          <select value={storeId} onChange={(e) => setStoreId(e.target.value)} aria-label="Магазин">
            {state.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
        <select value={productId} onChange={(e) => setProductId(e.target.value)} aria-label="Товар">
          {products.map((p) => <option key={p.id} value={p.id}>{p.emoji} {p.name}</option>)}
        </select>
      </div>
      <div className="form-row">
        <span>Если остаток меньше</span>
        <input type="number" min={0} value={threshold} onChange={(e) => setThreshold(e.target.value)} aria-label="Порог" style={{ width: 80 }} />
        <span>шт., то</span>
      </div>
      <div className="mode-switch">
        <label>
          <input type="radio" name="mode" checked={mode === 'fixed'} onChange={() => setMode('fixed')} />
          заказать
          <input type="number" min={1} value={orderQty} onChange={(e) => setOrderQty(e.target.value)} disabled={mode !== 'fixed'} aria-label="Сколько заказать" style={{ width: 80 }} />
          шт.
        </label>
        <label>
          <input type="radio" name="mode" checked={mode === 'forecast'} onChange={() => setMode('forecast')} />
          заказать под прогноз на
          <input type="number" min={1} value={coverDays} onChange={(e) => setCoverDays(e.target.value)} disabled={mode !== 'forecast'} aria-label="На сколько дней" style={{ width: 70 }} />
          дн.
        </label>
      </div>
      <p className="hint">
        «Под прогноз» — столько, чтобы хватило на N дней по текущему прогнозу спроса (вкладка «Адаптация»).
        Если денег не хватит, заказ пропустится, а в журнале будет причина.
      </p>
      <div className="form-row" style={{ marginTop: 10 }}>
        <button className="primary" disabled={busy}>Создать правило</button>
      </div>
    </form>
  );
}
