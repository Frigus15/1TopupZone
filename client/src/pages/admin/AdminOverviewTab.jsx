export default function AdminOverviewTab({
  overviewStats,
  telemetry,
  recentOrders,
  onRefreshTelemetry,
  onViewAllOrders,
  onInspectOrder,
  onOpenStatus,
  onRefundOrder,
}) {
  const trend = telemetry?.salesTrend || [];
  const totalVol = trend.reduce((s, d) => s + (Number(d.revenue) || 0), 0);
  const totalComp = trend.reduce((s, d) => s + (Number(d.completed) || 0), 0);
  const avgTicket = totalComp > 0 ? totalVol / totalComp : 0;
  const maxRev = Math.max(...trend.map((d) => Number(d.revenue) || 0), 10);
  const chartHeight = 110;
  const chartWidth = 640;
  const stepX = chartWidth / Math.max(trend.length - 1, 1);

  const points = trend.map((d, i) => ({
    x: Math.round(i * stepX),
    y: Math.round(chartHeight - ((Number(d.revenue) || 0) / maxRev) * (chartHeight - 20) - 10),
    ...d,
  }));

  const polyPoints = points.length
    ? [`0,${chartHeight}`, ...points.map((p) => `${p.x},${p.y}`), `${chartWidth},${chartHeight}`].join(' ')
    : '';
  const linePoints = points.map((p) => `${p.x},${p.y}`).join(' ');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div className="admin-kpi-grid">
        <div className="admin-kpi-card">
          <div className="admin-kpi-label">Topix Wholesale Balance</div>
          <div className="admin-kpi-value">{Number(overviewStats?.topixBalance ?? telemetry?.topix?.balance ?? 0).toFixed(2)} USD</div>
          <div className="admin-kpi-sub">
            {overviewStats?.topixConfigured ? '🟢 Topix Live Reseller Gateway' : '🟡 Test / Sandbox Mode'}
          </div>
        </div>
        <div className="admin-kpi-card">
          <div className="admin-kpi-label">Smile.One Balance</div>
          <div className="admin-kpi-value">
            {overviewStats?.smileBalance != null
              ? `${Number(overviewStats.smileBalance).toFixed(2)} SC`
              : overviewStats?.smileConfigured
              ? '-- SC'
              : '0.00 SC'}
          </div>
          <div className="admin-kpi-sub">
            {!overviewStats?.smileConfigured
              ? '🟡 Smile.One Not Configured'
              : overviewStats?.smileBalanceBr != null && overviewStats?.smileBalancePh != null
              ? `🟢 BR: ${Number(overviewStats.smileBalanceBr).toFixed(2)} SC • PH: ${Number(overviewStats.smileBalancePh).toFixed(2)} SC`
              : overviewStats?.smileBalanceBr != null
              ? '🟢 Smile.One BR Live'
              : overviewStats?.smileBalancePh != null
              ? '🟢 Smile.One PH Live'
              : `🔴 ${overviewStats?.smileError || 'Connection Error'}`}
          </div>
        </div>
        <div className="admin-kpi-card">
          <div className="admin-kpi-label">Total Orders</div>
          <div className="admin-kpi-value">{overviewStats?.totalOrders ?? 0}</div>
          <div className="admin-kpi-sub">
            {overviewStats?.completedOrders ?? 0} completed • {overviewStats?.processingOrders ?? 0} processing
          </div>
        </div>
        <div className="admin-kpi-card">
          <div className="admin-kpi-label">User Wallet Liabilities</div>
          <div className="admin-kpi-value">{Number(overviewStats?.totalUserLiabilities || 0).toFixed(2)} USDT</div>
          <div className="admin-kpi-sub">
            {telemetry?.topix?.pingMs != null ? `Gateway ping: ${telemetry.topix.pingMs}ms` : 'Engine Live & Operational'}
          </div>
        </div>
      </div>

      {/* 7-Day Sales Trend */}
      <div className="admin-card">
        <div className="admin-card-head">
          <div>
            <h3>📈 7-Day Store Performance</h3>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              Gross: {totalVol.toFixed(2)} USDT • Completed: {totalComp} • Avg Ticket: {avgTicket.toFixed(2)} USDT
            </span>
          </div>
          <button type="button" className="action-btn-sm" onClick={onRefreshTelemetry}>
            🔄 Refresh Telemetry
          </button>
        </div>

        {points.length > 0 ? (
          <div style={{ width: '100%', overflowX: 'auto' }}>
            <svg viewBox={`0 0 ${chartWidth} ${chartHeight + 28}`} style={{ width: '100%', minWidth: 460, height: 150, overflow: 'visible' }}>
              <defs>
                <linearGradient id="adminSalesGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#059669" stopOpacity="0.35" />
                  <stop offset="100%" stopColor="#059669" stopOpacity="0.02" />
                </linearGradient>
              </defs>
              <line x1="0" y1={chartHeight} x2={chartWidth} y2={chartHeight} stroke="rgba(20,66,52,0.12)" strokeWidth="1" />
              <polygon points={polyPoints} fill="url(#adminSalesGrad)" />
              <polyline points={linePoints} fill="none" stroke="#059669" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
              {points.map((p) => (
                <g key={p.date || p.x}>
                  <circle cx={p.x} cy={p.y} r="4" fill="#059669" stroke="#FFF" strokeWidth="2" />
                  <text x={p.x} y={chartHeight + 17} textAnchor="middle" fontSize="10" fill="var(--text-muted)">
                    {p.label || (p.date ? p.date.slice(5) : '')}
                  </text>
                  <text x={p.x} y={Math.max(p.y - 7, 10)} textAnchor="middle" fontSize="10" fontWeight="700" fill="var(--forest-green)">
                    ${Number(p.revenue || 0).toFixed(0)}
                  </text>
                </g>
              ))}
            </svg>
          </div>
        ) : (
          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>Telemetry trend data loading...</p>
        )}
      </div>

      {/* Recent Orders */}
      <div className="admin-card">
        <div className="admin-card-head">
          <h3>🧾 Recent Orders</h3>
          <button type="button" className="neu-btn pink-btn" style={{ padding: '0.45rem 0.9rem', fontSize: '0.8rem' }} onClick={onViewAllOrders}>
            View All Orders →
          </button>
        </div>

        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Order ID</th>
                <th>Time</th>
                <th>Game &amp; Pack</th>
                <th>Player</th>
                <th>Amount</th>
                <th>Status</th>
                <th>Reference</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {(!recentOrders || recentOrders.length === 0) ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>
                    No orders found.
                  </td>
                </tr>
              ) : (
                recentOrders.map((o) => (
                  <tr key={o.orderId}>
                    <td>
                      <button
                        type="button"
                        style={{ background: 'none', border: 'none', color: 'var(--forest-green)', fontWeight: 700, cursor: 'pointer' }}
                        onClick={() => onInspectOrder(o.orderId)}
                      >
                        {o.orderId}
                      </button>
                    </td>
                    <td style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      {new Date(o.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </td>
                    <td>
                      <strong>{o.gameName}</strong>
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>{o.packageTitle}</div>
                    </td>
                    <td>
                      {o.playerId}
                      <div style={{ fontSize: '0.75rem', color: 'var(--forest-green)', fontWeight: 600 }}>{o.ign || '-'}</div>
                    </td>
                    <td><strong>{Number(o.amount).toFixed(2)} USDT</strong></td>
                    <td><span className={`status-badge status-${o.status}`}>{o.status}</span></td>
                    <td><code className="mono" style={{ fontSize: '0.74rem' }}>{o.reference || '-'}</code></td>
                    <td>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        <button type="button" className="action-btn-sm" onClick={() => onInspectOrder(o.orderId)}>👁️ Inspect</button>
                        <button type="button" className="action-btn-sm" onClick={() => onOpenStatus(o.orderId)}>Status</button>
                        {o.status !== 'Refunded' && (
                          <button type="button" className="action-btn-sm" style={{ color: '#DC2626' }} onClick={() => onRefundOrder(o.orderId)}>
                            Refund
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
