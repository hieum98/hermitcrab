/** A path as the user would write it. A plan's paths start from the home folder, except those of links in projects. */
export function shownPath(path: string, ...homes: string[]): string {
  if (!/^(?:[/\\]|[A-Za-z]:)/.test(path)) return `~/${path}`;
  const home = homes.find((h) => path.startsWith(h) && /^[/\\]./.test(path.slice(h.length)));
  return home === undefined ? path : `~/${path.slice(home.length + 1).replaceAll("\\", "/")}`;
}
