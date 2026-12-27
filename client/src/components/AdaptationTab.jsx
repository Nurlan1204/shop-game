import { api } from '../api.js';
import { useLoad } from '../useLoad.js';
import { daysLeft, num } from '../format.js';

export default function AdaptationTab({ state, run, busy, version }) {
  const { data, loading, error } = useLoad(() => api.get('/adaptation'), [version]);

  const reset = () => {
    if (!window.confirm('Сбросить прогнозы и репутацию к начальным значениям? Проведённые операции не изменятся.')) return;
    run(() => api.post('/adaptation/reset'));
  };

  if (error) return <div className="card preview bad">Не удалось загрузить: {error}</div>;
  if (!data) return <div className="card state-box">{loading ? 'Загружаю…' : ''}</div>;

  const stockOf = (storeId, productId) =>
    state.stores.find((s) => s.id === storeId)?.stock.find((x) => x.productId === productId)?.qty ?? 0;
  const unlocked = new Set(state.products.filter((p) => p.unlocked).map((p) => p.id));

  return (
    <>
      <section className="card">
        <div className="card-head">
          <h3>📈 Как игра подстраивается под ваши данные</h3>
          <button className="danger" onClick={reset} disabled={busy}>Сбросить адаптацию</button>
        </div>
        <div className="two-col">
          <div>
            <b>Прогноз спроса</b> — сколько штук товара покупатели хотят в день. Считается по прошлым дням,
            включая тех, кому товара не хватило.
            <div className="formula">{data.rules.forecast}</div>
            Влияет на: автозаказ «под прогноз» и подсказку «хватит на N дней».
            Начальное значение: {data.initial.forecast} шт./день.
          </div>
          <div>
            <b>Репутация магазина</b> — растёт, когда покупатели находят нужный товар.
            <div className="formula">{data.rules.reputation}</div>
            <div className="formula">{data.rules.customers}</div>
            Начальное значение: {data.initial.reputation}.
          </div>
        </div>
        <p className="hint">
          Адаптация меняет только будущие дни — уже проведённые операции не пересчитываются.
          Параметры хранятся в базе и сохраняются после перезапуска.
        </p>
      </section>

      {data.stores.map((s) => (
        <section className="card" key={s.id}>
          <div className="card-head">
            <h3>{s.name}</h3>
            <span>
              Репутация <b>{num(s.reputation)}</b> → покупателей <b>×{num(0.5 + s.reputation / 100, 2)}</b>
            </span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Товар</th>
                  <th className="num">Прогноз, шт./день</th>
                  <th className="num">Отклонение от начального</th>
                  <th className="num">Остаток</th>
                  <th>Запас</th>
                </tr>
              </thead>
              <tbody>
                {s.forecasts.filter((f) => unlocked.has(f.productId)).map((f) => {
                  const diff = f.value - data.initial.forecast;
                  const qty = stockOf(s.id, f.productId);
                  return (
                    <tr key={f.productId}>
                      <td>{f.emoji} {f.name}</td>
                      <td className="num"><b>{num(f.value)}</b></td>
                      <td className={`num ${diff > 0 ? 'income' : diff < 0 ? 'expense' : 'muted'}`}>
                        {diff > 0 ? '+' : ''}{num(diff)}
                      </td>
                      <td className="num">{qty}</td>
                      <td className="small">{daysLeft(qty, f.value)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      <section className="card">
        <h3>Журнал изменений (последние 100)</h3>
        {data.log.length === 0 ? (
          <div className="state-box">Изменений пока нет — они появятся после первого дня.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>День</th><th>Параметр</th><th>Где</th><th className="num">Было → стало</th><th>Почему</th></tr>
              </thead>
              <tbody>
                {data.log.map((l) => (
                  <tr key={l.id}>
                    <td className="mono">{l.day}</td>
                    <td>
                      <span className={`badge ${l.param === 'reset' ? 'warn' : l.param === 'reputation' ? 'info' : ''}`}>
                        {l.param === 'reset' ? 'Сброс' : l.param === 'reputation' ? 'Репутация' : 'Прогноз'}
                      </span>
                    </td>
                    <td>{l.storeName ?? 'все магазины'}{l.productName && ` · ${l.productName}`}</td>
                    <td className="num change">{l.old != null ? `${num(l.old)} → ${num(l.value)}` : '—'}</td>
                    <td className="small">{l.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
