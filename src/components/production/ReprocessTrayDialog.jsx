import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import SearchableCombobox from '@/components/shared/SearchableCombobox';
import { RotateCcw, Trash2, Store, Package, FlaskConical } from 'lucide-react';
import { toast } from 'sonner';
import moment from 'moment';
import { getStockAt } from '@/lib/stockHelpers';
import { deductWithLog, makeProductionRef } from '@/lib/deductionLog';
import { resolveTrayCostPerGram } from '@/lib/trayCost';
import { displayName } from '@/lib/displayName';
import { fmtQty } from '@/lib/formatQty';
import { useRole } from '@/lib/useRole';

export default function ReprocessTrayDialog({ tray, onClose, supplies = [] }) {
  const qc = useQueryClient();
  const { isAdmin } = useRole();
  const [ingredientRows, setIngredientRows] = useState([]); // [{ key, supply_id, quantity }]
  const [finalWeight, setFinalWeight] = useState('');
  const [weightTouched, setWeightTouched] = useState(false);
  const [destination, setDestination] = useState('almacen'); // 'almacen' | 'vitrina'
  const [notes, setNotes] = useState('');

  const prevGrams = Math.max(0, Number(tray?.remaining_grams) || 0);
  const prevCostPerGram = resolveTrayCostPerGram(tray);
  const prevCostTotal =
    prevCostPerGram > 0
      ? +(prevCostPerGram * prevGrams).toFixed(4)
      : (Number(tray?.real_cost_total) || 0);

  useEffect(() => {
    if (!tray) return;
    setIngredientRows([]);
    setFinalWeight(String(Math.round(prevGrams)));
    setWeightTouched(false);
    setDestination('almacen');
    setNotes('');
  }, [tray, prevGrams]);

  const supplyOptions = useMemo(() => {
    return (supplies || [])
      .filter(s => s.sector !== 'utensilio')
      .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es', { sensitivity: 'base' }))
      .map(s => ({
        value: s.id,
        label: s.name,
        sublabel: `Laboratorio: ${fmtQty(getStockAt(s, 'production'))} ${s.unit || ''}`,
      }));
  }, [supplies]);

  const addIngredient = (supplyId) => {
    if (!supplyId) return;
    setIngredientRows(prev => [
      ...prev,
      {
        key: `${supplyId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        supply_id: supplyId,
        quantity: '',
      },
    ]);
  };

  const updateIngredient = (key, quantity) => {
    setIngredientRows(prev => prev.map(r => (r.key === key ? { ...r, quantity } : r)));
  };

  const removeIngredient = (key) => {
    setIngredientRows(prev => prev.filter(r => r.key !== key));
  };

  const evaluatedIngredients = useMemo(() => {
    return ingredientRows
      .map(row => {
        const supply = (supplies || []).find(s => s.id === row.supply_id);
        if (!supply) return null;
        const qty = parseFloat(row.quantity);
        const validQty = Number.isFinite(qty) && qty > 0 ? qty : 0;
        const availLab = getStockAt(supply, 'production');
        const cost = (supply.cost_per_unit || 0) * validQty;
        const weightContribution = supply.unit === 'g' || supply.unit === 'ml' ? validQty : 0;
        const error = row.quantity === '' || !(qty > 0) ? 'Indica una cantidad mayor a 0' : null;
        return {
          row,
          supply,
          qty: validQty,
          availLab,
          overStock: !supply.is_infinite && validQty > availLab,
          cost,
          weightContribution,
          error,
        };
      })
      .filter(Boolean);
  }, [ingredientRows, supplies]);

  const addedWeightGrams = useMemo(
    () => evaluatedIngredients.reduce((s, x) => s + x.weightContribution, 0),
    [evaluatedIngredients]
  );

  const addedCost = useMemo(
    () => evaluatedIngredients.reduce((s, x) => s + x.cost, 0),
    [evaluatedIngredients]
  );

  const suggestedFinalWeight = +(prevGrams + addedWeightGrams).toFixed(2);

  useEffect(() => {
    if (!tray || weightTouched) return;
    setFinalWeight(String(Math.round(suggestedFinalWeight * 100) / 100));
  }, [suggestedFinalWeight, weightTouched, tray]);

  const parsedFinalWeight = parseFloat(finalWeight);
  const validFinalWeight = Number.isFinite(parsedFinalWeight) && parsedFinalWeight > 0 ? parsedFinalWeight : 0;
  const machineDiff = +(suggestedFinalWeight - validFinalWeight).toFixed(2);
  const newCostTotal = +(prevCostTotal + addedCost).toFixed(4);
  const newCostPerGram = validFinalWeight > 0 ? +(newCostTotal / validFinalWeight).toFixed(6) : 0;

  const canSubmit =
    !!tray &&
    validFinalWeight > 0 &&
    !evaluatedIngredients.some(i => !!i.error);

  const reprocessMutation = useMutation({
    mutationFn: async () => {
      const me = await base44.auth.me().catch(() => null);
      const operator = displayName(me);
      const nowIso = new Date().toISOString();
      const dateStr = moment(nowIso).format('YYYY-MM-DD');
      const prodRef = makeProductionRef('REP');

      // 1. Descontar ingredientes añadidos desde Laboratorio (production) con trazabilidad completa
      if (evaluatedIngredients.length > 0) {
        await deductWithLog(
          evaluatedIngredients.map(i => ({ supply: i.supply, qty: i.qty })),
          {
            location: 'production',
            referenceId: prodRef,
            referenceLabel: `Reproceso · ${tray.recipe_name}`,
            origin: 'helados',
          }
        );
      }

      const groupedAdded = {};
      evaluatedIngredients.forEach(i => {
        const cur = groupedAdded[i.supply.id] || {
          supply_id: i.supply.id,
          supply_name: i.supply.name,
          quantity: 0,
          unit: i.supply.unit || '',
          cost: 0,
        };
        cur.quantity = +(cur.quantity + i.qty).toFixed(4);
        cur.cost = +(cur.cost + i.cost).toFixed(4);
        groupedAdded[i.supply.id] = cur;
      });
      const addedSuppliesLog = Object.values(groupedAdded);

      const destLabel = destination === 'vitrina' ? 'Vitrina' : 'Almacén';

      // 2. Restaurar bandeja a estado activo ('activa' es el estado disponible en toda la app)
      await base44.entities.Tray.update(tray.id, {
        status: 'activa',
        in_vitrine: destination === 'vitrina',
        remaining_grams: validFinalWeight,
        initial_grams: Math.max(Number(tray.initial_grams) || 0, validFinalWeight),
        real_cost_total: newCostTotal,
        real_cost_per_gram: newCostPerGram,
        reprocess_count: (Number(tray.reprocess_count) || 0) + 1,
        last_reprocessed_at: nowIso,
        incident_reason: '',
        incident_notes: '',
      });

      // 3. Registrar evento de trazabilidad en TrayEvent
      const cleanNotes = notes.trim();
      const summaryNote = cleanNotes
        ? `${cleanNotes} (Destino: ${destLabel})`
        : `Reprocesada y restaurada a ${destLabel}${
            evaluatedIngredients.length
              ? ` · ${evaluatedIngredients.map(i => `${i.supply.name} ${fmtQty(i.qty)}${i.supply.unit}`).join(', ')}`
              : ''
          }`;

      await base44.entities.TrayEvent.create({
        type: 'reprocesada_restaurada',
        date: dateStr,
        event_at: nowIso,
        tray_id: tray.id,
        recipe_name: tray.recipe_name,
        grams: +(validFinalWeight - prevGrams).toFixed(2),
        remaining_before: prevGrams,
        remaining_after: validFinalWeight,
        production_ref: prodRef,
        operator,
        incident_reason: tray.incident_reason || '',
        incident_location: destLabel,
        notes: summaryNote,
        added_supplies: addedSuppliesLog,
        added_cost: +addedCost.toFixed(4),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['trays'] });
      qc.invalidateQueries({ queryKey: ['tray_events'] });
      qc.invalidateQueries({ queryKey: ['supplies'] });
      qc.invalidateQueries({ queryKey: ['adjustments'] });
      qc.invalidateQueries({ queryKey: ['consumption_adjustments'] });
      toast.success(
        `${tray.recipe_name} restaurada (${fmtQty(validFinalWeight)}g) en ${
          destination === 'vitrina' ? 'Vitrina' : 'Almacén'
        }`
      );
      onClose();
    },
    onError: (err) => toast.error(err?.message || 'Error al reprocesar la bandeja'),
  });

  return (
    <Dialog open={!!tray} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-xl max-h-[92vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <RotateCcw className="h-5 w-5 text-amber-600" />
            Reprocesar y Restaurar — {tray?.recipe_name}
          </DialogTitle>
          <DialogDescription>
            Añade los ingredientes usados desde Laboratorio, confirma el peso final recuperado y devuelve la bandeja a operación.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto space-y-4 pr-1 py-1">
          {/* Estado actual de la bandeja suspendida */}
          <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs space-y-1">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-amber-950 font-medium">
                Peso remanente actual: <strong className="font-mono text-sm">{fmtQty(prevGrams)}g</strong>
              </span>
              {isAdmin && prevCostTotal > 0 && (
                <Badge variant="outline" className="bg-white font-mono">
                  Costo remanente: ${prevCostTotal.toFixed(2)}
                </Badge>
              )}
            </div>
            {tray?.incident_reason && (
              <p className="text-amber-900">
                Incidente origen: <strong>{tray.incident_reason}</strong>
                {tray.incident_date ? ` · ${moment(tray.incident_date).format('DD/MM/YY HH:mm')}` : ''}
              </p>
            )}
          </div>

          {/* Ingredientes añadidos desde Laboratorio */}
          <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-3">
            <div className="flex items-center gap-2">
              <FlaskConical className="h-4 w-4 text-primary" />
              <h3 className="text-sm font-semibold">
                Ingredientes añadidos desde Laboratorio{' '}
                <span className="text-xs font-normal text-muted-foreground">(se descuentan de Producción)</span>
              </h3>
            </div>

            <SearchableCombobox
              value=""
              onChange={addIngredient}
              options={supplyOptions}
              placeholder="+ Agregar insumo (base, crema, azúcar, estabilizante...)"
              searchPlaceholder="Buscar insumo en Laboratorio..."
              emptyText="Sin insumos disponibles"
            />

            {evaluatedIngredients.length > 0 && (
              <div className="space-y-2">
                {evaluatedIngredients.map(({ row, supply, availLab, overStock, cost, error }) => (
                  <div key={row.key} className="rounded-lg border border-border bg-card p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="text-sm font-medium">{supply.name}</span>
                        <span className="text-xs text-muted-foreground ml-2">
                          Disp. Lab: {fmtQty(availLab)} {supply.unit}
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-destructive"
                        onClick={() => removeIngredient(row.key)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    <div className="flex items-center gap-2">
                      <Input
                        type="number"
                        min="0"
                        step="any"
                        value={row.quantity}
                        onChange={e => updateIngredient(row.key, e.target.value)}
                        className="h-8 font-mono w-32"
                        placeholder="Cantidad"
                      />
                      <span className="text-xs text-muted-foreground">{supply.unit}</span>
                      {isAdmin && cost > 0 && (
                        <span className="ml-auto text-xs font-mono text-muted-foreground">
                          +${cost.toFixed(2)}
                        </span>
                      )}
                    </div>
                    {overStock && !error && (
                      <p className="text-[11px] text-amber-700">
                        Supera el stock actual en Laboratorio ({fmtQty(availLab)} {supply.unit}).
                      </p>
                    )}
                    {error && <p className="text-xs text-destructive">{error}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Peso final recuperado y destino */}
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label>Peso final recuperado (g)</Label>
                {weightTouched && Math.abs(validFinalWeight - suggestedFinalWeight) > 0.5 && (
                  <button
                    type="button"
                    className="text-[11px] text-primary hover:underline"
                    onClick={() => {
                      setFinalWeight(String(Math.round(suggestedFinalWeight * 100) / 100));
                      setWeightTouched(false);
                    }}
                  >
                    Usar sugerido ({fmtQty(suggestedFinalWeight)}g)
                  </button>
                )}
              </div>
              <Input
                type="number"
                min="1"
                step="any"
                value={finalWeight}
                onChange={e => {
                  setFinalWeight(e.target.value);
                  setWeightTouched(true);
                }}
                className="font-mono font-semibold"
              />
              <p className="text-[11px] text-muted-foreground">
                Sugerido: <strong className="font-mono">{fmtQty(suggestedFinalWeight)}g</strong>{' '}
                ({fmtQty(prevGrams)}g remanente + {fmtQty(addedWeightGrams)}g añadidos)
              </p>
              {validFinalWeight > 0 && Math.abs(machineDiff) >= 1 && (
                <p className="text-[11px] text-amber-700">
                  {machineDiff > 0
                    ? `Merma de máquina estimada: ${fmtQty(machineDiff)}g`
                    : `Excedente sobre sugerido: +${fmtQty(-machineDiff)}g`}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>Destino al restaurar</Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setDestination('almacen')}
                  className={`rounded-lg border p-2.5 text-left text-xs transition-colors flex flex-col gap-1 ${
                    destination === 'almacen'
                      ? 'border-primary bg-primary/10 text-primary font-semibold'
                      : 'border-border hover:bg-muted/50 text-muted-foreground'
                  }`}
                >
                  <Package className="h-4 w-4" />
                  <span>Almacén</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDestination('vitrina')}
                  className={`rounded-lg border p-2.5 text-left text-xs transition-colors flex flex-col gap-1 ${
                    destination === 'vitrina'
                      ? 'border-primary bg-primary/10 text-primary font-semibold'
                      : 'border-border hover:bg-muted/50 text-muted-foreground'
                  }`}
                >
                  <Store className="h-4 w-4" />
                  <span>Vitrina</span>
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Notas del reproceso (opcional)</Label>
            <Textarea
              rows={2}
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Ej. Pasteurizado y mantecado nuevamente, textura recuperada..."
            />
          </div>

          {/* Resumen de costo actualizado */}
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-950 flex flex-wrap gap-x-4 gap-y-1">
            <span>Estado final: <strong>Activa ({destination === 'vitrina' ? 'Vitrina' : 'Almacén'})</strong></span>
            <span>Peso final: <strong className="font-mono">{fmtQty(validFinalWeight)}g</strong></span>
            {isAdmin && <span>Costo total: <strong className="font-mono">${newCostTotal.toFixed(2)}</strong></span>}
            {isAdmin && newCostPerGram > 0 && (
              <span>Costo/g: <strong className="font-mono">${newCostPerGram.toFixed(4)}</strong></span>
            )}
          </div>
        </div>

        <DialogFooter className="border-t pt-3 gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={!canSubmit || reprocessMutation.isPending}
            onClick={() => reprocessMutation.mutate()}
          >
            {reprocessMutation.isPending ? 'Restaurando...' : 'Reprocesar y Restaurar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}