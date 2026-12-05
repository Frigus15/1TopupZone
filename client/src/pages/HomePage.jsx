import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import AlertBanner from '../components/AlertBanner';
import '../styles/home.css';

const HERO_SLIDES = [
  {
    badge: 'WELCOME TO 1TOPUPZONE',
    titlePrefix: 'INSTANT AUTOMATED ',
    titlePink: 'USDT TOP-UP',
    desc: 'Fast direct API in-game delivery in under 30 seconds • Safe, reliable & 100% Guaranteed',
    chips: ['Instant API Delivery', '🛡️ Official Partner', '💎 Instant USDT Credits'],
    bg: "linear-gradient(90deg, rgba(20,66,52,0.92) 0%, rgba(20,66,52,0.65) 55%, rgba(255,26,117,0.35) 100%), url('https://images.unsplash.com/photo-1542751371-adc38448a05e?auto=format&fit=crop&w=1200&q=80')",
  },
  {
    badge: 'LIVE API CHECK',
    titlePrefix: 'FAST PLAYER ID ',
    titlePink: 'VERIFICATION',
    desc: 'Verify your in-game nickname instantly against official publisher servers before placing your order.',
    chips: ['✓ Instant IGN Check', '🎯 ID Only'],
    bg: "linear-gradient(90deg, rgba(20,66,52,0.92) 0%, rgba(20,66,52,0.65) 55%, rgba(255,26,117,0.35) 100%), url('https://images.unsplash.com/photo-1579373903781-fd5c0c30c4cd?auto=format&fit=crop&w=1200&q=80')",
  },
  {
    badge: 'REAL-TIME CATALOG',
    titlePrefix: 'OFFICIAL PACKS & ',
    titlePink: 'WALLET CHECKOUT',
    desc: 'Zero account password required • Direct publisher dispatch paid cleanly from your account wallet.',
    chips: ['🔒 Account Safe', 'Instant Dispatch'],
    bg: "linear-gradient(90deg, rgba(20,66,52,0.92) 0%, rgba(20,66,52,0.65) 55%, rgba(255,26,117,0.35) 100%), url('https://images.unsplash.com/photo-1511512578047-dfb367046420?auto=format&fit=crop&w=1200&q=80')",
  },
];

const FALLBACK_IMG =
  'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="100%25" height="100%25" fill="%23144234"/><text x="50%25" y="54%25" fill="%23FAF4E8" font-family="sans-serif" font-size="42" font-weight="bold" text-anchor="middle">1T</text></svg>';

const HERO_SPARKLES = [
  { left: '16%', bottom: '6%', size: 6, dur: '6.8s', delay: '0s' },
  { left: '34%', bottom: '14%', size: 8, dur: '8.2s', delay: '1.1s' },
  { left: '52%', bottom: '4%', size: 5, dur: '7.4s', delay: '2.3s' },
  { left: '68%', bottom: '18%', size: 7, dur: '9.1s', delay: '0.6s' },
  { left: '81%', bottom: '8%', size: 6, dur: '7.9s', delay: '1.8s' },
  { left: '90%', bottom: '12%', size: 5, dur: '8.6s', delay: '2.9s' },
];

