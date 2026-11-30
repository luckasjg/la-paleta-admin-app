import React, { useState, useMemo, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import ClosingSaleRow from '@/components/cashregister/ClosingSaleRow';
import { Card } from '@/components/ui/card';
import moment from 'moment';
import { isCreditSale, creditSummary } from '@/lib/creditSales';
import CurrencyBreakdownTable from '@/components/cashregister/CurrencyBreakdownTable';
import { computeCurrencyBreakdown, fmtBs, vesToUsd } from '@/lib/cashCurrencyBreakdown';
import { usePaymentMethods } from '@/lib/usePaymentMethods';
import { useExchangeRate } from '@/lib/useExchangeRate';
import { saleCashChangeUsd } from '@/lib/changeTramos';
import {
  buildPaymentLabelMap,
  formatPaymentLabel,
  computeClosingMethodAudit,
  saleMatchesMethodFilter,
  abonoMatchesMethodFilter,
  getSaleAmountForFilter,
} from '@/lib/closingAudit';

/**
 * Read-only view of a past CashRegister closing with all related sales,
 * interactive payment-method filtering, and Accounts Receivable payments (Abonos CxC).
 */
export default function ClosingDetailDialog({ register, sales = [], abonos = [], open, onOpenChange }) {
  const [selectedMethod, setSelectedMethod] = useState('all');
  const { methods: paymentMethods } = usePaymentMethods();
  const { rate: currentRate } = useExchangeRate();

  useEffect(() => {
    setSelectedMethod('all');
  }, [register?.id, open]);

  // Cargar las cuentas por cobrar referenciadas por los abonos del cierre para mostrar el crédito/venta origen
  const receivableIds = useMemo(() => {
    const ids = new Set();
    (abonos || []).forEach(a => {
      (a.allocations || []).forEach(al => {
        if (al?.receivable_id) ids.add(al.receivable_id);
      });
    });
    return [...ids];
  }, [abonos]);

  const { data: receivables = [] } = useQuery({
    queryKey: ['closing_receivables', receivableIds.join(',')],
    queryFn: async () => {
      const res = await base44.entities.AccountReceivable.filter({ id: { $in: receivableIds } });
      return Array.isArray(res) ? res : (res?.items || []);
    },
    enabled: Boolean(open && register && receivableIds.length > 0),
  });

  const receivableById = useMemo(() => {
    const map = {};
    receivables.forEach(r => { map[r.id] = r; });
    return map;
  }, [receivables]);

  const labelMap = useMemo(() => buildPaymentLabelMap(paymentMethods), [paymentMethods]);

  const validSales = useMemo(() => sales.filter(s => s.status !== 'voided'), [sales]);
  const credit = useMemo(() => creditSummary(validSales), [validSales]);
  const audit = useMemo(() => computeClosingMethodAudit(sales, abonos), [sales, abonos]);

  // Tasa de cambio representativa del turno (para convertir Bs a USD en arqueo histórico)
  const effectiveRate = useMemo(() => {
    const fromSale = validSales.find(s => (s.exchange_rate_eur_ves || s.exchange_rate) > 0);
    if (fromSale) return fromSale.exchange_rate_eur_ves || fromSale.exchange_rate;
    const fromAbono = (abonos || []).find(a => (a.exchange_rate || 0) > 0);
    if (fromAbono) return fromAbono.exchange_rate;
    return currentRate || 0;
  }, [validSales, abonos, currentRate]);

  if (!register) return null;

  // Ventas cobradas (excluye anuladas, crédito pendiente y abonos CxC)
  const salesCollectedTotal = validSales
    .filter(v => !isCreditSale(v))
    .reduce((sum, v) => sum + (v.total || 0), 0);

  const hasDetailData = validSales.length > 0 || abonos.length > 0;
  const openingUsd = (register.opening_cash_usd || 0) + vesToUsd(register.opening_cash_ves || 0, effectiveRate);
  const cashChangeUsd = validSales.reduce((sum, s) => sum + saleCashChangeUsd(s), 0);

  // Efectivo Sistema y Digital cuadran exactamente con: Ventas cobradas + Abonos CxC (+ fondo - vueltos efectivo)
  const displayTotalSales = validSales.length > 0 ? salesCollectedTotal : (register.total_sales || 0);
  const displaySystemCash = hasDetailData
    ? (openingUsd + audit.cashInTotal - cashChangeUsd)
    : (register.system_cash || 0);
  const displaySystemDigital = hasDetailData
    ? audit.digitalTotal
    : (register.system_digital || 0);

  // Arqueo por moneda recalculado con Ventas cobradas + Abonos CxC
  const computedBreakdown = computeCurrencyBreakdown({
    register,
    sales: validSales,
    abonos,
    eurVes: effectiveRate,
    paymentMethods,
  });

  const showCurrencyBreakdown = hasDetailData || register.system_cash_usd != null;
  const breakdownForTable = hasDetailData
    ? {
        cashUsd: computedBreakdown.cashUsd,
        cashVes: computedBreakdown.cashVes,
        digitalUsd: computedBreakdown.digitalUsd,
        digitalVes: computedBreakdown.digitalVes,
        digitalVesUsd: computedBreakdown.digitalVesUsd,
        declaredUsd: register.declared_cash_usd,
        declaredVes: register.declared_cash_ves,
      }
    : {
        cashUsd: register.system_cash_usd,
        cashVes: register.system_cash_ves,
        digitalUsd: register.digital_usd,
        digitalVes: register.digital_ves,
        declaredUsd: register.declared_cash_usd,
        declaredVes: register.declared_cash_ves,
      };

  const hasDeclared = register.declared_cash_usd != null || register.declared_cash_ves != null;
  const diffsForTable = hasDeclared
    ? (() => {
        const dUsd = (register.declared_cash_usd || 0) - (breakdownForTable.cashUsd || 0);
        const dVes = (register.declared_cash_ves || 0) - (breakdownForTable.cashVes || 0);
        return {
          usd: dUsd,
          ves: dVes,
          total: dUsd + vesToUsd(dVes, effectiveRate),
        };
      })()
    : {
        usd: register.difference_usd || 0,
        ves: register.difference_ves || 0,
        total: register.difference || 0,
      };

  const displayDiff = hasDeclared && hasDetailData ? diffsForTable.total : (register.difference || 0);

  // Filtrado interactivo de ventas y abonos
  const filteredSales = sales.filter(s => saleMatchesMethodFilter(s, selectedMethod));
  const filteredAbonos = (abonos || []).filter(a => abonoMatchesMethodFilter(a, selectedMethod));
  const filteredSalesSubtotal = filteredSales
    .filter(s => s.status !== 'voided')
    .reduce((sum, s) => sum + getSaleAmountForFilter(s, selectedMethod), 0);
  const filteredAbonosSubtotal = filteredAbonos
    .reduce((sum, a) => sum + (a.amount_usd_equivalent || 0), 0);
  const filteredOpsCount =
    filteredSales.filter(s => s.status !== 'voided').length + filteredAbonos.length;

  const toggleMethod = (method) => {
    setSelectedMethod(prev => (prev === method ? 'all' : method));
  };

  // Ordenar métodos: efectivo primero, luego digitales, luego crédito/cortesía
  const orderedMethodEntries = [...audit.entries].sort((a, b) => {
    const rank = (e) => (e.isCash ? 0 : e.isCredit ? 2 : e.isCourtesy ? 3 : 1);
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    return b.totalAmount - a.totalAmount;
  });

  const shiftLabel = register.shift === 'manana' ? 'Mañana' : register.shift === 'tarde' ? 'Tarde' : 'Noche';
  const totalCollectedAll = displayTotalSales + audit.abonosTotal;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            Cierre de Caja — {moment(register.date).format('DD/MM/YYYY')} ({shiftLabel})
          </DialogTitle>
          {(register.opened_at || register.closed_at) && (
            <p className="text-xs text-muted-foreground">
              Turno: {register.opened_at ? moment(register.opened_at).format('DD/MM HH:mm') : '—'}
              {' → '}
              {register.closed_at ? moment(register.closed_at).format('DD/MM HH:mm') : 'Abierto'}
            </p>
          )}
        </DialogHeader>

        <div className="space-y-4">
          {/* Resumen superior */}
          <Card className="p-4 bg-secondary/40">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
              <div>
                <div className="text-xs text-muted-foreground">Total Ventas</div>
                <div className="font-bold text-lg">${displayTotalSales.toFixed(2)}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Abonos CxC</div>
                <div className={`font-semibold text-base ${audit.abonosTotal > 0 ? 'text-emerald-700' : 'text-muted-foreground'}`}>
                  ${audit.abonosTotal.toFixed(2)}
                  {abonos.length > 0 && <span className="text-xs font-normal ml-1">({abonos.length})</span>}
                </div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Transacciones</div>
                <div className="font-semibold">{validSales.length || register.sales_count || 0}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Efectivo Sistema</div>
                <div className="font-semibold">${displaySystemCash.toFixed(2)}</div>
                {(openingUsd > 0 || cashChangeUsd > 0) && (
                  <div className="text-[10px] text-muted-foreground font-mono">
                    {openingUsd > 0 ? `fondo +$${openingUsd.toFixed(2)}` : ''}
                    {openingUsd > 0 && cashChangeUsd > 0 ? ' · ' : ''}
                    {cashChangeUsd > 0 ? `vueltos −$${cashChangeUsd.toFixed(2)}` : ''}
                  </div>
                )}
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Digital</div>
                <div className="font-semibold">${displaySystemDigital.toFixed(2)}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Efectivo Declarado</div>
                <div className="font-semibold">${(register.declared_cash || 0).toFixed(2)}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Diferencia</div>
                <div className={`font-semibold ${displayDiff < -0.005 ? 'text-destructive' : displayDiff > 0.005 ? 'text-yellow-600' : 'text-green-700'}`}>
                  {displayDiff > 0.005 ? '+' : ''}${displayDiff.toFixed(2)}
                </div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Cajero</div>
                <div className="font-semibold truncate">{register.staff_name || register.operator || '—'}</div>
              </div>
              {credit.count > 0 && (
                <div>
                  <div className="text-xs text-muted-foreground">Crédito pendiente</div>
                  <div className="font-semibold text-amber-700">${credit.total.toFixed(2)} ({credit.count})</div>
                </div>
              )}
              <div>
                <div className="text-xs text-muted-foreground">Estado</div>
                <Badge>{register.status === 'cerrada' ? 'Cerrado' : 'Abierto'}</Badge>
              </div>
            </div>

            {showCurrencyBreakdown && (
              <div className="mt-3 pt-3 border-t">
                <div className="text-xs font-semibold text-muted-foreground mb-1">
                  Desglose por moneda (esperado · contado){audit.abonosTotal > 0 ? ' — incluye Abonos CxC' : ''}
                </div>
                <CurrencyBreakdownTable b={breakdownForTable} diffs={diffsForTable} />
              </div>
            )}

            {register.notes && (
              <div className="mt-3 pt-3 border-t text-xs">
                <span className="text-muted-foreground">Observaciones: </span>{register.notes}
              </div>
            )}
          </Card>

          {/* Filtro interactivo: Ventas y cobros por método */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="font-semibold text-sm">
                Ventas por método
                {audit.abonosTotal > 0 && (
                  <span className="text-xs font-normal text-muted-foreground ml-1.5">
                    (incluye Abonos CxC en cada método)
                  </span>
                )}
              </h3>
              {selectedMethod !== 'all' && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs px-2"
                  onClick={() => setSelectedMethod('all')}
                >
                  Ver todos
                </Button>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSelectedMethod('all')}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  selectedMethod === 'all'
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-secondary/60 text-foreground border-border hover:bg-secondary'
                }`}
              >
                <span>Todos</span>
                <span className="font-mono opacity-80">
                  ({validSales.length + abonos.length})
                </span>
              </button>

              {orderedMethodEntries.map(entry => {
                const active = selectedMethod === entry.method;
                const opCount = entry.salesCount + entry.abonosCount;
                return (
                  <button
                    key={entry.method}
                    type="button"
                    onClick={() => toggleMethod(entry.method)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-primary text-primary-foreground border-primary'
                        : entry.isCredit
                          ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                          : 'bg-secondary/60 text-foreground border-border hover:bg-secondary'
                    }`}
                    title={
                      entry.abonosCount > 0
                        ? `Ventas: $${entry.salesAmount.toFixed(2)} (${entry.salesCount}) + Abonos CxC: $${entry.abonosAmount.toFixed(2)} (${entry.abonosCount})`
                        : `${opCount} operación(es)`
                    }
                  >
                    <span>{formatPaymentLabel(entry.method, labelMap)}:</span>
                    <span className="font-mono font-semibold">${entry.totalAmount.toFixed(2)}</span>
                    {entry.abonosCount > 0 && (
                      <span className={`text-[10px] ${active ? 'opacity-90' : 'text-emerald-700'}`}>
                        +CxC
                      </span>
                    )}
                  </button>
                );
              })}

              {audit.mixed.count > 0 && (
                <button
                  type="button"
                  onClick={() => toggleMethod('mixto')}
                  className={`inline-flex items-center gap-1.5 rounded-full border border-dashed px-3 py-1 text-xs font-medium transition-colors ${
                    selectedMethod === 'mixto'
                      ? 'bg-primary text-primary-foreground border-primary border-solid'
                      : 'bg-background text-foreground border-border hover:bg-secondary/60'
                  }`}
                  title="Filtra las ventas pagadas combinando 2 o más métodos (sus montos ya están distribuidos en cada método individual)"
                >
                  <span>Mixto ({audit.mixed.count}):</span>
                  <span className="font-mono font-semibold">${audit.mixed.total.toFixed(2)}</span>
                </button>
              )}

              {orderedMethodEntries.length === 0 && (
                <span className="text-xs text-muted-foreground">Sin movimientos asociados a este cierre.</span>
              )}
            </div>

            {selectedMethod !== 'all' && (
              <div className="rounded-lg border bg-primary/5 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-muted-foreground">Filtro activo:</span>
                  <Badge variant="default" className="text-xs">
                    {formatPaymentLabel(selectedMethod, labelMap)}
                  </Badge>
                  <span className="text-muted-foreground">
                    {filteredOpsCount} operación{filteredOpsCount === 1 ? '' : 'es'}
                    {filteredAbonos.length > 0 && ` (${filteredSales.filter(s => s.status !== 'voided').length} ventas · ${filteredAbonos.length} abonos CxC)`}
                  </span>
                </div>
                <div className="font-mono font-semibold text-sm">
                  Subtotal: ${(filteredSalesSubtotal + filteredAbonosSubtotal).toFixed(2)}
                </div>
              </div>
            )}
          </div>

          {/* Ventas del cierre */}
          <div>
            <h3 className="font-semibold text-sm mb-2">
              Ventas del cierre ({filteredSales.length}
              {selectedMethod !== 'all' ? ` de ${sales.length}` : ''})
            </h3>
            {filteredSales.length === 0 ? (
              <p className="text-center py-4 text-muted-foreground text-sm border rounded-lg">
                {selectedMethod === 'all'
                  ? 'Sin ventas asociadas a este cierre.'
                  : `No hay ventas pagadas con ${formatPaymentLabel(selectedMethod, labelMap)} en este cierre.`}
              </p>
            ) : (
              <div className="space-y-2">
                {filteredSales.map(s => (
                  <ClosingSaleRow
                    key={s.id}
                    sale={s}
                    labels={labelMap}
                    activeMethod={selectedMethod}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Abonos a Cuentas por Cobrar recibidos en el turno */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-semibold text-sm">
                Abonos a Cuentas por Cobrar ({filteredAbonos.length}
                {selectedMethod !== 'all' && abonos.length !== filteredAbonos.length ? ` de ${abonos.length}` : ''})
              </h3>
              {filteredAbonos.length > 0 && (
                <span className="text-xs font-mono font-semibold text-emerald-700">
                  Total: ${filteredAbonosSubtotal.toFixed(2)}
                </span>
              )}
            </div>

            {filteredAbonos.length === 0 ? (
              <p className="text-center py-3 text-muted-foreground text-xs border rounded-lg">
                {abonos.length === 0
                  ? 'Sin abonos a cuentas por cobrar recibidos en este turno.'
                  : `Sin abonos recibidos por ${formatPaymentLabel(selectedMethod, labelMap)}.`}
              </p>
            ) : (
              <div className="space-y-2">
                {filteredAbonos.map(a => {
                  const allocs = Array.isArray(a.allocations) ? a.allocations : [];
                  return (
                    <div
                      key={a.id}
                      className="border rounded-lg p-3 bg-emerald-50/40 border-emerald-200/70 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-xs text-muted-foreground shrink-0">
                            {moment(a.payment_date || a.created_date).format('HH:mm')}
                          </span>
                          <span className="font-medium truncate">{a.customer_name || 'Cliente'}</span>
                          <Badge variant="secondary" className="text-[11px] shrink-0">
                            {formatPaymentLabel(a.method, labelMap)}
                          </Badge>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="font-mono font-semibold text-emerald-700">
                            ${(a.amount_usd_equivalent || 0).toFixed(2)}
                          </span>
                          {a.currency === 'VES' && (a.amount_native || 0) > 0 && (
                            <span className="block font-mono text-[10px] text-muted-foreground">
                              {fmtBs(a.amount_native)}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="text-xs text-muted-foreground space-y-0.5 pl-11">
                        {allocs.length > 0 ? (
                          allocs.map((al, idx) => {
                            const rec = receivableById[al.receivable_id];
                            const originLabel = rec
                              ? (rec.origin === 'historica'
                                  ? `Deuda histórica (${rec.sale_date ? moment(rec.sale_date).format('DD/MM/YY') : 'sin fecha'})`
                                  : `Crédito venta ${rec.sale_date ? moment(rec.sale_date).format('DD/MM/YY HH:mm') : ''}${rec.sale_id ? ` · #${rec.sale_id.slice(-5)}` : ''}`)
                              : `Crédito #${(al.receivable_id || '').slice(-6)}`;
                            return (
                              <div key={idx} className="flex items-center justify-between gap-2">
                                <span className="truncate">↳ {originLabel}</span>
                                <span className="font-mono shrink-0">aplicado ${(al.amount_usd || 0).toFixed(2)}</span>
                              </div>
                            );
                          })
                        ) : (
                          <div>↳ Abono directo a cuenta por cobrar</div>
                        )}
                        {a.notes && <div className="italic">Nota: {a.notes}</div>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Totales finales y cuadre */}
          <div className="pt-3 border-t space-y-1.5 text-sm">
            <div className="flex justify-between items-center">
              <span className="text-muted-foreground">Ventas cobradas del turno:</span>
              <span className="font-mono font-semibold">${displayTotalSales.toFixed(2)}</span>
            </div>
            {audit.abonosTotal > 0 && (
              <div className="flex justify-between items-center text-emerald-700">
                <span>Abonos a Cuentas por Cobrar ({abonos.length}):</span>
                <span className="font-mono font-semibold">+${audit.abonosTotal.toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-between items-center pt-1.5 border-t">
              <span className="font-medium">
                {audit.abonosTotal > 0 ? 'Total recaudado (Ventas + Abonos CxC):' : 'Total recalculado de ventas cobradas:'}
              </span>
              <span className="font-bold font-mono text-lg">${totalCollectedAll.toFixed(2)}</span>
            </div>
            {hasDetailData && (
              <div className="flex justify-between items-center text-xs text-muted-foreground font-mono">
                <span>Suma métodos efectivo + digital:</span>
                <span>
                  Efec. ${audit.cashInTotal.toFixed(2)} + Dig. ${audit.digitalTotal.toFixed(2)} = ${(audit.cashInTotal + audit.digitalTotal).toFixed(2)}
                </span>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
