import React from 'react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { AlertTriangle, RotateCcw, Clock, MapPin } from 'lucide-react';
import moment from 'moment';
import { fmtQty } from '@/lib/formatQty';

export default function SuspendedTraysPanel({ suspendedTrays = [], onReprocess }) {
  if (!suspendedTrays.length) {
    return (
      <Card className="p-8 flex flex-col items-center text-center">
        <AlertTriangle className="h-8 w-8 text-muted-foreground/50 mb-2" />
        <p className="text-muted-foreground text-sm">No hay helados suspendidos pendientes de reproceso.</p>
      </Card>
    );
  }

  return (
    <div className="rounded-xl border-l-4 border-amber-500 bg-amber-50/70 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h2 className="text-lg font-semibold text-amber-950 flex items-center gap-2">
          <AlertTriangle className="h-5 w-5 text-amber-600" />
          Helados Suspendidos (Pendientes de Reproceso)
        </h2>
        <Badge className="bg-amber-200 text-amber-900 hover:bg-amber-200">
          {suspendedTrays.length} {suspendedTrays.length === 1 ? 'bandeja' : 'bandejas'}
        </Badge>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
        {suspendedTrays.map((tray) => {
          const incidentMoment = tray.incident_date
            ? moment(tray.incident_date).format('DD/MM/YY HH:mm')
            : tray.production_date
              ? moment(tray.production_date).format('DD/MM/YY')
              : '—';

          return (
            <Card
              key={tray.id}
              className="p-3.5 border-amber-300 bg-card flex flex-col justify-between gap-3"
            >
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <span className="font-semibold text-sm leading-tight">{tray.recipe_name}</span>
                  <Badge className="bg-amber-100 text-amber-800 border border-amber-300 text-[10px] shrink-0">
                    Suspendida
                  </Badge>
                </div>

                <p className="text-lg font-bold font-mono text-amber-900">
                  {fmtQty(tray.remaining_grams || 0)} g
                  <span className="text-xs font-sans font-normal text-muted-foreground ml-1.5">
                    remanentes
                  </span>
                </p>

                <div className="space-y-1 text-xs text-muted-foreground">
                  <div className="flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5 shrink-0" />
                    <span>{incidentMoment}</span>
                    {tray.incident_location && (
                      <>
                        <span>·</span>
                        <MapPin className="h-3 w-3 shrink-0" />
                        <span>{tray.incident_location}</span>
                      </>
                    )}
                  </div>
                  {tray.incident_reason && (
                    <p className="text-amber-900 font-medium">
                      Motivo: {tray.incident_reason}
                    </p>
                  )}
                  {tray.incident_notes && (
                    <p className="line-clamp-2 text-[11px] text-muted-foreground">
                      {tray.incident_notes}
                    </p>
                  )}
                </div>
              </div>

              <Button
                size="sm"
                className="w-full bg-amber-600 hover:bg-amber-700 text-white"
                onClick={() => onReprocess(tray)}
              >
                <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
                Reprocesar y Restaurar
              </Button>
            </Card>
          );
        })}
      </div>
    </div>
  );
}