import React, { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { DollarSign, AlertTriangle, CheckCircle, Printer, Eye, RefreshCw, UserCog, Wallet } from 'lucide-react';
import EditOpeningFundDialog from '@/components/cashregister/EditOpeningFundDialog';
import PageHeader from '@/components/shared/PageHeader';
import StatCard from '@/components/shared/StatCard';
import { toast } from 'sonner';
import moment from 'moment';
import { useRole } from '@/lib/useRole';
import SaleDetailDialog from '@/components/cashregister/SaleDetailDialog';
import PrintReport from '@/components/cashregister/PrintReport';
import IceCreamAudit from '@/components/cashregister/IceCreamAudit';
import ClosingDetailDialog from '@/components/cashregister/ClosingDetailDialog';
import VoidSaleButton from '@/components/cashregister/VoidSaleButton';
import StaffChangeDialog from '@/components/cashregister/StaffChangeDialog';
import PaymentMethodBadge from '@/components/cashregister/PaymentMethodBadge';
import { Ban } from 'lucide-react';
import { consolidateWallet as consolidateWalletFn } from '@/lib/consolidationHelpers';
import { useExchangeRate, EUR_PER_USD } from '@/lib/useExchangeRate';
import { saleCashChangeUsd } from '@/lib/changeTramos';
import WalletResetPreview from '@/components/cashregister/WalletResetPreview';
import { getActiveSession, clearActiveSession } from '@/lib/cashSession';
import { getPendingAuditRegisters } from '@/lib/pendingAudits';
import PendingAuditsBanner from '@/components/cashregister/PendingAuditsBanner';
import PendingDispatchWarning, { usePendingDispatchForRegister } from '@/components/cashregister/PendingDispatchWarning';
import RefundsSessionCard from '@/components/cashregister/RefundsSessionCard';
import AbonosSessionCard from '@/components/cashregister/AbonosSessionCard';
import { isCreditSale, creditSummary } from '@/lib/creditSales';
import { getAbonosForRegister, isCashMethod } from '@/lib/closingAudit';
import { usePaymentMethods } from '@/lib/usePaymentMethods';
import CashDrawerCard from '@/components/cashregister/CashDrawerCard';
import { buildCashDrawerMovements, digitalChangeUsd } from '@/lib/cashDrawerMovements';
import { computeCurrencyBreakdown, vesToUsd } from '@/lib/cashCurrencyBreakdown';
import CurrencyBreakdownTable from '@/components/cashregister/CurrencyBreakdownTable';
import HistoricalSaleButton from '@/components/cashregister/HistoricalSaleButton';
import { useRegisterSales, fetchSalesForRegister } from '@/lib/registerSales';
import { printWithName } from '@/lib/reportFileName';

export default function CashRegister() {
  const { isAdmin } = useRole();
  const [closeDialog, setCloseDialog] = useState(false);
  const [confirmPendingDispatch, setConfirmPendingDispatch] = useState(false);
  const [staffChangeOpen, setStaffChangeOpen] = useState(false);
  const [fundOpen, setFundOpen] = useState(false);
  const [declaredCash, setDeclaredCash] = useState(0);
  const [declaredVes, setDeclaredVes] = useState(0);
  const [shift, setShift] = useState('manana');
  const [notes, setNotes] = useState('');
  const [selectedSale, setSelectedSale] = useState(null);
  const [viewingRegister, setViewingRegister] = useState(null);
  const [printContext, setPrintContext] = useState(null);
  const [auditingRegister, setAuditingRegister] = useState(null);
  const qc = useQueryClient();
  const { rate } = useExchangeRate();
  const { methods: paymentMethods } = usePaymentMethods();

  const { data: registers = [] } = useQuery({
    queryKey: ['cash_registers'],
    queryFn: () => base44.entities.CashRegister.list('-created_date', 100),
  });

  // Historial de cierres: sólo los del mes seleccionado
  const [historyMonth, setHistoryMonth] = useState(moment().format('YYYY-MM'));
  const { data: historyRegisters = [], isLoading: loadingHistory } = useQuery({
    queryKey: ['cash_registers', 'month', historyMonth],
    queryFn: () => base44.entities.CashRegister.filter({
      status: 'cerrada',
      date: {
        $gte: moment(historyMonth, 'YYYY-MM').startOf('month').format('YYYY-MM-DD'),
        $lte: moment(historyMonth, 'YYYY-MM').endOf('month').format('YYYY-MM-DD'),
      },
    }, '-created_date', 500),
    enabled: isAdmin,
  });

  const { data: supplies = [] } = useQuery({
    queryKey: ['supplies'],
    queryFn: () => base44.entities.Supply.list(),
  });

  const { data: trays = [] } = useQuery({
    queryKey: ['trays', 'active'],
    queryFn: () => base44.entities.Tray.filter({ status: 'activa' }, '-created_date', 1000),
  });

  const { data: recipes = [] } = useQuery({
    queryKey: ['recipes'],
    queryFn: () => base44.entities.Recipe.list(),
  });

  const { data: audits = [] } = useQuery({
    queryKey: ['ice_cream_audits'],
    queryFn: () => base44.entities.IceCreamAudit.list('-created_date', 200),
  });

  // Devoluciones por pago móvil/transferencia — se concilian en el reporte de caja.
  const { data: refunds = [] } = useQuery({
    queryKey: ['refund_requests'],
    queryFn: () => base44.entities.RefundRequest.list('-created_date', 500),
  });

  // Abonos de cuentas por cobrar — ingresan a la caja del turno.
  const { data: abonos = [] } = useQuery({
    queryKey: ['receivable_payments'],
    queryFn: async () => (await base44.entities.ReceivablePayment.filter({}, { sort: '-payment_date', limit: 500 })).items,
  });

  const { data: me } = useQuery({
    queryKey: ['me'],
    queryFn: () => base44.auth.me().catch(() => null),
  });

  const activeTrays = trays.filter(t => t.status === 'activa');

  const today = moment().format('YYYY-MM-DD');

  // Cierres del día actual, ordenados por fecha de creación ascendente
  const todayRegisters = useMemo(
    () => registers
      .filter(r => r.date === today && r.status === 'cerrada')
      .sort((a, b) => moment(a.created_date).valueOf() - moment(b.created_date).valueOf()),
    [registers, today]
  );

  // Marca de tiempo del último cierre del día (si hay)
  const lastCloseTime = useMemo(() => {
    if (todayRegisters.length === 0) return null;
    const last = todayRegisters[todayRegisters.length - 1];
    return last.created_date ? moment(last.created_date) : null;
  }, [todayRegisters]);

  // Sesión de caja activa: la FUENTE DE VERDAD es el backend (registers con
  // status='abierta'), no el localStorage. Así, aunque se pierda el localStorage
  // por caída de conexión o cambio de dispositivo, el cierre siempre actualiza
  // la sesión real abierta en lugar de crear una nueva.
  const activeSession = getActiveSession();
  const openRegister = useMemo(() => {
    const abiertas = registers.filter(r => r.status === 'abierta');
    if (abiertas.length === 0) return null;
    // Si el localStorage apunta a una sesión que sigue abierta, úsala.
    const matchLocal = activeSession?.id ? abiertas.find(r => r.id === activeSession.id) : null;
    if (matchLocal) return matchLocal;
    // Si no, tomamos la más reciente (por opened_at o created_date).
    return [...abiertas].sort((a, b) => {
      const ta = moment(a.opened_at || a.created_date).valueOf();
      const tb = moment(b.opened_at || b.created_date).valueOf();
      return tb - ta;
    })[0];
  }, [registers, activeSession?.id]);

  // Sólo cargamos las ventas de la sesión abierta y del día calendario,
  // en lugar de una lista general de todo el historial.
  const openRegisterId = openRegister?.id || null;
  const { data: sales = [] } = useQuery({
    queryKey: ['sales', 'caja', openRegisterId, today],
    queryFn: () => {
      const dayStart = moment().startOf('day').toISOString();
      const query = openRegisterId
        ? { $or: [{ cash_register_id: openRegisterId }, { sale_date: { $gte: dayStart } }] }
        : { sale_date: { $gte: dayStart } };
      return base44.entities.Sale.filter(query, '-sale_date', 2000);
    },
  });

  // Ventas del día calendario (base para el modo sin sesión abierta)
  const calendarSales = useMemo(
    () => sales.filter(s => s.sale_date && moment(s.sale_date).format('YYYY-MM-DD') === today),
    [sales, today]
  );

  const { data: viewingSales = [] } = useRegisterSales(viewingRegister, historyRegisters);
  const { data: auditingSales = [] } = useRegisterSales(auditingRegister, registers);

  // Ventas pendientes de cierre. SIEMPRE consolidamos TODAS las ventas
  // vinculadas a la sesión abierta por cash_register_id, sin importar el día
  // ni la hora, para que un cierre tardío recoja todo lo registrado.
  // Sólo cuando no hay sesión abierta caemos al método legado por tiempo.
  const openSales = useMemo(() => {
    if (openRegister?.id) {
      return sales.filter(s =>
        s.status !== 'voided' && s.cash_register_id === openRegister.id
      );
    }
    return calendarSales.filter(s =>
      s.status !== 'voided' &&
      !s.cash_register_id &&
      (!lastCloseTime || moment(s.sale_date).isAfter(lastCloseTime))
    );
  }, [sales, calendarSales, lastCloseTime, openRegister?.id]);

  // Lista visible en la pestaña "Hoy": si la caja sigue abierta mostramos TODAS
  // las ventas de esa sesión (aunque el turno cruce la medianoche). Si no hay
  // sesión abierta mostramos el día calendario PERO excluyendo las ventas que ya
  // quedaron archivadas en un cierre, para que no "revivan" tras cerrar la caja.
  const closedRegisterIds = useMemo(
    () => new Set(registers.filter(r => r.status === 'cerrada').map(r => r.id)),
    [registers]
  );

  const todaySales = useMemo(() => {
    if (openRegister?.id) {
      return sales.filter(s => s.cash_register_id === openRegister.id);
    }
    return calendarSales.filter(s => !closedRegisterIds.has(s.cash_register_id));
  }, [sales, calendarSales, openRegister?.id, closedRegisterIds]);

  // Sesiones cerradas sin auditoría de helados registrada
  const pendingAudits = useMemo(
    () => getPendingAuditRegisters(registers, audits),
    [registers, audits]
  );

  // Tickets de la caja actual aún pendientes de despacho (alerta preventiva al cerrar caja)
  const pendingDispatchSales = usePendingDispatchForRegister({
    cashRegisterId: openRegister?.id,
    fallbackSales: openSales,
    enabled: closeDialog,
  });

  const sessionAbonos = useMemo(
    () => (openRegister ? getAbonosForRegister(openRegister, abonos, registers) : []),
    [openRegister, abonos, registers]
  );
  const abonoCash = sessionAbonos.filter(a => isCashMethod(a.method)).reduce((s, a) => s + (a.amount_usd_equivalent || 0), 0);
  const abonoDigital = sessionAbonos.filter(a => !isCashMethod(a.method)).reduce((s, a) => s + (a.amount_usd_equivalent || 0), 0);
  const abonosTotal = abonoCash + abonoDigital;
  const systemCash = openSales.reduce((sum, s) => sum + (s.cash_amount || 0), 0) + abonoCash;
  const systemDigital = openSales.reduce((sum, s) => sum + (s.digital_amount || 0), 0) + abonoDigital;
  const credit = creditSummary(openSales);
  const todayTotal = openSales.filter(s => !isCreditSale(s)).reduce((sum, s) => sum + (s.total || 0), 0);
  // Efectivo esperado en gaveta = fondo inicial + cobros en efectivo − vueltos en efectivo
  const openingUsd = (openRegister?.opening_cash_usd || 0)
    + (rate > 0 ? (openRegister?.opening_cash_ves || 0) / rate / EUR_PER_USD : 0);
  const cashChangeUsd = openSales.reduce((sum, s) => sum + saleCashChangeUsd(s), 0);
  const expectedCash = systemCash + openingUsd - cashChangeUsd;
  const breakdown = computeCurrencyBreakdown({ register: openRegister, sales: openSales, abonos: sessionAbonos, eurVes: rate, paymentMethods });
  const diffUsd = declaredCash - breakdown.cashUsd;
  const diffVes = declaredVes - breakdown.cashVes;
  const declaredTotal = declaredCash + vesToUsd(declaredVes, rate);
  const diffTotal = diffUsd + vesToUsd(diffVes, rate);


  const getRefundsForRegister = (register) =>
    register?.id ? refunds.filter(r => r.cash_register_id === register.id) : [];

  const closeMut = useMutation({
    mutationFn: async () => {
      // Re-verificamos en el backend si hay alguna sesión abierta justo antes
      // de cerrar. Esto blinda el cierre incluso si el estado local quedó
      // desactualizado (caída de conexión, otro dispositivo, etc.) y garantiza
      // que NUNCA dejemos una sesión abierta huérfana.
      const freshOpen = await base44.entities.CashRegister.filter({ status: 'abierta' });
      const targetSession = openRegister || (freshOpen?.[0] ?? null);

      // 1) Si hay una sesión abierta, la cerramos (update). Si no, creamos un
      //    cierre suelto para conservar el comportamiento histórico.
      //    Conservamos la fecha original de la sesión abierta para que el cierre
      //    quede correctamente asociado al día en que se abrió.
      const closePayload = {
        date: targetSession?.date || today,
        shift,
        system_cash: +expectedCash.toFixed(2),
        cash_change_usd: +cashChangeUsd.toFixed(2),
        system_digital: systemDigital,
        declared_cash: +declaredTotal.toFixed(2),
        difference: +diffTotal.toFixed(2),
        system_cash_usd: +breakdown.cashUsd.toFixed(2),
        system_cash_ves: +breakdown.cashVes.toFixed(2),
        declared_cash_usd: declaredCash,
        declared_cash_ves: declaredVes,
        difference_usd: +diffUsd.toFixed(2),
        difference_ves: +diffVes.toFixed(2),
        digital_usd: +breakdown.digitalUsd.toFixed(2),
        digital_ves: +breakdown.digitalVes.toFixed(2),
        total_sales: todayTotal,
        sales_count: openSales.length,
        credit_sales_usd: +credit.total.toFixed(2),
        credit_sales_count: credit.count,
        notes,
        status: 'cerrada',
        operator: targetSession?.staff_name || me?.email || me?.full_name || '',
        closed_at: new Date().toISOString(),
      };

      const register = targetSession?.id
        ? await base44.entities.CashRegister.update(targetSession.id, closePayload)
        : await base44.entities.CashRegister.create(closePayload);

      // 1.b) Si quedaron OTRAS sesiones abiertas (escenario poco común tras una
      //      caída de conexión), las cerramos también de forma silenciosa con
      //      totales en cero para que el sistema no arrastre sesiones huérfanas.
      const otherOpen = (freshOpen || []).filter(r => r.id !== register?.id && r.status === 'abierta');
      for (const r of otherOpen) {
        try {
          await base44.entities.CashRegister.update(r.id, {
            status: 'cerrada',
            closed_at: new Date().toISOString(),
            notes: (r.notes || '') + ' [Cerrada automáticamente al detectar sesión huérfana]',
          });
        } catch (e) {
          console.error('No se pudo cerrar sesión huérfana:', r.id, e);
        }
      }

      // 2) Vaciado de TODAS las billeteras (modo estadístico: no se arrastra
      //    saldo entre sesiones), dejando registro de auditoría.
      let consolidated = 0;
      try {
        const wallets = await base44.entities.Wallet.list();
        const closedBy = me?.email || me?.full_name || '';
        for (const w of wallets) {
          if (w.is_active === false) continue;
          const balance = Number(w.balance) || 0;
          if (Math.abs(balance) < 0.005) continue;
          try {
            await consolidateWalletFn({
              wallet: w,
              amountNative: balance,
              destination: 'Vaciado por cierre de caja',
              exchangeRate: rate,
              source: 'cash_register_close',
              cashRegisterId: register?.id,
              closedBy,
              notes: `Vaciado por cierre de caja — sesión ${register?.id || ''} · Turno ${shift} — ${today}`,
            });
            consolidated++;
          } catch (e) {
            console.error(`Error consolidando ${w.name}:`, e);
          }
        }
      } catch (e) {
        console.error('Error listando billeteras para consolidar:', e);
      }

      return { register, consolidated };
    },
    onSuccess: ({ consolidated }) => {
      qc.invalidateQueries({ queryKey: ['cash_registers'] });
      qc.invalidateQueries({ queryKey: ['wallets'] });
      qc.invalidateQueries({ queryKey: ['wallet_transactions'] });
      qc.invalidateQueries({ queryKey: ['wallet_consolidations'] });
      qc.invalidateQueries({ queryKey: ['active_cash_session'] });
      clearActiveSession();
      setCloseDialog(false);
      if (consolidated > 0) {
        toast.success(`Caja cerrada. ${consolidated} billetera(s) liquidada(s) automáticamente.`);
      } else {
        toast.success('Caja cerrada exitosamente');
      }
    },
    onError: (e) => toast.error(e.message || 'Error al cerrar caja'),
  });

  const printToday = () => {
    setPrintContext({
      date: today,
      shift: openRegister?.shift || shift,
      operator: openRegister?.staff_name || openRegister?.operator || '—',
      sales: openSales,
      abonos: sessionAbonos,
      register: openRegister || null,
      refunds: getRefundsForRegister(openRegister),
    });
    setTimeout(() => printWithName('Caja'), 50);
  };

  const reprintRegister = async (register) => {
    const regSales = await qc.fetchQuery({
      queryKey: ['sales', 'register', register.id],
      queryFn: () => fetchSalesForRegister(register, historyRegisters),
    });
    setPrintContext({
      date: register.date,
      shift: register.shift,
      operator: register.staff_name || register.operator || '—',
      sales: regSales,
      abonos: getAbonosForRegister(register, abonos, historyRegisters),
      register,
      refunds: getRefundsForRegister(register),
    });
    setTimeout(() => printWithName('Caja'), 50);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Caja Registradora"
        description={
          openRegister
            ? `Sesión abierta por ${openRegister.staff_name || openRegister.operator || '—'} · ${moment(openRegister.opened_at || openRegister.created_date).format('DD/MM HH:mm')}`
            : `Hoy: ${moment().format('DD/MM/YYYY')} · sin sesión abierta`
        }
        actions={
          <div className="flex gap-2 flex-wrap">
            {openRegister && (
              <Button variant="outline" onClick={() => setStaffChangeOpen(true)}>
                <UserCog className="h-4 w-4 mr-2" /> Cambiar Cajero / Turno
              </Button>
            )}
            {openRegister && (
              <Button variant="ghost" onClick={() => setFundOpen(true)}>
                <Wallet className="h-4 w-4 mr-2" /> Editar fondo inicial
              </Button>
            )}
            {isAdmin && <HistoricalSaleButton />}
            <Button variant="outline" onClick={printToday}>
              <Printer className="h-4 w-4 mr-2" /> Imprimir Reporte
            </Button>
            <Button onClick={() => setCloseDialog(true)}>
              <DollarSign className="h-4 w-4 mr-2" /> Cerrar Caja
            </Button>
          </div>
        }
      />

      <StaffChangeDialog
        open={staffChangeOpen}
        onOpenChange={setStaffChangeOpen}
        register={openRegister}
      />
      <EditOpeningFundDialog open={fundOpen} onOpenChange={setFundOpen} register={openRegister} />

      <Tabs defaultValue="today" className="space-y-4">
        <TabsList>
          <TabsTrigger value="today">Hoy</TabsTrigger>
          {isAdmin && <TabsTrigger value="history">Historial de Cierres</TabsTrigger>}
        </TabsList>

        <TabsContent value="today" className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <StatCard title="Ventas Hoy" value={`$${openSales.filter(s => (s.cash_amount || 0) > 0 || (s.digital_amount || 0) > 0).reduce((sum, s) => sum + (s.total || 0), 0).toFixed(2)}`} icon={DollarSign} />
            <StatCard title="Transacciones" value={openSales.length} />
            <StatCard title="Efectivo" value={`$${openSales.filter(s => (s.cash_amount || 0) > 0).reduce((sum, s) => sum + Math.max(0, (s.total || 0) - (s.digital_amount || 0)), 0).toFixed(2)}`} />
            <StatCard title="Digital" value={`$${systemDigital.toFixed(2)}`} />
            <CashDrawerCard
              movements={buildCashDrawerMovements({ register: openRegister, openingUsd, sales: openSales, abonos: sessionAbonos })}
              summary={{ opening: openingUsd, cashIn: systemCash, cashChange: cashChangeUsd, digitalChange: digitalChangeUsd(openSales), sales: todayTotal, expected: expectedCash, breakdown }}
            />
          </div>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-semibold">Ventas del Día</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Hora</TableHead>
                    <TableHead>Ítems</TableHead>
                    <TableHead>Método</TableHead>
                    <TableHead className="text-right">Total</TableHead>
                    <TableHead className="text-right">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {todaySales.length === 0 ? (
                    <TableRow><TableCell colSpan={5} className="text-center py-6 text-muted-foreground">Sin ventas hoy</TableCell></TableRow>
                  ) : (
                    todaySales.map(s => {
                      const hasCourtesy = (s.items || []).some(i => i.is_courtesy);
                      const isVoided = s.status === 'voided';
                      return (
                        <TableRow
                          key={s.id}
                          className={`cursor-pointer hover:bg-secondary/40 ${isVoided ? 'opacity-50' : ''}`}
                          onClick={() => setSelectedSale(s)}
                        >
                          <TableCell className={`text-sm ${isVoided ? 'line-through' : ''}`}>
                            {moment(s.sale_date).format('HH:mm')}
                            {s.ticket_number != null && <span className="ml-1.5 font-mono text-xs text-muted-foreground">#{s.ticket_number}</span>}
                          </TableCell>
                          <TableCell className={`text-sm text-muted-foreground ${isVoided ? 'line-through' : ''}`}>
                            <div className="flex items-center gap-1.5">
                              <span>{(s.items || []).map(i => i.product_name).join(', ').slice(0, 35) || '—'}</span>
                              {hasCourtesy && <span title="Incluye cortesías" className="text-amber-500 text-xs">🎁</span>}
                            </div>
                          </TableCell>
                          <TableCell>
                            {isVoided ? (
                              <Badge className="bg-gray-200 text-gray-600 text-xs">
                                <Ban className="h-3 w-3 mr-1" /> Anulada
                              </Badge>
                            ) : (
                              <PaymentMethodBadge sale={s} />
                            )}
                          </TableCell>
                          <TableCell className={`text-right font-mono font-semibold ${isVoided ? 'line-through text-muted-foreground' : ''}`}>
                            ${s.total?.toFixed(2)}
                          </TableCell>
                          <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                            <VoidSaleButton sale={s} />
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <RefundsSessionCard refunds={getRefundsForRegister(openRegister)} />
          <AbonosSessionCard abonos={sessionAbonos} />

          <PendingAuditsBanner
            pending={pendingAudits}
            selectedId={auditingRegister?.id}
            onSelect={setAuditingRegister}
          />

          <IceCreamAudit
            key={auditingRegister?.id || 'current'}
            activeTrays={activeTrays}
            todaySales={auditingRegister ? auditingSales : todaySales}
            shift={auditingRegister?.shift || shift}
            recipes={recipes}
            supplies={supplies}
            cashRegisterId={auditingRegister?.id || openRegister?.id || null}
            auditDate={auditingRegister?.date || null}
            sessionLabel={auditingRegister ? `${moment(auditingRegister.date).format('DD/MM')} · ${auditingRegister.staff_name || auditingRegister.operator || '—'}` : null}
          />
        </TabsContent>

        {isAdmin && <TabsContent value="history">
          <Card>
            <CardHeader className="pb-3 flex flex-row items-center justify-between gap-3 space-y-0">
              <CardTitle className="text-sm font-semibold">Cierres Anteriores</CardTitle>
              <Input
                type="month"
                value={historyMonth}
                max={moment().format('YYYY-MM')}
                onChange={e => e.target.value && setHistoryMonth(e.target.value)}
                className="w-44"
              />
            </CardHeader>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Fecha</TableHead>
                    <TableHead>Turno</TableHead>
                    <TableHead>Operador</TableHead>
                    <TableHead className="text-right">Total Ventas</TableHead>
                    <TableHead className="text-right">Efectivo Sistema</TableHead>
                    <TableHead className="text-right">Efectivo Declarado</TableHead>
                    <TableHead className="text-right">Diferencia</TableHead>
                    <TableHead className="text-center">Estado</TableHead>
                    <TableHead className="text-right">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loadingHistory ? (
                    <TableRow><TableCell colSpan={9} className="text-center py-6 text-muted-foreground">Cargando cierres...</TableCell></TableRow>
                  ) : historyRegisters.length === 0 ? (
                    <TableRow><TableCell colSpan={9} className="text-center py-6 text-muted-foreground">Sin cierres en este mes</TableCell></TableRow>
                  ) : (
                    historyRegisters.map(r => (
                      <TableRow key={r.id}>
                        <TableCell>{moment(r.date).format('DD/MM/YY')}</TableCell>
                        <TableCell className="capitalize">{r.shift === 'manana' ? 'Mañana' : r.shift === 'tarde' ? 'Tarde' : 'Noche'}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">{r.staff_name || r.operator || '—'}</TableCell>
                        <TableCell className="text-right font-mono">${r.total_sales?.toFixed(2)}</TableCell>
                        <TableCell className="text-right font-mono">${r.system_cash?.toFixed(2)}</TableCell>
                        <TableCell className="text-right font-mono">${r.declared_cash?.toFixed(2)}</TableCell>
                        <TableCell className="text-right">
                          {r.difference !== 0 && r.difference != null ? (
                            <Badge className={r.difference < 0 ? 'bg-red-100 text-red-700' : 'bg-yellow-100 text-yellow-700'}>
                              {r.difference > 0 ? '+' : ''}{r.difference?.toFixed(2)}
                            </Badge>
                          ) : (
                            <Badge className="bg-green-100 text-green-700">
                              <CheckCircle className="h-3 w-3 mr-1" /> Cuadra
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          <Badge className="bg-blue-100 text-blue-700">
                            {r.status === 'cerrada' ? 'Cerrado' : 'Abierto'}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            <Button size="sm" variant="ghost" onClick={() => setViewingRegister(r)} title="Visualizar">
                              <Eye className="h-4 w-4" />
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => reprintRegister(r)} title="Reimprimir">
                              <RefreshCw className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>}
      </Tabs>

      <SaleDetailDialog
        sale={selectedSale}
        supplies={supplies}
        open={!!selectedSale}
        onOpenChange={() => setSelectedSale(null)}
        editablePayment={!!openRegister?.id && selectedSale?.cash_register_id === openRegister.id}
      />

      <ClosingDetailDialog
        register={viewingRegister}
        sales={viewingRegister ? viewingSales : []}
        abonos={viewingRegister ? getAbonosForRegister(viewingRegister, abonos, historyRegisters) : []}
        open={!!viewingRegister}
        onOpenChange={(v) => { if (!v) setViewingRegister(null); }}
      />

      {printContext && (
        <PrintReport
          date={printContext.date}
          shift={printContext.shift}
          operator={printContext.operator}
          sales={printContext.sales}
          abonos={printContext.abonos || []}
          supplies={supplies}
          register={printContext.register}
          refunds={printContext.refunds || []}
        />
      )}

      <Dialog
        open={closeDialog}
        onOpenChange={(v) => {
          setCloseDialog(v);
          if (!v) setConfirmPendingDispatch(false);
        }}
      >
        <DialogContent className="max-w-sm max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Arqueo y Cierre de Caja</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <PendingDispatchWarning
              pendingSales={pendingDispatchSales}
              confirmed={confirmPendingDispatch}
              onConfirmedChange={setConfirmPendingDispatch}
              actionLabel="cerrar la caja"
            />
            <Card className="p-4 bg-secondary/50">
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div><span className="text-muted-foreground">Ventas:</span> <span className="font-semibold">${todayTotal.toFixed(2)}</span></div>
                <div><span className="text-muted-foreground">Transacciones:</span> <span className="font-semibold">{openSales.length}</span></div>
                <div><span className="text-muted-foreground">Cobros efectivo:</span> <span className="font-semibold">${systemCash.toFixed(2)}</span></div>
                <div><span className="text-muted-foreground">Digital:</span> <span className="font-semibold">${systemDigital.toFixed(2)}</span></div>
                {sessionAbonos.length > 0 && (
                  <div className="col-span-2 text-emerald-700"><span>Abonos CxC recibidos:</span> <span className="font-semibold">${abonosTotal.toFixed(2)} ({sessionAbonos.length})</span></div>
                )}
                {credit.count > 0 && (
                  <div className="col-span-2 text-amber-700"><span>Crédito (pendiente de cobro):</span> <span className="font-semibold">${credit.total.toFixed(2)} ({credit.count})</span></div>
                )}
              </div>
              <div className="mt-3 pt-3 border-t border-border space-y-1 text-xs font-mono">
                <div className="flex justify-between"><span className="font-sans text-muted-foreground">Fondo inicial</span><span>+${openingUsd.toFixed(2)}</span></div>
                <div className="flex justify-between"><span className="font-sans text-muted-foreground">Cobros en efectivo</span><span>+${systemCash.toFixed(2)}</span></div>
                <div className="flex justify-between"><span className="font-sans text-muted-foreground">Vueltos en efectivo</span><span>−${cashChangeUsd.toFixed(2)}</span></div>
                <div className="flex justify-between font-semibold text-sm"><span className="font-sans">Efectivo esperado (total)</span><span>${expectedCash.toFixed(2)}</span></div>
              </div>
            </Card>
            <Card className="p-4">
              <p className="text-xs font-semibold text-muted-foreground mb-2">Esperado por moneda</p>
              <CurrencyBreakdownTable b={breakdown} />
            </Card>
            <div>
              <Label>Turno</Label>
              <Select value={shift} onValueChange={setShift}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="manana">Mañana</SelectItem>
                  <SelectItem value="tarde">Tarde</SelectItem>
                  <SelectItem value="noche">Noche</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Billetes USD contados ($)</Label>
                  <Input type="number" step="0.01" value={declaredCash} onChange={e => setDeclaredCash(parseFloat(e.target.value) || 0)} />
                </div>
                <div>
                  <Label>Bs contados</Label>
                  <Input type="number" step="0.01" value={declaredVes} onChange={e => setDeclaredVes(parseFloat(e.target.value) || 0)} />
                </div>
              </div>
              <div className="mt-2">
                <CurrencyBreakdownTable b={{ ...breakdown, hideLines: true }} diffs={{ usd: diffUsd, ves: diffVes, total: diffTotal }} onlyDiffs />
              </div>
            </div>
            <div>
              <Label>Observaciones</Label>
              <Textarea value={notes} onChange={e => setNotes(e.target.value)} placeholder="Notas adicionales..." />
            </div>
            <WalletResetPreview />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCloseDialog(false)}>Cancelar</Button>
            <Button
              onClick={() => closeMut.mutate()}
              disabled={closeMut.isPending || (pendingDispatchSales.length > 0 && !confirmPendingDispatch)}
            >
              {closeMut.isPending ? 'Cerrando...' : 'Cerrar Caja'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}