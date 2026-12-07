import React from 'react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import moment from 'moment';
import { formatVET } from '@/lib/vetTime';
import { fmtG } from '@/components/production/history/fmt';

const MODE = {
  nueva: { label: 'Bandeja Nueva', cls: 'bg-green-100 text-green-700' },
  relleno: { label: 'Relleno de Bandeja', cls: 'bg-blue-100 text-blue-700' },
  transferencia: { label: 'Unión', cls: 'bg-yellow-100 text-yellow-700' },
  incidente_perdida: { label: 'Incidente · Pérdida total', cls: 'bg-red-100 text-red-700' },
  incidente_suspension: { label: 'Incidente · Suspendida', cls: 'bg-amber-100 text-amber-800' },
  reprocesada_restaurada: { label: 'Reprocesada y Restaurada', cls: 'bg-emerald-100 text-emerald-800' },
};

const NON_PRODUCTION_TYPES = new Set([
  'transferencia',
  'incidente_perdida',
  'incidente_suspension',
  'reprocesada_restaurada',
]);

export default function SingleProductionCard({ item, audit }) {
  const e = item.event;
  const mode = MODE[e.type] || MODE.nueva;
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
      <span className="font-mono font-semibold">{fmtG(e.grams)}</span>
      {e.remaining_after != null && <span className="text-xs text-muted-foreground">quedó {fmtG(e.remaining_after)}</span>}
      <span className="text-xs text-muted-foreground">
        {item.at ? `${formatVET(item.at)} (hora VE)` : moment(e.date).format('DD/MM/YYYY')}
        {e.operator ? ` · ${e.operator}` : ''}
      </span>
    </div>
    {e.notes && <p className="text-xs text-muted-foreground">{e.notes}</p>}
    {audit}
    </Card>
  );
}