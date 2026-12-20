import React, { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { ChevronDown } from 'lucide-react';
import DeductionAudit from '@/components/production/audit/DeductionAudit';
import MovementsTable from '@/components/production/audit/MovementsTable';
import { expectedForMaster, expectedForSingle, expectedFromLog } from '@/lib/deductionAudit';

const INCIDENT_TYPES = new Set(['incidente_perdida', 'incidente_suspension']);

/**
 * Vista neutra de inventario para incidentes sobre producto terminado:
 * nunca ejecuta el cálculo de receta ni ofrece aplicar descuentos faltantes,
 * ya que los insumos crudos fueron descontados en el lote de origen.
 */
function IncidentAudit({ movements = [] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 flex-wrap">
        <Badge variant="secondary" className="bg-slate-100 text-slate-700 border border-slate-200 font-normal">
          Merma de producto terminado (insumos descontados en lote origen)
        </Badge>
        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          className="text-xs text-primary inline-flex items-center gap-1 hover:underline"
        >
          Ver movimientos de inventario{' '}
          <ChevronDown className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>
      {open && (
        <div className="rounded-lg border bg-muted/20 p-3">
          {movements.length > 0 ? (
            <MovementsTable movements={movements} />
          ) : (
            <p className="text-xs text-muted-foreground py-1">
              Sin pérdida de insumos crudos; merma aplicada solo al peso de la bandeja
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Vista de reproceso cuando se restauró sin añadir ingredientes nuevos desde Laboratorio. */
function ReprocessNoSuppliesAudit({ movements = [] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 flex-wrap">
        <Badge variant="secondary" className="bg-emerald-50 text-emerald-800 border border-emerald-200 font-normal">
          Reproceso sin insumos adicionales
        </Badge>
        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          className="text-xs text-primary inline-flex items-center gap-1 hover:underline"
        >
          Ver movimientos de inventario{' '}
          <ChevronDown className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>
      {open && (
        <div className="rounded-lg border bg-muted/20 p-3">
          {movements.length > 0 ? (
            <MovementsTable movements={movements} />
          ) : (
            <p className="text-xs text-muted-foreground py-1">
              Sin insumos adicionales descontados en este reproceso.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Verificación de descuento de inventario para una tarjeta del historial. */
export default function HistoryAudit({ item, ctx }) {
  const { trays, recipes, suppliesById, movementsByRef, incidentSuppliesByRef = {} } = ctx;
  if (item.kind === 'master') {
    return (
      <DeductionAudit refKey={item.id} label={`Lote Maestro: ${item.base_name}`}
        expected={expectedForMaster(item, trays, recipes, suppliesById)}
        movements={movementsByRef[item.id] || []} />
    );
  }
  if (item.kind === 'independent') {
    return (
      <DeductionAudit refKey={item.id} label={`Lote Independiente: ${item.recipe_name}`}
        expected={expectedFromLog(item.deduction_log, suppliesById)}
        movements={movementsByRef[item.id] || []} />
    );
  }
  const e = item.event;
  if (e.type === 'transferencia' || e.type === 'agotada') return null;

  // Incidentes de helados ya fabricados: excluidos de la auditoría de insumos de producción.
  if (INCIDENT_TYPES.has(e.type)) {
    const looseMovements =
      (Array.isArray(e.incident_supplies) && e.incident_supplies.length > 0
        ? e.incident_supplies
        : (e.production_ref ? incidentSuppliesByRef[e.production_ref] : [])) || [];
    return <IncidentAudit movements={looseMovements} />;
  }

  // Reproceso de bandeja suspendida: solo audita los insumos añadidos en Laboratorio.
  if (e.type === 'reprocesada_restaurada') {
    const refKey = e.production_ref || e.id;
    const movements = movementsByRef[refKey] || [];
    const added = Array.isArray(e.added_supplies) ? e.added_supplies : [];
    if (added.length === 0 && movements.length === 0) {
      return <ReprocessNoSuppliesAudit movements={movements} />;
    }
    return (
      <DeductionAudit
        refKey={refKey}
        label={`Reproceso: ${e.recipe_name}`}
        expected={expectedFromLog(added, suppliesById)}
        movements={movements}
      />
    );
  }

  const refKey = e.production_ref || e.id;
  const label = `${e.type === 'relleno' ? 'Relleno' : 'Bandeja'}: ${e.recipe_name}`;
  return (
    <DeductionAudit refKey={refKey} label={label} bypass={e.inventory_bypass}
      expected={expectedForSingle(e, item.tray, recipes, suppliesById)}
      movements={movementsByRef[refKey] || []} />
  );
}