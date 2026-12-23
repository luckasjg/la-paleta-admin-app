// Utilidades compartidas de vigencia de cupones en America/Caracas (UTC-4 fijo).

const CARACAS_OFFSET = '-04:00';
const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function getCaracasDateParts(date: Date = new Date()): { year: number; month: number; day: number } {
  const vet = new Date(date.getTime() - 4 * 60 * 60 * 1000);
  return {
    year: vet.getUTCFullYear(),
    month: vet.getUTCMonth() + 1,
    day: vet.getUTCDate(),
  };
}

/** Vigencia predeterminada: 1 mes calendario a las 23:59:59 -04:00 (America/Caracas). */
export function getDefaultCouponExpiresAt(baseDate: Date = new Date()): string {
  const { year, month, day } = getCaracasDateParts(baseDate);
  const targetYear = month === 12 ? year + 1 : year;
  const targetMonth = month === 12 ? 1 : month + 1;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const clampedDay = Math.min(day, lastDay);
  return `${targetYear}-${pad2(targetMonth)}-${pad2(clampedDay)}T23:59:59${CARACAS_OFFSET}`;
}

/** Formatea `expires_at` (ISO o YYYY-MM-DD) como DD/MM/YYYY en America/Caracas. */
export function formatCouponExpiryCaracas(expiresAt: unknown): string {
  if (!expiresAt) return '';
  const text = String(expiresAt).trim();
  if (!text) return '';
  const m = text.match(DATE_ONLY_RE);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const parsed = Date.parse(text);
  if (!Number.isFinite(parsed)) return '';
  const { year, month, day } = getCaracasDateParts(new Date(parsed));
  return `${pad2(day)}/${pad2(month)}/${year}`;
}
