/**
 * Keeps what is on screen (a step, a tab, a search, a filter) in the address without a new history
 * entry, so reload and Back return to it (DESIGN.md "The address names what is on screen"). A
 * null or empty value drops the parameter.
 */
export function replaceParams(values: Record<string, string | null | undefined>) {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(values)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
}
