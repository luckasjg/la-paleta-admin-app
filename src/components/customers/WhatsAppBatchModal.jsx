import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Progress } from '@/components/ui/progress';
import { MessageCircle, Send, Square, Search, CheckCircle2, XCircle, AlertCircle, Loader2 } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { reminderMessage } from '@/lib/loyaltyStandings';
import { toast } from 'sonner';

const BATCH_DELAY_MS = 2500;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const DEFAULT_PROMO_TEXT =
  '¡Hola {nombre}! Tenemos una promoción especial hoy en La Paleta 🍦 ¡Te esperamos para disfrutar tu helado favorito!';

/**
 * Modal de envío masivo por lotes de notificaciones WhatsApp
 * con pausa controlada de 2.5 segundos entre mensajes.
 */
export default function WhatsAppBatchModal({
  open,
  onOpenChange,
  customers = [],
  ranked = [],
  standings = {},
  onComplete,
}) {
  const [mode, setMode] = useState('loyalty'); // 'loyalty' | 'promo'
  const [customMessage, setCustomMessage] = useState(DEFAULT_PROMO_TEXT);
  const [filterText, setFilterText] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);
  const [sending, setSending] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [totalToSend, setTotalToSend] = useState(0);
  const [results, setResults] = useState({}); // id -> { status: 'sending'|'sent'|'skipped'|'failed', error? }
  const cancelRef = useRef(false);

  // Unificamos clientes cargados en la lista actual + los del ranking de fidelización
  const allCustomers = useMemo(() => {
    const map = new Map();
    customers.forEach((c) => { if (c?.id) map.set(c.id, c); });
    ranked.forEach(({ c }) => { if (c?.id && !map.has(c.id)) map.set(c.id, c); });
    return [...map.values()].sort((a, b) =>
      (a.full_name || '').localeCompare(b.full_name || '', undefined, { sensitivity: 'base' })
    );
  }, [customers, ranked]);

  const eligibleOf = (list) =>
    list.filter((c) => c?.id && c.phone && c.whatsapp_opt_in !== false).map((c) => c.id);

  const nearCustomers = useMemo(
    () => ranked.filter((x) => x.st?.pct >= 75 && x.c).map((x) => x.c),
    [ranked]
  );

  const availableCustomers = useMemo(
    () => ranked.filter((x) => x.st?.status === 'available' && x.c).map((x) => x.c),
    [ranked]
  );

  useEffect(() => {
    if (!open) return;
    cancelRef.current = false;
    setResults({});
    setCurrentIndex(0);
    setTotalToSend(0);
    setFilterText('');
    // Preselecciona clientes cercanos a beneficio si hay, si no los visibles elegibles
    const initial = eligibleOf(nearCustomers.length ? nearCustomers : customers);
    setSelectedIds(initial);
    setMode(nearCustomers.length ? 'loyalty' : 'promo');
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const filteredCustomers = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return allCustomers;
    return allCustomers.filter((c) =>
      (c.full_name || '').toLowerCase().includes(q) ||
      (c.phone || '').includes(q)
    );
  }, [allCustomers, filterText]);

  const toggleId = (id) => {
    if (sending) return;
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectedCustomers = useMemo(
    () => allCustomers.filter((c) => selectedIds.includes(c.id)),
    [allCustomers, selectedIds]
  );

  const buildCustomerMessage = (c) => {
    const st = standings[c.id];
    if (mode === 'loyalty') {
      if (st) return reminderMessage(c, st);
      const firstName = (c.full_name || 'Cliente').split(/\s+/)[0];
      return `¡Hola ${firstName}! Acumula puntos con cada visita a La Paleta y desbloquea beneficios exclusivos 🍦 ¡Te esperamos!`;
    }
    const firstName = (c.full_name || 'Cliente').split(/\s+/)[0];
    return customMessage
      .replace(/\{nombre\}|\{name\}/gi, firstName)
      .replace(/\{puntos\}/gi, st?.points != null ? String(st.points) : '0')
      .replace(/\{faltan\}/gi, st?.left != null ? String(st.left) : '0');
  };

  const previewSample = selectedCustomers[0] ? buildCustomerMessage(selectedCustomers[0]) : '';

  const handleStartBatch = async () => {
    if (selectedCustomers.length === 0) return;
    if (mode === 'promo' && !customMessage.trim()) {
      toast.error('Escribe el mensaje de la campaña');
      return;
    }

    cancelRef.current = false;
    setSending(true);
    setTotalToSend(selectedCustomers.length);
    setCurrentIndex(0);
    setResults({});

    let sentCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    for (let i = 0; i < selectedCustomers.length; i++) {
      if (cancelRef.current) break;

      const c = selectedCustomers[i];
      const st = standings[c.id];
      setCurrentIndex(i + 1);
      setResults((prev) => ({ ...prev, [c.id]: { status: 'sending' } }));

      const msg = buildCustomerMessage(c);
      try {
        const res = await base44.functions.invoke('sendWhatsAppNotification', {
          customer_id: c.id,
          template_type: 'promo_campaign',
          data: {
            message: msg,
            points: st?.points,
            left: st?.left,
          },
        });
        const status = res?.data?.status || (res?.data?.sent ? 'sent' : 'failed');
        if (status === 'sent') sentCount++;
        else if (status === 'skipped') skippedCount++;
        else failedCount++;
        setResults((prev) => ({
          ...prev,
          [c.id]: { status, error: res?.data?.error || res?.data?.reason || '' },
        }));
      } catch (e) {
        failedCount++;
        setResults((prev) => ({
          ...prev,
          [c.id]: { status: 'failed', error: e?.response?.data?.error || e?.message || 'Error de red' },
        }));
      }

      // Pausa de 2.5 segundos entre cada mensaje (excepto después del último)
      if (i < selectedCustomers.length - 1 && !cancelRef.current) {
        await sleep(BATCH_DELAY_MS);
      }
    }

    setSending(false);
    onComplete?.();

    if (cancelRef.current) {
      toast.info(`Envío detenido · ${sentCount} enviados, ${skippedCount} omitidos, ${failedCount} fallidos`);
    } else {
      toast.success(`Lote completado · ${sentCount} enviados, ${skippedCount} omitidos, ${failedCount} fallidos`);
    }
  };

  const handleStop = () => {
    cancelRef.current = true;
  };

  const counts = useMemo(() => {
    const vals = Object.values(results);
    return {
      sent: vals.filter((v) => v.status === 'sent').length,
      skipped: vals.filter((v) => v.status === 'skipped').length,
      failed: vals.filter((v) => v.status === 'failed').length,
    };
  }, [results]);

  const progressPct = totalToSend > 0 ? Math.round((currentIndex / totalToSend) * 100) : 0;

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!sending) onOpenChange(v); }}>
      <DialogContent className="max-w-2xl max-h-[88vh] flex flex-col p-0 overflow-hidden">
        <DialogHeader className="px-6 pt-6 pb-2 flex-shrink-0">
          <DialogTitle className="flex items-center gap-2">
            <MessageCircle className="h-5 w-5 text-emerald-600" />
            Envío por lotes de WhatsApp
          </DialogTitle>
          <p className="text-xs text-muted-foreground">
            Pausa automática de 2.5 s entre mensajes · Respeta el opt-in de cada cliente y registra todo en WhatsAppLog.
          </p>
        </DialogHeader>

        <div className="px-6 py-3 space-y-4 overflow-y-auto flex-1">
          {/* Tipo de mensaje */}
          <div className="space-y-2">
            <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Tipo de campaña
            </Label>
            <div className="flex gap-2 flex-wrap">
              <Button
                type="button"
                size="sm"
                variant={mode === 'loyalty' ? 'default' : 'outline'}
                disabled={sending}
                onClick={() => setMode('loyalty')}
              >
                Cercanía a beneficio (personalizado)
              </Button>
              <Button
                type="button"
                size="sm"
                variant={mode === 'promo' ? 'default' : 'outline'}
                disabled={sending}
                onClick={() => setMode('promo')}
              >
                Promoción / campaña libre
              </Button>
            </div>
          </div>

          {mode === 'promo' && (
            <div className="space-y-1.5">
              <Label className="text-xs">Mensaje de la promoción</Label>
              <Textarea
                rows={3}
                value={customMessage}
                onChange={(e) => setCustomMessage(e.target.value)}
                disabled={sending}
                placeholder="Usa {nombre}, {puntos} o {faltan} para personalizar..."
              />
              <p className="text-[11px] text-muted-foreground">
                Variables disponibles: <span className="font-mono">{'{nombre}'}</span>,{' '}
                <span className="font-mono">{'{puntos}'}</span>,{' '}
                <span className="font-mono">{'{faltan}'}</span>
              </p>
            </div>
          )}

          {previewSample && (
            <div className="rounded-lg border bg-emerald-50/50 border-emerald-200/70 p-3 space-y-1">
              <p className="text-[11px] font-semibold text-emerald-800">
                Vista previa ({selectedCustomers[0]?.full_name})
              </p>
              <p className="text-xs whitespace-pre-line text-foreground">{previewSample}</p>
            </div>
          )}

          {/* Selección rápida */}
          <div className="space-y-2">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Destinatarios ({selectedIds.length} seleccionados)
              </Label>
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button" size="sm" variant="outline" className="h-7 text-xs"
                  disabled={sending}
                  onClick={() => setSelectedIds(eligibleOf(nearCustomers))}
                >
                  Cerca ≥75% ({eligibleOf(nearCustomers).length})
                </Button>
                <Button
                  type="button" size="sm" variant="outline" className="h-7 text-xs"
                  disabled={sending}
                  onClick={() => setSelectedIds(eligibleOf(availableCustomers))}
                >
                  Con beneficio ({eligibleOf(availableCustomers).length})
                </Button>
                <Button
                  type="button" size="sm" variant="outline" className="h-7 text-xs"
                  disabled={sending}
                  onClick={() => setSelectedIds(eligibleOf(filteredCustomers))}
                >
                  Todos filtrados ({eligibleOf(filteredCustomers).length})
                </Button>
                <Button
                  type="button" size="sm" variant="ghost" className="h-7 text-xs"
                  disabled={sending}
                  onClick={() => setSelectedIds([])}
                >
                  Limpiar
                </Button>
              </div>
            </div>

            <div className="relative">
              <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-8 h-8 text-xs"
                placeholder="Filtrar clientes por nombre o teléfono..."
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
                disabled={sending}
              />
            </div>

            <div className="border rounded-lg max-h-56 overflow-y-auto divide-y">
              {filteredCustomers.length === 0 ? (
                <p className="p-4 text-center text-xs text-muted-foreground">Sin clientes para mostrar.</p>
              ) : (
                filteredCustomers.map((c) => {
                  const optOut = c.whatsapp_opt_in === false;
                  const noPhone = !c.phone;
                  const disabledRow = sending || optOut || noPhone;
                  const checked = selectedIds.includes(c.id);
                  const st = standings[c.id];
                  const r = results[c.id];

                  return (
                    <label
                      key={c.id}
                      className={`flex items-center gap-2.5 px-3 py-2 text-xs ${
                        disabledRow ? 'opacity-60' : 'cursor-pointer hover:bg-secondary/40'
                      }`}
                    >
                      <Checkbox
                        checked={checked}
                        disabled={disabledRow}
                        onCheckedChange={() => toggleId(c.id)}
                      />
                      <div className="flex-1 min-w-0">
                        <div className="font-medium truncate">{c.full_name}</div>
                        <div className="text-[11px] text-muted-foreground truncate">
                          {c.phone || 'Sin teléfono'}
                          {st ? ` · ${st.points} pts (${st.label})` : ''}
                        </div>
                      </div>
                      {optOut && <Badge variant="secondary" className="text-[10px]">Opt-out</Badge>}
                      {!optOut && noPhone && <Badge variant="secondary" className="text-[10px]">Sin tel.</Badge>}
                      {r?.status === 'sending' && <Loader2 className="h-3.5 w-3.5 animate-spin text-primary shrink-0" />}
                      {r?.status === 'sent' && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />}
                      {r?.status === 'skipped' && (
                        <span title={r.error} className="inline-flex items-center gap-1 text-amber-600 shrink-0">
                          <AlertCircle className="h-3.5 w-3.5" /> Omitido
                        </span>
                      )}
                      {r?.status === 'failed' && (
                        <span title={r.error} className="inline-flex items-center gap-1 text-destructive shrink-0">
                          <XCircle className="h-3.5 w-3.5" /> Error
                        </span>
                      )}
                    </label>
                  );
                })
              )}
            </div>
          </div>

          {/* Barra de progreso */}
          {(sending || totalToSend > 0) && (
            <div className="space-y-1.5 rounded-lg border p-3 bg-secondary/30">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium">
                  {sending ? `Enviando ${currentIndex} de ${totalToSend} (pausa 2.5 s)...` : `Completado (${currentIndex}/${totalToSend})`}
                </span>
                <span className="font-mono text-muted-foreground">
                  ✓ {counts.sent} · ⊘ {counts.skipped} · ✕ {counts.failed}
                </span>
              </div>
              <Progress value={progressPct} className="h-2" />
            </div>
          )}
        </div>

        <DialogFooter className="px-6 py-4 border-t bg-background flex-shrink-0">
          {sending ? (
            <Button type="button" variant="destructive" onClick={handleStop}>
              <Square className="h-4 w-4 mr-1.5" /> Detener envío
            </Button>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cerrar
              </Button>
              <Button
                type="button"
                disabled={selectedCustomers.length === 0}
                onClick={handleStartBatch}
              >
                <Send className="h-4 w-4 mr-1.5" />
                Enviar a {selectedCustomers.length} cliente{selectedCustomers.length === 1 ? '' : 's'}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
