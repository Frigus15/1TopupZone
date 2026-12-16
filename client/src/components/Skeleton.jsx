/**
 * Reusable neumorphic skeleton loading placeholders matching the monochrome OneTopup theme.
 */

export function SkeletonBlock({ width = '100%', height = 16, radius = 10, className = '', style = {} }) {
  return (
    <span
      aria-hidden="true"
      className={`ot-skel ${className}`.trim()}
      style={{
        width,
        height,
        borderRadius: radius,
        ...style,
      }}
    />
  );
}

export function QuickChipsSkeleton({ count = 4 }) {
  return (
    <section className="ot-section" aria-label="Loading quick games">
      <div className="ot-section-head">
        <SkeletonBlock width={132} height={22} radius={8} />
        <SkeletonBlock width={96} height={16} radius={8} />
      </div>
      <div className="ot-quick-grid">
        {Array.from({ length: count }).map((_, i) => (
          <div key={i} className="ot-quick-chip ot-skel-chip" aria-hidden="true">
            <SkeletonBlock width={34} height={34} radius={10} style={{ flexShrink: 0 }} />
            <SkeletonBlock width="62%" height={13} radius={6} />
          </div>
        ))}
      </div>
    </section>
  );
}

export function HomeCatalogSkeleton({ cardCount = 12 }) {
  const pillWidths = [74, 92, 108, 86];
  return (
    <div className="ot-skel-catalog" aria-busy="true" aria-label="Loading games catalog">
      <div className="category-filter-bar" aria-hidden="true">
        {pillWidths.map((w, i) => (
          <SkeletonBlock key={i} width={w} height={34} radius={9999} />
        ))}
      </div>

      <div className="catalog-section-block" style={{ marginTop: '0.85rem' }}>
        <div className="catalog-section-head" aria-hidden="true">
          <SkeletonBlock width={118} height={20} radius={8} />
          <SkeletonBlock width={84} height={15} radius={8} />
        </div>
        <div className="game-grid ot-game-grid">
          {Array.from({ length: cardCount }).map((_, i) => (
            <div key={i} className="game-card ot-game-card ot-skel-game-card" aria-hidden="true">
              <div className="card-media ot-card-media ot-skel" />
              <div className="ot-card-body">
                <SkeletonBlock width="76%" height={12} radius={6} style={{ margin: '0.25rem auto 0' }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function ProductPageSkeleton({ packCount = 8 }) {
  return (
    <div className="subpage-shell" aria-busy="true" aria-label="Loading product details">
      <div className="page-card ot-skel-product-head" aria-hidden="true">
        <SkeletonBlock width={86} height={86} radius={20} style={{ flexShrink: 0 }} />
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
          <SkeletonBlock width="42%" height={24} radius={8} />
          <SkeletonBlock width="28%" height={14} radius={7} />
          <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.15rem' }}>
            <SkeletonBlock width={96} height={26} radius={9999} />
            <SkeletonBlock width={110} height={26} radius={9999} />
          </div>
        </div>
      </div>

      <div className="page-card" style={{ marginTop: '1rem' }} aria-hidden="true">
        <SkeletonBlock width={180} height={20} radius={8} style={{ marginBottom: '1rem' }} />
        <div className="ot-skel-pack-grid">
          {Array.from({ length: packCount }).map((_, i) => (
            <div key={i} className="ot-skel-pack-tile">
              <SkeletonBlock width="68%" height={14} radius={6} />
              <SkeletonBlock width="44%" height={18} radius={7} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function CardListSkeleton({ rows = 4 }) {
  return (
    <div className="orders-list-wrap" aria-busy="true" aria-label="Loading items">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="order-row-card ot-skel-row-card" aria-hidden="true">
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
            <SkeletonBlock width={i % 2 === 0 ? '54%' : '46%'} height={15} radius={6} />
            <SkeletonBlock width={i % 2 === 0 ? '36%' : '32%'} height={12} radius={6} />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <SkeletonBlock width={68} height={15} radius={6} />
            <SkeletonBlock width={76} height={24} radius={9999} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="dash-shell" aria-busy="true" aria-label="Loading dashboard">
      <div className="page-header-card" aria-hidden="true">
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
          <SkeletonBlock width={220} height={26} radius={8} />
          <SkeletonBlock width={310} height={14} radius={6} />
        </div>
        <SkeletonBlock width={148} height={58} radius={16} />
      </div>

      <div className="ot-skel-kpi-grid" aria-hidden="true">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="page-card ot-skel-kpi-card">
            <SkeletonBlock width="52%" height={12} radius={6} />
            <SkeletonBlock width="68%" height={24} radius={8} />
          </div>
        ))}
      </div>

      <div className="subpage-grid-2" style={{ marginTop: '1rem' }}>
        <div className="page-card">
          <SkeletonBlock width={160} height={20} radius={8} style={{ marginBottom: '0.9rem' }} />
          <CardListSkeleton rows={4} />
        </div>
        <div className="page-card">
          <SkeletonBlock width={180} height={20} radius={8} style={{ marginBottom: '0.9rem' }} />
          <CardListSkeleton rows={4} />
        </div>
      </div>
    </div>
  );
}

export function WalletPageSkeleton() {
  return (
    <div className="subpage-grid-2" aria-busy="true" aria-label="Loading wallet">
      <div className="page-card" aria-hidden="true">
        <SkeletonBlock width={190} height={22} radius={8} style={{ marginBottom: '0.9rem' }} />
        <SkeletonBlock width="100%" height={46} radius={14} style={{ marginBottom: '0.75rem' }} />
        <SkeletonBlock width="100%" height={110} radius={16} style={{ marginBottom: '0.85rem' }} />
        <SkeletonBlock width="52%" height={42} radius={9999} />
      </div>
      <div className="page-card" aria-hidden="true">
        <SkeletonBlock width={165} height={22} radius={8} style={{ marginBottom: '0.9rem' }} />
        <CardListSkeleton rows={5} />
      </div>
    </div>
  );
}

export function TableRowsSkeleton({ cols = 6, rows = 5 }) {
  return Array.from({ length: rows }).map((_, rIdx) => (
    <tr key={rIdx} aria-hidden="true">
      {Array.from({ length: cols }).map((__, cIdx) => {
        const w = cIdx === 0 ? '72%' : cIdx === cols - 1 ? '64%' : (rIdx + cIdx) % 2 === 0 ? '82%' : '62%';
        return (
          <td key={cIdx}>
            <SkeletonBlock width={w} height={14} radius={6} />
          </td>
        );
      })}
    </tr>
  ));
}

export function AdminCardsSkeleton({ count = 6 }) {
  return (
    <div className="admin-products-grid" aria-busy="true" aria-label="Loading products">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="product-admin-card" aria-hidden="true">
          <div className="product-card-top" style={{ display: 'flex', gap: '0.8rem', alignItems: 'center' }}>
            <SkeletonBlock width={54} height={54} radius={14} style={{ flexShrink: 0 }} />
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              <SkeletonBlock width="70%" height={15} radius={6} />
              <SkeletonBlock width="45%" height={12} radius={6} />
            </div>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.85rem' }}>
            <SkeletonBlock width="48%" height={32} radius={10} />
            <SkeletonBlock width="48%" height={32} radius={10} />
          </div>
        </div>
      ))}
    </div>
  );
}
