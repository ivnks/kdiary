// Только для самопроверки (npm run shots): переключение экранов и состояний без сети.
// Загружается, лишь если окно открыто с ?shots=1.
export function install({ state, setState, render, go, renderView }) {
  const base = state.snapshot;
  window.__kdTest = {
    go(route) {
      if (['home', 'diary', 'grades', 'mail', 'settings'].includes(route)) {
        setState({ route: 'app', snapshot: base, online: true, status: { state: 'ok' }, loginReason: null });
        if (!document.getElementById('app')) render();
        setState({ view: route === 'home' ? 'diary' : 'home' });
        go(route);
        return;
      }
      if (route === 'login' || route === 'login-expired') {
        setState({ route: 'login', loginReason: route === 'login-expired' ? 'expired' : null, online: true });
        render();
        return;
      }
      if (route.startsWith('state-')) setState({ view: 'home' });
      if (route === 'state-offline') { setState({ route: 'app', snapshot: { ...base, demo: false }, online: false, status: { state: 'offline' } }); render(); return; }
      if (route === 'state-error') { setState({ route: 'app', snapshot: { ...base, demo: false }, online: true, status: { state: 'error', message: 'e-klase вернул ошибку 503' } }); render(); return; }
      if (route === 'state-empty') {
        const days = {};
        for (const k of Object.keys(base.days)) days[k] = { ...base.days[k], lessons: [], empty: true };
        setState({ route: 'app', snapshot: { ...base, demo: false, days, tests: [], grades: [], news: [], mail: { available: true, messages: [], total: 0, unread: 0 } }, online: true, status: { state: 'ok' } });
        render();
      }
    },
  };
}
