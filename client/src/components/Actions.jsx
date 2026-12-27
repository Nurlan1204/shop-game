import { useState } from 'react';
import { api } from '../api.js';
import { money } from '../format.js';

// Правая панель: время, закупка, продажа, деньги, развитие.
export default function Actions({ state, store, run, busy, onNextDay, onSimulate, onOpenStore, onNewGame }) {
  const unlocked = state.products.filter((p) => p.unlocked);

  return (
    <aside className="actions">
      <DayCard busy={busy} onNextDay={onNextDay} onSimulate={onSimulate} cash={state.cash} />
      <OrderCard state={state} store={store} products={unlocked} run={run} busy={busy} />
      <SaleCard store={store} products={unlocked} run={run} busy={busy} />
      <StageCard state={state} run={run} busy={busy} onOpenStore={onOpenStore} />
      <MoneyCard state={state} run={run} busy={busy} onNewGame={onNewGame} />
    </aside>
  );
}

function DayCard({ busy, onNextDay, onSimulate, cash }) {
  const [days, setDays] = useState(10);
  return (
    <section className="card">
      <h3>⏱ Время</h3>
      <div className="day-buttons">
        <button className="primary" onClick={onNextDay} disabled={busy}>
          {busy ? 'Идёт день…' : 'Следующий день ▶'}
        </button>
        <div className="form-row">
          <input
            type="number" min={1} max={60} value={days}
            onChange={(e) => setDays(e.target.value)}
            aria-label="Сколько дней прокрутить"
          />
          <button onClick={() => onSimulate(Number(days))} disabled={busy || !(days >= 1 && days <= 60)}>
            Прокрутить {days} дн. ⏩
          </button>
        </div>
      </div>
      <p className="hint">
        Каждый день: аренда → покупатели → прогноз и репутация → автозаказ.
      </p>
      {cash < 0 && (
        <p className="preview bad">
          Касса в минусе из-за аренды. Закупки и вывод денег недоступны, пока продажи не вернут кассу в плюс.
        </p>
      )}
    </section>
  );
}

function OrderCard({ state, store, products, run, busy }) {
  const [productId, setProductId] = useState(products[0]?.id ?? '');
  const [qty, setQty] = useState(10);

  const product = products.find((p) => p.id === Number(productId)) ?? products[0];
  const current = store.stock.find((s) => s.productId === product?.id)?.qty ?? 0;
  const free = store.capacity - current;
  const n = Number(qty);
  const valid = Number.isInteger(n) && n > 0;
  const delivered = Math.min(n, free);
  const cost = valid && product ? delivered * product.buyPrice + state.deliveryFee : 0;
  const notEnough = cost > state.cash;

  let preview;
  if (!product) preview = null;
  else if (free <= 0) preview = { bad: true, text: `Склад заполнен: ${current} из ${store.capacity} шт.` };
  else if (!valid) preview = { bad: true, text: 'Введите целое число больше нуля' };
  else {
    const parts = [`${delivered} × ${money(product.buyPrice)} + доставка ${money(state.deliveryFee)} = ${money(cost)}`];
    if (delivered < n) parts.push(`Поместится только ${delivered} шт.`);
    if (notEnough) parts.push(`Не хватает ${money(cost - state.cash)}`);
    preview = { bad: notEnough, text: parts.join('. ') };
  }

  const submit = (e) => {
    e.preventDefault();
    run(() => api.post('/purchase', { storeId: store.id, productId: product.id, qty: n }));
  };

  return (
    <form className="card" onSubmit={submit}>
      <h3>🚚 Заказать у поставщика</h3>
      <div className="form-row">
        <select value={product?.id ?? ''} onChange={(e) => setProductId(e.target.value)} aria-label="Товар">
          {products.map((p) => (
            <option key={p.id} value={p.id}>{p.emoji} {p.name} — {money(p.buyPrice)}</option>
          ))}
        </select>
        <input type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} aria-label="Количество" />
      </div>
      {preview && <div className={`preview ${preview.bad ? 'bad' : ''}`}>{preview.text}</div>}
      <div className="form-row">
        <button className="primary" disabled={busy || !preview || preview.bad}>Заказать</button>
        <span className="muted small">на складе {current} из {store.capacity}</span>
      </div>
    </form>
  );
}

