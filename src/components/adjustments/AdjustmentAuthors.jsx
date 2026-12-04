import React from 'react';
import { UserRound, ShieldCheck } from 'lucide-react';

// Quién registró y quién aprobó un ajuste, como dato secundario de la fila.
export default function AdjustmentAuthors({ creator, approver }) {
  return (
    <div className="space-y-0.5 text-xs leading-tight">
      <div className="flex items-center gap-1.5">
        <UserRound className="h-3 w-3 text-muted-foreground shrink-0" />
        <span className={creator ? 'text-foreground' : 'text-muted-foreground italic'}>
          {creator || 'No disponible'}
        </span>
      </div>
      <div className="flex items-center gap-1.5">
        <ShieldCheck className="h-3 w-3 text-muted-foreground shrink-0" />
        <span className={approver ? 'text-foreground' : 'text-muted-foreground italic'}>
          {approver || 'Sin aprobación'}
        </span>
      </div>
    </div>
  );
}