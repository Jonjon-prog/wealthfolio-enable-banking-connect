/** Leaves the setup guide by its own Skip for now, as a user does: past its welcome, which has no way out but on. */
export function setGuideAside(page: HTMLElement) {
  const leave = () => {
    const skip = page.querySelector<HTMLButtonElement>('.ebs-g-skip:not(:disabled)');
    if (skip) observer.disconnect();
    (skip ?? page.querySelector<HTMLButtonElement>('.ebs-gw-start'))?.click();
  };
  const observer = new MutationObserver(leave);
  observer.observe(page, { childList: true, subtree: true });
}
