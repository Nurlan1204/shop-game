import { daysLeft, num } from '../format.js';

const PEOPLE = ['🧑', '👩', '👨', '👵', '👴', '🧒', '👱‍♀️', '🧔'];
const MAX_PEOPLE = 40;

// Витрина магазина: полки с товаром, репутация и покупатели последнего дня.
export default function StoreScene({ store, products, report, simulated }) {
  const stockById = new Map(store.stock.map((s) => [s.productId, s]));

  // Больше 40 человек не рисуем, но сохраняем пропорцию довольных и недовольных.
  const shown = report ? Math.min(report.customers, MAX_PEOPLE) : 0;
  const happyShown = report && report.customers ? Math.round((shown * report.served) / report.customers) : 0;

  return (
    <section className="scene" aria-label={`Витрина: ${store.name}`}>
      <div className="awning" aria-hidden />
      <div className="sign">
        <h2>{store.name}</h2>
        <div className="reputation" title="Репутация растёт, когда покупатели находят нужный товар">
          Репутация
          <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={store.reputation}>
            <span style={{ width: `${store.reputation}%` }} />
          </div>
          <b>{num(store.reputation, 0)}</b>/100
        </div>
      </div>

      <div className="shelves">
        {products.map((p) => {
          if (!p.unlocked) {
            return (
              <div key={p.id} className="shelf locked" title="Откроется на этапе «Магазин»">
                <div className="shelf-goods" aria-hidden>🔒</div>
                <div className="shelf-name">{p.name}</div>
                <div className="shelf-meta">откроется в магазине</div>
              </div>
            );
          }
          const s = stockById.get(p.id);
          const qty = s?.qty ?? 0;
          const pct = Math.min(100, (qty / store.capacity) * 100);
          const low = qty > 0 && s.forecast > 0 && qty < s.forecast;
          return (
            <div key={p.id} className={`shelf ${qty === 0 ? 'empty' : low ? 'low' : ''}`}>
              <div className="shelf-goods" aria-hidden>
                {qty === 0 ? 'полка пуста' : p.emoji.repeat(Math.min(qty, 8))}
              </div>
              <div className="shelf-name">
                <span>{p.emoji} {p.name}</span>
                <span className="shelf-qty">{qty}</span>
              </div>
              <div className="bar" aria-label={`${qty} из ${store.capacity}`}><span style={{ width: `${pct}%` }} /></div>
              <div className="shelf-meta">
                прогноз {num(s?.forecast ?? 0)} шт./день · {daysLeft(qty, s?.forecast)}
              </div>
            </div>
          );
        })}
      </div>

      <div className="street">
        {report ? (
          <>
            <div className="street-caption">
              День {report.day}: пришло {report.customers}, нашли что искали — {report.served}
              {report.lostUnits > 0 && `, не хватило ${report.lostUnits} шт.`}
            </div>
            <div className="customers" aria-hidden>
              {Array.from({ length: shown }, (_, i) => {
                const happy = i < happyShown;
                return (
                  <span
                    key={`${report.day}-${i}`}
                    className={`customer ${happy ? '' : 'sad'}`}
                    style={{ animationDelay: `${i * 40}ms` }}
                    title={happy ? 'купил' : 'ушёл без нужного товара'}
                  >
                    {happy ? PEOPLE[i % PEOPLE.length] : '😞'}
                  </span>
                );
              })}
            </div>
          </>
        ) : simulated ? (
          <div className="street-caption">
            Прокручено {simulated.days} дн. (дни {simulated.fromDay}–{simulated.toDay}) — итоги ниже.
          </div>
        ) : (
          <div className="street-caption">
            Нажмите «Следующий день» — придут покупатели. Сначала закупите товар, иначе они уйдут ни с чем.
          </div>
        )}
      </div>
    </section>
  );
}
