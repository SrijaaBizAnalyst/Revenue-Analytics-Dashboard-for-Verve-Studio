import React, { useMemo, useState } from "react";
import {
  ComposedChart, Area, Line, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, ReferenceLine, LineChart, PieChart, Pie, Cell,
} from "recharts";

/* ============================================================
   DESIGN TOKENS
   ============================================================ */
const C = {
  bg: "#F4F5F7",
  surface: "#FFFFFF",
  ink: "#101828",
  inkSoft: "#475467",
  inkFaint: "#98A2B3",
  line: "#E4E7EC",
  navy: "#122A4E",
  navyDeep: "#0B1B33",
  teal: "#0E9384",
  tealSoft: "#D3F2EC",
  amber: "#D97706",
  amberSoft: "#FCEED8",
  coral: "#E14C4C",
  coralSoft: "#FBE0DF",
  violet: "#6E56CF",
};

const displayFont = "'Space Grotesk', 'Segoe UI', sans-serif";
const bodyFont = "'Inter', 'Segoe UI', sans-serif";
const monoFont = "'IBM Plex Mono', 'Courier New', monospace";

/* ============================================================
   SEEDED RNG (stable mock data across renders)
   ============================================================ */
function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(42);
function hashStr(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/* ============================================================
   FILTER FRAMEWORK (genericized from the shared taxonomy)
   ============================================================ */
const FILTERS = [
  { key: "region", label: "Region", options: ["All Regions", "AMER", "EMEA", "APAC", "LATAM"] },
  { key: "loginStatus", label: "Login Status", options: ["All", "Logged In", "Logged Out"] },
  { key: "entitlement", label: "Entitlement", options: ["All", "Free", "Paid", "Lapsed"] },
  { key: "segment", label: "Segment", options: ["All Segments", "Consumer", "SMB", "Enterprise", "Education"] },
  { key: "purchaseType", label: "Purchase Type", options: ["All", "Direct-to-Pay", "Trial-with-Pay"] },
  { key: "planType", label: "Plan Type", options: ["All Plans", "Monthly", "Annual (Monthly Billed)", "Annual (Prepaid)"] },
  { key: "surface", label: "Surface", options: ["All Surfaces", "Web App", "Marketing Site", "Help Center", "Native App"] },
  { key: "device", label: "Device", options: ["All Devices", "Desktop", "Mobile"] },
  { key: "channel", label: "Channel", options: ["All Channels", "Paid Search", "Organic", "Email", "Direct"] },
];

function filterMultiplier(value) {
  if (!value || value.startsWith("All")) return 1;
  const h = hashStr(value) % 1000;
  return 0.55 + (h / 1000) * 0.5; // 0.55 - 1.05
}

/* ============================================================
   MOCK DATA GENERATION
   ============================================================ */
const WEEKS_PAST = 104;
const WEEKS_FORECAST = 12;
const TODAY_INDEX = WEEKS_PAST - 1;

function monthOf(weekIdx) {
  const d = new Date(2024, 0, 1);
  d.setDate(d.getDate() + weekIdx * 7);
  return d.getMonth();
}
function labelOf(weekIdx) {
  const d = new Date(2024, 0, 1);
  d.setDate(d.getDate() + weekIdx * 7);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "2-digit" });
}
const MONTH_SEASONAL = [0.86, 0.88, 0.97, 1.0, 1.02, 0.95, 0.9, 0.93, 1.03, 1.1, 1.22, 1.34];

function buildSeries() {
  const rows = [];
  for (let w = 0; w < WEEKS_PAST; w++) {
    const trend = 48000 + w * 260;
    const seasonal = MONTH_SEASONAL[monthOf(w)];
    const noise = 0.94 + rand() * 0.12;
    const visits = Math.round(trend * seasonal * noise);
    const cvrBase = 0.028 + (seasonal - 1) * 0.01;
    const cvr = Math.max(0.014, cvrBase + (rand() - 0.5) * 0.004);
    const orders = Math.round(visits * cvr);
    const aov = 62 + Math.sin(w / 9) * 4 + (rand() - 0.5) * 3;
    const revenue = Math.round(orders * aov);
    rows.push({ w, date: labelOf(w), visits, orders, cvr, revenue, isForecast: false });
  }
  return rows;
}

