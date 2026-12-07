// Muestra la cédula con puntos de miles: 20181034 → 20.181.034
export function formatCedula(value) {
  if (!value) return '';
  const s = String(value).trim();
  if (!/^\d+$/.test(s)) return s;
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}