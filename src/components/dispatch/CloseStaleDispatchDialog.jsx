import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { AlertTriangle } from 'lucide-react';
import moment from 'moment';

const DEFAULT_SUGGESTION = 'Cubierto por pesaje de cierre IceCreamAudit';

export default function CloseStaleDispatchDialog({ order, isPending, onConfirm, onClose }) {
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (order) setReason('');
  }, [order]);

  const ticketLabel = order ? `#${order.ticket_number || order.id?.slice(-4)}` : '';
  const items = Array.isArray(order?.items) ? order.items : [];
  const pendingDispatchCount = items.filter((i) => i?.pending_dispatch === true).length;
  const pendingToppingsCount = items.filter((i) => i?.pending_toppings === true).length;

  return (
    <Dialog open={!!order} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-amber-600" />
            Cerrar Ticket {ticketLabel} sin descontar
          </DialogTitle>
          <DialogDescription>
            {order?.sale_date ? `Venta del ${moment(order.sale_date).format('DD/MM/YYYY HH:mm')}` : ''}
            {order?.customer_name ? ` · ${order.customer_name}` : ''}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs space-y-0.5">
            <p className="font-semibold text-foreground">Resumen pendiente en este ticket:</p>
            <p className="text-muted-foreground">
              Helados pendientes de servir (<code>pending_dispatch</code>):{' '}
              <strong className="text-foreground">{pendingDispatchCount}</strong>
            </p>
            <p className="text-muted-foreground">
              Toppings pendientes (<code>pending_toppings</code>):{' '}
              <strong className={pendingToppingsCount > 0 ? 'text-amber-700' : 'text-foreground'}>
                {pendingToppingsCount > 0 ? `${pendingToppingsCount} ítem(s)` : 'Ninguno'}
              </strong>
            </p>
          </div>

          <div className="rounded-lg border border-amber-300 bg-amber-50/80 p-3 text-xs text-amber-950 space-y-1">
            <p className="font-semibold">Esta acción marcará el ticket como despachado:</p>
            <ul className="list-disc pl-4 space-y-0.5">
              <li><strong>No</strong> descontará gramos de ninguna bandeja (<code>Tray</code>).</li>
              <li><strong>No</strong> descontará insumos (<code>Supply</code>) ni creará ajustes.</li>
              <li><strong>No</strong> generará recargos premium (<code>PremiumSurchargeCharge</code>).</li>
              <li>Conservará intactos la fecha de venta y la caja original.</li>
            </ul>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="close-stale-reason" className="text-xs">
                Motivo (opcional)
              </Label>
              <button
                type="button"
                onClick={() => setReason(DEFAULT_SUGGESTION)}
                className="text-[11px] text-primary hover:underline"
              >
                Usar sugerido
              </button>
            </div>
            <Input
              id="close-stale-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={`Ej. ${DEFAULT_SUGGESTION}`}
              maxLength={300}
            />
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
            Cancelar
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={isPending}
            onClick={() => onConfirm(reason.trim())}
          >
            {isPending ? 'Cerrando...' : 'Confirmar cierre sin descontar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
