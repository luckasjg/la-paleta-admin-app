import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { CheckCircle2, IceCream, RefreshCw, History, ChevronDown } from 'lucide-react';
import { toast } from 'sonner';
import moment from 'moment';
import DispatchOrderCard from '@/components/dispatch/DispatchOrderCard';
import ServeFlavorsDialog from '@/components/dispatch/ServeFlavorsDialog';
import ServeToppingsDialog from '@/components/dispatch/ServeToppingsDialog';
import ServedOrdersPanel from '@/components/dispatch/ServedOrdersPanel';
import CloseStaleDispatchDialog from '@/components/dispatch/CloseStaleDispatchDialog';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useRole } from '@/lib/useRole';

export default function DispatchKDS() {
  const qc = useQueryClient();
  const [selection, setSelection] = useState(null); // { order, index }
  const [toppingSel, setToppingSel] = useState(null); // { order, index }
  const [fixSel, setFixSel] = useState(null); // { order, index } ticket ya servido
  const [closeStaleOrder, setCloseStaleOrder] = useState(null);
  const [showStaleOver24h, setShowStaleOver24h] = useState(false);
  const { isAdmin } = useRole();

  // Rescate solo-admin: tickets pendientes con más de 24h que salieron de la ventana normal del KDS
  const { data: staleOver24h = [] } = useQuery({
    queryKey: ['sales', 'pending_dispatch_stale_24h'],
    queryFn: async () => {
      const cutoff = moment().subtract(24, 'hours').toISOString();
      const page = await base44.entities.Sale.filter(
        { status: 'completed', dispatch_status: 'pendiente', sale_date: { $lt: cutoff } },
        { sort: 'sale_date', limit: 100 }
      );
      return Array.isArray(page) ? page : (page?.items || []);
    },
    enabled: isAdmin,
    refetchInterval: 30000,
  });

  // Caja actualmente abierta (solo requerida para detectar tickets de cajas anteriores en modo admin)
  const { data: openRegisters = [], isLoading: loadingOpenRegisters } = useQuery({
    queryKey: ['cash_registers', 'abierta'],
    queryFn: () => base44.entities.CashRegister.filter({ status: 'abierta' }),
    enabled: isAdmin,
    refetchInterval: 30000,
  });
  const activeRegisterId = openRegisters[0]?.id || null;

  const isStaleOrder = (order) => {
    const ageHours = order?.sale_date ? moment().diff(moment(order.sale_date), 'hours', true) : 0;
    if (ageHours > 12) return true;
    if (loadingOpenRegisters) return false;
    if (!order?.cash_register_id) return false;
    return order.cash_register_id !== activeRegisterId;
  };

  // Ventas pendientes de despacho de las últimas 24h, la más antigua primero (FIFO)
  const { data: orders = [], isLoading } = useQuery({
    queryKey: ['sales', 'pending_dispatch'],
    queryFn: async () => {
      const page = await base44.entities.Sale.filter(
        { status: 'completed', dispatch_status: 'pendiente', sale_date: { $gte: moment().subtract(24, 'hours').toISOString() } },
        { sort: 'sale_date', limit: 50 }
      );
      return page.items;
    },
    refetchInterval: 5000,
  });

  const { data: rawTrays = [] } = useQuery({
    queryKey: ['trays', 'vitrine'],
    queryFn: () => base44.entities.Tray.filter({ status: 'activa', in_vitrine: true }),
    refetchInterval: 10000,
  });
  const trays = rawTrays.filter(t => t.status === 'activa' && t.in_vitrine === true);

  const { data: products = [] } = useQuery({
    queryKey: ['products'],
    queryFn: () => base44.entities.Product.list(),
  });

  const { data: recipes = [] } = useQuery({
    queryKey: ['recipes'],
    queryFn: () => base44.entities.Recipe.list(),
  });

  const item = selection ? selection.order.items?.[selection.index] : null;
  const product = item ? products.find(p => p.id === item.product_id) : null;
  const maxFlavors = Math.max(1, product?.max_flavors || product?.flavor_count || 1);

  const dispatch = useMutation({
    mutationFn: (units) => base44.functions.invoke('dispatchSaleItem', {
      sale_id: selection.order.id,
      item_index: selection.index,
      units,
    }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['sales'] });
      qc.invalidateQueries({ queryKey: ['trays'] });
      toast.success('¡Helado despachado y gramos descontados!');
      if (res?.data?.surcharge_due > 0) {
        const o = selection.order;
        toast.warning(`Recargo premium enviado a caja · ${o.customer_name || `Ticket #${o.ticket_number || o.id.slice(-4)}`}`);
      }
      setSelection(null);
    },
    onError: (err) => toast.error('Error al despachar: ' + (err.response?.data?.error || err.message)),
  });

  const fixItem = fixSel ? fixSel.order.items?.[fixSel.index] : null;
  const fixProduct = fixItem ? products.find(p => p.id === fixItem.product_id) : null;
  const fixMax = Math.max(1, fixProduct?.max_flavors || fixProduct?.flavor_count || 1, fixItem?.flavors?.length || 1);
  const correct = useMutation({
    mutationFn: (units) => base44.functions.invoke('correctDispatchedFlavors', {
      sale_id: fixSel.order.id,
      item_index: fixSel.index,
      units,
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sales'] });
      qc.invalidateQueries({ queryKey: ['trays'] });
      toast.success('Sabores corregidos y gramos ajustados en las bandejas');
      setFixSel(null);
    },
    onError: (err) => toast.error('Error al corregir: ' + (err.response?.data?.error || err.message)),
  });

  const toppingItem = toppingSel ? toppingSel.order.items?.[toppingSel.index] : null;
  const completeToppings = useMutation({
    mutationFn: (choices) => base44.functions.invoke('completeSaleToppings', {
      sale_id: toppingSel.order.id,
      item_index: toppingSel.index,
      choices,
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sales'] });
      qc.invalidateQueries({ queryKey: ['supplies'] });
      toast.success('Toppings registrados y descontados del inventario');
      setToppingSel(null);
    },
    onError: (err) => toast.error('Error con los toppings: ' + (err.response?.data?.error || err.message)),
  });

  const closeStale = useMutation({
    mutationFn: ({ sale_id, reason }) => base44.functions.invoke('closeStaleDispatch', { sale_id, reason }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sales'] });
      toast.success('Ticket cerrado sin descontar inventario');
      setCloseStaleOrder(null);
    },
    onError: (err) => toast.error('No se pudo cerrar el ticket: ' + (err.response?.data?.error || err.message)),
  });

  return (
    <div className="max-w-7xl mx-auto space-y-4">
      <div className="flex items-center justify-between border-b pb-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <IceCream className="h-6 w-6 text-primary" /> Despacho en Vitrina
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">Órdenes pagadas en caja pendientes por servir</p>
        </div>
        <div className="flex items-center gap-3">
          <Badge variant="outline" className="text-sm px-3 py-1 font-mono">{orders.length} en cola</Badge>
          <Button size="icon" variant="outline" className="h-12 w-12" onClick={() => qc.invalidateQueries({ queryKey: ['sales', 'pending_dispatch'] })}>
            <RefreshCw className="h-5 w-5" />
          </Button>
        </div>
      </div>

      <Tabs defaultValue="cola">
      {isAdmin && (
        <TabsList className="mb-3">
          <TabsTrigger value="cola">En cola</TabsTrigger>
          <TabsTrigger value="servidos">Servidos (corregir)</TabsTrigger>
        </TabsList>
      )}
      <TabsContent value="servidos">
        <ServedOrdersPanel onCorrect={(o, index) => setFixSel({ order: o, index })} />
      </TabsContent>
      <TabsContent value="cola" className="space-y-4">
      {isAdmin && staleOver24h.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50/70 p-3 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-xs text-amber-950">
              <History className="h-4 w-4 text-amber-700 shrink-0" />
              <span>
                Hay <strong>{staleOver24h.length}</strong> ticket(s) pendiente(s) con más de 24 h fuera de la cola normal.
              </span>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-xs border-amber-400 bg-white text-amber-900 hover:bg-amber-100"
              onClick={() => setShowStaleOver24h((v) => !v)}
            >
              Ver atrasados (&gt;24 h) · {staleOver24h.length}
              <ChevronDown className={`h-3.5 w-3.5 ml-1.5 transition-transform ${showStaleOver24h ? 'rotate-180' : ''}`} />
            </Button>
          </div>
          {showStaleOver24h && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-1">
              {staleOver24h.map(order => (
                <DispatchOrderCard
                  key={order.id}
                  order={order}
                  onServe={(o, index) => setSelection({ order: o, index })}
                  onToppings={(o, index) => setToppingSel({ order: o, index })}
                  canCloseWithoutDeduction={true}
                  onCloseStale={(o) => setCloseStaleOrder(o)}
                />
              ))}
            </div>
          )}
        </div>
      )}
      {isLoading ? (
        <p className="text-center py-12 text-muted-foreground">Cargando pedidos...</p>
      ) : orders.length === 0 ? (
        <div className="text-center py-16 border rounded-xl bg-card">
          <CheckCircle2 className="h-12 w-12 text-emerald-500 mx-auto mb-2 opacity-80" />
          <h3 className="text-lg font-semibold">Vitrina al día</h3>
          <p className="text-xs text-muted-foreground">No hay órdenes pendientes de despacho.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {orders.map(order => (
            <DispatchOrderCard
              key={order.id}
              order={order}
              onServe={(o, index) => setSelection({ order: o, index })}
              onToppings={(o, index) => setToppingSel({ order: o, index })}
              canCloseWithoutDeduction={isAdmin && isStaleOrder(order)}
              onCloseStale={(o) => setCloseStaleOrder(o)}
            />
          ))}
        </div>
      )}
      </TabsContent>
      </Tabs>

      <ServeFlavorsDialog
        order={fixSel?.order}
        item={fixItem}
        maxFlavors={fixMax}
        trays={trays}
        recipes={recipes}
        isPending={correct.isPending}
        onConfirm={(ids) => correct.mutate(ids)}
        onClose={() => setFixSel(null)}
        confirmLabel="Guardar corrección"
      />

      <ServeFlavorsDialog
        order={selection?.order}
        item={item}
        maxFlavors={maxFlavors}
        trays={trays}
        recipes={recipes}
        isPending={dispatch.isPending}
        onConfirm={(ids) => dispatch.mutate(ids)}
        onClose={() => setSelection(null)}
      />

      <ServeToppingsDialog
        order={toppingSel?.order}
        item={toppingItem}
        products={products}
        isPending={completeToppings.isPending}
        onConfirm={(choices) => completeToppings.mutate(choices)}
        onClose={() => setToppingSel(null)}
      />

      <CloseStaleDispatchDialog
        order={closeStaleOrder}
        isPending={closeStale.isPending}
        onConfirm={(reason) => closeStale.mutate({ sale_id: closeStaleOrder.id, reason })}
        onClose={() => setCloseStaleOrder(null)}
      />
    </div>
  );
}