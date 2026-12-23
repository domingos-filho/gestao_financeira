// Aplica o tema antes da primeira pintura. Arquivo separado porque a CSP proibe script embutido.
(function () {
  var dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  try {
    var stored = localStorage.getItem("uniconta.theme");
    if (stored) dark = stored === "dark";
  } catch (error) {
    /* armazenamento bloqueado: segue o tema do sistema */
  }
  document.documentElement.classList.toggle("dark", dark);
  document.querySelector('meta[name="theme-color"]').content = dark ? "#0B0D11" : "#F4F5F7";
})();
