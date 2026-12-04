// Formato visible de cantidades de insumos: máximo 2 decimales, sin ceros finales.
export const fmtQty = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return '0';
  return String(Math.round(n * 100) / 100);
};