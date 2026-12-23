import React from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Ticket } from 'lucide-react';
import { toast } from 'sonner';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/AuthContext';
import { getActiveSession } from '@/lib/cashSession';
import { isCouponUsable, formatCouponExpiryCaracas } from '@/lib/couponExpiration';

/**
 * Muestra en POS los cupones activos y vigentes del cliente seleccionado.
 * - Excluye cualquier cupón cuya fecha `expires_at` ya haya vencido (America/Caracas).
 * - Los cupones antiguos sin `expires_at` siguen mostrándose normalmente sin bloquearse.
 */
export default function CustomerCouponsAlert({ customer }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const queryKey = ['pos_customer_coupons', customer.id];

  const { data: coupons = [] } = useQuery({
    queryKey,
    queryFn: () => base44.entities.CustomerCoupon.filter({ customer_id: customer.id, status: 'activo' }, '-created_date', 50),
    enabled: Boolean(customer?.id),
  });

  const redeem = useMutation({
    mutationFn: (coupon) => {
      const session = getActiveSession();
      const who = session?.staff_name || user?.full_name || user?.email || '';
      return base44.entities.CustomerCoupon.update(coupon.id, {
        status: 'canjeado',
        redeemed_at: new Date().toISOString(),
        redeemed_by: who,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey });
      qc.invalidateQueries({ queryKey: ['coupons', customer.id] });
      toast.success('Cupón canjeado');
    },
    onError: (e) => toast.error(e.message),
  });

  const validCoupons = coupons.filter((c) => isCouponUsable(c));
  if (validCoupons.length === 0) return null;

  return (
    <div className="mt-3 space-y-2">
      {validCoupons.map((c) => {
        const expiry = formatCouponExpiryCaracas(c.expires_at);
        return (
          <div
            key={c.id}
            className="rounded-xl border-2 border-emerald-400 bg-emerald-50 p-3 flex flex-col sm:flex-row sm:items-center gap-3"
          >
            <Ticket className="h-7 w-7 text-emerald-700 shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="font-bold text-emerald-950">
                Cupón disponible: {c.title}
              </p>
              <p className="text-base font-semibold text-emerald-900">{c.benefit}</p>
              <p className="text-xs text-emerald-800">
                {c.description ? `${c.description}` : 'Aplica el descuento en caja antes de registrar el canje.'}
                {expiry ? ` · Válido hasta el ${expiry}` : ''}
              </p>
            </div>
            <Button
              size="sm"
              className="bg-emerald-700 hover:bg-emerald-800 text-white shrink-0"
              disabled={redeem.isPending}
              onClick={() => redeem.mutate(c)}
            >
              {redeem.isPending ? 'Guardando…' : 'Canjear cupón'}
            </Button>
          </div>
        );
      })}
    </div>
  );
}
