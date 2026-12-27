import { money, STAGES } from '../format.js';

export default function Header({ state }) {
  const stageIndex = STAGES.findIndex((s) => s.id === state.stage);

  return (
    <header className="header">
      <div className="brand">
        <span className="brand-icon" aria-hidden>{STAGES[stageIndex].icon}</span>
        <div>
          <h1>От ларька до сети</h1>
          <div className="muted">День {state.day} · магазинов: {state.stores.length}</div>
        </div>
      </div>

      <div className="stages" aria-label="Этапы развития">
        {STAGES.map((s, i) => (
          <span key={s.id} style={{ display: 'contents' }}>
            {i > 0 && <span className="stage-arrow">→</span>}
            <span className={`stage ${i < stageIndex ? 'done' : ''} ${i === stageIndex ? 'current' : ''}`}>
              {i < stageIndex ? '✓' : s.icon} {s.name}
            </span>
          </span>
        ))}
      </div>

      <div className="stats">
        <div className={`stat ${state.cash < 0 ? 'negative' : ''}`} title="Деньги бизнеса: на них закупается товар и платится аренда">
          <div className="stat-label">💰 Касса бизнеса</div>
          <div className="stat-value">{money(state.cash)}</div>
        </div>
        <div className="stat" title="Деньги, которые вы забрали себе. В кассу не возвращаются">
          <div className="stat-label">👛 Ваш карман</div>
          <div className="stat-value">{money(state.ownerCash)}</div>
        </div>
      </div>
    </header>
  );
}
