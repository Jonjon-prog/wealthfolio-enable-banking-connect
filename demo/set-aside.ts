/** Leaves the setup guide by its own Skip for now, as a user does: past its welcome, which then has no way out but on. */
export function setGuideAside(page: HTMLElement) {
  const leave = () => {
    const skip = page.querySelector<HTMLButtonElement>('.ebs-g-skip:not(:disabled)');
    if (skip) observer.disconnect();
    (skip ?? page.querySelector<HTMLButtonElement>('.ebs-gw-start'))?.click();
  };
  const observer = new MutationObserver(leave);
  observer.observe(page, { childList: true, subtree: true });
}

/** Opens the setup guide again by the link at the bottom of Settings, as a user does. */
export function reopenGuide(page: HTMLElement) {
  const go = () => {
    const link = page.querySelector<HTMLButtonElement>('.ebs-set-foot>.ebs-link');
    if (link?.disabled) return;
    if (link) observer.disconnect();
    (link ?? page.querySelector<HTMLButtonElement>('.ebs-ov-actions>.ebs-ib'))?.click();
  };
  const observer = new MutationObserver(go);
  observer.observe(page, { childList: true, subtree: true, attributeFilter: ['disabled'] });
}

/** Opens All transactions by its button on the overview, as a user does. */
export function openEntries(page: HTMLElement) {
  const go = () => {
    const button = page.querySelector<HTMLButtonElement>('.ebs-ops');
    if (!button) return;
    observer.disconnect();
    button.click();
  };
  const observer = new MutationObserver(go);
  observer.observe(page, { childList: true, subtree: true });
}
