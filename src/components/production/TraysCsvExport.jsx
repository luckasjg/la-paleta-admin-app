import React from 'react';
import moment from 'moment';
import { Button } from '@/components/ui/button';
import { Download } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { downloadCsv } from '@/lib/productionCsv';
import { reportFileName } from '@/lib/reportFileName';

const esc = (v) => { const s = String(v ?? ''); return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const d = (v, f = 'DD/MM/YYYY') => (v ? moment(v).format(f) : '—');

export default function TraysCsvExport() {
  const [busy, setBusy] = React.useState(false);
  const exportCsv = async () => {
    setBusy(true);
    const trays = await base44.entities.Tray.list('-created_date', 5000).finally(() => setBusy(false));
    const head = ['Sabor', 'Estado', 'Ubicación', 'Gramos restantes', 'Primera producción', 'Última producción', 'Agotada el'];
    const order = { activa: 0, suspendida: 1, agotada: 2, desechada: 3 };
    const statusLabel = {
      activa: 'Activa',
      suspendida: 'Suspendida',
      agotada: 'Agotada',
      desechada: 'Desechada',
    };
    const rows = [...trays]
      .sort((a, b) => (order[a.status] ?? 4) - (order[b.status] ?? 4) || (a.recipe_name || '').localeCompare(b.recipe_name || ''))
      .map(t => [
        t.recipe_name || '—',
        statusLabel[t.status] || t.status || 'Activa',
        t.status === 'activa' ? (t.in_vitrine ? 'Vitrina' : 'Depósito') : (t.incident_location || '—'),
        Math.round(Number(t.remaining_grams) || 0),
        d(t.first_production_date || t.production_date),
        d(t.production_date),
        t.status === 'agotada' || t.status === 'desechada' ? d(t.closed_at, 'DD/MM/YYYY HH:mm') : '—',
      ]);
    const csv = [head, ...rows].map(r => r.map(esc).join(',')).join('\n');
    downloadCsv(csv, reportFileName('Produccion-Bandejas', 'csv'));
  };

  return (
    <Button variant="outline" onClick={exportCsv} disabled={busy}>
      <Download className="h-4 w-4 mr-2" /> {busy ? 'Exportando...' : 'CSV bandejas'}
    </Button>
  );
}