import React from 'react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import moment from 'moment';
import { formatVET } from '@/lib/vetTime';
import { fmtG, fmtUsd } from '@/components/production/history/fmt';
import { resolveTrayCostPerGram } from '@/lib/trayCost';

const MODE = {
  nueva: { label: 'Bandeja Nueva', cls: 'bg-green-100 text-green-700' },
  relleno: { label: 'Relleno de Bandeja', cls: 'bg-blue-100 text-blue-700' },
  transferencia: { label: 'Unión', cls: 'bg-yellow-100 text-yellow-700' },
  incidente_perdida: { label: 'Incidente · Pérdida total', cls: 'bg-red-100 text-red-700' },
  incidente_suspension: { label: 'Incidente · Suspendida', cls: 'bg-amber-100 text-amber-800' },
  reprocesada_restaurada: { label: 'Reprocesada y Restaurada', cls: 'bg-emerald-100 text-emerald-800' },
  agotada: { label: 'Marcada como agotada', cls: 'bg-slate-200 text-slate-700' },
};

const NON_PRODUCTION_TYPES = new Set([
  'agotada',
  'transferencia',
  'incidente_perdida',
  'incidente_suspension',
  'reprocesada_restaurada',
]);

const INCIDENT_TYPES = new Set(['incidente_perdida', 'incidente_suspension']);

export default function SingleProductionCard({ item, audit }) {
  const e = item.event;
  const mode = MODE[e.type] || MODE.nueva;
  const isIncident = INCIDENT_TYPES.has(e.type);
  const lostGrams = Math.abs(Number(e.grams) || 0);
  const financialLossUsd = isIncident
    ? (e.financial_loss_usd != null
        ? Number(e.financial_loss_usd)
        : +(lostGrams * resolveTrayCostPerGram(item.tray)).toFixed(2))
    : null;

  return (
    <Card className="p-4 space-y-3 text-sm">
    <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
      <div className="flex items-center gap-2 flex-wrap flex-1 min-w-0">
        {!NON_PRODUCTION_TYPES.has(e.type) && <Badge variant="outline">Producción Independiente</Badge>}
        <Badge className={mode.cls}>{mode.label}</Badge>
        <span className="font-medium truncate">
          {e.type === 'transferencia' ? `${e.source_recipe_name} → ${e.recipe_name}` : e.recipe_name}
        </span>
        {e.incident_reason && (
          <span className="text-xs text-muted-foreground">· {e.incident_reason}</span>
        )}
      </div>

      {isIncident ? (
        <span className="font-mono font-semibold text-destructive whitespace-nowrap">
          Merma: -{Math.round(lostGrams).toLocaleString('es-VE')}g
          {(e.financial_loss_usd != null || (financialLossUsd || 0) > 0) && (
            <span className="ml-1.5">· Costo perdido: {fmtUsd(financialLossUsd)}</span>
          )}
        </span>
      ) : e.type === 'agotada' ? (
        <span className="font-mono font-semibold whitespace-nowrap">Tenía {fmtG(e.remaining_before)} en sistema</span>
      ) : (
        <span className="font-mono font-semibold whitespace-nowrap">
          {e.type === 'reprocesada_restaurada' && (Number(e.grams) || 0) > 0 ? `+${fmtG(e.grams)}` : fmtG(e.grams)}
          {e.type === 'reprocesada_restaurada' && Number(e.added_cost) > 0 && (
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">
              · Insumos: {fmtUsd(e.added_cost)}
            </span>
          )}
        </span>
      )}

      {e.remaining_after != null && (
        <span className="text-xs text-muted-foreground whitespace-nowrap">quedó {fmtG(e.remaining_after)}</span>
      )}
      <span className="text-xs text-muted-foreground whitespace-nowrap">
        {item.at ? `${formatVET(item.at)} (hora VE)` : moment(e.date).format('DD/MM/YYYY')}
        {e.operator ? ` · ${e.operator}` : ''}
      </span>
    </div>
    {e.notes && <p className="text-xs text-muted-foreground">{e.notes}</p>}
    {audit}
    </Card>
  );
}