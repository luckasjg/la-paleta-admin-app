import React, { useMemo, useState, useEffect } from 'react';
import { fmtQty } from '@/lib/formatQty';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { DollarSign, IceCream, AlertTriangle, TrendingUp } from 'lucide-react';
import PageHeader from '@/components/shared/PageHeader';
import StatCard from '@/components/shared/StatCard';
import FinancialKPIs from '@/components/dashboard/FinancialKPIs';
import BreakEvenPanel from '@/components/dashboard/BreakEvenPanel.jsx';
import AnnualSalesChart from '@/components/dashboard/AnnualSalesChart';
import MonthDetailCharts from '@/components/dashboard/MonthDetailCharts';
import MonthKPIs from '@/components/dashboard/MonthKPIs';
import CurrencyExposurePanel from '@/components/dashboard/CurrencyExposurePanel';
import ExpandableCard, { ExpandableSection } from '@/components/dashboard/ExpandableCard';
import ExpandedKpiDialog from '@/components/dashboard/ExpandedKpiDialog';
import DashboardExporter from '@/components/dashboard/DashboardExporter';
import { buildDashboardAnalytics, buildPaymentLabelMap } from '@/lib/dashboardAnalytics';
import { computeCogs } from '@/lib/cogsCalculator';
import { computeCourtesyStats } from '@/lib/courtesyAnalytics';
import moment from 'moment';
import { useRole } from '@/lib/useRole';

const MONTH_NAMES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

