/** Pure helpers behind ShowMore and FileField, kept apart so they can be tested without React. */

/** Long lists show 50 rows, then "50 of 312 people" and "Show 50 more". */
export const PAGE_STEP = 50;

export function showMoreText(shown: number, total: number, noun: string, step = PAGE_STEP) {
  const visible = Math.min(shown, total);
  const next = Math.min(step, Math.max(total - visible, 0));
  return {
    count: `${visible} of ${total} ${noun}`,
    more: next > 0 ? `Show ${next} more` : null,
  };
}

/** A list of problems starts as a count (DESIGN.md "Wording"): "1 to fix", "7 to fix". */
export const toFixText = (count: number) => `${count} to fix`;

/** A file's size in the muted form FileField shows: "820 KB", "2.4 MB". */
export function fileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Whether a file matches an `accept` list (".pdf,.png,image/*,application/pdf"). An empty list
 * accepts anything, as the browser does.
 */
export function acceptsFile(accept: string | undefined, file: { name: string; type: string }) {
  const rules = (accept ?? '')
    .split(',')
    .map((rule) => rule.trim().toLowerCase())
    .filter(Boolean);
  if (!rules.length) return true;
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  return rules.some((rule) =>
    rule.startsWith('.')
      ? name.endsWith(rule)
      : rule.endsWith('/*')
        ? type.startsWith(rule.slice(0, -1))
        : type === rule,
  );
}
