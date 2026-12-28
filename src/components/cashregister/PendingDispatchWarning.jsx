import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { AlertTriangle, ExternalLink } from 'lucide-react';
import { base44 } from '@/api/base44Client';

const ticketNumberOf = (sale) => `#${sale.ticket_number || sale.id?.slice(-4) || '—'}`;

/**
 * Consulta ventas de una caja con `dispatch_status === 'pendiente'` (excluyendo anuladas).
 * Si no hay `cashRegisterId`, filtra el arreglo `fallbackSales`.
 */
export function usePendingDispatchForRegister({ cashRegisterId, fallbackSales = [], enabled = true }) {
  const { data: fetched } = useQuery({
    queryKey: ['sales', 'pending_dispatch_register', cashRegisterId],
    queryFn: async () => {
      const res = await base44.entities.Sale.filter(
        { cash_register_id: cashRegisterId, status: 'completed', dispatch_status: 'pendiente' },
        'sale_date',
        100
      );
      return Array.isArray(res) ? res : (res?.items || []);
    },
    enabled: Boolean(enabled && cashRegisterId),
    staleTime: 10 * 1000,
  });

  if (cashRegisterId && fetched) {
    return fetched.filter((s) => s.status !== 'voided' && s.dispatch_status === 'pendiente');
  }
  return (fallbackSales || []).filter((s) => s.status !== 'voided' && s.dispatch_status === 'pendiente');
}

/**
 * Aviso preventivo (no bloqueante) cuando quedan tickets pendientes de despacho
 * en la caja antes de cerrar turno o registrar la auditoría física de helados.
 */
export default function PendingDispatchWarning({
  pendingSales = [],
  confirmed = false,
  onConfirmedChange,
  actionLabel = 'continuar',
  className = '',
}) {
  if (!pendingSales.length) return null;

  const numbers = pendingSales.map(ticketNumberOf);
  const count = pendingSales.length;

  return (
    <div
      className={`rounded-lg border-2 border-amber-400 bg-amber-50 p-3 text-xs text-amber-950 space-y-2 ${className}`}
    >
      <div className="flex items-start gap-2">
        <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
        <div className="min-w-0 space-y-1 flex-1">
          <p className="font-semibold text-amber-950">
            {count === 1
              ? 'Hay 1 ticket pendiente de despacho en esta caja'
              : `Hay ${count} tickets pendientes de despacho en esta caja`}
          </p>
          <p className="font-mono font-semibold text-amber-900 break-words">
            Tickets: {numbers.join(', ')}
          </p>
          <p className="text-amber-900/90 leading-relaxed">
            Resuélvelos en Despacho antes de {actionLabel} para evitar descuadres en el inventario de
            helado.{' '}
            <Link
              to="/despacho"
              className="inline-flex items-center gap-0.5 font-semibold text-amber-950 underline hover:text-primary"
            >
              Ir a Despacho <ExternalLink className="h-3 w-3" />
            </Link>
          </p>
        </div>
      </div>

      {onConfirmedChange && (
        <label className="flex items-start gap-2 pt-1.5 border-t border-amber-300/70 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => onConfirmedChange(e.target.checked)}
            className="mt-0.5 h-3.5 w-3.5 rounded border-amber-500 accent-amber-700"
          />
          <span className="font-medium text-amber-950">
            Confirmo {actionLabel} aun con {count === 1 ? 'este ticket pendiente' : `estos ${count} tickets pendientes`}
          </span>
        </label>
      )}
    </div>
  );
}