function seasonalIndexByMonth(rows) {
  const buckets = Array.from({ length: 12 }, () => []);
  // deseasonalize using a rough linear trend fit first
  const n = rows.length;
  const xs = rows.map((r) => r.w);
  const ys = rows.map((r) => r.revenue);
  const xbar = xs.reduce((a, b) => a + b, 0) / n;
  const ybar = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0, den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - xbar) * (ys[i] - ybar);
    den += (xs[i] - xbar) ** 2;
  }
  const slope = num / den;
  const intercept = ybar - slope * xbar;
  rows.forEach((r) => {
    const trendVal = intercept + slope * r.w;
    buckets[monthOf(r.w)].push(r.revenue / trendVal);
  });
  const idx = buckets.map((b) => (b.length ? b.reduce((a, c) => a + c, 0) / b.length : 1));
  return { idx, slope, intercept };
}

function buildForecast(rows) {
  const recent = rows.slice(-52); // last year for trend fit, seasonality-adjusted
  const { idx, slope, intercept } = seasonalIndexByMonth(rows);
  const out = [];
  for (let k = 0; k < WEEKS_FORECAST; k++) {
    const w = TODAY_INDEX + k; // include today as anchor for continuity
    const trendVal = intercept + slope * w;
    const seasonal = idx[monthOf(w)];
    const mean = Math.max(0, trendVal * seasonal);
    const spread = mean * (0.06 + k * 0.012); // widening confidence band
    out.push({
      w,
      date: labelOf(w),
      isForecast: true,
      forecastMean: Math.round(mean),
      forecastLower: Math.round(mean - spread),
      forecastRange: Math.round(spread * 2),
    });
  }
  return { forecast: out, seasonalIndex: idx };
}

/* ============================================================
   STATIC VIEW DATA (genericized product/surface breakdowns)
   ============================================================ */
const SEGMENT_SHARE = [
  { name: "Verve Photo", entry: 0.8, order: 0.8 },
  { name: "Verve All-Access", entry: 0.4, order: 0.44 },
  { name: "Verve Photo Suite", entry: 0.3, order: 0.27 },
  { name: "Verve Design", entry: 0.1, order: 0.09 },
  { name: "Verve Team", entry: 0.15, order: 0.17 },
  { name: "Verve Enterprise", entry: 0.05, order: 0.07 },
  { name: "Verve Motion", entry: 0.03, order: 0.03 },
  { name: "Verve Cloud Storage", entry: 0.02, order: 0.02 },
];

const SURFACE_REVENUE = [
  { name: "Web App", value: 38 },
  { name: "Marketing Site", value: 29 },
  { name: "Native App", value: 19 },
  { name: "Help Center", value: 14 },
];

const PURCHASE_TYPE = [
  { name: "Direct-to-Pay", value: 64, color: C.teal },
  { name: "Trial-with-Pay", value: 36, color: C.amber },
];

const FUNNEL_STAGES = [
  { name: "Entry", pct: 1.0 },
  { name: "Configure & Select", pct: 0.41 },
  { name: "Recommendation", pct: 0.22 },
  { name: "Checkout / Payment", pct: 0.13 },
  { name: "Order Complete", pct: 0.085 },
];

/* ---- Funnel type variants (from CME Funnel View: 3-in-1 / Direct Rec / Commitment / TwP) ---- */
const FUNNEL_DEFS = [
  {
    key: "guided",
    label: "Guided Selection Funnel",
    note: "Entry → Segmentation → Email → Payment → Order Complete",
    stages: [
      { name: "Entry", pct: 1.0 },
      { name: "Segmentation Step", pct: 0.38 },
      { name: "Email Capture", pct: 0.24 },
      { name: "Payment", pct: 0.14 },
      { name: "Order Complete", pct: 0.09 },
    ],
  },
  {
    key: "direct",
    label: "Direct Recommendation Funnel",
    note: "Entry → Recommendation → Email → Payment → Order Complete",
    stages: [
      { name: "Entry", pct: 1.0 },
      { name: "Recommendation Step", pct: 0.46 },
      { name: "Email Capture", pct: 0.29 },
      { name: "Payment", pct: 0.17 },
      { name: "Order Complete", pct: 0.115 },
    ],
  },
  {
    key: "commitment",
    label: "Plan Commitment Funnel",
    note: "Entry → Commitment Step → Email → Payment → Order Complete",
    stages: [
      { name: "Entry", pct: 1.0 },
      { name: "Commitment Step", pct: 0.33 },
      { name: "Email Capture", pct: 0.21 },
      { name: "Payment", pct: 0.135 },
      { name: "Order Complete", pct: 0.095 },
    ],
  },
  {
    key: "trial",
    label: "Trial-to-Pay Funnel",
    note: "Entry → Commitment Step → Email → Payment → Order Complete (trial cohort)",
    stages: [
      { name: "Entry", pct: 1.0 },
      { name: "Commitment Step", pct: 0.52 },
      { name: "Email Capture", pct: 0.31 },
      { name: "Payment", pct: 0.19 },
      { name: "Order Complete", pct: 0.10 },
    ],
  },
];