export default function HomePage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [games, setGames] = useState([]);
  const [customCategories, setCustomCategories] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [loadingGames, setLoadingGames] = useState(true);
  const [gamesError, setGamesError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [slideIdx, setSlideIdx] = useState(0);

  const searchHeaderRef = useRef(null);
  const swipeStartX = useRef(null);

  const loadGames = useCallback(async () => {
    setLoadingGames(true);
    setGamesError('');
    try {
      const data = await apiRequest('/api/games?category=all');
      if (data?.success) {
        const sorted = (data.games || []).slice().sort((a, b) =>
          String(a?.name || '').localeCompare(String(b?.name || ''), undefined, { sensitivity: 'base' })
        );
        setGames(sorted);
        setCustomCategories(
          Array.isArray(data.categories) ? data.categories.map((c) => String(c || '').trim()).filter(Boolean) : []
        );
      }
    } catch (err) {
      const msg = err.message || 'Error connecting to Game Server Gateway';
      setGamesError(msg);
      showToast(msg, 'error');
    } finally {
      setLoadingGames(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadGames();
  }, [loadGames, user?.id, user?.role]);

  useEffect(() => {
    const id = setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % HERO_SLIDES.length);
    }, 5000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    function handleOutsideClick(e) {
      if (searchHeaderRef.current && !searchHeaderRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const filteredGames = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return games;
    return games.filter(
      (g) =>
        String(g.name || '').toLowerCase().includes(q) ||
        String(g.publisher || '').toLowerCase().includes(q) ||
        String(g.category || '').toLowerCase().includes(q) ||
        (g.isTrending && 'trending'.includes(q))
    );
  }, [games, searchQuery]);

  const categoryTabs = useMemo(() => {
    const trendingCount = filteredGames.filter((g) => g.isTrending).length;
    const customLowerSet = new Set(customCategories.map((c) => c.toLowerCase()));
    const tabs = [{ key: 'all', label: 'All', count: filteredGames.length }];
    if (trendingCount > 0) {
      tabs.push({ key: 'trending', label: 'Trending', count: trendingCount, isTrendingTab: true });
    }
    const defaultGamesCount = filteredGames.filter(
      (g) => !g.isTrending && (!customLowerSet.has(String(g.category || '').toLowerCase()) || g.category === 'Games')
    ).length;
    tabs.push({ key: 'games', label: 'Games', count: defaultGamesCount });

    customCategories.forEach((cat) => {
      const count = filteredGames.filter(
        (g) => String(g.category || '').trim().toLowerCase() === cat.toLowerCase()
      ).length;
      tabs.push({ key: cat, label: cat, count });
    });
    return tabs;
  }, [filteredGames, customCategories]);

  const visibleSections = useMemo(() => {
    const customLowerSet = new Set(customCategories.map((c) => c.toLowerCase()));
    const isInCustomCat = (g) => customLowerSet.has(String(g.category || '').trim().toLowerCase());

    if (selectedCategory === 'trending') {
      const list = filteredGames.filter((g) => g.isTrending);
      return list.length > 0 ? [{ key: 'trending', title: 'Trending', isTrendingSection: true, items: list }] : [];
    }
    if (selectedCategory === 'games') {
      const list = filteredGames.filter((g) => !g.isTrending && !isInCustomCat(g));
      return list.length > 0 ? [{ key: 'games', title: 'Games', isTrendingSection: false, items: list }] : [];
    }
    if (selectedCategory !== 'all') {
      const list = filteredGames.filter(
        (g) => String(g.category || '').trim().toLowerCase() === selectedCategory.toLowerCase()
      );
      return list.length > 0 ? [{ key: selectedCategory, title: selectedCategory, isTrendingSection: false, items: list }] : [];
    }

    // Default 'all' view: Trending on top -> Games by default -> Custom Admin Categories below
    const sections = [];
    const trendingList = filteredGames.filter((g) => g.isTrending);
    if (trendingList.length > 0) {
      sections.push({ key: 'trending', title: 'Trending', isTrendingSection: true, items: trendingList });
    }

    const defaultGamesList = filteredGames.filter((g) => !g.isTrending && !isInCustomCat(g));
    if (defaultGamesList.length > 0) {
      sections.push({ key: 'games', title: 'Games', isTrendingSection: false, items: defaultGamesList });
    }

    customCategories.forEach((cat) => {
      const items = filteredGames.filter(
        (g) => !g.isTrending && String(g.category || '').trim().toLowerCase() === cat.toLowerCase()
      );
      if (items.length > 0) {
        sections.push({ key: cat, title: cat, isTrendingSection: false, items });
      }
    });

    return sections;
  }, [filteredGames, customCategories, selectedCategory]);

  function openGame(gameId) {
    if (!gameId) return;
    navigate(`/product/${encodeURIComponent(gameId)}`);
  }

  const walletBalance = Number(user?.walletBalance || 0).toFixed(2);

  return (
    <div className="app-layout">
      {/* Left Floating Widgets */}
      <aside className="side-panel left-panel">
        <div className="neu-card balance-widget">
          <div className="card-head">
            <span className="widget-subtitle">TOTAL BALANCE</span>
            <Link to="/wallet" className="neu-icon-btn small-btn" title="Add Funds">
              +
            </Link>
          </div>
          <div className="balance-display">
            <span className="currency-symbol">USDT</span>
            <span className="balance-amount">{walletBalance}</span>
          </div>
          <div className="sparkline-container">
            <svg className="sparkline" viewBox="0 0 100 35" preserveAspectRatio="none">
              <defs>
                <linearGradient id="sparkGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#144333" />
                  <stop offset="100%" stopColor="#FF2387" />
                </linearGradient>
              </defs>
              <path
                d="M0,28 Q15,10 30,22 T60,8 T85,18 T100,4"
                fill="none"
                stroke="url(#sparkGradient)"
                strokeWidth="2.5"
              />
            </svg>
            <div className="spark-labels">
              <span>Daily Volume</span>
              <span className="spark-change">+18.5% ↗</span>
            </div>
          </div>
        </div>

        <div className="neu-card promo-feature-widget">
          <div className="feature-icon-badge">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <line x1="19" y1="8" x2="19" y2="14" />
              <line x1="22" y1="11" x2="16" y2="11" />
            </svg>
          </div>
          <h4>TOP-UP WITH ID</h4>
          <p className="tagline">Fast • Safe • Trusted</p>
          <p className="sub-desc">No password needed. Enter your Player ID for instant in-game USDT credit.</p>
          <button
            type="button"
            className="neu-btn primary-btn full-width"
            onClick={() => document.getElementById('gamesSection')?.scrollIntoView({ behavior: 'smooth' })}
          >
            Direct Top-Up
          </button>
        </div>

        <div className="neu-card secure-widget">
          <div className="shield-icon">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              <path d="M9 12l2 2 4-4" />
            </svg>
          </div>
          <h4>SECURE WALLET</h4>
          <span className="highlight-pink">ADMIN MANAGED</span>
          <p>Fast wallet balance checkout. Contact our Admin anytime to top up your account balance.</p>
        </div>
      </aside>

      {/* Center Stage */}
      <div className="center-stage">
        <section className="hero-carousel-container">
          <div className="neu-card hero-carousel neu-convex">
            <div
              className="hero-slides"
              onTouchStart={(e) => {
                swipeStartX.current = e.touches[0].clientX;
              }}
              onTouchEnd={(e) => {
                if (swipeStartX.current === null) return;
                const diff = e.changedTouches[0].clientX - swipeStartX.current;
                swipeStartX.current = null;
                if (Math.abs(diff) > 40) {
                  setSlideIdx((prev) =>
                    diff < 0 ? (prev + 1) % HERO_SLIDES.length : (prev - 1 + HERO_SLIDES.length) % HERO_SLIDES.length
                  );
                }
              }}
            >
              {HERO_SLIDES.map((slide, idx) => (
                <div
                  key={slide.badge}
                  className={`hero-slide ${idx === slideIdx ? 'active' : ''}`}
                >
                  <div className="hero-slide-bg" style={{ backgroundImage: slide.bg }} aria-hidden="true" />
                  <div className="hero-content">
                    <span className="hero-badge">{slide.badge}</span>
                    <h2>
                      {slide.titlePrefix}
                      <span className="pink-text">{slide.titlePink}</span>
                    </h2>
                    <p>{slide.desc}</p>
                    <div className="hero-features-chips">
                      {slide.chips.map((c) => (
                        <span key={c}>{c}</span>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {HERO_SPARKLES.map((sp, i) => (
              <span
                key={i}
                className="soft-sparkle-dot"
                aria-hidden="true"
                style={{
                  width: `${sp.size}px`,
                  height: `${sp.size}px`,
                  left: sp.left,
                  bottom: sp.bottom,
                  '--dur': sp.dur,
                  '--delay': sp.delay,
                }}
              />
            ))}

            <div className="carousel-nav">
              <div className="carousel-dots">
                {HERO_SLIDES.map((s, idx) => (
                  <button
                    key={s.badge}
                    type="button"
                    aria-label={`Slide ${idx + 1}`}
                    className={`dot ${idx === slideIdx ? 'active' : ''}`}
                    onClick={() => setSlideIdx(idx)}
                  />
                ))}
              </div>
            </div>
          </div>
        </section>

        <div className="platform-marquee-wrap">
          <div className="marquee-track">
            <div className="marquee-text">
              <span>1TopupZone • Official Automated Gaming Top-Up Platform</span>
              <span className="marquee-sep">•</span>
              <span>💳 Instant Wallet Balance Checkout • Fast USDT Top-Ups</span>
              <span className="marquee-sep">•</span>
              <span>🚀 100% Automated In-Game ID Delivery Under 30 Seconds</span>
              <span className="marquee-sep">•</span>
              <span>🛡️ Official Publisher API Partner • Zero Ban Risk Guaranteed</span>
              <span className="marquee-sep">•</span>
              <span>🎧 24/7 Dedicated Live Support &amp; Instant Auto-Dispatched Credits</span>
              <span className="marquee-sep">•</span>
              <span>1TopupZone • Official Automated Gaming Top-Up Platform</span>
              <span className="marquee-sep">•</span>
              <span>💳 Instant Wallet Balance Checkout • Fast USDT Top-Ups</span>
            </div>
          </div>
        </div>

        <section className="games-section" id="gamesSection">
          <div className="games-search-header" ref={searchHeaderRef}>
            <div className="games-search-input-wrap">
              <svg
                className="search-icon-svg"
                width="19"
                height="19"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
              >
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <input
                id="gameSearchInput"
                type="text"
                placeholder="Search or select a game..."
                autoComplete="off"
                value={searchQuery}
                onFocus={() => setDropdownOpen(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setDropdownOpen(true);
                }}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="clear-search-btn"
                  title="Clear search"
                  onClick={() => setSearchQuery('')}
                >
                  ✕
                </button>
              )}
              <button
                type="button"
                className={`search-dropdown-toggle-btn ${dropdownOpen ? 'open' : ''}`}
                title="Browse game list"
                aria-label="Toggle game list"
                onClick={() => setDropdownOpen((v) => !v)}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>
            </div>

            {dropdownOpen && (
              <div className="games-search-dropdown-menu">
                {filteredGames.length === 0 ? (
                  <div style={{ padding: '0.85rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
                    No matching games found.
                  </div>
                ) : (
                  filteredGames.map((g) => (
                    <div
                      key={g.id}
                      className="dropdown-game-item"
                      onClick={() => {
                        setDropdownOpen(false);
                        openGame(g.id);
                      }}
                    >
                      <div className="dropdown-game-left">
                        <img
                          className="dropdown-game-img"
                          src={g.image || FALLBACK_IMG}
                          alt={g.name}
                          loading="lazy"
                          onError={(e) => {
                            e.currentTarget.src = FALLBACK_IMG;
                          }}
                        />
                        <div className="dropdown-game-meta">
                          <span className="dropdown-game-title">{g.name}</span>
                          <span className="dropdown-game-cat">{g.publisher || 'Official Top-Up'}</span>
                        </div>
                      </div>
                      <div className="dropdown-game-right">
                        <span className="dropdown-topup-badge">Top-Up</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          {/* Category Filter Section Bar */}
          {!gamesError && !loadingGames && games.length > 0 && (
            <div className="category-filter-bar" role="tablist" aria-label="Product categories">
              {categoryTabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={selectedCategory === tab.key}
                  className={`cat-pill-btn ${selectedCategory === tab.key ? 'active' : ''} ${
                    tab.isTrendingTab ? 'trending-tab' : ''
                  }`}
                  onClick={() => setSelectedCategory(tab.key)}
                >
                  <span>{tab.label}</span>
                  <span className="cat-pill-count">{tab.count}</span>
                </button>
              ))}
            </div>
          )}

          {gamesError ? (
            <AlertBanner
              variant="error"
              title="Could Not Load Games Catalog"
              message={gamesError}
              actionLabel="Retry"
              onAction={loadGames}
            />
          ) : loadingGames ? (
            <div className="empty-games-state">
              <p style={{ fontWeight: 600, color: 'var(--forest-green)' }}>Loading catalog...</p>
            </div>
          ) : visibleSections.length === 0 ? (
            <div className="empty-games-state neu-card">
              <p style={{ fontWeight: 700, color: 'var(--forest-green)', fontSize: '1.05rem' }}>
                No products found
              </p>
              <span style={{ fontSize: '0.86rem', color: 'var(--text-muted)' }}>
                Try clearing your search or switching category filters.
              </span>
            </div>
          ) : (
            <div className="catalog-sections-stack">
              {visibleSections.map((sec) => (
                <div key={sec.key} className="catalog-section-block">
                  <div className="catalog-section-head">
                    <div className="catalog-section-title-wrap">
                      <h3>{sec.title}</h3>
                      {sec.isTrendingSection && <span className="section-trending-badge">Trending</span>}
                    </div>
                    <span className="catalog-section-count">{sec.items.length} products</span>
                  </div>
                  <div className="game-grid">
                    {sec.items.map((game) => (
                      <div key={game.id} className="game-card" onClick={() => openGame(game.id)}>
                        <div className="card-media">
                          <img
                            src={game.image || FALLBACK_IMG}
                            alt={game.name}
                            loading="lazy"
                            onError={(e) => {
                              e.currentTarget.src = FALLBACK_IMG;
                            }}
                          />
                          {game.isTrending && <span className="card-trending-tag">Trending</span>}
                          <span className="card-instant-tag">Instant ID</span>
                        </div>
                        <div className="card-body">
                          <span className="card-publisher">{game.publisher}</span>
                          <h4 className="card-title">{game.name}</h4>
                          <div className="card-footer">
                            <button type="button" className="buy-pill-btn">
                              Top-Up
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
