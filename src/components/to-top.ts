/** Another page may take the place of one scrolled down to its last button, at the same offset. */
export function toTop(page: Element | null) {
  for (let e = page; e; e = e.parentElement) if (e.scrollTop) e.scrollTop = 0;
}
