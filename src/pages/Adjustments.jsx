import React, { useState } from 'react';
import { fmtQty } from '@/lib/formatQty';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Plus, SlidersHorizontal, Pencil, Search, AlertTriangle } from 'lucide-react';
import { Input } from '@/components/ui/input';
import PageHeader from '@/components/shared/PageHeader';
import { toast } from 'sonner';
import moment from 'moment';
import { buildStockDelta, getStockAt, LOCATION_LABEL } from '@/lib/stockHelpers';
import AdjustmentDialog from '@/components/adjustments/AdjustmentDialog';
import IceCreamIncidentDialog from '@/components/production/IceCreamIncidentDialog';
import { useAdjustmentReasons, reasonLabel } from '@/lib/useAdjustmentReasons';
import AdjustmentAuthors from '@/components/adjustments/AdjustmentAuthors';
import { displayName } from '@/lib/displayName';
import NoteReader from '@/components/shared/NoteReader';

export default function Adjustments() {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [incidentOpen, setIncidentOpen] = useState(false);
  const [editAdj, setEditAdj] = useState(null);

  const qc = useQueryClient();
  const { reasons } = useAdjustmentReasons();

  const { data: adjustments = [] } = useQuery({
    queryKey: ['adjustments'],
    queryFn: () => base44.entities.InventoryAdjustment.list('-created_date', 2000),
  });

  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => base44.auth.me() });

  // Solo los administradores pueden listar usuarios: sirve para nombrar al autor de ajustes antiguos.
  const { data: users = [] } = useQuery({
    queryKey: ['users-list'],
    queryFn: () => base44.entities.User.list(),
    enabled: me?.role === 'admin',
    retry: false,
  });
  const creatorOf = (a) => a.created_by_name || displayName(users.find(u => u.id === a.created_by_id));

  const [search, setSearch] = useState('');
  const [month, setMonth] = useState(null);
  const monthKey = (a) => moment(a.created_date).utcOffset(-240).format('YYYY-MM');
  const months = [...new Set(adjustments.map(monthKey))].sort().reverse();
  const activeMonth = month && months.includes(month) ? month : months[0];
  const q = search.trim().toLowerCase();
  const visible = adjustments.filter(a => monthKey(a) === activeMonth && (!q ||
    [a.reference_name, a.notes, reasonLabel(a.reason, reasons), a.reason]
      .some(v => (v || '').toLowerCase().includes(q))));

  const { data: supplies = [] } = useQuery({
    queryKey: ['supplies'],
    queryFn: () => base44.entities.Supply.list(),
  });

  const { data: rawTrays = [] } = useQuery({
    queryKey: ['trays', 'active'],
    queryFn: () => base44.entities.Tray.filter({ status: 'activa' }),
  });
  const trays = rawTrays.filter(t => t.status === 'activa');

  // Aplica el delta al stock (insumo en su ubicación, o bandeja).
  const applyStockDelta = async ({ type, refId, location, stockDelta }) => {
    if (stockDelta === 0) return;
    if (type === 'supply') {
      const supply = supplies.find(s => s.id === refId);
      if (!supply) return;
      let effectiveDelta = stockDelta;
      if (stockDelta < 0) {
        const avail = getStockAt(supply, location);
        effectiveDelta = -Math.min(avail, -stockDelta);
      }
      await base44.entities.Supply.update(supply.id, buildStockDelta(supply, location, effectiveDelta));
    } else {
      const tray = trays.find(t => t.id === refId);
      if (!tray) return;
      const newGrams = Math.max(0, (tray.remaining_grams || 0) + stockDelta);
      await base44.entities.Tray.update(tray.id, {
        remaining_grams: newGrams,
        status: newGrams <= 0 ? 'agotada' : 'activa',
      });
    }
  };

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['adjustments'] });
    qc.invalidateQueries({ queryKey: ['supplies'] });
    qc.invalidateQueries({ queryKey: ['trays'] });
  };

  const createAdj = useMutation({
    mutationFn: async (payload) => {
      await applyStockDelta(payload);
      await base44.entities.InventoryAdjustment.create({
        type: payload.type,
        reference_id: payload.refId,
        reference_name: payload.refName,
        quantity_change: payload.storedQty,
        reason: payload.reason,
        created_by_name: displayName(me),
        created_by_email: me?.email || '',
        notes: payload.type === 'supply'
          ? `[${LOCATION_LABEL[payload.location]}] ${payload.notes || ''}`.trim()
          : payload.notes,
      });
    },
    onSuccess: () => {
      invalidate();
      setDialogOpen(false);
      toast.success('Ajuste aplicado');
    },
    onError: (err) => toast.error(err.message),
  });

  const editMut = useMutation({
    mutationFn: async (payload) => {
      await applyStockDelta(payload);
      await base44.entities.InventoryAdjustment.update(editAdj.id, {
        quantity_change: payload.storedQty,
        reason: payload.reason,
        notes: payload.notes,
        is_edited: true,
        original_quantity_change: editAdj.is_edited
          ? editAdj.original_quantity_change
          : editAdj.quantity_change,
      });
    },
    onSuccess: () => {
      invalidate();
      setEditAdj(null);
      toast.success('Ajuste actualizado y stock recalculado');
    },
    onError: (err) => toast.error(err.message),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ajustes de Inventario"
        description="Correcciones manuales de stock"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" className="border-amber-300 text-amber-800 hover:bg-amber-50" onClick={() => setIncidentOpen(true)}>
              <AlertTriangle className="h-4 w-4 mr-2 text-amber-600" /> Reportar Incidente de Helados
            </Button>
            <Button onClick={() => setDialogOpen(true)}>
              <Plus className="h-4 w-4 mr-2" /> Nuevo Ajuste
            </Button>
          </div>
        }
      />

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold">Historial de Ajustes</CardTitle>
          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <div className="flex gap-1 overflow-x-auto pb-1">
              {months.map(m => (
                <Button key={m} size="sm" variant={m === activeMonth ? 'default' : 'outline'} onClick={() => setMonth(m)} className="capitalize">
                  {new Date(`${m}-15T12:00:00`).toLocaleDateString('es', { month: 'short', year: 'numeric' })}
                </Button>
              ))}
            </div>
            <div className="relative sm:ml-auto sm:w-72">
              <Search className="h-4 w-4 absolute left-2.5 top-2.5 text-muted-foreground" />
              <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar insumo, motivo o nota" className="pl-8" />
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Fecha</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead>Referencia</TableHead>
                <TableHead>Motivo</TableHead>
                <TableHead className="text-right">Cambio</TableHead>
                <TableHead>Notas</TableHead>
                <TableHead>Registró / Aprobó</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center py-8">
                    <SlidersHorizontal className="h-8 w-8 text-muted-foreground/30 mx-auto mb-2" />
                    <p className="text-muted-foreground">{search ? 'Sin coincidencias en este mes' : 'Sin ajustes registrados'}</p>
                  </TableCell>
                </TableRow>
              ) : (
                visible.map(a => (
                  <TableRow key={a.id}>
                    <TableCell className="text-sm">
                      <div>{moment(a.created_date).format('DD/MM/YY HH:mm')}</div>
                      {a.is_edited && (
                        <Badge className="bg-amber-100 text-amber-700 text-xs mt-0.5">Editado</Badge>
                      )}
                    </TableCell>
                    <TableCell><Badge variant="secondary">{a.type === 'supply' ? 'Insumo' : a.type === 'audit_correction' ? 'Auditor' : 'Bandeja'}</Badge></TableCell>
                    <TableCell className="font-medium">{a.reference_name}</TableCell>
                    <TableCell><Badge variant="secondary">{reasonLabel(a.reason, reasons)}</Badge></TableCell>
                    <TableCell className={`text-right font-mono font-semibold ${a.quantity_change > 0 ? 'text-green-600' : 'text-destructive'}`}>
                      {a.quantity_change > 0 ? '+' : ''}{fmtQty(a.quantity_change)}
                      {a.is_edited && a.original_quantity_change !== undefined && (
                        <div className="text-xs text-muted-foreground font-normal line-through">
                          {a.original_quantity_change > 0 ? '+' : ''}{fmtQty(a.original_quantity_change)}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="max-w-32"><NoteReader note={a.notes} title={`Notas · ${a.reference_name || 'Ajuste'}`} /></TableCell>
                    <TableCell>
                      <AdjustmentAuthors creator={creatorOf(a)} approver={a.approved_by} />
                    </TableCell>
                    <TableCell>
                      <Button variant="ghost" size="icon" className="h-9 w-9" onClick={() => setEditAdj(a)}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <AdjustmentDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        editing={null}
        supplies={supplies}
        trays={trays}
        onSubmit={(payload) => createAdj.mutate(payload)}
        isPending={createAdj.isPending}
      />

      <AdjustmentDialog
        open={!!editAdj}
        onOpenChange={(v) => { if (!v) setEditAdj(null); }}
        editing={editAdj}
        supplies={supplies}
        trays={trays}
        onSubmit={(payload) => editMut.mutate(payload)}
        isPending={editMut.isPending}
      />

      <IceCreamIncidentDialog
        open={incidentOpen}
        onOpenChange={setIncidentOpen}
        trays={trays}
        supplies={supplies}
      />
    </div>
  );
}