/* ---- Segment explorer (from E2E Segments Funnel: Individual / STE / Teams(M7) / Acrobat) ---- */
const SEGMENT_DEFS = [
  { key: "consumer", label: "Consumer", baseCvr: 0.031, funnel: FUNNEL_DEFS[0] },
  { key: "education", label: "Education", baseCvr: 0.026, funnel: FUNNEL_DEFS[2] },
  { key: "team", label: "Team", baseCvr: 0.041, funnel: FUNNEL_DEFS[1] },
  { key: "docs", label: "Docs", baseCvr: 0.024, funnel: FUNNEL_DEFS[3] },
];

/* ---- Geo view ---- */
const GEO_DATA = [
  { name: "AMER", visitsShare: 0.42, revenueShare: 0.48 },
  { name: "EMEA", visitsShare: 0.28, revenueShare: 0.27 },
  { name: "APAC", visitsShare: 0.22, revenueShare: 0.18 },
  { name: "LATAM", visitsShare: 0.08, revenueShare: 0.07 },
];

function buildWeeklyTrend(base, weeks = 20) {
  const out = [];
  const startW = TODAY_INDEX - weeks + 1;
  for (let i = 0; i < weeks; i++) {
    const w = startW + i;
    const seasonal = MONTH_SEASONAL[monthOf(w)];
    const val = base * (0.88 + seasonal * 0.16) * (0.93 + rand() * 0.14);
    out.push({ week: labelOf(w), cvr: val });
  }
  return out;
}

/* ============================================================
   FORMATTERS
   ============================================================ */
const fmtUSD = (n) => `$${Math.round(n).toLocaleString("en-US")}`;
const fmtUSDk = (n) => `$${(n / 1000).toFixed(1)}k`;
const fmtNum = (n) => Math.round(n).toLocaleString("en-US");
const fmtPct = (n, d = 1) => `${(n * 100).toFixed(d)}%`;

function Delta({ value }) {
  const up = value >= 0;
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        padding: "2px 8px",
        borderRadius: 999,
        fontFamily: monoFont,
        fontSize: 12,
        fontWeight: 600,
        background: up ? C.tealSoft : C.coralSoft,
        color: up ? C.teal : C.coral,
      }}
    >
      {up ? "▲" : "▼"} {Math.abs(value * 100).toFixed(1)}%
    </span>
  );
}

/* ============================================================
   MAIN COMPONENT
   ============================================================ */
