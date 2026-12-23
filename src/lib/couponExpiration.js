// Utilidades de vigencia de cupones en zona horaria America/Caracas (UTC-4 fijo, sin horario de verano).

export const CARACAS_TZ = 'America/Caracas';
const CARACAS_OFFSET = '-04:00';
const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad2(n) {
  return String(n).padStart(2, '0');
}

/** Devuelve { year, month (1..12), day } en zona horaria America/Caracas. */
function getCaracasDateParts(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  // Venezuela es UTC-4 permanente todo el año.
  const vet = new Date(d.getTime() - 4 * 60 * 60 * 1000);
  return {
    year: vet.getUTCFullYear(),
    month: vet.getUTCMonth() + 1,
    day: vet.getUTCDate(),
  };
}

/**
 * Suma 1 mes calendario en America/Caracas ajustando fin de mes
 * (ej. 31/01 -> 28/02 o 29/02; 31/03 -> 30/04) y devuelve 'YYYY-MM-DD'.
 */
export function getDefaultCouponExpiryDateInput(baseDate = new Date()) {
  const { year, month, day } = getCaracasDateParts(baseDate);
  const targetYear = month === 12 ? year + 1 : year;
  const targetMonth = month === 12 ? 1 : month + 1;
  const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const clampedDay = Math.min(day, lastDayOfTargetMonth);
  return `${targetYear}-${pad2(targetMonth)}-${pad2(clampedDay)}`;
}

/**
 * Convierte 'YYYY-MM-DD' (o un ISO existente) al cierre del día en America/Caracas:
 * 'YYYY-MM-DDT23:59:59-04:00'. Devuelve null si está vacío.
 */
export function toCaracasEndOfDayIso(raw) {
  if (!raw) return null;
  const text = String(raw).trim();
  if (!text) return null;
  if (DATE_ONLY_RE.test(text)) {
    return `${text}T23:59:59${CARACAS_OFFSET}`;
  }
  const parsed = Date.parse(text);
  if (!Number.isFinite(parsed)) return null;
  const { year, month, day } = getCaracasDateParts(new Date(parsed));
  return `${year}-${pad2(month)}-${pad2(day)}T23:59:59${CARACAS_OFFSET}`;
}

/** Vigencia predeterminada: 1 mes calendario a las 23:59:59 -04:00 (America/Caracas). */
export function getDefaultCouponExpiresAt(baseDate = new Date()) {
  return `${getDefaultCouponExpiryDateInput(baseDate)}T23:59:59${CARACAS_OFFSET}`;
}

/** Extrae 'YYYY-MM-DD' (America/Caracas) para poblar <Input type="date" />. */
export function toCaracasDateInput(expiresAt) {
  if (!expiresAt) return '';
  const text = String(expiresAt).trim();
  if (!text) return '';
  if (DATE_ONLY_RE.test(text)) return text;
  const parsed = Date.parse(text);
  if (!Number.isFinite(parsed)) return '';
  const { year, month, day } = getCaracasDateParts(new Date(parsed));
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/** Devuelve el timestamp (ms UTC) de vencimiento de `expires_at`, o null si no vence. */
export function parseCouponExpiryMs(expiresAt) {
  if (!expiresAt) return null;
  const text = String(expiresAt).trim();
  if (!text) return null;
  if (DATE_ONLY_RE.test(text)) {
    const ms = Date.parse(`${text}T23:59:59${CARACAS_OFFSET}`);
    return Number.isFinite(ms) ? ms : null;
  }
  const ms = Date.parse(text);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * True solo si el cupón tiene `expires_at` válido y ya venció respecto a `now`.
 * Los cupones legados sin `expires_at` NUNCA se consideran vencidos.
 */
export function isCouponExpired(coupon, now = new Date()) {
  const expiryMs = parseCouponExpiryMs(coupon?.expires_at);
  if (expiryMs === null) return false;
  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  return nowMs > expiryMs;
}

/** True si el cupón está activo y vigente (o sin fecha de vencimiento). */
export function isCouponUsable(coupon, now = new Date()) {
  return coupon?.status === 'activo' && !isCouponExpired(coupon, now);
}

/** Formatea `expires_at` como DD/MM/YYYY en America/Caracas ('' si no tiene vencimiento). */
export function formatCouponExpiryCaracas(expiresAt) {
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
