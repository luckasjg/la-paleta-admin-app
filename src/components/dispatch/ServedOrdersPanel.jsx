import React from 'react';
import moment from 'moment';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Pencil } from 'lucide-react';

// Ventas con helado ya servido de la sesión de caja abierta (solo admin).
// Los cierres anteriores no se pueden corregir: ya pudieron ser auditados.
export default function ServedOrdersPanel({ onCorrect }) {
  const { data, isLoading } = useQuery({
    queryKey: ['sales', 'served_active_session'],
    queryFn: async () => {
      const open = (await base44.entities.CashRegister.filter({ status: 'abierta' }))?.[0];
      if (!open) return { session: null, sales: [] };
      const page = await base44.entities.Sale.filter(
        { status: 'completed', cash_register_id: open.id },
        { sort: '-sale_date', limit: 200 }
      );
      return {
        session: open,
        sales: page.items.filter(s => s.items?.some(i => !i.pending_dispatch && i.flavors?.length)),
      };
    },
  });

  const sales = data?.sales || [];
  if (isLoading) return <p className="text-center py-12 text-muted-foreground">Cargando tickets servidos...</p>;
  if (!data?.session) return <p className="text-center py-12 text-muted-foreground">No hay una caja abierta. Solo se pueden corregir tickets del turno en curso.</p>;
  if (!sales.length) return <p className="text-center py-12 text-muted-foreground">No hay tickets servidos en la sesión de caja actual.</p>;

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
      {sales.map(sale => (
        <Card key={sale.id}>
          <CardContent className="p-3 space-y-2">
            <div className="flex justify-between items-baseline">
              <p className="font-bold font-mono">Ticket #{sale.ticket_number || sale.id.slice(-4)}</p>
              <span className="text-xs text-muted-foreground">{moment(sale.sale_date).format('DD/MM h:mm a')}</span>
            </div>
            {sale.customer_name && <p className="text-xs text-muted-foreground">Cliente: {sale.customer_name}</p>}
            {sale.items.map((item, idx) => (!item.pending_dispatch && item.flavors?.length > 0) && (
              <div key={idx} className="flex items-center justify-between gap-2 rounded-lg border p-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold leading-tight">{item.quantity}x {item.product_name}</p>
                  <p className="text-xs text-muted-foreground">Servido: {item.flavor}</p>
                </div>
                <Button size="sm" variant="outline" onClick={() => onCorrect(sale, idx)}>
                  <Pencil className="h-3.5 w-3.5" /> Corregir
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}