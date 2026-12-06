// Catalogue prices are published by the existing database loader, not copied into
// pharmacy rules. Switching pricing modes never edits a pharmacy's saved prices.
let prices: Record<string, number> = {};
export function registerCataloguePrices(items: Array<{ i: string; p: number | null }>) {
  const next: Record<string, number> = {};
  items.forEach((m) => { if (Number(m.p) > 0) next[m.i] = Number(m.p); });
  prices = next;
}
export function getCataloguePrice(id: string): number | undefined { return prices[id]; }
