import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import Header from './components/Header.jsx';
import StoreTab from './components/StoreTab.jsx';
import OperationsTab from './components/OperationsTab.jsx';
import AutomationTab from './components/AutomationTab.jsx';
import AdaptationTab from './components/AdaptationTab.jsx';
import ReportTab from './components/ReportTab.jsx';
import './App.css';

const TABS = [
  { id: 'store', label: '🏪 Магазин' },
  { id: 'operations', label: '📒 Операции' },
  { id: 'automation', label: '⚙️ Автоматизация' },
  { id: 'adaptation', label: '📈 Адаптация' },
  { id: 'report', label: '🧾 Отчёт и сверка' },
];

export default function App() {
  const [state, setState] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [tab, setTab] = useState('store');
  const [busy, setBusy] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [lastResult, setLastResult] = useState(null); // итоги последнего дня или прокрутки
  const [version, setVersion] = useState(0); // увеличивается после каждого действия → вкладки перезагружают данные
  const toastId = useRef(0);

  const refresh = useCallback(async () => {
    try {
      setState(await api.get('/state'));
      setLoadError(null);
    } catch (e) {
      setLoadError(e.message);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const notify = useCallback((text, kind = 'ok') => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 7000 : 4500);
  }, []);

  // Выполнить действие игрока: показать результат или ошибку, обновить состояние.
  const run = useCallback(async (action) => {
    setBusy(true);
    try {
      const result = await action();
      if (result?.message) notify(result.message);
      await refresh();
      setVersion((v) => v + 1);
      return result;
    } catch (e) {
      notify(e.message, 'error');
      return null;
    } finally {
      setBusy(false);
    }
  }, [notify, refresh]);

  if (!state) {
    return (
      <div className="app">
        <div className="card state-box">
          {loadError ? (
            <>
              <div className="big">🔌</div>
              <p><b>Не удалось загрузить игру.</b></p>
              <p>{loadError}</p>
              <button className="primary" onClick={refresh}>Повторить</button>
            </>
          ) : (
            <>
              <div className="big">🛒</div>
              <p>Открываем ларёк…</p>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      <Header state={state} />

      <nav className="tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            className={`tab ${tab === t.id ? 'active' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {tab === 'store' && (
        <StoreTab state={state} run={run} busy={busy} lastResult={lastResult} setLastResult={setLastResult} />
      )}
      {tab === 'operations' && <OperationsTab state={state} version={version} />}
      {tab === 'automation' && <AutomationTab state={state} run={run} busy={busy} version={version} />}
      {tab === 'adaptation' && <AdaptationTab state={state} run={run} busy={busy} version={version} />}
      {tab === 'report' && <ReportTab state={state} version={version} />}

      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>{t.text}</div>
        ))}
      </div>
    </div>
  );
}
