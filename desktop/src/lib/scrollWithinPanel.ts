export function scrollWithinPanel(target: HTMLElement | null | undefined, { smooth = false, center = false, horizontal = false } = {}) {
  if (!target) return;

  // scrollIntoView also scrolls overflow:hidden ancestors, including the app shell.
  const view = target.ownerDocument.defaultView;
  if (!view) return;
  for (let panel = target.parentElement; panel && panel !== target.ownerDocument.body; panel = panel.parentElement) {
    if (!['auto', 'scroll', 'overlay'].includes(view.getComputedStyle(panel).overflowY)) continue;
    if (center && panel.scrollHeight <= panel.clientHeight && (!horizontal || panel.scrollWidth <= panel.clientWidth)) continue;

    const margin = Number.parseFloat(view.getComputedStyle(target).scrollMarginTop) || 0;
    const padding = Number.parseFloat(view.getComputedStyle(panel).scrollPaddingTop) || 0;
    const bounds = target.getBoundingClientRect(), viewport = panel.getBoundingClientRect();
    const top = panel.scrollTop + bounds.top - viewport.top - panel.clientTop - margin - padding
      - (center ? Math.max(0, (panel.clientHeight - bounds.height) / 2) : 0);
    const left = horizontal ? panel.scrollLeft + bounds.left - viewport.left - panel.clientLeft
      - Math.max(0, (panel.clientWidth - bounds.width) / 2) : undefined;
    panel.scrollTo({ top, left, behavior: smooth && !view.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant' });
    return;
  }
}
