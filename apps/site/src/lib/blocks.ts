const CELL = 10;
export const BLOCK = 8;
const PROPORTION = 2.5;
const REACH = 4;

export interface BlockField {
  width: number;
  height: number;
  /** One SVG path for the blocks up to `hit`, and one for the rest. */
  hit: string;
  rest: string;
}

/** The number of columns that fills its last row and keeps a field about two and a half times as wide as it is high. */
export function columnsFor(count: number): number {
  const ideal = Math.max(1, Math.round(Math.sqrt(count * PROPORTION)));
  const near = Array.from({ length: 2 * REACH + 1 }, (_, index) => ideal - REACH + index)
    .filter((columns) => columns > 0 && columns <= count && count % columns === 0)
    .sort((a, b) => Math.abs(a - ideal) - Math.abs(b - ideal) || b - a);
  return near[0] ?? Math.min(ideal, count);
}

/** Where one block of a field stands. */
export function placeOf(index: number, of: number): { x: number; y: number } {
  const columns = columnsFor(of);
  return { x: (index % columns) * CELL, y: Math.floor(index / columns) * CELL };
}

/** Draws `of` blocks, one for each thing that was counted, with the first `hit` apart. */
export function blockField(hit: number, of: number): BlockField {
  const columns = columnsFor(of);
  const blocks = Array.from({ length: of }, (_, index) => {
    const { x, y } = placeOf(index, of);
    return `M${x} ${y}h${BLOCK}v${BLOCK}h-${BLOCK}z`;
  });
  return {
    width: columns * CELL - (CELL - BLOCK),
    height: Math.ceil(of / columns) * CELL - (CELL - BLOCK),
    hit: blocks.slice(0, hit).join(''),
    rest: blocks.slice(hit).join(''),
  };
}
