/*
 * Keeps the email address out of the page source (Launch Check W13).
 * Links carry the two halves in data-u / data-d and point at /book, so with
 * JavaScript off they still lead somewhere you can reach us. A tap builds the
 * address, shows it, and opens the mail app.
 */
(function () {
  function addr(el) { return el.getAttribute("data-u") + "@" + el.getAttribute("data-d"); }
  document.addEventListener("click", function (e) {
    var el = e.target && e.target.closest ? e.target.closest("a.pt-email") : null;
    if (!el) return;
    var a = addr(el);
    var subject = el.getAttribute("data-s");
    if (el.getAttribute("data-reveal") === "1") el.textContent = a;
    el.href = "mailto:" + a + (subject ? "?subject=" + subject : "");
  });
})();
