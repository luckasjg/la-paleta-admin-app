import React, { useState, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { RefreshCw, Coins, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import moment from 'moment';
import { useExchangeRate, RATES_QUERY_KEY } from '@/lib/useExchangeRate';

export default function ExchangeRatesCard() {
  const qc = useQueryClient();
  const { eurVes, isManual, lastFetch, lastError, rateSource, bcvError, autoEurVes, setRate } = useExchangeRate();

  const [manual, setManual] = useState(isManual);
  const [manualEur, setManualEur] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setManual(isManual);
    setManualEur(String(eurVes.toFixed(2)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isManual, lastFetch]);

  const syncNow = async () => {
    setBusy(true);
    try {
      const res = await base44.functions.invoke('fetchBcvRates', {});
      if (res.data?.ok) {
        const src = res.data?.eur_rate_source || res.data?.source;
        if (src === 'BCV directo') toast.success('Tasa actualizada desde BCV directo');
        else toast.warning(`Tasa actualizada desde ${src || 'Respaldo'} (falló conexión con BCV)`);
      } else {
        toast.error('El BCV no devolvió una tasa nueva. Se conserva la anterior.');
      }
      await qc.invalidateQueries({ queryKey: RATES_QUERY_KEY });
    } catch (e) {
      toast.error(e.message);
    }
    setBusy(false);
  };

  const saveManual = async (enabled) => {
    setBusy(true);
    try {
      await setRate({ eurVes: parseFloat(manualEur) || autoEurVes, enabled });
      setManual(enabled);
      toast.success(enabled ? 'Tasa manual activada' : 'Volvimos a la tasa automática del BCV');
    } catch (e) {
      toast.error('No se pudo guardar la tasa (solo administradores)');
    }
    setBusy(false);
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Coins className="h-5 w-5 text-primary" /> Tasa de cambio (BCV)
            </CardTitle>
            <CardDescription>
              Se sincroniza automáticamente dos veces al día y la comparten todas las cajas.
            </CardDescription>
          </div>
          <Badge variant={isManual ? 'destructive' : 'secondary'}>
            {isManual ? 'Manual' : 'Automática'}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-border bg-muted/40 p-3 space-y-1.5">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Euro BCV</p>
            <p className="text-xl font-bold font-mono">Bs. {eurVes.toFixed(2)}</p>
            {rateSource && (
              <div className="flex items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                    rateSource === 'BCV directo'
                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                      : 'bg-amber-100 text-amber-800 border border-amber-200'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      rateSource === 'BCV directo' ? 'bg-emerald-600' : 'bg-amber-600'
                    }`}
                  />
                  {rateSource === 'BCV directo' ? 'BCV directo' : `Respaldo (${rateSource.replace(/^Respaldo\s*/i, '') || 'DolarApi'})`}
                </span>
              </div>
            )}
          </div>
          <div className="rounded-xl border border-primary/20 bg-primary/5 p-3">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Paridad de cobro</p>
            <p className="text-xl font-bold font-mono text-primary">1 $ = 1 €</p>
          </div>
        </div>

        {bcvError && (
          <div className="rounded-lg border border-amber-300 bg-amber-50/80 px-3 py-2 text-xs text-amber-900 flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
            <div className="min-w-0">
              <p className="font-medium">Fallo al conectar con BCV directo:</p>
              <p className="font-mono text-[11px] break-all mt-0.5">{bcvError}</p>
            </div>
          </div>
        )}

        <p className="text-xs text-muted-foreground">
          Última consulta:{' '}
          <span className="font-mono">{lastFetch ? moment(lastFetch).format('DD/MM/YYYY HH:mm') : 'nunca'}</span>
          {lastError ? <span className="text-destructive"> · último error: {lastError}</span> : null}
        </p>

        <Button variant="outline" onClick={syncNow} disabled={busy}>
          <RefreshCw className={`h-4 w-4 mr-1 ${busy ? 'animate-spin' : ''}`} /> Sincronizar ahora
        </Button>

        <div className="border-t border-border pt-4 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <Label className="text-sm">Usar tasa manual</Label>
              <p className="text-xs text-muted-foreground">
                Ignora la tasa automática del BCV hasta que lo desactives.
              </p>
            </div>
            <Switch checked={manual} onCheckedChange={v => saveManual(v)} disabled={busy} />
          </div>

          {manual && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label className="text-xs">1 EUR = Bs.</Label>
                <Input type="number" step="0.01" min="0" value={manualEur}
                  onChange={e => setManualEur(e.target.value)} className="font-mono" />
              </div>
              <Button onClick={() => saveManual(true)} disabled={busy} className="w-full">
                Guardar tasa manual
              </Button>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}