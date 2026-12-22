import type { UsageContext } from './model';

type Choice = { outputTypeId: string; defaultFor?: UsageContext[] };

/**
 * The layout to start from: the one the firm marked as the default for this kind, or the only one
 * there is. Several layouts without a default are a real choice, so nothing is picked.
 */
export function startingLayout<T extends Choice>(layouts: T[], kind: UsageContext): T | undefined {
  return (
    layouts.find((l) => l.defaultFor?.includes(kind)) ??
    (layouts.length === 1 ? layouts[0] : undefined)
  );
}

/** The document type to start on: the default layout's, or the first that has a layout. */
export function startingType(layouts: Choice[], typeIds: string[], kind: UsageContext) {
  const preferred = layouts.find((l) => l.defaultFor?.includes(kind))?.outputTypeId;
  return preferred && typeIds.includes(preferred)
    ? preferred
    : (typeIds.find((id) => layouts.some((l) => l.outputTypeId === id)) ?? '');
}

/**
 * "Certified extract: appointment of director" reads as "Certified extract" in a list where every
 * document is about the same appointment. Names that would then look alike keep their full text.
 */
export function shortNames(names: string[]): string[] {
  const short = names.map((name) => name.split(': ')[0].trim() || name);
  return names.map((name, i) =>
    short.filter((s) => s.toLowerCase() === short[i].toLowerCase()).length > 1 ? name : short[i],
  );
}
