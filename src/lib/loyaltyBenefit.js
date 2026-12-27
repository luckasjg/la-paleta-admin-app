import { benefitLabel } from '@/lib/loyalty';

// Producto que cubre el beneficio del Nivel 2 (helado pequeño de 1 sabor)
const FREE_PRODUCT = /^(barquilla|tinita) 1 sabor peq/i;

export function buildLoyaltyBenefit(rules, level) {
  if (level === 2) return { level, kind: 'free', label: benefitLabel(rules, level) };
  const pct = Number(level >= 3 ? rules.level3_discount_pct : rules.discount_pct) || 0;
  return { level, kind: 'percent', pct, label: benefitLabel(rules, level) };
}

const discountItem = (item, d, name) => ({
  ...item,
  subtotal: +(item.subtotal - d).toFixed(2),
  subtotal_before_promo: item.subtotal_before_promo ?? item.subtotal,
  promo_discount: +((item.promo_discount || 0) + d).toFixed(2),
  promo_names: [...(item.promo_names || []), name],
});

// Aplica el beneficio de fidelidad sobre los ítems ya con promociones.
export function applyLoyaltyBenefit(items, benefit) {
  if (!benefit) return { items, discount: 0, missing: false };
  const name = `Fidelidad Nivel ${benefit.level}`;
  let discount = 0;

  if (benefit.kind === 'percent') {
    const out = items.map(i => {
      if (i.is_courtesy || !(i.subtotal > 0)) return i;
      const d = +(i.subtotal * benefit.pct / 100).toFixed(2);
      discount += d;
      return d > 0 ? discountItem(i, d, name) : i;
    });
    return { items: out, discount: +discount.toFixed(2), missing: false };
  }

  const idx = items.findIndex(i => !i.is_courtesy && i.subtotal > 0 && FREE_PRODUCT.test(i.product_name || ''));
  if (idx < 0) return { items, discount: 0, missing: true };
  const it = items[idx];
  const d = +Math.min(it.subtotal, it.subtotal / (it.quantity || 1)).toFixed(2);
  return { items: items.map((x, k) => (k === idx ? discountItem(x, d, name) : x)), discount: d, missing: false };
}