export default function RevenueDashboard() {
  const base = useMemo(() => buildSeries(), []);
  const { forecast, seasonalIndex } = useMemo(() => buildForecast(base), [base]);

  const [period, setPeriod] = useState("Weekly"); // Weekly | QTD
  const [filters, setFilters] = useState(
    Object.fromEntries(FILTERS.map((f) => [f.key, f.options[0]]))
  );
  const [funnelType, setFunnelType] = useState(FUNNEL_DEFS[0].key);
  const [activeSegment, setActiveSegment] = useState(SEGMENT_DEFS[0].key);
  const [segmentLogin, setSegmentLogin] = useState("Logged In");

  const funnelWeekly = useMemo(
    () => Object.fromEntries(FUNNEL_DEFS.map((f) => [f.key, buildWeeklyTrend(f.stages[f.stages.length - 1].pct)])),
    []
  );
  const segmentWeekly = useMemo(
    () => Object.fromEntries(SEGMENT_DEFS.map((s) => [s.key, buildWeeklyTrend(s.baseCvr)])),
    []
  );

  const combinedMultiplier = useMemo(() => {
    let m = 1;
    for (const f of FILTERS) m *= filterMultiplier(filters[f.key]);
    return m;
  }, [filters]);

  const scaledRows = useMemo(
    () =>
      base.map((r) => ({
        ...r,
        visits: Math.round(r.visits * combinedMultiplier),
        orders: Math.round(r.orders * combinedMultiplier),
        revenue: Math.round(r.revenue * combinedMultiplier),
      })),
    [base, combinedMultiplier]
  );

  const scaledForecast = useMemo(
    () =>
      forecast.map((r) => ({
        ...r,
        forecastMean: Math.round(r.forecastMean * combinedMultiplier),
        forecastLower: Math.round(r.forecastLower * combinedMultiplier),
        forecastRange: Math.round(r.forecastRange * combinedMultiplier),
      })),
    [forecast, combinedMultiplier]
  );

  const chartData = useMemo(() => {
    const merged = scaledRows.map((r) => ({ ...r }));
    // continuity point at TODAY_INDEX carries both actual + forecast anchor
    scaledForecast.forEach((f) => {
      if (f.w === TODAY_INDEX) {
        merged[TODAY_INDEX] = { ...merged[TODAY_INDEX], ...f };
      } else {
        merged.push({ ...f });
      }
    });
    return merged;
  }, [scaledRows, scaledForecast]);

  // KPI calc
  const kpis = useMemo(() => {
    const n = scaledRows.length;
    const last = scaledRows[n - 1];
    const prevWeek = scaledRows[n - 2];
    const cvrDelta = (last.cvr - prevWeek.cvr) / prevWeek.cvr;

    // QTD = trailing 13 weeks vs prior 13 weeks
    const qtdCur = scaledRows.slice(n - 13);
    const qtdPrev = scaledRows.slice(n - 26, n - 13);
    const sum = (arr, key) => arr.reduce((a, r) => a + r[key], 0);

    if (period === "Weekly") {
      return {
        visits: last.visits,
        visitsDelta: (last.visits - prevWeek.visits) / prevWeek.visits,
        orders: last.orders,
        ordersDelta: (last.orders - prevWeek.orders) / prevWeek.orders,
        cvr: last.cvr,
        cvrDelta,
        revenue: last.revenue,
        revenueDelta: (last.revenue - prevWeek.revenue) / prevWeek.revenue,
      };
    }
    const visits = sum(qtdCur, "visits"), visitsP = sum(qtdPrev, "visits");
    const orders = sum(qtdCur, "orders"), ordersP = sum(qtdPrev, "orders");
    const revenue = sum(qtdCur, "revenue"), revenueP = sum(qtdPrev, "revenue");
    return {
      visits, visitsDelta: (visits - visitsP) / visitsP,
      orders, ordersDelta: (orders - ordersP) / ordersP,
      cvr: orders / visits, cvrDelta: (orders / visits - ordersP / visitsP) / (ordersP / visitsP),
      revenue, revenueDelta: (revenue - revenueP) / revenueP,
    };
  }, [scaledRows, period]);

  const sparkSlice = scaledRows.slice(-16);

  return (
    <div style={{ background: C.bg, minHeight: "100vh", fontFamily: bodyFont, color: C.ink }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600&family=IBM+Plex+Mono:wght@500;600&display=swap');
        select { -webkit-appearance:none; appearance:none; }
        .card { background:${C.surface}; border:1px solid ${C.line}; border-radius:14px; }
      `}</style>

      {/* ===== Header ===== */}
      <div style={{ background: C.navyDeep, padding: "28px 32px 22px" }}>
        <div style={{ maxWidth: 1320, margin: "0 auto" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 16 }}>
            <div>
              <div style={{ fontFamily: monoFont, fontSize: 11, letterSpacing: 2, color: "#8FA3C4", marginBottom: 6 }}>
                MOCK DATA · PORTFOLIO DEMO
              </div>
              <h1 style={{ fontFamily: displayFont, fontSize: 30, fontWeight: 700, color: "#fff", margin: 0 }}>
                Verve Pulse — Revenue &amp; Funnel Intelligence
              </h1>
              <div style={{ color: "#A9B8D1", fontSize: 14, marginTop: 4 }}>
                Verve Studio · Multi-dimensional revenue dashboard: current performance, historical trend, and seasonality-adjusted forecast
              </div>
            </div>
            <div style={{ display: "flex", background: "#1A2E4D", borderRadius: 999, padding: 4 }}>
              {["Weekly", "QTD"].map((p) => (
                <button
                  key={p}
                  onClick={() => setPeriod(p)}
                  style={{
                    padding: "8px 18px",
                    borderRadius: 999,
                    border: "none",
                    cursor: "pointer",
                    fontFamily: bodyFont,
                    fontWeight: 600,
                    fontSize: 13,
                    background: period === p ? C.teal : "transparent",
                    color: period === p ? "#fff" : "#A9B8D1",
                  }}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          {/* Filter bar */}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 20 }}>
            {FILTERS.map((f) => (
              <select
                key={f.key}
                value={filters[f.key]}
                onChange={(e) => setFilters((prev) => ({ ...prev, [f.key]: e.target.value }))}
                style={{
                  background: "#1A2E4D",
                  color: "#DCE5F5",
                  border: "1px solid #2A4066",
                  borderRadius: 8,
                  padding: "7px 10px",
                  fontSize: 12.5,
                  fontFamily: bodyFont,
                  cursor: "pointer",
                }}
              >
                {f.options.map((o) => (
                  <option key={o} value={o} style={{ color: "#000" }}>
                    {o}
                  </option>
                ))}
              </select>
            ))}
          </div>
        </div>
      </div>

      {/* ===== Body ===== */}
      <div style={{ maxWidth: 1320, margin: "0 auto", padding: "26px 32px 60px" }}>
        {/* KPI cards */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 16, marginBottom: 20 }}>
          <KpiCard label="Visits" value={fmtNum(kpis.visits)} delta={kpis.visitsDelta} data={sparkSlice} dataKey="visits" color={C.navy} />
          <KpiCard label="Web Orders" value={fmtNum(kpis.orders)} delta={kpis.ordersDelta} data={sparkSlice} dataKey="orders" color={C.violet} />
          <KpiCard label="CVR %" value={fmtPct(kpis.cvr, 2)} delta={kpis.cvrDelta} data={sparkSlice} dataKey="cvr" color={C.amber} />
          <KpiCard label="Net Revenue" value={fmtUSD(kpis.revenue)} delta={kpis.revenueDelta} data={sparkSlice} dataKey="revenue" color={C.teal} />
        </div>

        {/* Main trend + forecast chart */}
        <div className="card" style={{ padding: 22, marginBottom: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 4, flexWrap: "wrap", gap: 8 }}>
            <div>
              <div style={{ fontFamily: displayFont, fontWeight: 700, fontSize: 17 }}>Revenue — Past Trend &amp; Forecast</div>
              <div style={{ color: C.inkSoft, fontSize: 12.5 }}>
                104 weeks actuals · {WEEKS_FORECAST}-week seasonality-adjusted forecast (trend × monthly seasonal index, widening confidence band)
              </div>
            </div>
            <Legend />
          </div>
          <ResponsiveContainer width="100%" height={340}>
            <ComposedChart data={chartData} margin={{ top: 16, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid stroke={C.line} vertical={false} />
              <XAxis dataKey="date" tick={{ fontSize: 10, fill: C.inkFaint }} interval={11} tickLine={false} axisLine={{ stroke: C.line }} />
              <YAxis tickFormatter={fmtUSDk} tick={{ fontSize: 11, fill: C.inkFaint }} tickLine={false} axisLine={false} width={56} />
              <Tooltip content={<ChartTooltip />} />
              <ReferenceLine x={labelOf(TODAY_INDEX)} stroke={C.inkFaint} strokeDasharray="3 3" label={{ value: "Today", position: "top", fontSize: 11, fill: C.inkSoft }} />
              <Area type="monotone" dataKey="revenue" stroke={C.teal} fill={C.teal} fillOpacity={0.14} strokeWidth={2.4} isAnimationActive={false} connectNulls />
              <Area type="monotone" dataKey="forecastLower" stackId="ci" stroke="none" fill="transparent" isAnimationActive={false} />
              <Area type="monotone" dataKey="forecastRange" stackId="ci" stroke="none" fill={C.amber} fillOpacity={0.15} isAnimationActive={false} />
              <Line type="monotone" dataKey="forecastMean" stroke={C.amber} strokeWidth={2.4} strokeDasharray="6 4" dot={false} isAnimationActive={false} connectNulls />
            </ComposedChart>
          </ResponsiveContainer>
          <SeasonalStrip index={seasonalIndex} />
        </div>

        {/* Funnel Explorer + Segment share */}
        <div style={{ display: "grid", gridTemplateColumns: "5fr 7fr", gap: 16, marginBottom: 20 }}>
          <div className="card" style={{ padding: 22 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 2 }}>
              <div style={{ fontFamily: displayFont, fontWeight: 700, fontSize: 16 }}>Funnel Explorer</div>
            </div>
            <TabRow options={FUNNEL_DEFS} activeKey={funnelType} onChange={setFunnelType} />
            <div style={{ color: C.inkSoft, fontSize: 11.5, margin: "10px 0 14px" }}>
              {FUNNEL_DEFS.find((f) => f.key === funnelType).note}
            </div>
            <Funnel stages={FUNNEL_DEFS.find((f) => f.key === funnelType).stages} totalVisits={kpis.visits} />
            <MiniTrend
              title="Weekly conversion rate — Entry to Order Complete"
              data={funnelWeekly[funnelType]}
              color={C.navy}
            />
          </div>

          <div className="card" style={{ padding: 22 }}>
            <div style={{ fontFamily: displayFont, fontWeight: 700, fontSize: 16, marginBottom: 2 }}>Segment Mix — Entry Share vs Order Share</div>
            <div style={{ color: C.inkSoft, fontSize: 12.5, marginBottom: 16 }}>Where traffic enters vs. where revenue actually converts</div>
            <SegmentShareTable data={SEGMENT_SHARE} />
          </div>
        </div>

        {/* Segment Explorer */}
        <div className="card" style={{ padding: 22, marginBottom: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 10, marginBottom: 4 }}>
            <div>
              <div style={{ fontFamily: displayFont, fontWeight: 700, fontSize: 16 }}>Segment Explorer</div>
              <div style={{ color: C.inkSoft, fontSize: 12.5 }}>
                Per-segment funnel + weekly conversion trend — Consumer, Education, Team, Docs
              </div>
            </div>
            <div style={{ display: "flex", background: C.bg, borderRadius: 999, padding: 3, border: `1px solid ${C.line}` }}>
              {["Logged In", "Logged Out"].map((s) => (
                <button
                  key={s}
                  onClick={() => setSegmentLogin(s)}
                  style={{
                    padding: "6px 14px",
                    borderRadius: 999,
                    border: "none",
                    cursor: "pointer",
                    fontSize: 12,
                    fontWeight: 600,
                    background: segmentLogin === s ? C.navy : "transparent",
                    color: segmentLogin === s ? "#fff" : C.inkSoft,
                  }}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          <div style={{ marginTop: 14 }}>
            <TabRow options={SEGMENT_DEFS} activeKey={activeSegment} onChange={setActiveSegment} />
          </div>

          {(() => {
            const seg = SEGMENT_DEFS.find((s) => s.key === activeSegment);
            const loginFactor = segmentLogin === "Logged In" ? 1.12 : 0.85;
            const segVisits = kpis.visits * (0.15 + (hashStr(seg.key) % 100) / 400) * loginFactor;
            return (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24, marginTop: 18 }}>
                <div>
                  <div style={{ color: C.inkSoft, fontSize: 11.5, marginBottom: 10 }}>{seg.funnel.note}</div>
                  <Funnel stages={seg.funnel.stages} totalVisits={segVisits} />
                </div>
                <MiniTrend
                  title={`Weekly CVR — ${seg.label} (${segmentLogin})`}
                  data={segmentWeekly[seg.key].map((d) => ({ ...d, cvr: d.cvr * loginFactor }))}
                  color={C.teal}
                  tall
                />
              </div>
            );
          })()}
        </div>

        {/* Geo view */}
        <div className="card" style={{ padding: 22, marginBottom: 20 }}>
          <div style={{ fontFamily: displayFont, fontWeight: 700, fontSize: 16, marginBottom: 2 }}>Geo View</div>
          <div style={{ color: C.inkSoft, fontSize: 12.5, marginBottom: 16 }}>Visit share vs. revenue share by region — spot where traffic and revenue diverge</div>
          <GeoBars data={GEO_DATA} />
        </div>

        {/* Surface + Purchase type */}
        <div style={{ display: "grid", gridTemplateColumns: "6fr 3fr 3fr", gap: 16 }}>
          <div className="card" style={{ padding: 22 }}>
            <div style={{ fontFamily: displayFont, fontWeight: 700, fontSize: 16, marginBottom: 2 }}>Revenue by Surface</div>
            <div style={{ color: C.inkSoft, fontSize: 12.5, marginBottom: 14 }}>Share of net revenue across product surfaces</div>
            <SurfaceBars data={SURFACE_REVENUE} />
          </div>
          <div className="card" style={{ padding: 22 }}>
            <div style={{ fontFamily: displayFont, fontWeight: 700, fontSize: 15, marginBottom: 12 }}>Purchase Type</div>
            <DonutMini data={PURCHASE_TYPE} />
          </div>
          <div className="card" style={{ padding: 22 }}>
            <div style={{ fontFamily: displayFont, fontWeight: 700, fontSize: 15, marginBottom: 4 }}>Active Cut</div>
            <div style={{ color: C.inkSoft, fontSize: 12, marginBottom: 10 }}>Combined filter multiplier applied to this view</div>
            <div style={{ fontFamily: monoFont, fontSize: 30, fontWeight: 600, color: C.navy }}>
              {(combinedMultiplier * 100).toFixed(0)}%
            </div>
            <div style={{ color: C.inkFaint, fontSize: 11.5, marginTop: 6 }}>
              of unfiltered baseline volume — adjust filters above to drill into any segment
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---- Tab row for funnel/segment explorers ---- */
function TabRow({ options, activeKey, onChange }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
      {options.map((o) => (
        <button
          key={o.key}
          onClick={() => onChange(o.key)}
          style={{
            padding: "6px 12px",
            borderRadius: 8,
            border: `1px solid ${activeKey === o.key ? C.navy : C.line}`,
            background: activeKey === o.key ? C.navy : "#fff",
            color: activeKey === o.key ? "#fff" : C.inkSoft,
            fontSize: 12,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ---- Small weekly-trend line chart, reused by funnel + segment explorers ---- */
function MiniTrend({ title, data, color, tall }) {
  return (
    <div>
      <div style={{ fontSize: 11.5, color: C.inkFaint, marginBottom: 6, fontFamily: monoFont, marginTop: tall ? 0 : 16 }}>
        {title.toUpperCase()}
      </div>
      <ResponsiveContainer width="100%" height={tall ? 200 : 110}>
        <LineChart data={data}>
          <CartesianGrid stroke={C.line} vertical={false} />
          <XAxis dataKey="week" tick={{ fontSize: 9, fill: C.inkFaint }} interval={3} tickLine={false} axisLine={{ stroke: C.line }} />
          <YAxis tickFormatter={(v) => fmtPct(v, 1)} tick={{ fontSize: 9, fill: C.inkFaint }} tickLine={false} axisLine={false} width={40} />
          <Tooltip formatter={(v) => fmtPct(v, 2)} contentStyle={{ fontSize: 12, borderRadius: 8 }} />
          <Line type="monotone" dataKey="cvr" stroke={color} strokeWidth={2} dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function GeoBars({ data }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${data.length}, 1fr)`, gap: 20 }}>
      {data.map((d) => (
        <div key={d.name}>
          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 10 }}>{d.name}</div>
          <div style={{ marginBottom: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: C.inkSoft, marginBottom: 3 }}>
              <span>Visit share</span><span style={{ fontFamily: monoFont }}>{fmtPct(d.visitsShare, 0)}</span>
            </div>
            <div style={{ background: C.line, borderRadius: 6, height: 8 }}>
              <div style={{ width: `${d.visitsShare * 100}%`, height: "100%", background: C.navy, borderRadius: 6 }} />
            </div>
          </div>
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: C.inkSoft, marginBottom: 3 }}>
              <span>Revenue share</span><span style={{ fontFamily: monoFont }}>{fmtPct(d.revenueShare, 0)}</span>
            </div>
            <div style={{ background: C.line, borderRadius: 6, height: 8 }}>
              <div style={{ width: `${d.revenueShare * 100}%`, height: "100%", background: C.teal, borderRadius: 6 }} />
            </div>
          </div>
          <div style={{ fontSize: 10.5, marginTop: 6, color: d.revenueShare >= d.visitsShare ? C.teal : C.coral }}>
            {d.revenueShare >= d.visitsShare ? "▲ over-converts" : "▼ under-converts"} vs. traffic share
          </div>
        </div>
      ))}
    </div>
  );
}

