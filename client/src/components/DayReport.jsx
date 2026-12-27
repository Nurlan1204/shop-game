import { money, num, STATUS_NAMES } from '../format.js';

const STATUS_CLASS = { ordered: 'good', partial: 'warn', no_money: 'bad', no_space: 'warn' };

// «Что произошло»: итоги последнего дня или прокрутки.
export default function DayReport({ result }) {
  if (result.kind === 'simulate') {
    const share = result.customers ? Math.round((result.served / result.customers) * 100) : 0;
    return (
      <section className="card" style={{ marginTop: 16 }}>
        <h3>⏩ Прокручено {result.days} дн. (дни {result.fromDay}–{result.toDay})</h3>
        <div className="report-grid">
          <Kpi label="Покупателей" value={result.customers} />
          <Kpi label="Нашли товар" value={`${share}%`} />
          <Kpi label="Продано, шт." value={result.soldUnits} />
          <Kpi label="Не хватило, шт." value={result.lostUnits} bad={result.lostUnits > 0} />
          <Kpi label="Выручка" value={money(result.revenue)} />
          <Kpi label="Аренда" value={money(result.rent)} />
          <Kpi label="Автозаказов" value={result.automation} />
        </div>
        <p className="hint">Подробности по каждой операции — во вкладке «Операции», изменения прогноза — в «Адаптации».</p>
      </section>
    );
  }

  const changes = result.stores.flatMap((s) =>
    s.adaptation.map((c) => ({ ...c, storeName: s.name })),
  );
  const reputation = changes.filter((c) => c.param === 'reputation');
  const forecasts = changes.filter((c) => c.param === 'forecast')
    .sort((a, b) => Math.abs(b.value - b.old) - Math.abs(a.value - a.old))
    .slice(0, 5);

  return (
    <section className="card" style={{ marginTop: 16 }}>
      <h3>📋 Итоги дня {result.day}</h3>
      {result.stores.map((s) => (
        <div key={s.storeId}>
          {result.stores.length > 1 && <div className="events-title">{s.name}</div>}
          <div className="report-grid">
            <Kpi label="Покупателей" value={`${s.served} из ${s.customers} довольны`} />
            <Kpi label="Продано, шт." value={s.soldUnits} />
            <Kpi label="Не хватило, шт." value={s.lostUnits} bad={s.lostUnits > 0} />
            <Kpi label="Выручка" value={money(s.revenue)} />
            <Kpi label="Аренда" value={`−${money(s.rent)}`} />
          </div>
        </div>
      ))}

      {result.automation.length > 0 && (
        <>
          <div className="events-title">⚙️ Сработала автоматизация</div>
          <ul className="events">
            {result.automation.map((e, i) => (
              <li key={i}>
                <span className={`badge ${STATUS_CLASS[e.status]}`}>{STATUS_NAMES[e.status]}</span>
                <span>{result.stores.length > 1 && `${e.storeName} · `}{e.message}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {(reputation.length > 0 || forecasts.length > 0) && (
        <>
          <div className="events-title">📈 Что изменила адаптация</div>
          <ul className="events">
            {reputation.map((c, i) => (
              <li key={`r${i}`}>
                <span className="badge info">Репутация</span>
                <span>
                  {c.storeName}: <span className="change">{num(c.old)} → <b>{num(c.value)}</b></span> — {c.reason}
                </span>
              </li>
            ))}
            {forecasts.map((c, i) => (
              <li key={`f${i}`}>
                <span className="badge">Прогноз</span>
                <span>
                  {result.stores.length > 1 && `${c.storeName} · `}{c.name}: <span className="change">{num(c.old)} → <b>{num(c.value)}</b> шт./день</span> — {c.reason}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Kpi({ label, value, bad }) {
  return (
    <div className="kpi">
      <div className="kpi-label">{label}</div>
      <div className={`kpi-value ${bad ? 'expense' : ''}`}>{value}</div>
    </div>
  );
}