export default function Dashboard() {
  const { data: rawSales = [] } = useQuery({
    queryKey: ['sales'],
    queryFn: async () => {
      const all = [];
      let page = 0;
      while (page < 50) {
        const batch = await base44.entities.Sale.list('-sale_date', 500, page * 500);
        if (!batch || batch.length === 0) break;
        all.push(...batch);
        if (batch.length < 500) break;
        page++;
      }
      return all;
    },
  });

  // Exclude any simulator/test data ([TEST]) and voided sales from analytics
  const sales = useMemo(
    () => rawSales.filter(s =>
      s.status !== 'voided' &&
      !(s.items || []).some(it => it.product_name?.startsWith('[TEST]'))
    ),
    [rawSales]
  );

  const { data: supplies = [] } = useQuery({
    queryKey: ['supplies'],
    queryFn: () => base44.entities.Supply.list(),
  });

  const { data: trays = [] } = useQuery({
    queryKey: ['trays'],
    queryFn: () => base44.entities.Tray.filter({ status: 'activa' }),
  });

  const { data: recipes = [] } = useQuery({
    queryKey: ['recipes'],
    queryFn: () => base44.entities.Recipe.list(),
  });

  const { data: products = [] } = useQuery({
    queryKey: ['products'],
    queryFn: () => base44.entities.Product.list(),
  });

  const { data: paymentMethods = [] } = useQuery({
    queryKey: ['payment_methods_labels'],
    queryFn: () => base44.entities.PaymentMethod.list(),
  });
  const paymentLabels = useMemo(() => buildPaymentLabelMap(paymentMethods), [paymentMethods]);

  // ── Selected period state (year + month) ──────────────────────────────
  const [selectedYear, setSelectedYear] = useState(moment().year());
  const [selectedMonth, setSelectedMonth] = useState(moment().month());

  // When sales load, default to the last month that has sales (if current is empty)
  useEffect(() => {
    if (sales.length === 0) return;
    const currentYear = moment().year();
    const currentMonth = moment().month();
    const hasCurrent = sales.some(s => {
      if (!s.sale_date) return false;
      const m = moment(s.sale_date);
      return m.year() === currentYear && m.month() === currentMonth;
    });
    if (!hasCurrent) {
      const latest = sales
        .filter(s => s.sale_date)
        .map(s => moment(s.sale_date))
        .sort((a, b) => b.valueOf() - a.valueOf())[0];
      if (latest) {
        setSelectedYear(latest.year());
        setSelectedMonth(latest.month());
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sales.length]);

  // ── Sales for the selected month ──────────────────────────────────────
  const monthSales = useMemo(() => sales.filter(s => {
    if (!s.sale_date) return false;
    const m = moment(s.sale_date);
    return m.year() === selectedYear && m.month() === selectedMonth;
  }), [sales, selectedYear, selectedMonth]);

  // ── Today / week (always real-time, independent of selected month) ────
  const today = moment().format('YYYY-MM-DD');
  const todaySales = sales.filter(s => s.sale_date && moment(s.sale_date).format('YYYY-MM-DD') === today);
  const todayTotal = todaySales.reduce((sum, s) => sum + (s.total || 0), 0);
  const weekTotal = sales
    .filter(s => s.sale_date && moment(s.sale_date).isAfter(moment().subtract(7, 'days')))
    .reduce((sum, s) => sum + (s.total || 0), 0);

  const lowStockSupplies = supplies.filter(s => s.stock_minimum && s.stock_current <= s.stock_minimum);

  // ── Gross Revenue (selected month) ────────────────────────────────────
  const grossRevenue = useMemo(
    () => monthSales.reduce((sum, s) => sum + (s.total || 0), 0),
    [monthSales]
  );

  // ── Análisis derivado para las vistas ampliadas y el PDF ──────────────
  const analytics = useMemo(
    () => buildDashboardAnalytics({ sales, selectedYear, selectedMonth, paymentLabels }),
    [sales, selectedYear, selectedMonth, paymentLabels]
  );

  // ── COGS del mes seleccionado y del mes anterior (para comparar) ───────
  const cogs = useMemo(
    () => computeCogs({ sales: monthSales, supplies, recipes, trays, products }),
    [monthSales, supplies, recipes, trays, products]
  );
  const prevCogs = useMemo(
    () => computeCogs({ sales: analytics.prev.sales, supplies, recipes, trays, products }),
    [analytics, supplies, recipes, trays, products]
  );

  // ── Cortesías y bonos del mes (su costo ya está dentro del COGS) ──────
  const courtesy = useMemo(() => {
    const stats = computeCourtesyStats({ sales: monthSales, supplies, recipes, trays, products });
    const profitBeforeCourtesy = grossRevenue - (cogs - stats.cost);
    return { ...stats, marginPct: profitBeforeCourtesy > 0 ? (stats.cost / profitBeforeCourtesy) * 100 : 0 };
  }, [monthSales, supplies, recipes, trays, products, grossRevenue, cogs]);

  // ── Month KPIs ────────────────────────────────────────────────────────
  const avgTicket = monthSales.length > 0 ? grossRevenue / monthSales.length : 0;
  // Sabor individual más pedido del mes (los combos suman a cada sabor por
  // separado); si el mes no tuvo helados, cae al producto más vendido.
  const topProductName = useMemo(() => {
    const top = analytics.month.flavors.byCount[0] || analytics.month.products[0];
    return top ? `${top.name} (${top.units})` : null;
  }, [analytics]);

  const monthLabel = `${MONTH_NAMES[selectedMonth]} ${selectedYear}`;

  // ── Vista ampliada de KPIs ────────────────────────────────────────────
  const { isAdmin } = useRole();
  const [expandedKpiRaw, setExpandedKpiRaw] = useState(null);
  const expandedKpi = isAdmin ? expandedKpiRaw : null;
  const setExpandedKpi = setExpandedKpiRaw;

  // Contexto compartido por las vistas ampliadas y el PDF: reutiliza lo ya
  // calculado en esta página, sin volver a consultar la base de datos.
  const kpiContext = useMemo(() => ({
    analytics,
    selectedYear,
    selectedMonth,
    monthLabel,
    grossRevenue,
    cogs,
    prevCogs,
    courtesy,
    monthSales,
    trays,
    supplies,
    recipes,
    products,
    lowStockSupplies,
  }), [analytics, selectedYear, selectedMonth, monthLabel, grossRevenue, cogs, prevCogs, monthSales, trays, supplies, recipes, products, lowStockSupplies, courtesy]);

  return (
    <div className="w-full max-w-none space-y-6">
      <PageHeader
        title="Dashboard Financiero"
        description="Panel interactivo de análisis y rentabilidad — expande cualquier tarjeta para ver el detalle"
        actions={<DashboardExporter ctx={kpiContext} />}
      />

      {/* Real-time top KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <ExpandableCard label="ventas de hoy" corner="bottom" onExpand={() => setExpandedKpi('hoy')}>
          <StatCard title="Ventas Hoy" value={`$${todayTotal.toFixed(2)}`} icon={DollarSign} subtitle={`${todaySales.length} transacciones`} />
        </ExpandableCard>
        <ExpandableCard label="ventas de 7 días" corner="bottom" onExpand={() => setExpandedKpi('semana')}>
          <StatCard title="Ventas 7 días" value={`$${weekTotal.toFixed(2)}`} icon={TrendingUp} />
        </ExpandableCard>
        <ExpandableCard label="bandejas activas" corner="bottom" onExpand={() => setExpandedKpi('bandejas')}>
          <StatCard title="Bandejas Activas" value={trays.length} icon={IceCream} />
        </ExpandableCard>
        <ExpandableCard label="alertas de stock" corner="bottom" onExpand={() => setExpandedKpi('stock')}>
          <StatCard title="Alertas Stock" value={lowStockSupplies.length} icon={AlertTriangle} subtitle={lowStockSupplies.length > 0 ? 'Insumos bajos' : 'Todo OK'} />
        </ExpandableCard>
      </div>

      {/* Currency Exposure Panel */}
      <CurrencyExposurePanel onExpand={() => setExpandedKpi('divisa')} />

      {/* Annual interactive chart */}
      <AnnualSalesChart
        sales={sales}
        selectedYear={selectedYear}
        selectedMonth={selectedMonth}
        onSelectMonth={setSelectedMonth}
        onChangeYear={setSelectedYear}
        onExpand={() => setExpandedKpi('anual')}
      />

      {/* Selected month section */}
      <div className="space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h2 className="text-lg font-semibold tracking-tight">
            Detalle de Operaciones — <span className="text-primary">{monthLabel}</span>
          </h2>
          <Badge variant="secondary" className="text-xs">
            {monthSales.length} transacciones · ${grossRevenue.toFixed(2)}
          </Badge>
        </div>

        <ExpandableSection
          title="Indicadores del mes"
          label="indicadores del mes"
          onExpand={() => setExpandedKpi('mes')}
        >
          <MonthKPIs
            totalSales={grossRevenue}
            salesCount={monthSales.length}
            avgTicket={avgTicket}
            topProductName={topProductName}
          />
        </ExpandableSection>

        {/* Financial + Break-even side by side on desktop */}
        <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
          <div className="xl:col-span-3">
            <ExpandableSection
              title="Resultado financiero"
              label="resultado financiero"
              onExpand={() => setExpandedKpi('financiero')}
            >
              <FinancialKPIs
                grossRevenue={grossRevenue}
                cogs={cogs}
                courtesyCost={courtesy.cost}
                monthSalesCount={monthSales.length}
              />
            </ExpandableSection>
          </div>
          <div className="xl:col-span-2">
            <BreakEvenPanel
              year={selectedYear}
              month={selectedMonth}
              monthlySales={grossRevenue}
              recipes={recipes}
              products={products}
              supplies={supplies}
              onExpand={() => setExpandedKpi('equilibrio')}
            />
          </div>
        </div>

        {/* Detail charts grid */}
        <MonthDetailCharts monthSales={monthSales} courtesy={courtesy} onExpand={setExpandedKpi} paymentLabels={paymentLabels} />
      </div>

      {/* Low stock alerts */}
      {lowStockSupplies.length > 0 && (
        <ExpandableCard label="alertas de stock" onExpand={() => setExpandedKpi('stock')}>
        <Card className="border-destructive/30 bg-destructive/5">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-4 w-4" />
              Insumos con stock bajo
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {lowStockSupplies.map(s => (
                <Badge key={s.id} variant="secondary" className="bg-destructive/10 text-destructive border-destructive/20">
                  {s.name}: {fmtQty(s.stock_current)}{s.unit} (mín: {fmtQty(s.stock_minimum)}{s.unit})
                </Badge>
              ))}
            </div>
          </CardContent>
        </Card>
        </ExpandableCard>
      )}

      <ExpandedKpiDialog
        viewKey={expandedKpi}
        ctx={kpiContext}
        onClose={() => setExpandedKpi(null)}
      />
    </div>
  );
}