/* ============================================================
   SUBCOMPONENTS
   ============================================================ */
function KpiCard({ label, value, delta, data, dataKey, color }) {
  return (
    <div className="card" style={{ padding: "16px 18px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <div style={{ color: C.inkSoft, fontSize: 12.5, fontWeight: 500, marginBottom: 6 }}>{label}</div>
          <div style={{ fontFamily: monoFont, fontSize: 24, fontWeight: 600, color: C.ink }}>{value}</div>
          <div style={{ marginTop: 8 }}>
            <Delta value={delta} />
          </div>
        </div>
        <div style={{ width: 84, height: 40 }}>
          <ResponsiveContainer>
            <LineChart data={data}>
              <Line type="monotone" dataKey={dataKey} stroke={color} strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}

function Legend() {
  const item = (color, label, dashed) => (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: C.inkSoft, marginLeft: 14 }}>
      <span style={{ width: 14, height: 0, borderTop: `2.5px ${dashed ? "dashed" : "solid"} ${color}` }} />
      {label}
    </span>
  );
  return (
    <div style={{ display: "flex" }}>
      {item(C.teal, "Actual")}
      {item(C.amber, "Forecast", true)}
    </div>
  );
}

function ChartTooltip({ active, payload, label }) {
  if (!active || !payload || !payload.length) return null;
  const row = payload[0].payload;
  return (
    <div style={{ background: C.navyDeep, color: "#fff", padding: "10px 12px", borderRadius: 8, fontSize: 12, fontFamily: bodyFont }}>
      <div style={{ fontFamily: monoFont, marginBottom: 4, color: "#9FB3D4" }}>{label}</div>
      {row.revenue != null && <div>Actual: <b>{fmtUSD(row.revenue)}</b></div>}
      {row.forecastMean != null && <div>Forecast: <b>{fmtUSD(row.forecastMean)}</b></div>}
    </div>
  );
}

function SeasonalStrip({ index }) {
  const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const max = Math.max(...index);
  return (
    <div style={{ marginTop: 14, paddingTop: 12, borderTop: `1px solid ${C.line}` }}>
      <div style={{ fontSize: 11, color: C.inkFaint, marginBottom: 6, fontFamily: monoFont }}>SEASONAL INDEX BY MONTH (used in forecast)</div>
      <div style={{ display: "flex", gap: 4, alignItems: "flex-end", height: 34 }}>
        {index.map((v, i) => (
          <div key={i} style={{ flex: 1, textAlign: "center" }}>
            <div
              title={`${months[i]}: ${(v * 100).toFixed(0)}%`}
              style={{
                height: `${Math.max(6, (v / max) * 30)}px`,
                background: v >= 1.05 ? C.amber : v <= 0.92 ? C.coral : C.navy,
                borderRadius: 2,
                margin: "0 auto",
                width: "70%",
              }}
            />
            <div style={{ fontSize: 9, color: C.inkFaint, marginTop: 3 }}>{months[i]}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Funnel({ stages, totalVisits }) {
  return (
    <div>
      {stages.map((s, i) => {
        const dropFromPrev = i === 0 ? null : 1 - s.pct / stages[i - 1].pct;
        return (
          <div key={s.name} style={{ marginBottom: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, marginBottom: 4 }}>
              <span style={{ fontWeight: 600 }}>{s.name}</span>
              <span style={{ fontFamily: monoFont, color: C.inkSoft }}>
                {fmtNum(totalVisits * s.pct)} · {fmtPct(s.pct)}
              </span>
            </div>
            <div style={{ background: C.line, borderRadius: 6, height: 14, overflow: "hidden" }}>
              <div
                style={{
                  width: `${s.pct * 100}%`,
                  height: "100%",
                  background: `linear-gradient(90deg, ${C.navy}, ${C.teal})`,
                  borderRadius: 6,
                }}
              />
            </div>
            {dropFromPrev != null && (
              <div style={{ fontSize: 10.5, color: C.coral, marginTop: 3 }}>−{fmtPct(dropFromPrev)} drop-off</div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function SegmentShareTable({ data }) {
  const max = Math.max(...data.map((d) => Math.max(d.entry, d.order)));
  return (
    <div>
      <div style={{ display: "flex", fontSize: 11, color: C.inkFaint, marginBottom: 8, fontFamily: monoFont }}>
        <span style={{ flex: 1 }}>SEGMENT</span>
        <span style={{ width: 90, textAlign: "right" }}>ENTRY %</span>
        <span style={{ width: 90, textAlign: "right" }}>ORDER %</span>
      </div>
      {data.map((d) => (
        <div key={d.name} style={{ marginBottom: 10 }}>
          <div style={{ display: "flex", alignItems: "center", fontSize: 12.5 }}>
            <span style={{ flex: 1, fontWeight: 500 }}>{d.name}</span>
            <span style={{ width: 90, textAlign: "right", fontFamily: monoFont, color: C.navy }}>{fmtPct(d.entry, 0)}</span>
            <span style={{ width: 90, textAlign: "right", fontFamily: monoFont, color: C.teal }}>{fmtPct(d.order, 0)}</span>
          </div>
          <div style={{ display: "flex", gap: 3, marginTop: 4, height: 6 }}>
            <div style={{ width: `${(d.entry / max) * 100}%`, background: C.navy, borderRadius: 3 }} />
            <div style={{ width: `${(d.order / max) * 100}%`, background: C.teal, borderRadius: 3 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function SurfaceBars({ data }) {
  const max = Math.max(...data.map((d) => d.value));
  const colors = [C.navy, C.teal, C.amber, C.violet];
  return (
    <div>
      {data.map((d, i) => (
        <div key={d.name} style={{ marginBottom: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, marginBottom: 4 }}>
            <span style={{ fontWeight: 500 }}>{d.name}</span>
            <span style={{ fontFamily: monoFont, color: C.inkSoft }}>{d.value}%</span>
          </div>
          <div style={{ background: C.line, borderRadius: 6, height: 10 }}>
            <div style={{ width: `${(d.value / max) * 100}%`, height: "100%", background: colors[i % colors.length], borderRadius: 6 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function DonutMini({ data }) {
  return (
    <div>
      <div style={{ height: 150 }}>
        <ResponsiveContainer>
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius={42} outerRadius={62} paddingAngle={2} isAnimationActive={false}>
              {data.map((d, i) => <Cell key={i} fill={d.color} />)}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
      </div>
      {data.map((d) => (
        <div key={d.name} style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginTop: 4 }}>
          <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ width: 8, height: 8, borderRadius: 999, background: d.color }} />
            {d.name}
          </span>
          <span style={{ fontFamily: monoFont, fontWeight: 600 }}>{d.value}%</span>
        </div>
      ))}
    </div>
  );
}
