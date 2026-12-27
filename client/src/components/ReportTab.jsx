import { useState } from 'react';
import { api, query } from '../api.js';
import { useLoad } from '../useLoad.js';
import { money, signedMoney } from '../format.js';

export default function ReportTab({ state, version }) {
  const [period, setPeriod] = useState({ dayFrom: '', dayTo: '', storeId: '' });
  const set = (key) => (e) => setPeriod((p) => ({ ...p, [key]: e.target.value }));

  const check = useLoad(() => api.get('/reconcile'), [version]);
  const report = useLoad(() => api.get(`/report${query(period)}`), [period, version]);
  const daily = useLoad(() => api.get(`/stats/daily${query({ storeId: period.storeId })}`), [period.storeId, version]);

  return (
    <>
      <div className="two-col">
        <section className="card">
          <h3>🧮 Сверка с журналом</h3>
          <p className="hint" style={{ marginTop: -6 }}>
            Касса и остатки пересчитываются заново из всех операций и сравниваются с тем, что хранится сейчас.
          </p>
          {check.error && <div className="preview bad">{check.error}</div>}
          {check.data && <Reconcile r={check.data} />}
        </section>

        <section className="card">
          <h3>📊 Результат за период</h3>
          <div className="filters">
            <label>День с<input type="number" min={1} value={period.dayFrom} onChange={set('dayFrom')} placeholder="1" /></label>
            <label>по<input type="number" min={1} value={period.dayTo} onChange={set('dayTo')} placeholder={String(state.day)} /></label>
            <label>Магазин
              <select value={period.storeId} onChange={set('storeId')}>
                <option value="">Все</option>
                {state.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
          </div>
          {report.error && <div className="preview bad">{report.error}</div>}
          {report.data && <ProfitAndLoss r={report.data} />}
        </section>
      </div>

      <section className="card">
        <h3>📅 Продажи по дням</h3>
        {daily.error && <div className="preview bad">{daily.error}</div>}
        {daily.data && <DailyChart rows={daily.data} />}
      </section>
    </>
  );
}

function Reconcile({ r }) {
  const row = (ok, title, body) => (
    <div className="check">
      <span className="check-icon" aria-label={ok ? 'сходится' : 'расхождение'}>{ok ? '✅' : '❌'}</span>
      <div className="check-body"><b>{title}</b><div className="small muted">{body}</div></div>
    </div>
  );
  return (
    <>
      <div className={`preview ${r.ok ? '' : 'bad'}`} style={{ marginBottom: 8 }}>
        {r.ok ? `Всё сходится. Проверено операций: ${r.operations}.` : 'Есть расхождения — данные изменены мимо журнала операций.'}
      </div>
      {row(r.cash.ok, `Касса: ${money(r.cash.actual)}`,
        `по журналу: стартовые 5 000 ₸ + сумма всех операций = ${money(r.cash.expected)}`)}
      {row(r.ownerCash.ok, `Карман владельца: ${money(r.ownerCash.actual)}`,
        `по журналу: сумма всех «Забрал себе» = ${money(r.ownerCash.expected)}`)}
      {row(r.stock.ok, `Остатки: проверено ${r.stock.checked} позиций`,
        r.stock.ok ? 'каждый остаток = сумма поставок − сумма продаж'
          : r.stock.mismatches.map((m) => `${m.name}: на складе ${m.actual}, по журналу ${m.expected}`).join('; '))}
    </>
  );
}

function ProfitAndLoss({ r }) {
  return (
    <>
      <table className="pl">
        <tbody>
          <tr><td>Выручка от продаж</td><td className="num income">{signedMoney(r.revenue)}</td></tr>
          <tr><td>Закупка товара</td><td className="num expense">{signedMoney(-r.goods)}</td></tr>
          <tr><td>Доставка ({r.counts.delivery_fee} заказов)</td><td className="num expense">{signedMoney(-r.delivery)}</td></tr>
          <tr><td>Аренда</td><td className="num expense">{signedMoney(-r.rent)}</td></tr>
          <tr className="total"><td>Прибыль</td><td className={`num ${r.profit >= 0 ? 'income' : 'expense'}`}>{signedMoney(r.profit)}</td></tr>
        </tbody>
      </table>
      <table className="pl" style={{ marginTop: 12 }}>
        <tbody>
          <tr><td className="muted">Вложено в расширение</td><td className="num">{signedMoney(-r.expansion)}</td></tr>
          <tr><td className="muted">Забрано себе</td><td className="num">{signedMoney(-r.withdrawn)}</td></tr>
          <tr><td className="muted">Изменение кассы за период</td><td className="num"><b>{signedMoney(r.cashChange)}</b></td></tr>
        </tbody>
      </table>
      <p className="hint">{r.explanation}</p>
    </>
  );
}

// Столбцы по дням: продано (синий) + не хватило (оранжевый) сверху.
function DailyChart({ rows }) {
  const [hover, setHover] = useState(null);
  const [asTable, setAsTable] = useState(false);

  if (rows.length === 0) {
    return <div className="state-box">Пока нет ни одного прошедшего дня.</div>;
  }

  const data = rows.slice(-60);
  const W = 800;
  const H = 220;
  const pad = { l: 36, r: 8, t: 8, b: 22 };
  const max = Math.max(1, ...data.map((d) => d.sold + d.lost));
  const niceMax = Math.ceil(max / 10) * 10;
  const slot = (W - pad.l - pad.r) / data.length;
  const barW = Math.max(2, Math.min(24, slot - 2)); // 2px зазор между столбцами
  const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - v / niceMax);
  const ticks = [0, niceMax / 2, niceMax];
  const labelEvery = Math.ceil(data.length / 12);

  return (
    <>
      <div className="card-head" style={{ marginBottom: 4 }}>
        <div className="chart-legend">
          <span><span className="swatch" style={{ background: 'var(--series-1)' }} />Продано, шт.</span>
          <span><span className="swatch" style={{ background: 'var(--series-2)' }} />Не хватило, шт.</span>
        </div>
        <button className="link" onClick={() => setAsTable(!asTable)}>{asTable ? 'Показать график' : 'Показать таблицей'}</button>
      </div>

      {asTable ? (
        <div className="table-wrap" style={{ maxHeight: 320 }}>
          <table>
            <thead><tr><th>День</th><th className="num">Покупателей</th><th className="num">Довольны</th><th className="num">Продано</th><th className="num">Не хватило</th><th className="num">Выручка</th></tr></thead>
            <tbody>
              {[...data].reverse().map((d) => (
                <tr key={d.day}>
                  <td>{d.day}</td><td className="num">{d.customers}</td><td className="num">{d.served}</td>
                  <td className="num">{d.sold}</td><td className="num">{d.lost}</td><td className="num">{money(d.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="chart" onMouseLeave={() => setHover(null)}>
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Продажи и нехватка товара по дням">
            {ticks.map((t) => (
              <g key={t}>
                <line className="axis" x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} strokeDasharray={t ? '2 4' : undefined} />
                <text className="tick" x={pad.l - 6} y={y(t) + 4} textAnchor="end">{t}</text>
              </g>
            ))}
            {hover && (
              // Подсветка дня под курсором — рисуется ПОД столбцами, чтобы их не закрывать.
              <rect x={pad.l + hover.i * slot} y={pad.t} width={slot} height={H - pad.t - pad.b} fill="var(--surface-2)" />
            )}
            {data.map((d, i) => {
              const x = pad.l + i * slot + (slot - barW) / 2;
              const soldTop = y(d.sold);
              const lostTop = y(d.sold + d.lost);
              return (
                <g key={d.day}>
                  {d.sold > 0 && (
                    <rect x={x} y={soldTop} width={barW} height={y(0) - soldTop} rx={Math.min(4, barW / 2)} fill="var(--series-1)" />
                  )}
                  {d.lost > 0 && (
                    <rect x={x} y={lostTop} width={barW} height={Math.max(0, soldTop - lostTop - (d.sold > 0 ? 2 : 0))} rx={Math.min(4, barW / 2)} fill="var(--series-2)" />
                  )}
                  {i % labelEvery === 0 && (
                    <text className="tick" x={x + barW / 2} y={H - 6} textAnchor="middle">{d.day}</text>
                  )}
                </g>
              );
            })}
            {/* Невидимые области наведения поверх всего: по одной на день, шире самого столбца. */}
            {data.map((d, i) => (
              <rect
                key={`hit-${d.day}`} className="hit" x={pad.l + i * slot} y={pad.t} width={slot} height={H - pad.t - pad.b}
                onMouseEnter={() => setHover({ d, i, x: ((pad.l + i * slot + slot / 2) / W) * 100 })}
              />
            ))}
          </svg>
          {hover && (
            <div className="tooltip" style={{ left: `${Math.min(80, Math.max(20, hover.x))}%`, top: 28 }}>
              День {hover.d.day}: продано {hover.d.sold}, не хватило {hover.d.lost}, выручка {money(hover.d.revenue)}
            </div>
          )}
        </div>
      )}
    </>
  );
}
