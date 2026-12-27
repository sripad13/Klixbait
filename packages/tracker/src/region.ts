/**
 * The part of the page that belongs to the current address, in document pixels.
 * The Sportzine's theme adds the next story under the first one and changes the address, so each story is measured on its own.
 */
export function region(): { top: number; height: number } {
  const here = [...document.querySelectorAll<HTMLElement>("[data-gz-url]")].find(e => { try { return new URL(e.dataset.gzUrl!, location.href).pathname === location.pathname; } catch { return false; } }) ?? document.querySelector<HTMLElement>("main.gz-single");
  if (here && here.offsetHeight > 0) return { top: here.getBoundingClientRect().top + scrollY, height: here.offsetHeight };
  return { top: 0, height: Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0, 1) };
}
