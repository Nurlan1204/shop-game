import { useState } from 'react';
import { api } from '../api.js';
import StoreScene from './StoreScene.jsx';
import Actions from './Actions.jsx';
import DayReport from './DayReport.jsx';

export default function StoreTab({ state, run, busy, lastResult, setLastResult }) {
  const [storeId, setStoreId] = useState(state.stores[0].id);
  const store = state.stores.find((s) => s.id === storeId) ?? state.stores[0];

  // Действия, которые двигают время, сохраняют итоги, чтобы показать «что произошло».
  const nextDay = async () => {
    const r = await run(() => api.post('/day/next'));
    if (r) setLastResult({ kind: 'day', ...r });
  };
  const simulate = async (days) => {
    const r = await run(() => api.post('/day/simulate', { days }));
    if (r) setLastResult({ kind: 'simulate', ...r });
  };
  const openStore = async () => {
    const r = await run(() => api.post('/stores'));
    if (r?.storeId) setStoreId(r.storeId);
  };

  const dayStore = lastResult?.kind === 'day'
    ? lastResult.stores.find((s) => s.storeId === store.id)
    : null;
  const storeReport = dayStore ? { ...dayStore, day: lastResult.day } : null;

  return (
    <div className="store-layout">
      <div>
        {state.stores.length > 1 && (
          <div className="store-switch" role="group" aria-label="Выбор магазина">
            {state.stores.map((s) => (
              <button key={s.id} className={s.id === store.id ? 'active' : ''} onClick={() => setStoreId(s.id)}>
                {s.name}
              </button>
            ))}
          </div>
        )}
        <StoreScene store={store} products={state.products} report={storeReport} simulated={lastResult?.kind === 'simulate' ? lastResult : null} />
        {lastResult && <DayReport result={lastResult} products={state.products} />}
      </div>

      <Actions
        state={state}
        store={store}
        run={run}
        busy={busy}
        onNextDay={nextDay}
        onSimulate={simulate}
        onOpenStore={openStore}
        onNewGame={() => setLastResult(null)}
      />
    </div>
  );
}
