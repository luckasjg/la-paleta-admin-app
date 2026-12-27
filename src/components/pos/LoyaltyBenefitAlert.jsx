import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Gift, Check } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { getCustomerHistory } from '@/lib/customerHistory';
import { useShopSetting } from '@/lib/useShopSetting';
import { LOYALTY_KEY, parseRules, computeLoyalty } from '@/lib/loyalty';
import { buildLoyaltyBenefit } from '@/lib/loyaltyBenefit';

// El canje se registra al cobrar la venta con el beneficio aplicado.
export default function LoyaltyBenefitAlert({ customer, applied, missingProduct, onApply, onRemove }) {
  const { value, isLoading } = useShopSetting(LOYALTY_KEY);
  const { data } = useQuery({
    queryKey: ['customer_history', customer.id],
    queryFn: () => getCustomerHistory(customer),
  });
  const { data: redeemed } = useQuery({
    queryKey: ['loyalty_redemptions', customer.id],
    queryFn: () => base44.entities.LoyaltyRedemption.count({ customer_id: customer.id }),
  });

  if (isLoading || !data || redeemed === undefined) return null;
  const rules = parseRules(value);
  const l = computeLoyalty(data.entries, rules);
  const available = l.unlockedLevels - redeemed;
  if (available < 1) return null;
  const benefit = buildLoyaltyBenefit(rules, redeemed + 1);

  return (
    <div className="mt-3 rounded-xl border-2 border-amber-400 bg-amber-50 p-3 flex flex-col sm:flex-row sm:items-center gap-3">
      <Gift className="h-8 w-8 text-amber-600 shrink-0" />
      <div className="flex-1 min-w-0">
        <p className="font-bold text-amber-900">¡{customer.full_name} tiene un beneficio de fidelidad!</p>
        <p className="text-base font-semibold text-amber-900">Nivel {benefit.level}: {benefit.label}</p>
        <p className="text-sm text-amber-800">
          {applied
            ? missingProduct
              ? 'Agrega una Barquilla o Tinita 1 sabor Peq al carrito para aplicarlo.'
              : 'Aplicado a esta venta. El canje se registra al cobrar.'
            : `${available} beneficio(s) disponible(s) · ${l.paidPoints} puntos pagados.`}
        </p>
      </div>
      {applied
        ? <Button size="sm" variant="outline" onClick={onRemove}><Check className="h-4 w-4" /> Quitar beneficio</Button>
        : <Button size="sm" onClick={() => onApply(benefit)}>Aplicar en esta venta</Button>}
    </div>
  );
}