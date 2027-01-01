/**
 * `href` with the WAM group on show, so it stays chosen on the page behind it.
 * Not in a "use client" file: the public pairings page calls it on the server.
 */
export function hrefWithGroup(href: string, group: string | null | undefined): string {
  if (!group) return href;
  const [path, query] = href.split("?");
  const params = new URLSearchParams(query);
  params.set("group", group);
  return `${path}?${params}`;
}
