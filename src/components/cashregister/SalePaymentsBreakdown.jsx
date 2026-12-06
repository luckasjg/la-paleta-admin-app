import React from 'react';
import { usePaymentMethods } from '@/lib/usePaymentMethods';

const fmt = (n) => Number(n || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Desglose de cada método usado en la venta (con su monto en la moneda cobrada)
export default function SalePaymentsBreakdown({ sale }) {
  const { methods } = usePaymentMethods();
  const payments = Array.isArray(sale?.payments) ? sale.payments.filter(p => p?.method) : [];
  if (payments.length < 2) return null;

  const labelFor = (value) => methods.find(m => m.value === value)?.label || value.replace(/_/g, ' ');

  const native = (p) => {
    if (p.amount_ves > 0) return `Bs ${fmt(p.amount_ves)}`;
    if (p.amount_eur > 0) return `€${fmt(p.amount_eur)}`;
    return `$${fmt(p.amount_usd ?? p.amount_usd_equivalent)}`;
  };

  return (
    <div className="rounded-md border bg-muted/40 p-3 text-sm">
      <div className="mb-2 text-xs font-semibold uppercase text-muted-foreground">Desglose del pago mixto</div>
      <div className="space-y-1">
        {payments.map((p, i) => (
          <div key={i} className="flex items-center justify-between gap-3">
            <span className="capitalize">{labelFor(p.method)}</span>
            <span className="font-mono">
              {native(p)}
              {(p.amount_ves > 0 || p.amount_eur > 0) && p.amount_usd_equivalent > 0 && (
                <span className="ml-2 text-xs text-muted-foreground">≈ ${fmt(p.amount_usd_equivalent)}</span>
              )}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}