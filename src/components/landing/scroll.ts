/**
 * Scrolls the page to the top (smoothly unless the visitor prefers reduced motion), clears
 * any #section from the address bar, and moves keyboard focus to the top of the page.
 */
export function scrollToTop(): void {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  if (window.location.hash) {
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
  }
  document.getElementById("main")?.focus({ preventScroll: true });
}
