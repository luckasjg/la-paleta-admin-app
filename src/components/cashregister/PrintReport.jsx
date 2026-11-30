import React from 'react';
import moment from 'moment';
import { isCreditSale, creditSummary } from '@/lib/creditSales';
import { fmtUsd, fmtBs, signed } from '@/lib/cashCurrencyBreakdown';
import { usePaymentMethods } from '@/lib/usePaymentMethods';
import { buildPaymentLabelMap, formatPaymentLabel, computeClosingMethodAudit } from '@/lib/closingAudit';

const refundMoney = (r) => (r.currency === 'VES'
  ? `Bs. ${(r.amount_native || 0).toFixed(2)}`
  : `$${(r.amount_native || 0).toFixed(2)}`);

export default function PrintReport({ date, shift, operator, sales: rawSales = [], abonos = [], supplies = [], register = null, refunds = [] }) {
  const { methods: paymentMethods } = usePaymentMethods();
  const labelMap = buildPaymentLabelMap(paymentMethods);

  // Excluir ventas anuladas de todos los totales del reporte impreso
  const sales = rawSales.filter(s => s.status !== 'voided');
  const credit = creditSummary(sales);
  const total = sales.filter(v => !isCreditSale(v)).reduce((s, v) => s + (v.total || 0), 0);
  const audit = computeClosingMethodAudit(sales, abonos);
  const cashTotal = audit.cashInTotal;
  const digitalTotal = audit.digitalTotal;

  const courtesyCount = sales.reduce((acc, s) =>
    acc + (s.items || []).filter(i => i.is_courtesy).reduce((a, i) => a + (i.quantity || 1), 0), 0);

  const utensilCount = {};
  sales.forEach(s => {
    (s.items || []).forEach(i => {
      if (i.utensil_supply_id) {
        const sup = supplies.find(x => x.id === i.utensil_supply_id);
        const name = sup?.name || 'Utensilio';
        utensilCount[name] = (utensilCount[name] || 0) + (i.quantity || 1);
      }
    });
  });

  const shiftLabel = shift === 'manana' ? 'Mañana' : shift === 'tarde' ? 'Tarde' : shift === 'noche' ? 'Noche' : '—';

  return (
    <div id="print-report" className="hidden print:block">
      <div style={{ textAlign: 'center', marginBottom: 12 }}>
        <h1 style={{ fontSize: 16, fontWeight: 'bold', margin: 0 }}>REPORTE DE CIERRE DE CAJA</h1>
        <p style={{ margin: '4px 0' }}>
          {moment(date).format('DD/MM/YYYY')} — Turno: {shiftLabel}
        </p>
        <p style={{ margin: 0, fontSize: 11 }}>Cajero al cierre: {operator || '—'}</p>
        <p style={{ margin: 0, fontSize: 11 }}>Impreso: {moment().format('DD/MM/YYYY HH:mm')}</p>
        <hr style={{ borderTop: '1px dashed black', margin: '8px 0' }} />
      </div>

      {/* Historial de cambios de cajero / turno, extraído de register.notes
          (líneas con prefijo "[fecha hora] Cambio:"). Sólo se imprime si hay
          al menos una entrada registrada durante la sesión. */}
      {(() => {
        const rawNotes = register?.notes || '';
        const changeLines = rawNotes
          .split('\n')
          .map(l => l.trim())
          .filter(l => /^\[.+?\]\s*Cambio:/i.test(l));
        if (changeLines.length === 0) return null;
        return (
          <div style={{ marginBottom: 10 }}>
            <h2 style={{ fontSize: 13, fontWeight: 'bold', margin: '8px 0' }}>
              HISTORIAL DE CAJEROS / TURNOS
            </h2>
            {changeLines.map((l, i) => (
              <p key={i} style={{ margin: '2px 0', fontSize: 11 }}>{l}</p>
            ))}
            <hr style={{ borderTop: '1px dashed black', margin: '8px 0' }} />
          </div>
        );
      })()}

      <div style={{ marginBottom: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>Total Ventas:</span><span><strong>${total.toFixed(2)}</strong></span>
        </div>
        {audit.abonosTotal > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Abonos CxC ({abonos.length}):</span><span><strong>${audit.abonosTotal.toFixed(2)}</strong></span>
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>Nº Transacciones:</span><span>{sales.length}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>Efectivo (sistema):</span><span>${(register?.system_cash ?? cashTotal).toFixed(2)}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>Digital:</span><span>${digitalTotal.toFixed(2)}</span>
        </div>
        {credit.count > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Crédito (pendiente de cobro):</span><span>${credit.total.toFixed(2)} ({credit.count})</span>
          </div>
        )}
        {register && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Efectivo Declarado:</span><span>${(register.declared_cash || 0).toFixed(2)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Diferencia total:</span>
              <span>{(register.difference || 0) > 0 ? '+' : ''}${(register.difference || 0).toFixed(2)}</span>
            </div>
            {register.system_cash_usd != null && (
              <>
                <hr style={{ borderTop: '1px dashed black', margin: '6px 0' }} />
                <p style={{ margin: '2px 0', fontWeight: 'bold' }}>POR MONEDA (esperado / contado / dif.)</p>
                {[
                  ['Efectivo USD', fmtUsd(register.system_cash_usd), fmtUsd(register.declared_cash_usd), signed(register.difference_usd || 0, fmtUsd)],
                  ['Efectivo Bs', fmtBs(register.system_cash_ves), fmtBs(register.declared_cash_ves), signed(register.difference_ves || 0, fmtBs)],
                ].map(([l, e, d, df]) => (
                  <div key={l} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                    <span>{l}</span><span>{e} / {d} / {df}</span>
                  </div>
                ))}
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Bs digital:</span><span>{fmtBs(register.digital_ves)}</span></div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>USD digital:</span><span>{fmtUsd(register.digital_usd)}</span></div>
              </>
            )}
          </>
        )}
      </div>

      <hr style={{ borderTop: '1px dashed black', margin: '8px 0' }} />

      <h2 style={{ fontSize: 13, fontWeight: 'bold', margin: '8px 0' }}>
        VENTAS POR MÉTODO{audit.abonosTotal > 0 ? ' (INCLUYE ABONOS CXC)' : ''}
      </h2>
      {audit.entries.map((e) => (
        <div key={e.method} style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>{formatPaymentLabel(e.method, labelMap)}:</span><span>${e.totalAmount.toFixed(2)}</span>
        </div>
      ))}

      {abonos.length > 0 && (
        <>
          <hr style={{ borderTop: '1px dashed black', margin: '8px 0' }} />
          <h2 style={{ fontSize: 13, fontWeight: 'bold', margin: '8px 0' }}>
            ABONOS A CUENTAS POR COBRAR ({abonos.length})
          </h2>
          {abonos.map((a, i) => (
            <div key={a.id || i} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, marginBottom: 3 }}>
              <span>
                {moment(a.payment_date || a.created_date).format('HH:mm')} — {a.customer_name || 'Cliente'} ({formatPaymentLabel(a.method, labelMap)})
              </span>
              <span>${(a.amount_usd_equivalent || 0).toFixed(2)}</span>
            </div>
          ))}
          <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 'bold', marginTop: 4 }}>
            <span>Total Abonos CxC:</span><span>${audit.abonosTotal.toFixed(2)}</span>
          </div>
        </>
      )}

      {courtesyCount > 0 && (
        <>
          <hr style={{ borderTop: '1px dashed black', margin: '8px 0' }} />
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Total Cortesías (ítems):</span><span>{courtesyCount}</span>
          </div>
        </>
      )}

      {Object.keys(utensilCount).length > 0 && (
        <>
          <hr style={{ borderTop: '1px dashed black', margin: '8px 0' }} />
          <h2 style={{ fontSize: 13, fontWeight: 'bold', margin: '8px 0' }}>INSUMOS DESCONTADOS</h2>
          {Object.entries(utensilCount).map(([name, qty]) => (
            <div key={name} style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>{name}:</span><span>{qty}</span>
            </div>
          ))}
        </>
      )}

      {refunds.length > 0 && (
        <>
          <hr style={{ borderTop: '1px dashed black', margin: '8px 0' }} />
          <h2 style={{ fontSize: 13, fontWeight: 'bold', margin: '8px 0' }}>
            DEVOLUCIONES (PAGO MÓVIL / TRANSFERENCIA)
          </h2>
          {refunds.map((r, i) => (
            <div key={r.id || i} className="sale-row" style={{ marginBottom: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 'bold' }}>
                <span>
                  {moment(r.created_date).format('HH:mm')} — {r.method === 'transferencia' ? 'Transferencia' : 'Pago Móvil'}
                  {' '}[{r.status === 'pagada' ? 'PAGADA' : 'PENDIENTE'}]
                </span>
                <span>{refundMoney(r)}</span>
              </div>
              <div style={{ marginLeft: 10, fontSize: 11 }}>
                <div>Cliente: {r.customer_data?.titular || '—'} · CI {r.customer_data?.cedula || '—'}</div>
                <div>{r.customer_data?.banco || '—'} · {r.customer_data?.numero_cuenta || '—'} · {r.customer_data?.telefono || '—'}</div>
                <div>Sale de: {r.wallet_name || '—'} · ≈ ${(r.amount_usd_equivalent || 0).toFixed(2)}</div>
                {r.reference && <div>Motivo: {r.reference}</div>}
                {r.status === 'pagada' && (
                  <div>
                    Confirmada por {r.confirmed_by_name || '—'}
                    {r.confirmed_at ? ` el ${moment(r.confirmed_at).format('DD/MM HH:mm')}` : ''}
                    {r.confirmation_reference ? ` · Op. ${r.confirmation_reference}` : ''}
                  </div>
                )}
              </div>
            </div>
          ))}
          <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 'bold' }}>
            <span>Total devoluciones:</span>
            <span>${refunds.reduce((s, r) => s + (r.amount_usd_equivalent || 0), 0).toFixed(2)}</span>
          </div>
        </>
      )}

      <hr style={{ borderTop: '1px dashed black', margin: '8px 0' }} />

      <h2 style={{ fontSize: 13, fontWeight: 'bold', margin: '8px 0' }}>DETALLE DE VENTAS</h2>
      {sales.length === 0 && <p style={{ fontStyle: 'italic' }}>Sin ventas registradas.</p>}
      {sales.map((sale, si) => (
        <div key={sale.id || si} className="sale-row" style={{ marginBottom: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 'bold' }}>
            <span>#{si + 1} {moment(sale.sale_date).format('HH:mm')} — {isCreditSale(sale) ? '[CRÉDITO] ' : ''}{formatPaymentLabel(sale.payment_method, labelMap)}</span>
            <span>${sale.total?.toFixed(2)}</span>
          </div>
          {(sale.items || []).map((item, ii) => {
            const utensil = item.utensil_supply_id ? supplies.find(s => s.id === item.utensil_supply_id) : null;
            return (
              <div key={ii} style={{ marginLeft: 10, display: 'flex', justifyContent: 'space-between', fontSize: 11 }}>
                <span>
                  {item.is_courtesy ? '[CORTESÍA] ' : ''}{item.quantity}x {item.product_name}
                  {item.flavor ? ` (${item.flavor})` : ''}
                  {utensil ? ` + ${utensil.name}` : ''}
                </span>
                <span>{item.is_courtesy ? '$0.00' : `$${item.subtotal?.toFixed(2)}`}</span>
              </div>
            );
          })}
        </div>
      ))}

      <hr style={{ borderTop: '1px dashed black', margin: '8px 0' }} />
      <p style={{ textAlign: 'center', fontSize: 10 }}>Fin del reporte</p>
    </div>
  );
}