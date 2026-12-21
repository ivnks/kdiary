// Ставит расцветку до первой отрисовки, чтобы окно не мигало чужой темой
document.documentElement.dataset.theme = new URLSearchParams(location.search).get('theme') || 'graphite';
