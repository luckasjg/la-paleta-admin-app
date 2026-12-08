import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import SearchableCombobox from '@/components/shared/SearchableCombobox';
import { AlertTriangle, Trash2, Snowflake, PackageMinus, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import moment from 'moment';
import { useAdjustmentReasons } from '@/lib/useAdjustmentReasons';
import { buildStockDelta, getStockAt, LOCATION_LABEL } from '@/lib/stockHelpers';
import { makeProductionRef } from '@/lib/deductionLog';
import { resolveTrayCostPerGram } from '@/lib/trayCost';
import { displayName } from '@/lib/displayName';
import { fmtQty } from '@/lib/formatQty';
import { useRole } from '@/lib/useRole';

const INCIDENT_PRESET_REASONS = [
  { value: 'falla_congelacion', label: 'Falla de congelación' },
  { value: 'corte_electrico', label: 'Corte eléctrico' },
  { value: 'derrame', label: 'Derrame / Caída' },
  { value: 'contaminacion', label: 'Contaminación' },
  { value: 'producto_dañado', label: 'Producto dañado' },
  { value: 'otro', label: 'Otro' },
];

export default function IceCreamIncidentDialog({
  open,
  onOpenChange,
  trays = [],
  supplies = [],
  defaultLocation = 'Almacén',
}) {
  const qc = useQueryClient();
  const { isAdmin } = useRole();
  const { reasons: dbReasons } = useAdjustmentReasons();

  const [location, setLocation] = useState(defaultLocation);
  const [reasonValue, setReasonValue] = useState('falla_congelacion');
  const [customReason, setCustomReason] = useState('');
  const [incidentDateTime, setIncidentDateTime] = useState(() => moment().format('YYYY-MM-DDTHH:mm'));
  const [notes, setNotes] = useState('');
  const [filterByLocation, setFilterByLocation] = useState(true);
  const [trayRows, setTrayRows] = useState([]); // [{ tray_id, action: 'perdida_total'|'suspender', remaining_grams: string }]
  const [supplyRows, setSupplyRows] = useState([]); // [{ key, supply_id, location: 'production'|'warehouse', quantity: string }]

  useEffect(() => {
    if (!open) return;
    setLocation(defaultLocation);
    setReasonValue('falla_congelacion');
    setCustomReason('');
    setIncidentDateTime(moment().format('YYYY-MM-DDTHH:mm'));
    setNotes('');
    setFilterByLocation(true);
    setTrayRows([]);
    setSupplyRows([]);
  }, [open, defaultLocation]);

  // Combina los motivos típicos de incidentes con los configurados en AdjustmentReason (sin duplicados).
  const reasonOptions = useMemo(() => {
    const map = new Map();
    INCIDENT_PRESET_REASONS.forEach(r => map.set(r.value, r.label));
    (dbReasons || []).forEach(r => {
      if (r?.value && !map.has(r.value)) map.set(r.value, r.label || r.value);
    });
    return [...map.entries()].map(([value, label]) => ({ value, label }));
  }, [dbReasons]);

  const reasonLabelText = useMemo(() => {
    if (reasonValue === 'otro' && customReason.trim()) return customReason.trim();
    return reasonOptions.find(r => r.value === reasonValue)?.label || reasonValue;
  }, [reasonValue, customReason, reasonOptions]);

  const activeTrays = useMemo(
    () => (trays || []).filter(t => t.status === 'activa'),
    [trays]
  );

  const selectedTrayIds = useMemo(() => new Set(trayRows.map(r => r.tray_id)), [trayRows]);

  const trayPickerOptions = useMemo(() => {
    return activeTrays
      .filter(t => !selectedTrayIds.has(t.id))
      .filter(t => {
        if (!filterByLocation) return true;
        return location === 'Vitrina' ? t.in_vitrine === true : !t.in_vitrine;
      })
      .sort((a, b) => (a.recipe_name || '').localeCompare(b.recipe_name || '', 'es', { sensitivity: 'base' }))
      .map(t => ({
        value: t.id,
        label: t.recipe_name,
        sublabel: `${fmtQty(t.remaining_grams || 0)}g · ${t.in_vitrine ? 'Vitrina' : 'Almacén'}`,
      }));
  }, [activeTrays, selectedTrayIds, filterByLocation, location]);

  const supplyPickerOptions = useMemo(() => {
    return (supplies || [])
      .filter(s => !s.is_infinite)
      .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es', { sensitivity: 'base' }))
      .map(s => ({
        value: s.id,
        label: s.name,
        sublabel: `Lab: ${fmtQty(getStockAt(s, 'production'))} · Alm: ${fmtQty(getStockAt(s, 'warehouse'))} ${s.unit || ''}`,
      }));
  }, [supplies]);

  const addTrayRow = (trayId) => {
    if (!trayId || selectedTrayIds.has(trayId)) return;
    const tray = activeTrays.find(t => t.id === trayId);
    if (!tray) return;
    setTrayRows(prev => [
      ...prev,
      {
        tray_id: tray.id,
        action: 'perdida_total',
        remaining_grams: String(Math.max(0, Math.round((tray.remaining_grams || 0) * 0.7))),
      },
    ]);
  };

  const updateTrayRow = (trayId, patch) => {
    setTrayRows(prev => prev.map(r => (r.tray_id === trayId ? { ...r, ...patch } : r)));
  };

  const removeTrayRow = (trayId) => {
    setTrayRows(prev => prev.filter(r => r.tray_id !== trayId));
  };

  const addSupplyRow = (supplyId) => {
    if (!supplyId) return;
    const defaultLoc = location === 'Almacén' ? 'warehouse' : 'production';
    setSupplyRows(prev => [
      ...prev,
      {
        key: `${supplyId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        supply_id: supplyId,
        location: defaultLoc,
        quantity: '',
      },
    ]);
  };

  const updateSupplyRow = (key, patch) => {
    setSupplyRows(prev => prev.map(r => (r.key === key ? { ...r, ...patch } : r)));
  };

  const removeSupplyRow = (key) => {
    setSupplyRows(prev => prev.filter(r => r.key !== key));
  };

  // Evaluación y validación en vivo
  const evaluatedTrays = useMemo(() => {
    return trayRows
      .map(row => {
        const tray = activeTrays.find(t => t.id === row.tray_id);
        if (!tray) return null;
        const prevGrams = Math.max(0, Number(tray.remaining_grams) || 0);
        const costPerGram = resolveTrayCostPerGram(tray);

        if (row.action === 'perdida_total') {
          return {
            row,
            tray,
            prevGrams,
            remanente: 0,
            lostGrams: prevGrams,
            costPerGram,
            lostCost: costPerGram * prevGrams,
            error: null,
          };
        }

        const rawRem = parseFloat(row.remaining_grams);
        let error = null;
        if (row.remaining_grams === '' || !Number.isFinite(rawRem)) {
          error = 'Indica el peso remanente real';
        } else if (rawRem <= 0) {
          error = 'Si queda 0 g, usa "Pérdida total"';
        } else if (rawRem > prevGrams) {
          error = `No puede superar los ${fmtQty(prevGrams)}g actuales`;
        }
        const remanente = Number.isFinite(rawRem) ? Math.max(0, rawRem) : 0;
        const lostGrams = Math.max(0, +(prevGrams - remanente).toFixed(2));
        return {
          row,
          tray,
          prevGrams,
          remanente,
          lostGrams,
          costPerGram,
          lostCost: costPerGram * lostGrams,
          error,
        };
      })
      .filter(Boolean);
  }, [trayRows, activeTrays]);

  const evaluatedSupplies = useMemo(() => {
    return supplyRows
      .map(row => {
        const supply = (supplies || []).find(s => s.id === row.supply_id);
        if (!supply) return null;
        const qty = parseFloat(row.quantity);
        const avail = getStockAt(supply, row.location);
        let error = null;
        if (row.quantity === '' || !Number.isFinite(qty) || qty <= 0) {
          error = 'Indica una cantidad mayor a 0';
        }
        return {
          row,
          supply,
          qty: Number.isFinite(qty) ? qty : 0,
          avail,
          overStock: Number.isFinite(qty) && qty > avail,
          cost: (supply.cost_per_unit || 0) * (Number.isFinite(qty) && qty > 0 ? qty : 0),
          error,
        };
      })
      .filter(Boolean);
  }, [supplyRows, supplies]);

  const summary = useMemo(() => {
    const discarded = evaluatedTrays.filter(t => t.row.action === 'perdida_total').length;
    const suspended = evaluatedTrays.filter(t => t.row.action === 'suspender').length;
    const totalIceLostG = evaluatedTrays.reduce((s, t) => s + t.lostGrams, 0);
    const totalIceCost = evaluatedTrays.reduce((s, t) => s + t.lostCost, 0);
    const totalSupplyCost = evaluatedSupplies.reduce((s, x) => s + x.cost, 0);
    return {
      discarded,
      suspended,
      totalIceLostG,
      totalCost: totalIceCost + totalSupplyCost,
    };
  }, [evaluatedTrays, evaluatedSupplies]);

  const hasErrors =
    evaluatedTrays.some(t => !!t.error) ||
    evaluatedSupplies.some(s => !!s.error) ||
    (evaluatedTrays.length === 0 && evaluatedSupplies.length === 0);

  const submitIncident = useMutation({
    mutationFn: async () => {
      const me = await base44.auth.me().catch(() => null);
      const operator = displayName(me);
      const parsedAt = incidentDateTime ? new Date(incidentDateTime) : new Date();
      const isoAt = Number.isNaN(parsedAt.getTime()) ? new Date().toISOString() : parsedAt.toISOString();
      const dateStr = moment(isoAt).format('YYYY-MM-DD');
      const cleanNotes = notes.trim();
      const reasonStored = reasonValue || 'incidente_helado';
      const incidentRef = makeProductionRef('INC');

      // 1. Procesar insumos / crema sueltos perdidos en el incidente (independientes de la receta original)
      const incidentSuppliesLog = [];
      for (const item of evaluatedSupplies) {
        const { row, supply, qty } = item;
        const fresh = (await base44.entities.Supply.get(supply.id).catch(() => null)) || supply;
        const before = getStockAt(fresh, row.location);
        const effectiveDeduction = fresh.is_infinite ? qty : Math.min(before, qty);
        let after = before;
        if (!fresh.is_infinite && effectiveDeduction > 0) {
          const deltaPayload = buildStockDelta(fresh, row.location, -effectiveDeduction);
          await base44.entities.Supply.update(fresh.id, deltaPayload);
          after = row.location === 'warehouse' ? deltaPayload.stock_warehouse : deltaPayload.stock_production;
        }
        const unitCost = fresh.cost_per_unit || 0;
        const totalCost = +(unitCost * qty).toFixed(4);
        const createdAdj = await base44.entities.InventoryAdjustment.create({
          type: 'supply',
          reference_id: fresh.id,
          reference_name: fresh.name,
          reference_label: 'Incidente · Insumo perdido',
          supply_id: fresh.id,
          supply_name: fresh.name,
          unit: fresh.unit || '',
          category: fresh.category || '',
          location: row.location,
          quantity_change: -qty,
          stock_before: before,
          stock_after: after,
          unit_cost: unitCost,
          total_cost: totalCost,
          reason: reasonStored,
          audit_finding_key: incidentRef,
          created_by_name: operator,
          created_by_email: me?.email || '',
          notes: `[${LOCATION_LABEL[row.location]} · Incidente ${location}] ${reasonLabelText}${cleanNotes ? ` — ${cleanNotes}` : ''}`,
        });
        incidentSuppliesLog.push({
          id: createdAdj?.id || `${incidentRef}-${fresh.id}`,
          supply_id: fresh.id,
          supply_name: fresh.name,
          quantity_change: -qty,
          unit: fresh.unit || '',
          location: row.location,
          stock_before: before,
          stock_after: after,
          cost: totalCost,
          created_date: createdAdj?.created_date || isoAt,
        });
      }

      // 2. Procesar cada bandeja afectada (producto terminado: NO descuenta receta cruda)
      for (const item of evaluatedTrays) {
        const { row, tray, prevGrams, remanente, lostGrams, costPerGram, lostCost } = item;
        const financialLossUsd = +lostCost.toFixed(2);
        if (row.action === 'perdida_total') {
          await base44.entities.Tray.update(tray.id, {
            remaining_grams: 0,
            status: 'desechada',
            in_vitrine: false,
            closed_at: isoAt,
            real_cost_total: 0,
            real_cost_per_gram: +costPerGram.toFixed(6),
            incident_reason: reasonLabelText,
            incident_date: isoAt,
            incident_location: location,
            incident_notes: cleanNotes,
          });
          await base44.entities.TrayEvent.create({
            type: 'incidente_perdida',
            date: dateStr,
            event_at: isoAt,
            tray_id: tray.id,
            recipe_name: tray.recipe_name,
            grams: -prevGrams,
            remaining_before: prevGrams,
            remaining_after: 0,
            production_ref: incidentRef,
            incident_reason: reasonLabelText,
            incident_location: location,
            notes: cleanNotes,
            financial_loss_usd: financialLossUsd,
            incident_supplies: incidentSuppliesLog,
            operator,
          });
          await base44.entities.InventoryAdjustment.create({
            type: 'tray',
            reference_id: tray.id,
            reference_name: tray.recipe_name,
            reference_label: 'Incidente · Pérdida total',
            quantity_change: -prevGrams,
            unit: 'g',
            reason: reasonStored,
            stock_before: prevGrams,
            stock_after: 0,
            unit_cost: +costPerGram.toFixed(6),
            total_cost: +lostCost.toFixed(4),
            audit_finding_key: incidentRef,
            created_by_name: operator,
            created_by_email: me?.email || '',
            notes: `[Incidente · ${location} · Desechada] ${reasonLabelText}${cleanNotes ? ` — ${cleanNotes}` : ''}`,
          });
        } else {
          const remainingCost = +(costPerGram * remanente).toFixed(4);
          await base44.entities.Tray.update(tray.id, {
            remaining_grams: remanente,
            status: 'suspendida',
            in_vitrine: false,
            real_cost_total: remainingCost,
            real_cost_per_gram: +costPerGram.toFixed(6),
            incident_reason: reasonLabelText,
            incident_date: isoAt,
            incident_location: location,
            incident_notes: cleanNotes,
          });
          await base44.entities.TrayEvent.create({
            type: 'incidente_suspension',
            date: dateStr,
            event_at: isoAt,
            tray_id: tray.id,
            recipe_name: tray.recipe_name,
            grams: -lostGrams,
            remaining_before: prevGrams,
            remaining_after: remanente,
            production_ref: incidentRef,
            incident_reason: reasonLabelText,
            incident_location: location,
            notes: cleanNotes,
            financial_loss_usd: financialLossUsd,
            incident_supplies: incidentSuppliesLog,
            operator,
          });
          await base44.entities.InventoryAdjustment.create({
            type: 'tray',
            reference_id: tray.id,
            reference_name: tray.recipe_name,
            reference_label: 'Incidente · Suspendida p/ reproceso',
            quantity_change: -lostGrams,
            unit: 'g',
            reason: reasonStored,
            stock_before: prevGrams,
            stock_after: remanente,
            unit_cost: +costPerGram.toFixed(6),
            total_cost: +lostCost.toFixed(4),
            audit_finding_key: incidentRef,
            created_by_name: operator,
            created_by_email: me?.email || '',
            notes: `[Incidente · ${location} · Suspendida, quedan ${fmtQty(remanente)}g] ${reasonLabelText}${cleanNotes ? ` — ${cleanNotes}` : ''}`,
          });
        }
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['trays'] });
      qc.invalidateQueries({ queryKey: ['tray_events'] });
      qc.invalidateQueries({ queryKey: ['adjustments'] });
      qc.invalidateQueries({ queryKey: ['incident_supply_adjustments'] });
      qc.invalidateQueries({ queryKey: ['supplies'] });
      const parts = [];
      if (summary.discarded) parts.push(`${summary.discarded} desechada(s)`);
      if (summary.suspended) parts.push(`${summary.suspended} suspendida(s) para reproceso`);
      if (evaluatedSupplies.length) parts.push(`${evaluatedSupplies.length} insumo(s) descontado(s)`);
      toast.success(`Incidente registrado: ${parts.join(' · ')}`);
      onOpenChange(false);
    },
    onError: (err) => toast.error(err?.message || 'Error al registrar el incidente'),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[92vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-amber-800">
            <AlertTriangle className="h-5 w-5 text-amber-600" />
            Reportar Incidente de Helados
          </DialogTitle>
          <DialogDescription>
            Registra pérdida total o suspensión para reproceso en múltiples bandejas y descuenta insumos o crema perdidos.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto space-y-5 pr-1 py-1">
          {/* Datos generales del incidente */}
          <div className="grid sm:grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label>Ubicación del incidente</Label>
              <Select value={location} onValueChange={setLocation}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Almacén">Almacén (Depósito)</SelectItem>
                  <SelectItem value="Vitrina">Vitrina</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Motivo del incidente</Label>
              <Select value={reasonValue} onValueChange={setReasonValue}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {reasonOptions.map(r => (
                    <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Fecha y hora</Label>
              <Input
                type="datetime-local"
                value={incidentDateTime}
                onChange={e => setIncidentDateTime(e.target.value)}
              />
            </div>
          </div>

          {reasonValue === 'otro' && (
            <div className="space-y-1.5">
              <Label>Especifica el motivo</Label>
              <Input
                value={customReason}
                onChange={e => setCustomReason(e.target.value)}
                placeholder="Ej. Puerta abierta del congelador"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <Label>Notas del incidente</Label>
            <Textarea
              rows={2}
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="Detalles de lo ocurrido, equipo afectado, acciones inmediatas..."
            />
          </div>

          {/* Bloque 1: Bandejas afectadas */}
          <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Snowflake className="h-4 w-4 text-primary" />
                <h3 className="text-sm font-semibold">Bandejas afectadas ({trayRows.length})</h3>
              </div>
              <button
                type="button"
                onClick={() => setFilterByLocation(v => !v)}
                className="text-xs text-primary hover:underline"
              >
                {filterByLocation ? `Mostrando solo ${location} · Ver todas` : `Filtrar solo ${location}`}
              </button>
            </div>

            <SearchableCombobox
              value=""
              onChange={addTrayRow}
              options={trayPickerOptions}
              placeholder={`+ Agregar bandeja activa (${filterByLocation ? location : 'todas las ubicaciones'})...`}
              searchPlaceholder="Buscar sabor..."
              emptyText={filterByLocation ? `No hay más bandejas activas en ${location}` : 'No hay más bandejas activas'}
            />

            {evaluatedTrays.length > 0 && (
              <div className="space-y-2.5">
                {evaluatedTrays.map(({ row, tray, prevGrams, lostGrams, error }) => (
                  <div
                    key={tray.id}
                    className={`rounded-lg border p-3 bg-card space-y-2.5 ${
                      row.action === 'perdida_total'
                        ? 'border-destructive/30'
                        : 'border-amber-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-sm">{tray.recipe_name}</span>
                          <Badge variant="outline" className="text-[11px]">
                            {tray.in_vitrine ? 'Vitrina' : 'Almacén'}
                          </Badge>
                          <span className="text-xs font-mono text-muted-foreground">
                            Peso actual: {fmtQty(prevGrams)}g
                          </span>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-destructive"
                        onClick={() => removeTrayRow(tray.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => updateTrayRow(tray.id, { action: 'perdida_total' })}
                        className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                          row.action === 'perdida_total'
                            ? 'border-destructive bg-destructive/10 text-destructive font-semibold'
                            : 'border-border hover:bg-muted/50 text-muted-foreground'
                        }`}
                      >
                        Pérdida total (Desechar)
                      </button>
                      <button
                        type="button"
                        onClick={() => updateTrayRow(tray.id, { action: 'suspender' })}
                        className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors flex items-center gap-1.5 ${
                          row.action === 'suspender'
                            ? 'border-amber-500 bg-amber-50 text-amber-900 font-semibold'
                            : 'border-border hover:bg-muted/50 text-muted-foreground'
                        }`}
                      >
                        <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                        Para reprocesar (Suspender)
                      </button>
                    </div>

                    {row.action === 'perdida_total' ? (
                      <p className="text-xs text-destructive">
                        Pasará a <strong>0g</strong> (estado <code className="font-mono">desechada</code>) · Merma total:{' '}
                        <strong className="font-mono">-{fmtQty(prevGrams)}g</strong>
                      </p>
                    ) : (
                      <div className="grid sm:grid-cols-2 gap-3 items-end bg-amber-50/60 rounded-lg p-2.5 border border-amber-200">
                        <div className="space-y-1">
                          <Label className="text-xs text-amber-950">Peso remanente real tras derrame (g)</Label>
                          <Input
                            type="number"
                            min="1"
                            max={prevGrams}
                            step="any"
                            value={row.remaining_grams}
                            onChange={e => updateTrayRow(tray.id, { remaining_grams: e.target.value })}
                            className="h-8 bg-white font-mono"
                            placeholder="Ej. 1800"
                          />
                        </div>
                        <div className="text-xs space-y-0.5">
                          <p className="text-amber-900">
                            Merma por derrame:{' '}
                            <strong className="font-mono text-destructive">-{fmtQty(lostGrams)}g</strong>
                          </p>
                          <p className="text-muted-foreground">
                            Estado: <strong className="text-amber-800">suspendida</strong> (bloqueada en POS/Vitrina)
                          </p>
                        </div>
                        {error && (
                          <p className="sm:col-span-2 text-xs text-destructive font-medium">{error}</p>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Bloque 2: Insumos / crema perdidos en el incidente (opcional) */}
          <div className="rounded-xl border border-border bg-muted/20 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <PackageMinus className="h-4 w-4 text-amber-700" />
                <h3 className="text-sm font-semibold">
                  Insumos / crema perdidos en el incidente{' '}
                  <span className="text-xs font-normal text-muted-foreground">(opcional)</span>
                </h3>
              </div>
            </div>

            <SearchableCombobox
              value=""
              onChange={addSupplyRow}
              options={supplyPickerOptions}
              placeholder="+ Agregar insumo, crema o base perdida..."
              searchPlaceholder="Buscar insumo..."
              emptyText="Sin insumos disponibles"
            />

            {evaluatedSupplies.length > 0 && (
              <div className="space-y-2">
                {evaluatedSupplies.map(({ row, supply, avail, overStock, error }) => (
                  <div key={row.key} className="rounded-lg border border-border bg-card p-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium">{supply.name}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-destructive"
                        onClick={() => removeSupplyRow(row.key)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                    <div className="grid grid-cols-2 gap-2 items-end">
                      <div className="space-y-1">
                        <Label className="text-xs">Ubicación a descontar</Label>
                        <Select
                          value={row.location}
                          onValueChange={v => updateSupplyRow(row.key, { location: v })}
                        >
                          <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="production">Laboratorio ({fmtQty(getStockAt(supply, 'production'))} {supply.unit})</SelectItem>
                            <SelectItem value="warehouse">Almacén ({fmtQty(getStockAt(supply, 'warehouse'))} {supply.unit})</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Cantidad perdida ({supply.unit})</Label>
                        <Input
                          type="number"
                          min="0"
                          step="any"
                          value={row.quantity}
                          onChange={e => updateSupplyRow(row.key, { quantity: e.target.value })}
                          className="h-8 font-mono"
                          placeholder={`Máx. ${fmtQty(avail)}`}
                        />
                      </div>
                    </div>
                    {overStock && !error && (
                      <p className="text-[11px] text-amber-700">
                        Supera el stock registrado en {LOCATION_LABEL[row.location]} ({fmtQty(avail)} {supply.unit}); el stock quedará en 0.
                      </p>
                    )}
                    {error && <p className="text-xs text-destructive">{error}</p>}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Resumen del impacto */}
          {(evaluatedTrays.length > 0 || evaluatedSupplies.length > 0) && (
            <div className="rounded-lg border border-amber-300 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-950 flex flex-wrap gap-x-4 gap-y-1">
              <span>Desechadas: <strong>{summary.discarded}</strong></span>
              <span>Suspendidas p/ reproceso: <strong>{summary.suspended}</strong></span>
              <span>Merma helado: <strong className="font-mono">-{fmtQty(summary.totalIceLostG)}g</strong></span>
              {evaluatedSupplies.length > 0 && (
                <span>Insumos afectados: <strong>{evaluatedSupplies.length}</strong></span>
              )}
              {isAdmin && summary.totalCost > 0 && (
                <span>Costo estimado pérdida: <strong className="font-mono">${summary.totalCost.toFixed(2)}</strong></span>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="border-t pt-3 gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={hasErrors || submitIncident.isPending}
            onClick={() => submitIncident.mutate()}
          >
            {submitIncident.isPending ? 'Registrando incidente...' : 'Registrar Incidente'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}