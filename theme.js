// Applies the saved (or system) theme before first paint to avoid a flash.
// Kept as an external file so the Content-Security-Policy can forbid inline scripts.
(function () {
    var saved = null;
    try { saved = localStorage.getItem('quiz-theme'); } catch (e) {}
    var dark = saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();
