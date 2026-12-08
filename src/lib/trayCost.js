/**
 * Resuelve el costo por gramo real de una bandeja de helado.
 * Prioriza `real_cost_per_gram` (o `cost_per_g`), con respaldo en
 * `real_cost_total / initial_grams` (o `total_cost / initial_weight_g`).
 */
export function resolveTrayCostPerGram(tray) {
  if (!tray) return 0;
  const direct = Number(tray.real_cost_per_gram) || Number(tray.cost_per_g) || 0;
  if (direct > 0) return direct;
  const totalCost = Number(tray.real_cost_total) || Number(tray.total_cost) || 0;
  const initGrams =
    Number(tray.initial_grams) ||
    Number(tray.initial_weight_g) ||
    Number(tray.remaining_grams) ||
    0;
  if (totalCost > 0 && initGrams > 0) return totalCost / initGrams;
  return 0;
}
