/**
 * Focuses a form field and scrolls it into view (spec 015). On stacked layouts the Your Voice and
 * Campaign forms open below their list, out of sight, so "Add a voice" or "New" seemed to do nothing.
 */
export function focusIntoView(el: HTMLElement) {
  el.focus({ preventScroll: true });
  el.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
}