function SaleCard({ store, products, run, busy }) {
  const [productId, setProductId] = useState(products[0]?.id ?? '');
  const [qty, setQty] = useState(1);
  const product = products.find((p) => p.id === Number(productId)) ?? products[0];
  const current = store.stock.find((s) => s.productId === product?.id)?.qty ?? 0;
  const n = Number(qty);
  const valid = Number.isInteger(n) && n > 0 && n <= current;

  const submit = (e) => {
    e.preventDefault();
    run(() => api.post('/sell', { storeId: store.id, productId: product.id, qty: n }));
  };

  return (
    <form className="card" onSubmit={submit}>
      <h3>🛍 Продать вручную</h3>
      <div className="form-row">
        <select value={product?.id ?? ''} onChange={(e) => setProductId(e.target.value)} aria-label="Товар">
          {products.map((p) => (
            <option key={p.id} value={p.id}>{p.emoji} {p.name} — {money(p.sellPrice)}</option>
          ))}
        </select>
        <input type="number" min={1} value={qty} onChange={(e) => setQty(e.target.value)} aria-label="Количество" />
      </div>
      <div className={`preview ${valid ? '' : 'bad'}`}>
        {current === 0
          ? 'Товара нет на складе — продать нельзя'
          : valid
            ? `${n} × ${money(product.sellPrice)} = ${money(n * product.sellPrice)} в кассу`
            : `На складе только ${current} шт.`}
      </div>
      <div className="form-row">
        <button disabled={busy || !valid}>Продать</button>
      </div>
    </form>
  );
}

function StageCard({ state, run, busy, onOpenStore }) {
  const s = state.nextStage;
  if (!s.action) {
    return (
      <section className="card stage-card">
        <h3>🏆 {s.title}</h3>
        <p className="muted">{s.reason}. Отличная работа!</p>
      </section>
    );
  }
  const need = s.cost + s.reserve;
  const pct = Math.max(0, Math.min(100, (state.cash / need) * 100));
  const act = () => (s.action === 'upgrade' ? run(() => api.post('/stage/upgrade')) : onOpenStore());

  return (
    <section className="card stage-card">
      <h3>📈 Развитие</h3>
      <div><b>{s.title}</b></div>
      <div className="cost">{money(s.cost)}</div>
      <div className="muted small">{s.gives}</div>
      <div className="progress" aria-label="Накоплено"><span style={{ width: `${pct}%` }} /></div>
      <div className="muted small">
        {s.available
          ? `Можно! Останется ${money(state.cash - s.cost)} на закупку.`
          : `${s.reason}.`}
      </div>
      <div className="form-row" style={{ marginTop: 10 }}>
        <button className="primary" onClick={act} disabled={busy || !s.available}>{s.title}</button>
      </div>
    </section>
  );
}

function MoneyCard({ state, run, busy, onNewGame }) {
  const [amount, setAmount] = useState(1000);
  const n = Number(amount);
  const valid = Number.isInteger(n) && n > 0 && n <= state.cash;

  const submit = (e) => {
    e.preventDefault();
    run(() => api.post('/withdraw', { amount: n }));
  };
  const newGame = async () => {
    if (!window.confirm('Начать новую игру? Весь прогресс будет удалён.')) return;
    const r = await run(() => api.post('/game/new'));
    if (r) onNewGame();
  };

  return (
    <form className="card" onSubmit={submit}>
      <h3>👛 Забрать деньги себе</h3>
      <div className="form-row">
        <input type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Сумма" style={{ width: 120 }} />
        <button disabled={busy || !valid}>Забрать</button>
      </div>
      <p className="hint">
        Деньги переходят из кассы бизнеса в ваш карман. На закупки их больше не потратить.
      </p>
      <div className="form-row" style={{ marginTop: 12 }}>
        <button type="button" className="danger" onClick={newGame} disabled={busy}>Новая игра</button>
      </div>
    </form>
  );
}
