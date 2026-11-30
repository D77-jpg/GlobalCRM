/** Counting-unit aliases only; this does not infer products or convert packs/weights. */
const pieceUnits = ['pc','pcs','pc.','pcs.','piece','pieces','unit','units','pieza','piezas','unidad','unidades',
  'unidade','pièce','pièces','pezzo','pezzi','Stück','Stücke','Stueck','Stuecke','件','个','個','개'];
const escaped = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const latin = pieceUnits.filter(unit=>/^[a-zà-ž]/i.test(unit)).sort((a,b)=>b.length-a.length).map(escaped).join('|');
const all = pieceUnits.sort((a,b)=>b.length-a.length).map(escaped).join('|');
const pieceTier = new RegExp(`^(\\d{1,9}|\\d{1,3}(?:,\\d{3}){1,2})\\s*(?:${all})?$`, 'iu');
const latinPrefix = new RegExp(`^(?:${latin})(?=$|[^\\p{L}\\p{N}])`, 'iu');
export const koreanCounterEnd = /^(?:가|를|의|는|로|에)?(?=$|[^\p{L}\p{N}])/u;
export function startsWithPieceUnit(text: string): boolean {
  return latinPrefix.test(text) || /^[件个個]/u.test(text) || text.startsWith('개') && koreanCounterEnd.test(text.slice(1));
}
export function normalizePieceCount(value: string): string {
  const tiers=value.normalize('NFKC').split(/\s*(?:[/;、]|\bor\b|或)\s*/i);
  const counts=tiers.map(tier=>pieceTier.exec(tier.trim())?.[1]?.replace(/,/g,''));
  return counts.every(count=>count&&Number(count)>0)?counts.join('/'):'';
}
