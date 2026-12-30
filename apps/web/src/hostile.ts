// Test support only (FS-40-XSSTEST): hostile strings and the checks that prove a screen shows them as
// plain text. React escapes `& < > " '` when it renders text; a test renders a screen to a string and
// asserts that the string appears in escaped form and that no hostile tag or handler became markup.
export const HOSTILE: readonly string[] = [
  '<script>alert(1)</script>',
  '<img src=x onerror=alert(1)>',
  `"><svg onload=alert(1)> 'single' "double" & <b>bold</b>`,
  `${'<i>long</i> '.repeat(300)}END`,
];

/** The form React writes for a text child. */
export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#x27;');
}

/** True when `out` holds a tag or an event handler that a hostile string could have created. */
export function hasInjectedMarkup(out: string): boolean {
  // Attribute values are blanked first: React escapes them (`&quot;`, `&lt;`), so "onerror=" inside a
  // value is text, and only an attribute of its own would be a handler.
  const bare = out.replace(/="[^"]*"/g, '=""');
  return (
    /<(script|img|svg|iframe|b|i)[\s>/]/i.test(bare) ||
    /<[a-z][^>]*\son(error|load|click)\s*=/i.test(bare)
  );
}

/** Throws when `out` (an HTML string) shows `hostile` as markup or does not show it as escaped text. */
export function expectPlainText(out: string, hostile: string, where: string): void {
  const flat = out.replaceAll('<!-- -->', '');
  if (hasInjectedMarkup(flat))
    throw new Error(`${where}: injected markup for ${hostile.slice(0, 30)}`);
  if (!flat.includes(escapeHtml(hostile)))
    throw new Error(`${where}: ${hostile.slice(0, 30)} is not shown as escaped text`);
}

/** Throws when `out` shows `hostile` in any form (a server message that must never be displayed). */
export function expectAbsent(out: string, hostile: string, where: string): void {
  const flat = out.replaceAll('<!-- -->', '');
  if (flat.includes(hostile) || flat.includes(escapeHtml(hostile)))
    throw new Error(`${where}: the server text ${hostile.slice(0, 30)} is displayed`);
}
