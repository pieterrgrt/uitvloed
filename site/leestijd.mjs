// Geschatte leestijd uit het paginatal: 280 woorden per bladzijde, 230 woorden per minuut, afgerond op een half uur (minimaal een half uur).
const WOORDEN_PER_PAGINA = 280;
const WOORDEN_PER_MINUUT = 230;

// Aantal uren, in halve uren: 268 pagina's → 5.5. Zonder paginatal null.
export function leestijdUren(paginas) {
  if (!Number.isFinite(paginas) || paginas <= 0) return null;
  const uren = (paginas * WOORDEN_PER_PAGINA) / WOORDEN_PER_MINUUT / 60;
  return Math.max(0.5, Math.round(uren * 2) / 2);
}

// "ongeveer een half uur", "ongeveer 6 uur", "ongeveer 6,5 uur"; zonder paginatal een lege tekst.
export function leestijd(paginas) {
  const uren = leestijdUren(paginas);
  if (uren === null) return '';
  if (uren < 1) return 'ongeveer een half uur';
  return `ongeveer ${String(uren).replace('.', ',')} uur`;
}

// ISO 8601-duur voor JSON-LD: PT30M, PT6H, PT6H30M. Zonder paginatal een lege tekst.
export function leestijdIso(paginas) {
  const uren = leestijdUren(paginas);
  if (uren === null) return '';
  const uur = Math.floor(uren);
  return `PT${uur ? `${uur}H` : ''}${uren % 1 ? '30M' : ''}`;
}
