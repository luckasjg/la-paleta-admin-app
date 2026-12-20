import React, { useState } from 'react';
import { formatCedula } from '@/lib/formatCedula';
import { Badge } from '@/components/ui/badge';
import { ChevronDown } from 'lucide-react';
import moment from 'moment';
import { isCreditSale } from '@/lib/creditSales';
import {
  formatPaymentLabel,
  getSalePaymentLines,
  getSaleAmountForFilter,
  isMixedSale,
} from '@/lib/closingAudit';

const fmt = (n) => `$${(n || 0).toFixed(2)}`;

export default function ClosingSaleRow({ sale: s, labels = {}, activeMethod = 'all' }) {
  const [open, setOpen] = useState(false);
  const voided = s.status === 'voided';
  const mixed = isMixedSale(s);
  const paymentLines = getSalePaymentLines(s);
  const filteredPortion =
    mixed && activeMethod && activeMethod !== 'all' && activeMethod !== 'mixto' && activeMethod !== 'credito' && activeMethod !== 'cortesia'
      ? getSaleAmountForFilter(s, activeMethod)
      : null;

  return (
    <div className={`border rounded-lg ${voided ? 'opacity-60' : ''}`}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full flex flex-col gap-1.5 p-3 text-left hover:bg-secondary/40 transition-colors"
      >
        <div className="w-full flex items-center gap-3">
          <span className="font-mono text-sm shrink-0 whitespace-nowrap">
            {moment(s.sale_date).format('HH:mm')}
            {s.ticket_number != null && <span className="ml-1.5 text-xs text-muted-foreground">#{s.ticket_number}</span>}
          </span>
          <span className="flex-1 min-w-0 text-sm truncate">{s.customer_name || 'Sin cliente'}</span>
          {voided && <Badge variant="destructive" className="text-xs">Anulada</Badge>}
          {isCreditSale(s) && <Badge className="text-xs bg-yellow-100 text-yellow-700">Crédito</Badge>}
          {mixed && !voided && <Badge variant="outline" className="text-xs">Mixto</Badge>}
          <div className="text-right shrink-0">
            {filteredPortion != null ? (
              <div className="leading-tight">
                <span className="font-mono font-semibold text-sm text-primary">{fmt(filteredPortion)}</span>
                <span className="block font-mono text-[10px] text-muted-foreground">de {fmt(s.total)}</span>
              </div>
            ) : (
              <span className="font-mono font-semibold text-sm">{fmt(s.total)}</span>
            )}
          </div>
          <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
        </div>

        {/* En ventas con pago mixto mostramos el desglose directo en la fila */}
        {mixed && paymentLines.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pl-14">
            {paymentLines.map((p, idx) => {
              const isHighlighted = activeMethod && activeMethod === p.method;
              return (
                <Badge
                  key={idx}
                  variant={isHighlighted ? 'default' : 'secondary'}
                  className="text-[11px] font-normal py-0 px-1.5"
                >
                  {formatPaymentLabel(p.method, labels)}: <span className="font-mono ml-1">{fmt(p.amountUsd)}</span>
                </Badge>
              );
            })}
          </div>
        )}
      </button>

      {open && (
        <div className="px-3 pb-3 space-y-3 text-sm border-t pt-3">
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div><span className="text-muted-foreground">Fecha: </span>{moment(s.sale_date).format('DD/MM/YYYY HH:mm')}</div>
            <div><span className="text-muted-foreground">Cajero: </span>{s.staff_name || '—'}</div>
            <div><span className="text-muted-foreground">Cliente: </span>{s.customer_name ? `${s.customer_name}${s.customer_cedula ? ` · V-${formatCedula(s.customer_cedula)}` : ''}` : '—'}</div>
            <div><span className="text-muted-foreground">Estado: </span>{voided ? `Anulada${s.void_reason ? ` (${s.void_reason})` : ''}` : 'Completada'}</div>
            {s.ticket_number != null && <div><span className="text-muted-foreground">Ticket: </span>#{s.ticket_number}</div>}
            {s.benefit_staff_name && <div className="col-span-2"><span className="text-muted-foreground">Colaborador: </span>{s.benefit_staff_name}</div>}
          </div>
          <div className="space-y-1">
            {(s.items || []).map((i, idx) => (
              <div key={idx} className="flex justify-between gap-2">
                <span className="min-w-0">
                  {i.quantity}x {i.product_name}
                  {i.flavor ? <span className="text-muted-foreground"> · {i.flavor}</span> : null}
                  {i.is_courtesy ? <span className="text-amber-600"> · cortesía</span> : null}
                </span>
                <span className="font-mono">{fmt(i.subtotal)}</span>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(s.payments || []).length === 0 ? (
              <Badge variant="secondary" className="text-xs">
                {formatPaymentLabel(s.payment_method, labels)}
              </Badge>
            ) : (
              s.payments.map((p, idx) => (
                <Badge
                  key={idx}
                  variant={activeMethod === p.method ? 'default' : 'secondary'}
                  className="text-xs"
                >
                  {formatPaymentLabel(p.method, labels)}: {fmt(p.amount_usd_equivalent)}
                  {(p.amount_ves || 0) > 0 && (
                    <span className="ml-1 opacity-75">
                      (Bs {(p.amount_ves || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                    </span>
                  )}
                </Badge>
              ))
            )}
            {s.change_amount_usd_equivalent > 0 && (
              <Badge variant="outline" className="text-xs">Vuelto: {fmt(s.change_amount_usd_equivalent)}</Badge>
            )}
          </div>
        </div>
      )}
    </div>
  );
}