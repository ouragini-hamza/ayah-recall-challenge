/**
 * Keeps the line being read in the middle of what is visible. Bars pinned to the top of the page (the site header,
 * the live round's own header) cover the top of the screen, so the middle is taken of what is left below them.
 */

/** How far, in px, the middle of an element is below the middle of the visible area (negative: above it). */
export function centerDelta(
  rectTop: number,
  rectHeight: number,
  pinnedBottom: number,
  viewportHeight: number,
): number {
  const visibleMiddle = pinnedBottom + (viewportHeight - pinnedBottom) / 2;
  return rectTop + rectHeight / 2 - visibleMiddle;
}

/** The lowest edge of the bars pinned to the top of the page (sticky or fixed), 0 when there are none. */
export function pinnedBottom(doc: Document = document): number {
  let bottom = 0;
  doc.querySelectorAll<HTMLElement>("header, [data-live-pinned]").forEach((node) => {
    const style = doc.defaultView?.getComputedStyle(node);
    if (!style) return;
    const rect = node.getBoundingClientRect();
    if (style.position === "sticky") {
      // A sticky bar covers the screen only while it is stuck, that is, sitting at its own offset from the top.
      const offset = Number.parseFloat(style.top);
      if (!Number.isFinite(offset) || Math.abs(rect.top - offset) > 1) return;
    } else if (style.position !== "fixed" || rect.top > 1) return;
    if (rect.bottom > bottom) bottom = rect.bottom;
  });
  return bottom;
}

/** Scrolls the page so that `el` is in the middle of the visible area, unless it is already close to it. */
export function centerInView(el: HTMLElement, threshold = 24): void {
  if (typeof window === "undefined" || typeof window.scrollBy !== "function") return;
  const rect = el.getBoundingClientRect();
  // An element that is not drawn (hidden, or no layout at all) has no line to bring to the middle.
  if (rect.width === 0 && rect.height === 0) return;
  const delta = centerDelta(
    rect.top,
    rect.height,
    pinnedBottom(el.ownerDocument),
    window.innerHeight,
  );
  if (!Number.isFinite(delta) || Math.abs(delta) <= threshold) return;
  const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
  window.scrollBy({ top: delta, behavior: calm ? "auto" : "smooth" });
}
