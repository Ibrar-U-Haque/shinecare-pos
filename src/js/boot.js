/* App start */
(async () => {
  await loadSettings();
  document.title = App.settings.store_name + ' — POS';
  renderLogin();
})();
