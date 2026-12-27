import { useEffect, useState } from 'react';

// Загрузить данные и отдать { data, loading, error }.
// Перезагружает, когда меняется любое значение в deps.
export function useLoad(loader, deps) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false; // ответ на устаревший запрос не должен перезаписать свежий
    setLoading(true);
    loader()
      .then((d) => { if (!cancelled) { setData(d); setError(null); } })
      .catch((e) => { if (!cancelled) setError(e.message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, loading, error };
}
