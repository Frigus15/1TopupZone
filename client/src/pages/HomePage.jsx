import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import AlertBanner from '../components/AlertBanner';
import { HomeCatalogSkeleton, QuickChipsSkeleton } from '../components/Skeleton';
import '../styles/home.css';

const FALLBACK_IMG =
  'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="100%25" height="100%25" fill="%23144234"/><text x="50%25" y="54%25" fill="%23FAF4E8" font-family="sans-serif" font-size="42" font-weight="bold" text-anchor="middle">1T</text></svg>';

export default function HomePage() {
  const { user, openAuthModal } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [games, setGames] = useState([]);
  const [customCategories, setCustomCategories] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [loadingGames, setLoadingGames] = useState(true);
  const [gamesError, setGamesError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const searchHeaderRef = useRef(null);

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
  const hourNow = new Date().getHours();
  const greetingText = hourNow < 12 ? 'Good morning' : hourNow < 17 ? 'Good afternoon' : 'Good evening';
  const quickGames = useMemo(() => {
    const trendingFirst = games.filter((g) => g.isTrending);
    const rest = games.filter((g) => !g.isTrending);
    return [...trendingFirst, ...rest].slice(0, 4);
  }, [games]);

  return (
    <div className="ot-home-wrap">
      {/* Full-Bleed Dark Obsidian Hero Header (OneTopup Style) */}
      <section className="ot-hero-banner">
        <div className="ot-hero-inner">
          <div className="ot-hero-left">
            <span className="ot-greeting-text">
              {greetingText}
              {user?.username ? `, ${user.username}` : ''} 👋
            </span>
            <div className="ot-hero-cta-row">
              <button
                type="button"
                className="ot-btn-chrome"
                onClick={() => document.getElementById('gamesSection')?.scrollIntoView({ behavior: 'smooth' })}
              >
                Browse games
              </button>
              <Link to="/queries" className="ot-btn-ghost">
                Get help
              </Link>
            </div>
          </div>

          <div className="ot-hero-wallet-card">
            <div className="ot-wallet-card-top">
              <div>
                <span className="ot-wallet-label">WALLET BALANCE</span>
                <div className="ot-wallet-value">
                  {user ? `${walletBalance} USDT` : 'Sign in to pay faster'}
                </div>
              </div>
              {user ? (
                <Link to="/wallet" className="ot-btn-chrome sm">
                  + Add Balance
                </Link>
              ) : (
                <button
                  type="button"
                  className="ot-btn-chrome sm"
                  onClick={() => openAuthModal('login')}
                >
                  Sign In
                </button>
              )}
            </div>

            <div className="ot-wallet-actions-grid">
              <Link to="/orders" className="ot-wallet-action-tile">
                <span>📦</span>
                <small>Orders</small>
              </Link>
              <Link to="/dashboard" className="ot-wallet-action-tile">
                <span>📊</span>
                <small>Dashboard</small>
              </Link>
              <Link to="/wallet" className="ot-wallet-action-tile">
                <span>💳</span>
                <small>Wallet</small>
              </Link>
              <Link to="/track-order" className="ot-wallet-action-tile">
                <span>🔍</span>
                <small>Track</small>
              </Link>
            </div>
          </div>
        </div>
      </section>

      <div className="ot-main-container">
        {/* Quick Access Chips Row ("Top up again") */}
        {loadingGames && quickGames.length === 0 ? (
          <QuickChipsSkeleton count={4} />
        ) : quickGames.length > 0 && (
          <section className="ot-section">
            <div className="ot-section-head">
              <h2>Top up again</h2>
              <button
                type="button"
                className="ot-text-link"
                onClick={() => document.getElementById('gamesSection')?.scrollIntoView({ behavior: 'smooth' })}
              >
                View all games ›
              </button>
            </div>
            <div className="ot-quick-grid">
              {quickGames.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  className="ot-quick-chip"
                  onClick={() => openGame(g.id)}
                >
                  <img
                    src={g.image || FALLBACK_IMG}
                    alt={g.name}
                    loading="lazy"
                    onError={(e) => {
                      e.currentTarget.src = FALLBACK_IMG;
                    }}
                  />
                  <span>{g.name}</span>
                  <span className="ot-quick-arrow">›</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Catalog Section */}
        <section className="games-section" id="gamesSection">
          <div className="ot-section-head">
            <h2>Choose your game</h2>
            <span className="catalog-section-count">{filteredGames.length} games</span>
          </div>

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
            <HomeCatalogSkeleton cardCount={12} />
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
                  <div className="game-grid ot-game-grid">
                    {sec.items.map((game) => (
                      <div key={game.id} className="game-card ot-game-card" onClick={() => openGame(game.id)}>
                        <div className="card-media ot-card-media">
                          <img
                            src={game.image || FALLBACK_IMG}
                            alt={game.name}
                            loading="lazy"
                            onError={(e) => {
                              e.currentTarget.src = FALLBACK_IMG;
                            }}
                          />
                          {game.isTrending && <span className="card-trending-tag">Trending</span>}
                        </div>
                        <div className="card-body ot-card-body">
                          <h4 className="card-title ot-card-title">{game.name}</h4>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Bottom 2-Column Dark Obsidian Info Row (3 Steps + Support) */}
        <section className="ot-info-row">
          <div className="ot-dark-card">
            <div className="ot-dark-card-head">
              <h2>Top up in 3 steps</h2>
              <span>Fast, direct in-game delivery</span>
            </div>
            <div className="ot-steps-list">
              <div className="ot-step-item">
                <span className="ot-step-num">1</span>
                <div>
                  <strong>Pick a game</strong>
                  <p>Choose your title and pack amount from our catalog.</p>
                </div>
              </div>
              <div className="ot-step-item">
                <span className="ot-step-num">2</span>
                <div>
                  <strong>Enter player ID</strong>
                  <p>Verify your in-game nickname right in checkout.</p>
                </div>
              </div>
              <div className="ot-step-item">
                <span className="ot-step-num">3</span>
                <div>
                  <strong>Pay &amp; receive</strong>
                  <p>Pay from your USDT wallet for instant delivery.</p>
                </div>
              </div>
            </div>
          </div>

          <div className="ot-dark-card ot-help-card">
            <div className="ot-dark-card-head">
              <h2>Need help with an order?</h2>
              <span>Track live fulfillment or contact 24/7 support</span>
            </div>
            <p className="ot-help-desc">
              Every order includes live delivery tracking and automatic wallet refund protection if an upstream dispatch fails.
            </p>
            <div className="ot-help-actions">
              <Link to="/queries" className="ot-btn-chrome sm">
                Open Support Ticket
              </Link>
              <Link to="/track-order" className="ot-btn-ghost sm">
                Track Order
              </Link>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
