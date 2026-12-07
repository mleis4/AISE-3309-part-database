// Applies the saved or system colour theme before first paint (loaded as a classic script in <head>).
(function () {
  var t = null;
  try { t = localStorage.getItem('ps-theme'); } catch (e) { /* storage blocked */ }
  if (t !== 'light' && t !== 'dark') t = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = t;
})();
