/**
 * 1TopupZone • Front-End Application Logic
 * Neumorphic Automated Gaming Top-Up Platform
 */

document.addEventListener('DOMContentLoaded', () => {
  // Global State
  let gamesList = [];
  let currentCategory = 'all';
  let activeGame = null;
  let selectedPack = null;
  let verifiedPlayer = null;
  let currentWalletBalance = 0.00;
  const esc = (s) => (window.escapeHtml ? window.escapeHtml(s) : String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));

  // DOM Elements - Navigation & Header
  const gameGrid = document.getElementById('gameGrid');
  const gamesCount = document.getElementById('gamesCount');
  const gameSearchInput = document.getElementById('gameSearchInput');
  const clearInlineSearchBtn = document.getElementById('clearInlineSearchBtn');
  const categoryTabs = document.querySelectorAll('.category-tabs .neu-tab');
  const headerWalletPill = document.getElementById('headerWalletPill');
  const headerBalance = document.getElementById('headerBalance');
  const widgetBalance = document.getElementById('widgetBalance');
  const quickTopupBtn = document.getElementById('quickTopupBtn');
  const refreshStatsBtn = document.getElementById('refreshStatsBtn');
  const trackOrderNavBtn = document.getElementById('trackOrderNavBtn');

  // Wide Navbar Navigation Elements
  const navHome = document.getElementById('navHome');
  const navGames = document.getElementById('navGames');
  const navOrders = document.getElementById('navOrders');
  const navDashboard = document.getElementById('navDashboard');
  const openSearchBtn = document.getElementById('openSearchBtn');
  const openProfileBtn = document.getElementById('openProfileBtn');

  // Mobile Hamburger & Drawer Elements (Exactly 10 Items)
  const mobileMenuToggle = document.getElementById('mobileMenuToggle');
  const mobileDrawer = document.getElementById('mobileDrawer');
  const closeMobileDrawer = document.getElementById('closeMobileDrawer');
  const drawerNavHome = document.getElementById('drawerNavHome');
  const drawerNavGames = document.getElementById('drawerNavGames');
  const drawerNavOrders = document.getElementById('drawerNavOrders');
  const drawerNavDashboard = document.getElementById('drawerNavDashboard');
  const drawerNavWallet = document.getElementById('drawerNavWallet');
  const drawerNavQueries = document.getElementById('drawerNavQueries');
  const drawerNavTrackOrder = document.getElementById('drawerNavTrackOrder');
  const drawerNavContact = document.getElementById('drawerNavContact');
  const drawerNavAbout = document.getElementById('drawerNavAbout');
  const drawerNavSignout = document.getElementById('drawerNavSignout');

  // Search Dropdown Elements
  const searchDropdownTrigger = document.getElementById('searchDropdownTrigger');
  const gameSearchDropdown = document.getElementById('gameSearchDropdown');

  // Footer & Policy Modal Elements
  const termsModal = document.getElementById('termsModal');
  const refundModal = document.getElementById('refundModal');
  const privacyModal = document.getElementById('privacyModal');
  const contactModal = document.getElementById('contactModal');
  const aboutModal = document.getElementById('aboutModal');
  const queriesModal = document.getElementById('queriesModal');
  const openTermsFooterBtn = document.getElementById('openTermsFooterBtn');
  const openRefundFooterBtn = document.getElementById('openRefundFooterBtn');
  const openPrivacyFooterBtn = document.getElementById('openPrivacyFooterBtn');
  const openContactFooterBtn = document.getElementById('openContactFooterBtn');
  const closeTermsModal = document.getElementById('closeTermsModal');
  const closeRefundModal = document.getElementById('closeRefundModal');
  const closePrivacyModal = document.getElementById('closePrivacyModal');
  const closeContactModal = document.getElementById('closeContactModal');
  const closeAboutModal = document.getElementById('closeAboutModal');
  const closeQueriesModal = document.getElementById('closeQueriesModal');

  // Hero Carousel Elements
  const heroSlides = document.querySelectorAll('.hero-slide');
  const carouselDots = document.querySelectorAll('.carousel-dots .dot');
  const prevSlideBtn = document.getElementById('prevSlideBtn');
  const nextSlideBtn = document.getElementById('nextSlideBtn');
  let currentSlide = 0;
  let slideInterval = null;

  // Modals
  const topupModal = document.getElementById('topupModal');
  const closeTopupModal = document.getElementById('closeTopupModal');
  const processingModal = document.getElementById('processingModal');
  const walletModal = document.getElementById('walletModal');
  const closeWalletModal = document.getElementById('closeWalletModal');
  const orderTrackModal = document.getElementById('orderTrackModal');
  const closeTrackModal = document.getElementById('closeTrackModal');
  const searchModal = document.getElementById('searchModal');
  const closeSearchModal = document.getElementById('closeSearchModal');
  const modalSearchInput = document.getElementById('modalSearchInput');
  const clearSearchInputBtn = document.getElementById('clearSearchInputBtn');
  const modalSearchResults = document.getElementById('modalSearchResults');
  const profileModal = document.getElementById('profileModal');
  const closeProfileModal = document.getElementById('closeProfileModal');
  const profileWalletVal = document.getElementById('profileWalletVal');
  const profileMyOrdersBtn = document.getElementById('profileMyOrdersBtn');
  const profileDepositBtn = document.getElementById('profileDepositBtn');
  const profileSecurityBtn = document.getElementById('profileSecurityBtn');
  const profileSignoutBtn = document.getElementById('profileSignoutBtn');

  // Top-Up Checkout Elements
  const modalGameImg = document.getElementById('modalGameImg');
  const modalPublisher = document.getElementById('modalPublisher');
  const modalGameTitle = document.getElementById('modalGameTitle');
  const modalGameBadge = document.getElementById('modalGameBadge');
  const inputPlayerId = document.getElementById('inputPlayerId');
  const inputZoneId = document.getElementById('inputZoneId');
  const zoneIdGroup = document.getElementById('zoneIdGroup');
  const verifyPlayerBtn = document.getElementById('verifyPlayerBtn');
  const verifyResult = document.getElementById('verifyResult');
  const verifiedIGN = document.getElementById('verifiedIGN');
  const verifiedRegion = document.getElementById('verifiedRegion');
  const modalPackGrid = document.getElementById('modalPackGrid');
  const packHint = document.getElementById('packHint');
  const modalTotalPrice = document.getElementById('modalTotalPrice');
  const modalSelectedPackSummary = document.getElementById('modalSelectedPackSummary');
  const submitOrderBtn = document.getElementById('submitOrderBtn');
  const modalWalletBal = document.getElementById('modalWalletBal');
  const paymentOptionLabels = document.querySelectorAll('.payment-option');

  // Dashboard stats
  const activeOrdersNum = document.getElementById('activeOrdersNum');
  const monthlyVolume = document.getElementById('monthlyVolume');
  const quickTrendingList = document.getElementById('quickTrendingList');
  const liveTickerFeed = document.getElementById('liveTickerFeed');

  // Processing & Receipt Elements
  const processingStepsView = document.getElementById('processingStepsView');
  const receiptSuccessView = document.getElementById('receiptSuccessView');
  const pipelineProgress = document.getElementById('pipelineProgress');
  const psteps = [
    document.getElementById('pstep1'),
    document.getElementById('pstep2'),
    document.getElementById('pstep3'),
    document.getElementById('pstep4')
  ];
  const receiptOrderId = document.getElementById('receiptOrderId');
  const receiptGameName = document.getElementById('receiptGameName');
  const receiptPack = document.getElementById('receiptPack');
  const receiptPlayerId = document.getElementById('receiptPlayerId');
  const receiptIGN = document.getElementById('receiptIGN');
  const receiptAmount = document.getElementById('receiptAmount');
  const receiptLatency = document.getElementById('receiptLatency');
  const doneReceiptBtn = document.getElementById('doneReceiptBtn');
  const printReceiptBtn = document.getElementById('printReceiptBtn');

  // Wallet Modal Elements
  const walletModalBalance = document.getElementById('walletModalBalance');
  const depositAmountInput = document.getElementById('depositAmountInput');
  const presetAmtBtns = document.querySelectorAll('.preset-amt');
  const depositBtns = document.querySelectorAll('.deposit-btn');
  const walletTxList = document.getElementById('walletTxList');

  // Order Track Elements
  const trackOrderIdInput = document.getElementById('trackOrderIdInput');
  const submitTrackOrderBtn = document.getElementById('submitTrackOrderBtn');
  const trackResultArea = document.getElementById('trackResultArea');

  // ==================== INITIALIZATION ====================
  if (heroSlides && heroSlides.length > 0) {
    initCarousel();
  }
  fetchGames();
  fetchWallet();
  fetchLiveStats();
  window.onCustomerAuthChanged = () => fetchWallet();

  // ==================== CAROUSEL ====================
  function initCarousel() {
    function showSlide(index) {
      heroSlides.forEach((s, i) => s.classList.toggle('active', i === index));
      carouselDots.forEach((d, i) => d.classList.toggle('active', i === index));
      currentSlide = index;
    }

    function nextSlide() {
      const next = (currentSlide + 1) % heroSlides.length;
      showSlide(next);
    }

    function prevSlide() {
      const prev = (currentSlide - 1 + heroSlides.length) % heroSlides.length;
      showSlide(prev);
    }

    if (nextSlideBtn && prevSlideBtn) {
      nextSlideBtn.addEventListener('click', () => {
        clearInterval(slideInterval);
        nextSlide();
        startAutoSlide();
      });
      prevSlideBtn.addEventListener('click', () => {
        clearInterval(slideInterval);
        prevSlide();
        startAutoSlide();
      });
    }

    carouselDots.forEach((dot, idx) => {
      dot.addEventListener('click', () => {
        clearInterval(slideInterval);
        showSlide(idx);
        startAutoSlide();
      });
    });

    // Smooth Finger Swipe & Drag Support on Banner
    const slidesWrap = document.getElementById('heroSlides');
    if (slidesWrap) {
      let startX = 0;
      let deltaX = 0;
      let dragging = false;

      const onStart = (x) => {
        startX = x;
        deltaX = 0;
        dragging = true;
        clearInterval(slideInterval);
      };

      const onMove = (x) => {
        if (!dragging) return;
        deltaX = x - startX;
        const active = heroSlides[currentSlide];
        if (active) {
          active.style.transition = 'none';
          active.style.transform = `translate3d(${(deltaX * 0.35).toFixed(1)}px, 0, 0)`;
        }
      };

      const onEnd = () => {
        if (!dragging) return;
        dragging = false;
        const active = heroSlides[currentSlide];
        if (active) {
          active.style.transition = '';
          active.style.transform = '';
        }
        if (Math.abs(deltaX) > 40) {
          if (deltaX < 0) nextSlide();
          else prevSlide();
        }
        startAutoSlide();
      };

      slidesWrap.addEventListener('touchstart', (e) => onStart(e.touches[0].clientX), { passive: true });
      slidesWrap.addEventListener('touchmove', (e) => onMove(e.touches[0].clientX), { passive: true });
      slidesWrap.addEventListener('touchend', onEnd, { passive: true });
      slidesWrap.addEventListener('touchcancel', onEnd, { passive: true });

      slidesWrap.addEventListener('mousedown', (e) => onStart(e.clientX));
      window.addEventListener('mousemove', (e) => { if (dragging) onMove(e.clientX); });
      window.addEventListener('mouseup', () => { if (dragging) onEnd(); });
    }

    function startAutoSlide() {
      clearInterval(slideInterval);
      slideInterval = setInterval(nextSlide, 5000);
    }

    startAutoSlide();
  }

  // ==================== FETCH GAMES ====================
  async function fetchGames() {
    try {
      let url = `/api/games?category=${currentCategory}`;
      if (gameSearchInput && gameSearchInput.value && gameSearchInput.value.trim()) {
        url += `&search=${encodeURIComponent(gameSearchInput.value.trim())}`;
      }

      const res = await fetch(url);
      const data = await res.json();

      if (data && data.success) {
        gamesList = (data.games || []).slice().sort((a, b) =>
          String(a?.name || '').localeCompare(String(b?.name || ''), undefined, { sensitivity: 'base' })
        );
        renderGamesGrid(gamesList);
        renderTrendingSidebar(gamesList);
        renderSearchDropdown(gamesList);
      }
    } catch (err) {
      console.error('Error fetching games:', err);
      showToast('Error connecting to Game Server Gateway', 'error');
    }
  }

  // Render Games in Main Grid
  function renderGamesGrid(games) {
    if (!gameGrid) return;
    if (!games || games.length === 0) {
      gameGrid.innerHTML = `
        <div style="grid-column: 1/-1; text-align: center; padding: 3rem;">
          <p style="font-weight: 600; color: var(--forest-green); font-size: 1.1rem;">No products available right now</p>
          <span style="font-size: 0.85rem; color: var(--text-muted);">Products published by the Admin will appear here automatically.</span>
        </div>`;
      if (gamesCount) gamesCount.textContent = '0 Available';
      return;
    }

    if (gamesCount) gamesCount.textContent = `${games.length} Available`;

    gameGrid.innerHTML = games.map((game, idx) => `
      <div class="game-card neu-convex" data-game-id="${esc(game.id)}" style="animation-delay: ${Math.min(idx * 55, 450)}ms;">
        <div class="card-media">
          <img src="${esc(game.image)}" alt="${esc(game.name)}" loading="lazy" />
          <span class="card-instant-tag">⚡ Instant ID</span>
        </div>
        <div class="card-body">
          <span class="card-publisher">${esc(game.publisher)}</span>
          <h4 class="card-title">${esc(game.name)}</h4>
          <div class="card-footer">
            <button class="buy-pill-btn" style="width: 100%; text-align: center;">Top-Up</button>
          </div>
        </div>
      </div>
    `).join('');

    // Attach Click Events to Game Cards
    document.querySelectorAll('.game-card').forEach(card => {
      card.addEventListener('click', () => {
        const gameId = card.dataset.gameId;
        openTopupModal(gameId);
      });
    });
  }

  // Render Trending Mini List on Right Panel
  function renderTrendingSidebar(games) {
    if (!quickTrendingList) return;
    const top4 = games.slice(0, 4);
    quickTrendingList.innerHTML = top4.map(g => `
      <li class="quick-item neu-convex" data-game-id="${esc(g.id)}">
        <span class="quick-item-title">${esc(g.name)}</span>
        <span class="quick-item-badge">${Number(g.startingPrice || 0.99).toFixed(2)} USDT</span>
      </li>
    `).join('');

    quickTrendingList.querySelectorAll('.quick-item').forEach(item => {
      item.addEventListener('click', () => {
        openTopupModal(item.dataset.gameId);
      });
    });
  }

  // ==================== INTERACTIVE SEARCH & DROPDOWN ====================
  function renderSearchDropdown(games) {
    if (!gameSearchDropdown) return;
    if (!games || games.length === 0) {
      gameSearchDropdown.innerHTML = `
        <div style="padding: 0.85rem; text-align: center; color: var(--text-muted); font-size: 0.82rem;">
          No matching games found.
        </div>`;
      return;
    }

    gameSearchDropdown.innerHTML = games.map(g => `
      <div class="dropdown-game-item" data-game-id="${esc(g.id)}">
        <div class="dropdown-game-left">
          <img src="${esc(g.image)}" alt="${esc(g.name)}" class="dropdown-game-img" />
          <div class="dropdown-game-meta">
            <span class="dropdown-game-title">${esc(g.name)}</span>
            <span class="dropdown-game-cat">${esc(g.publisher)} • ${esc(g.category)}</span>
          </div>
        </div>
        <div class="dropdown-game-right">
          <span class="dropdown-game-price">From ${Number(g.startingPrice || 0.99).toFixed(2)} USDT</span>
          <span class="dropdown-topup-badge">Top-Up ⚡</span>
        </div>
      </div>
    `).join('');

    gameSearchDropdown.querySelectorAll('.dropdown-game-item').forEach(item => {
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        const gameId = item.dataset.gameId;
        const g = gamesList.find(x => x.id === gameId);
        if (g && gameSearchInput) {
          gameSearchInput.value = g.name;
          if (clearInlineSearchBtn) clearInlineSearchBtn.style.display = 'inline-flex';
        }
        closeSearchDropdown();
        openTopupModal(gameId);
      });
    });
  }

  function openSearchDropdown() {
    if (!gameSearchDropdown) return;
    const query = gameSearchInput ? gameSearchInput.value.trim().toLowerCase() : '';
    const filtered = query ? gamesList.filter(g => 
      g.name.toLowerCase().includes(query) || 
      g.publisher.toLowerCase().includes(query) || 
      g.category.toLowerCase().includes(query)
    ) : gamesList;

    renderSearchDropdown(filtered);
    gameSearchDropdown.classList.remove('hidden');
    if (searchDropdownTrigger) searchDropdownTrigger.classList.add('open');
  }

  function closeSearchDropdown() {
    if (!gameSearchDropdown) return;
    gameSearchDropdown.classList.add('hidden');
    if (searchDropdownTrigger) searchDropdownTrigger.classList.remove('open');
  }

  if (searchDropdownTrigger) {
    searchDropdownTrigger.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (gameSearchDropdown && !gameSearchDropdown.classList.contains('hidden')) {
        closeSearchDropdown();
      } else {
        openSearchDropdown();
      }
    });
  }

  let searchTimeout = null;
  if (gameSearchInput) {
    gameSearchInput.addEventListener('focus', () => {
      openSearchDropdown();
    });

    gameSearchInput.addEventListener('input', () => {
      const val = gameSearchInput.value.trim();
      if (clearInlineSearchBtn) {
        clearInlineSearchBtn.style.display = val.length > 0 ? 'inline-flex' : 'none';
      }
      openSearchDropdown();
      clearTimeout(searchTimeout);
      searchTimeout = setTimeout(fetchGames, 150);
    });
  }

  if (clearInlineSearchBtn) {
    clearInlineSearchBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (gameSearchInput) {
        gameSearchInput.value = '';
        clearInlineSearchBtn.style.display = 'none';
        fetchGames();
        openSearchDropdown();
        gameSearchInput.focus();
      }
    });
  }

  // Close search dropdown on click outside
  document.addEventListener('click', (e) => {
    const searchWrap = document.getElementById('gamesSearchWrap');
    if (gameSearchDropdown && !gameSearchDropdown.classList.contains('hidden')) {
      if (searchWrap && !searchWrap.contains(e.target) && !gameSearchDropdown.contains(e.target)) {
        closeSearchDropdown();
      }
    }
  });

  // ==================== NAVIGATE TO DEDICATED PRODUCT PAGE ====================
  function openTopupModal(gameId) {
    if (!gameId) return;
    window.location.href = `product.html?id=${encodeURIComponent(gameId)}`;
    return;
    const game = gamesList.find(g => g.id === gameId);
    if (!game) return;

    activeGame = game;
    selectedPack = null;
    verifiedPlayer = null;

    // Set Game Header
    modalGameImg.src = game.image;
    modalGameImg.alt = game.name;
    modalPublisher.textContent = game.publisher;
    modalGameTitle.textContent = `${game.name} Top-Up`;
    modalGameBadge.textContent = game.badge || 'Instant';

    // Reset Form Fields
    inputPlayerId.value = '';
    inputZoneId.value = '';
    verifyResult.classList.add('hidden');
    verifyPlayerBtn.innerHTML = '<span>⚡ Auto-Verify Nickname</span>';
    verifyPlayerBtn.disabled = false;

    // Toggle Zone ID field if game requires it (e.g. Mobile Legends)
    if (game.requiresZone) {
      zoneIdGroup.style.display = 'flex';
      packHint.textContent = `Select your ${game.currencyName} or Pass package.`;
    } else {
      zoneIdGroup.style.display = 'none';
      packHint.textContent = `Select your ${game.currencyName} package.`;
    }

    // Render Packs
    renderPacks(game.packages);

    // Update Bottom Summary
    updateCheckoutSummary();

    // Show Modal
    topupModal.classList.remove('hidden');
  }

  function renderPacks(packs) {
    modalPackGrid.innerHTML = packs.map(pack => `
      <div class="pack-card" data-pack-id="${pack.id}">
        ${pack.discount ? `<span class="pack-tag">${pack.discount}</span>` : ''}
        <div class="pack-title">${pack.name}</div>
        <div class="pack-price">${pack.price.toFixed(2)} USDT</div>
      </div>
    `).join('');

    // Pack selection listener
    modalPackGrid.querySelectorAll('.pack-card').forEach(card => {
      card.addEventListener('click', () => {
        modalPackGrid.querySelectorAll('.pack-card').forEach(c => c.classList.remove('selected'));
        card.classList.add('selected');
        const packId = card.dataset.packId;
        selectedPack = activeGame.packages.find(p => p.id === packId);
        updateCheckoutSummary();
      });
    });
  }

  function updateCheckoutSummary() {
    if (selectedPack) {
      modalTotalPrice.textContent = `${selectedPack.price.toFixed(2)} USDT`;
      modalSelectedPackSummary.textContent = `${selectedPack.name} (${activeGame.name})`;
      
      const playerId = inputPlayerId.value.trim();
      submitOrderBtn.disabled = !playerId;
    } else {
      modalTotalPrice.textContent = '0.00 USDT';
      modalSelectedPackSummary.textContent = 'No package selected';
      submitOrderBtn.disabled = true;
    }
  }

  // Player ID auto verification
  verifyPlayerBtn.addEventListener('click', async () => {
    const playerId = inputPlayerId.value.trim();
    const zoneId = inputZoneId.value.trim();

    if (!playerId || playerId.length < 4) {
      showToast('Please enter a valid Player ID (at least 4 digits)', 'error');
      inputPlayerId.focus();
      return;
    }

    if (activeGame && activeGame.requiresZone && (!zoneId || zoneId.length < 2)) {
      showToast('Zone ID / Server is required for this game', 'error');
      inputZoneId.focus();
      return;
    }

    verifyPlayerBtn.innerHTML = '<span>⏳ Querying Game API...</span>';
    verifyPlayerBtn.disabled = true;

    try {
      const res = await fetch('/api/player/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gameId: activeGame.id,
          playerId,
          zoneId
        })
      });

      const result = await res.json();

      if (result.success && result.verified) {
        verifiedPlayer = result.data;
        verifiedIGN.textContent = verifiedPlayer.ign;
        verifiedRegion.textContent = `(${verifiedPlayer.zoneId})`;
        verifyResult.classList.remove('hidden');
        verifyPlayerBtn.innerHTML = '<span>✓ Re-Verify</span>';
        verifyPlayerBtn.disabled = false;
        showToast(`Player Found: ${verifiedPlayer.ign}!`, 'pink');
      } else {
        showToast(result.error || 'Verification failed. Check ID.', 'error');
        verifyPlayerBtn.innerHTML = '<span>⚡ Auto-Verify Nickname</span>';
        verifyPlayerBtn.disabled = false;
      }
    } catch (err) {
      console.error(err);
      showToast('API connection error during verification', 'error');
      verifyPlayerBtn.innerHTML = '<span>⚡ Auto-Verify Nickname</span>';
      verifyPlayerBtn.disabled = false;
    }

    updateCheckoutSummary();
  });

  inputPlayerId.addEventListener('input', updateCheckoutSummary);

  // Payment Options Radio Handler
  paymentOptionLabels.forEach(label => {
    label.addEventListener('click', () => {
      paymentOptionLabels.forEach(l => l.classList.remove('selected'));
      label.classList.add('selected');
      const radio = label.querySelector('input[type="radio"]');
      if (radio) radio.checked = true;
    });
  });

  // Close Top-up Modal
  closeTopupModal.addEventListener('click', () => {
    topupModal.classList.add('hidden');
    safeUnlockScroll();
  });

  // Submit Order & Trigger Automated API Pipeline
  submitOrderBtn.addEventListener('click', async () => {
    const playerId = inputPlayerId.value.trim();
    const zoneId = inputZoneId.value.trim();
    const selectedPaymentInput = document.querySelector('input[name="paymentOption"]:checked');
    const paymentMethod = selectedPaymentInput ? selectedPaymentInput.value : 'wallet';

    if (!playerId) {
      showToast('Please enter your Player ID', 'error');
      return;
    }

    if (!selectedPack) {
      showToast('Please select a recharge denomination', 'error');
      return;
    }

    // Close checkout modal and open automated processing screen
    topupModal.classList.add('hidden');
    startAutomatedProcessingPipeline({
      gameId: activeGame.id,
      playerId,
      zoneId,
      packId: selectedPack.id,
      paymentMethod,
      ign: verifiedPlayer ? verifiedPlayer.ign : null
    });
  });

  // ==================== AUTOMATED API PROCESSING PIPELINE ====================
  async function startAutomatedProcessingPipeline(payload) {
    // Reset view
    processingStepsView.classList.remove('hidden');
    receiptSuccessView.classList.add('hidden');
    pipelineProgress.style.width = '10%';
    psteps.forEach((el, idx) => {
      el.className = 'step-row' + (idx === 0 ? ' active' : '');
      el.querySelector('.pstep-icon').textContent = idx === 0 ? '🔄' : '⏳';
    });

    processingModal.classList.remove('hidden');

    try {
      // Step 1: Securing Payment Handshake
      await sleep(650);
      pipelineProgress.style.width = '35%';
      psteps[0].className = 'step-row done';
      psteps[0].querySelector('.pstep-icon').textContent = '✅';
      psteps[1].className = 'step-row active';
      psteps[1].querySelector('.pstep-icon').textContent = '🔄';

      // Step 2: Validating Player ID with Server
      await sleep(650);
      pipelineProgress.style.width = '65%';
      psteps[1].className = 'step-row done';
      psteps[1].querySelector('.pstep-icon').textContent = '✅';
      psteps[2].className = 'step-row active';
      psteps[2].querySelector('.pstep-icon').textContent = '🔄';

      // Submit to backend API
      const res = await fetch('/api/orders/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (!data.success) {
        processingModal.classList.add('hidden');
        showToast(data.error || 'Failed to complete automatic top-up', 'error');
        return;
      }

      // Step 3: Authorizing In-App Dispatch
      await sleep(600);
      pipelineProgress.style.width = '90%';
      psteps[2].className = 'step-row done';
      psteps[2].querySelector('.pstep-icon').textContent = '✅';
      psteps[3].className = 'step-row active';
      psteps[3].querySelector('.pstep-icon').textContent = '🔄';

      // Step 4: Credited Items
      await sleep(500);
      pipelineProgress.style.width = '100%';
      psteps[3].className = 'step-row done';
      psteps[3].querySelector('.pstep-icon').textContent = '✅';

      await sleep(400);

      // Populate Receipt
      const order = data.order;
      receiptOrderId.textContent = order.orderId;
      receiptGameName.textContent = order.gameName;
      receiptPack.textContent = order.packageTitle;
      receiptPlayerId.textContent = order.playerId + (order.zoneId ? ` (Zone: ${order.zoneId})` : '');
      receiptIGN.textContent = order.ign;
      receiptAmount.textContent = `${order.amount.toFixed(2)} USDT`;
      receiptLatency.textContent = `${order.apiLatency} (Direct API)`;

      // Switch to Receipt
      processingStepsView.classList.add('hidden');
      receiptSuccessView.classList.remove('hidden');

      // Update wallet if paid with wallet
      if (data.walletBalance !== undefined) {
        updateWalletDisplay(data.walletBalance);
      }

      showToast('⚡ Top-Up Delivered to Account!', 'pink');

    } catch (err) {
      console.error(err);
      processingModal.classList.add('hidden');
      showToast('Network error during automated dispatch', 'error');
    }
  }

  doneReceiptBtn.addEventListener('click', () => {
    processingModal.classList.add('hidden');
    safeUnlockScroll();
  });

  printReceiptBtn.addEventListener('click', () => {
    window.print();
  });

  // ==================== WALLET API & MODAL ====================
  async function fetchWallet() {
    try {
      const res = await fetch('/api/wallet');
      const acctLbl = document.getElementById('walletModalAccountLabel');
      if (res.status === 401) {
        updateWalletDisplay(0);
        if (acctLbl) acctLbl.textContent = 'Sign in to access your USDT wallet';
        if (walletTxList) {
          walletTxList.innerHTML = `<div style="text-align:center; padding:1rem; font-size:0.82rem; color:var(--text-muted);">Please <a href="#" onclick="openCustomerAuthModal('login'); return false;" style="color:var(--hot-pink); font-weight:700;">sign in</a> to view your wallet ledger.</div>`;
        }
        return;
      }
      const data = await res.json();
      if (data.success && data.wallet) {
        updateWalletDisplay(data.wallet.balance);
        if (acctLbl) acctLbl.textContent = `Account: ${data.wallet.username || 'Member'} (${data.wallet.userId})`;
        renderWalletTransactions(data.wallet.transactions);
      }
    } catch (err) {
      console.error('Wallet fetch error:', err);
    }
  }

  function updateWalletDisplay(balance) {
    currentWalletBalance = Number(balance || 0);
    const formatted = currentWalletBalance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    if (headerBalance) headerBalance.textContent = `${formatted} USDT`;
    if (widgetBalance) widgetBalance.textContent = `${formatted} USDT`;
    if (modalWalletBal) modalWalletBal.textContent = `${currentWalletBalance.toFixed(2)} USDT`;
    if (walletModalBalance) walletModalBalance.textContent = formatted;
    if (profileWalletVal) profileWalletVal.textContent = `${formatted} USDT`;
    if (drawerBalance) drawerBalance.textContent = `${formatted} USDT`;
  }

  function renderWalletTransactions(txs) {
    if (!walletTxList || !Array.isArray(txs)) return;
    if (txs.length === 0) {
      walletTxList.innerHTML = '<div style="text-align:center; padding:1rem; font-size:0.8rem; color:var(--text-muted);">No transactions yet.</div>';
      return;
    }
    walletTxList.innerHTML = txs.map(t => `
      <div class="tx-item neu-convex">
        <div class="tx-left">
          <span class="tx-title">${esc(t.title)}</span>
          <span class="tx-date">${esc(t.date || new Date(t.createdAt).toLocaleDateString())} • ${esc(t.id)}</span>
        </div>
        <span class="tx-amt ${t.type === 'Credit' ? 'tx-credit' : 'tx-debit'}">
          ${t.type === 'Credit' ? '+' : '-'}${Number(t.amount).toFixed(2)} USDT
        </span>
      </div>
    `).join('');
  }

  if (headerWalletPill) {
    headerWalletPill.addEventListener('click', () => {
      if (!window.currentCustomer) {
        window.openCustomerAuthModal('login');
        return;
      }
      fetchWallet();
      walletModal.classList.remove('hidden');
    });
  }

  document.querySelectorAll('.add-fund-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!window.currentCustomer) {
        window.openCustomerAuthModal('login');
        return;
      }
      fetchWallet();
      walletModal.classList.remove('hidden');
    });
  });

  if (closeWalletModal) {
    closeWalletModal.addEventListener('click', () => {
      walletModal.classList.add('hidden');
      safeUnlockScroll();
    });
  }

  // ==================== LIVE STATS & ORDER TRACKING ====================
  async function fetchLiveStats() {
    try {
      const res = await fetch('/api/stats');
      const data = await res.json();
      if (data.success && data.stats) {
        if (activeOrdersNum) activeOrdersNum.textContent = data.stats.activeOrders;
        if (monthlyVolume) monthlyVolume.textContent = data.stats.totalMonthlyVolume;
        if (liveTickerFeed && Array.isArray(data.stats.liveFeed) && data.stats.liveFeed.length > 0) {
          liveTickerFeed.innerHTML = data.stats.liveFeed.map(item =>
            `<span class="ticker-item">${esc(item.game)} ${esc(item.pack)} delivered to ID ${esc(item.id)} in ${esc(item.time)}</span>`
          ).join('');
        }
      }
    } catch (err) {
      console.error('Stats fetch error:', err);
    }
  }

  if (refreshStatsBtn) {
    refreshStatsBtn.addEventListener('click', () => {
      fetchLiveStats();
      showToast('Live dashboard metrics updated', 'pink');
    });
  }

  function simulateLiveDeliveryFeed() {
    // Removed simulated fake feed in favor of live database metrics
  }

  // Direct Top-up button from left panel
  if (quickTopupBtn) {
    quickTopupBtn.addEventListener('click', () => {
      if (gamesList.length > 0) {
        openTopupModal(gamesList[0].id);
      }
    });
  }

  // Order Tracking Modal Handlers
  if (trackOrderNavBtn) {
    trackOrderNavBtn.addEventListener('click', () => {
      orderTrackModal.classList.remove('hidden');
      if (trackOrderIdInput) trackOrderIdInput.focus();
    });
  }

  if (closeTrackModal) {
    closeTrackModal.addEventListener('click', () => {
      orderTrackModal.classList.add('hidden');
      safeUnlockScroll();
    });
  }

  if (submitTrackOrderBtn) {
    submitTrackOrderBtn.addEventListener('click', async () => {
      const orderId = trackOrderIdInput ? trackOrderIdInput.value.trim() : '';
      if (!orderId) {
        showToast('Please enter an Order ID', 'error');
        return;
      }

      trackResultArea.innerHTML = '<p style="text-align:center; padding:1.5rem; color:var(--forest-green);">Connecting to API log...</p>';

      try {
        const res = await fetch(`/api/orders/${orderId}`);
        const data = await res.json();

        if (data.success && data.order) {
          const o = data.order;
          trackResultArea.innerHTML = `
            <div class="receipt-box neu-pressed">
              <div class="receipt-row">
                <span>Order ID:</span>
                <strong class="pink-text">${esc(o.orderId)}</strong>
              </div>
              <div class="receipt-row">
                <span>Status:</span>
                <span class="green-text">🟢 ${esc(o.status)}</span>
              </div>
              <div class="receipt-row">
                <span>Game &amp; Pack:</span>
                <strong>${esc(o.gameName)} • ${esc(o.packageTitle)}</strong>
              </div>
              <div class="receipt-row">
                <span>Player ID:</span>
                <span>${esc(o.playerId)} (${esc(o.ign)})</span>
              </div>
              ${o.voucher ? `<div class="receipt-row"><span>Voucher PIN:</span><strong class="pink-text" style="font-family:monospace;">${esc(o.voucher)}</strong></div>` : ''}
              <div class="receipt-row">
                <span>API Gateway Speed:</span>
                <span>${esc(o.apiLatency)}</span>
              </div>
            </div>
          `;
        } else {
          trackResultArea.innerHTML = `
            <div style="text-align:center; padding: 1.5rem; color:#DC2626;">
              <strong>Order not found</strong>
              <p style="font-size:0.78rem; color:var(--text-muted); margin-top:0.3rem;">Please double check your Order ID (e.g. 1TOPUPZONE2381683MSN).</p>
            </div>
          `;
        }
      } catch (err) {
        console.error(err);
        trackResultArea.innerHTML = '<p style="color:#DC2626; text-align:center;">Failed to query order API.</p>';
      }
    });
  }

  // ==================== WIDE NAVBAR NAVIGATION ====================
  const navTabs = [navHome, navGames, navOrders, navDashboard];

  function setActiveNavTab(target) {
    navTabs.forEach(tab => {
      if (tab) tab.classList.remove('active');
    });
    if (target) target.classList.add('active');
  }

  if (navHome) {
    navHome.addEventListener('click', (e) => {
      e.preventDefault();
      setActiveNavTab(navHome);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  if (navGames) {
    navGames.addEventListener('click', (e) => {
      e.preventDefault();
      setActiveNavTab(navGames);
      const gamesSec = document.getElementById('gamesSection');
      if (gamesSec) {
        gamesSec.scrollIntoView({ behavior: 'smooth' });
      }
    });
  }

  if (navOrders) {
    navOrders.addEventListener('click', (e) => {
      e.preventDefault();
      setActiveNavTab(navOrders);
      orderTrackModal.classList.remove('hidden');
      trackOrderIdInput.focus();
    });
  }

  if (navDashboard) {
    navDashboard.addEventListener('click', (e) => {
      e.preventDefault();
      setActiveNavTab(navDashboard);
      const dashSec = document.getElementById('dashboardSection');
      if (dashSec) {
        dashSec.scrollIntoView({ behavior: 'smooth' });
        dashSec.style.transform = 'scale(1.02)';
        dashSec.style.transition = 'transform 0.3s ease';
        setTimeout(() => {
          dashSec.style.transform = 'none';
        }, 500);
      }
    });
  }

  // ==================== SEARCH GAMES MODAL ====================
  function renderSearchModalResults(query = '') {
    if (!modalSearchResults) return;
    const q = query.toLowerCase().trim();
    let matches = gamesList;

    if (q) {
      matches = gamesList.filter(g =>
        g.name.toLowerCase().includes(q) ||
        g.publisher.toLowerCase().includes(q) ||
        g.currencyName.toLowerCase().includes(q)
      );
    }

    if (!matches || matches.length === 0) {
      modalSearchResults.innerHTML = `
        <div style="text-align:center; padding: 2.5rem 1rem; color: var(--text-muted);">
          <p style="font-weight: 700; color: var(--forest-green); font-size: 1rem;">No games found matching "${esc(query)}"</p>
          <span style="font-size: 0.78rem;">Try searching for "Free Fire", "PUBG", "MLBB", or "Gold"</span>
        </div>`;
      return;
    }

    modalSearchResults.innerHTML = matches.map(g => `
      <div class="search-result-item neu-convex" data-game-id="${esc(g.id)}">
        <div class="search-res-left">
          <img src="${esc(g.image)}" alt="${esc(g.name)}" class="search-res-img neu-pressed" />
          <div class="search-res-info">
            <h4>${esc(g.name)}</h4>
            <span>${esc(g.publisher)} • ${esc(g.currencyName)}</span>
          </div>
        </div>
        <div class="search-res-right">
          <span class="search-res-price">${Number(g.startingPrice || 0.99).toFixed(2)} USDT</span>
          <button class="buy-pill-btn">Top-Up</button>
        </div>
      </div>
    `).join('');

    modalSearchResults.querySelectorAll('.search-result-item').forEach(item => {
      item.addEventListener('click', () => {
        searchModal.classList.add('hidden');
        openTopupModal(item.dataset.gameId);
      });
    });
  }

  if (openSearchBtn) {
    openSearchBtn.addEventListener('click', () => {
      searchModal.classList.remove('hidden');
      modalSearchInput.value = '';
      if (clearSearchInputBtn) clearSearchInputBtn.style.display = 'none';
      renderSearchModalResults('');
      setTimeout(() => {
        if (modalSearchInput) modalSearchInput.focus();
      }, 150);
    });
  }

  if (closeSearchModal) {
    closeSearchModal.addEventListener('click', () => {
      searchModal.classList.add('hidden');
      safeUnlockScroll();
    });
  }

  if (modalSearchInput) {
    modalSearchInput.addEventListener('input', () => {
      const val = modalSearchInput.value;
      if (clearSearchInputBtn) {
        clearSearchInputBtn.style.display = val.length > 0 ? 'inline-flex' : 'none';
      }
      renderSearchModalResults(val);
    });
  }

  if (clearSearchInputBtn) {
    clearSearchInputBtn.addEventListener('click', () => {
      modalSearchInput.value = '';
      clearSearchInputBtn.style.display = 'none';
      renderSearchModalResults('');
      modalSearchInput.focus();
    });
  }

  // ==================== PROFILE MODAL ====================
  if (openProfileBtn) {
    openProfileBtn.addEventListener('click', async () => {
      const user = window.currentCustomer || (window.syncCustomerSession ? await window.syncCustomerSession() : null);
      if (!user) {
        if (window.openCustomerAuthModal) window.openCustomerAuthModal('login');
        return;
      }
      const dn = document.getElementById('profileDisplayName');
      const rb = document.getElementById('profileRoleBadge');
      const uid = document.getElementById('profileUidText');
      const em = document.getElementById('profileEmailText');
      const oc = document.getElementById('profileOrderCountVal');
      if (dn) dn.textContent = user.username || 'Member';
      if (rb) rb.textContent = user.role || 'Customer';
      if (uid) uid.textContent = user.id || '--';
      if (em) em.textContent = `✉️ ${user.email || ''}`;
      if (oc) oc.textContent = Number(user.orderCount || 0);
      if (profileWalletVal) {
        profileWalletVal.textContent = `${Number(user.walletBalance || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT`;
      }
      const actionsList = profileModal.querySelector('.profile-actions-list');
      let adminBtn = document.getElementById('profileAdminPanelBtn');
      if (user.isAdmin && actionsList) {
        if (!adminBtn) {
          adminBtn = document.createElement('a');
          adminBtn.id = 'profileAdminPanelBtn';
          adminBtn.href = 'admin.html';
          adminBtn.className = 'neu-card profile-action-item';
          adminBtn.style.textDecoration = 'none';
          adminBtn.innerHTML = `
            <div class="action-left">
              <span class="action-icon neu-pressed">🛡️</span>
              <div>
                <strong style="color:var(--hot-pink);">Open Admin Panel</strong>
                <p>Manage products, users, wallet credits &amp; orders</p>
              </div>
            </div>
            <span class="action-arrow">❯</span>
          `;
          actionsList.insertBefore(adminBtn, actionsList.firstChild);
        }
      } else if (adminBtn) {
        adminBtn.remove();
      }
      profileModal.classList.remove('hidden');
    });
  }

  window.onCustomerAuthChanged = (user) => {
    if (user) {
      fetchWallet();
    } else {
      updateWalletDisplay(0);
      if (profileModal) profileModal.classList.add('hidden');
      if (walletModal) walletModal.classList.add('hidden');
      safeUnlockScroll();
    }
  };

  if (closeProfileModal) {
    closeProfileModal.addEventListener('click', () => {
      profileModal.classList.add('hidden');
      safeUnlockScroll();
    });
  }

  if (profileMyOrdersBtn) {
    profileMyOrdersBtn.addEventListener('click', () => {
      profileModal.classList.add('hidden');
      orderTrackModal.classList.remove('hidden');
      trackOrderIdInput.focus();
    });
  }

  if (profileDepositBtn) {
    profileDepositBtn.addEventListener('click', () => {
      profileModal.classList.add('hidden');
      fetchWallet();
      walletModal.classList.remove('hidden');
    });
  }

  if (profileSecurityBtn) {
    profileSecurityBtn.addEventListener('click', () => {
      profileModal.classList.add('hidden');
      safeUnlockScroll();
      if (window.openChangePasswordModal) window.openChangePasswordModal();
    });
  }

  if (profileSignoutBtn) {
    profileSignoutBtn.addEventListener('click', async () => {
      profileModal.classList.add('hidden');
      safeUnlockScroll();
      if (window.logoutCustomer) await window.logoutCustomer();
    });
  }

  // ==================== SCROLL LOCK UTILITY ====================
  function safeUnlockScroll() {
    document.body.classList.remove('drawer-locked');
    document.body.style.overflow = '';
    document.documentElement.style.overflow = '';
    document.body.style.pointerEvents = '';
  }

  // ==================== MOBILE HAMBURGER & DRAWER ====================
  function openMobileDrawer() {
    if (!mobileDrawer) return;
    mobileDrawer.style.display = '';
    requestAnimationFrame(() => {
      mobileDrawer.classList.remove('hidden');
      document.body.classList.add('drawer-locked');
    });
  }

  function closeMobileMenu() {
    if (mobileDrawer) {
      mobileDrawer.classList.add('hidden');
      mobileDrawer.style.display = '';
    }
    safeUnlockScroll();
  }

  if (mobileMenuToggle) {
    mobileMenuToggle.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openMobileDrawer();
    });
  }

  if (closeMobileDrawer) {
    closeMobileDrawer.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeMobileMenu();
    });
  }

  if (mobileDrawer) {
    mobileDrawer.addEventListener('click', (e) => {
      if (e.target === mobileDrawer) {
        closeMobileMenu();
      }
    });
  }

  function handleDrawerNav(targetEl, callback) {
    if (!targetEl) return;
    targetEl.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeMobileMenu();
      setTimeout(() => {
        if (typeof callback === 'function') {
          callback();
        }
      }, 60);
    });
  }

  // Exactly the 10 Requested Items and Nothing Else:
  // 1. Home
  handleDrawerNav(drawerNavHome, () => {
    setActiveNavTab(navHome);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  // 2. Games
  handleDrawerNav(drawerNavGames, () => {
    setActiveNavTab(navGames);
    const gamesSec = document.getElementById('gamesSection');
    if (gamesSec) {
      gamesSec.scrollIntoView({ behavior: 'smooth' });
    }
  });

  // 3. Orders
  handleDrawerNav(drawerNavOrders, () => {
    setActiveNavTab(navOrders);
    if (orderTrackModal) {
      orderTrackModal.classList.remove('hidden');
      if (trackOrderIdInput) trackOrderIdInput.focus();
    }
  });

  // 4. Dashboard
  handleDrawerNav(drawerNavDashboard, () => {
    setActiveNavTab(navDashboard);
    const dashSec = document.getElementById('dashboardSection');
    if (dashSec) {
      dashSec.scrollIntoView({ behavior: 'smooth' });
      dashSec.style.transform = 'scale(1.02)';
      dashSec.style.transition = 'transform 0.3s ease';
      setTimeout(() => {
        dashSec.style.transform = 'none';
      }, 500);
    }
  });

  // 5. Wallet
  handleDrawerNav(drawerNavWallet, () => {
    fetchWallet();
    if (walletModal) walletModal.classList.remove('hidden');
  });

  // 6. My Queries
  handleDrawerNav(drawerNavQueries, () => {
    if (queriesModal) queriesModal.classList.remove('hidden');
  });

  // 7. Track Order
  handleDrawerNav(drawerNavTrackOrder, () => {
    if (orderTrackModal) {
      orderTrackModal.classList.remove('hidden');
      if (trackOrderIdInput) trackOrderIdInput.focus();
    }
  });

  // 8. Contact Us
  handleDrawerNav(drawerNavContact, () => {
    if (contactModal) contactModal.classList.remove('hidden');
  });

  // 9. About Us
  handleDrawerNav(drawerNavAbout, () => {
    if (aboutModal) aboutModal.classList.remove('hidden');
  });

  // 10. Sign Out
  handleDrawerNav(drawerNavSignout, () => {
    showToast('Signed out of 1Topupzone. Guest session active.', 'pink');
  });

  // ==================== FOOTER POLICY PAGES & LEGAL MODALS ====================
  function wireModal(openBtn, modalEl, closeBtn) {
    if (openBtn && modalEl) {
      openBtn.addEventListener('click', (e) => {
        e.preventDefault();
        modalEl.classList.remove('hidden');
      });
    }
    if (closeBtn && modalEl) {
      closeBtn.addEventListener('click', (e) => {
        e.preventDefault();
        modalEl.classList.add('hidden');
        safeUnlockScroll();
      });
    }
  }

  wireModal(openTermsFooterBtn, termsModal, closeTermsModal);
  wireModal(openRefundFooterBtn, refundModal, closeRefundModal);
  wireModal(openPrivacyFooterBtn, privacyModal, closePrivacyModal);
  wireModal(openContactFooterBtn, contactModal, closeContactModal);
  wireModal(null, aboutModal, closeAboutModal);
  wireModal(null, queriesModal, closeQueriesModal);

  // Backdrop overlay click & Escape key dismiss for all modals
  const allModals = [
    topupModal, processingModal, walletModal, orderTrackModal, searchModal, profileModal,
    termsModal, refundModal, privacyModal, contactModal, aboutModal, queriesModal
  ];
  allModals.forEach(m => {
    if (m) {
      m.addEventListener('click', (e) => {
        if (e.target === m) {
          m.classList.add('hidden');
          safeUnlockScroll();
        }
      });
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeMobileMenu();
      allModals.forEach(m => {
        if (m) m.classList.add('hidden');
      });
      safeUnlockScroll();
    }
  });

  // ==================== TOAST NOTIFICATION UTILITY ====================
  function showToast(message, type = 'normal') {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast ${type === 'error' ? 'toast-error' : type === 'pink' ? 'toast-pink' : ''}`;
    toast.innerHTML = `<span>⚡</span><span>${esc(message)}</span>`;

    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px)';
      toast.style.transition = 'all 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, 3500);
  }

  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  // Soft Navbar Scroll Lift & Tap Ripple Feedback
  const siteHeader = document.querySelector('.site-header-container');
  if (siteHeader) {
    window.addEventListener('scroll', () => {
      siteHeader.style.boxShadow = window.scrollY > 10
        ? '0 8px 26px rgba(20, 66, 52, 0.1)'
        : '0 4px 18px rgba(20, 66, 52, 0.05)';
    }, { passive: true });
  }

  document.addEventListener('click', (e) => {
    const target = e.target.closest('.neu-btn, .buy-pill-btn, .drawer-nav-item, .nav-tab-link');
    if (!target) return;
    if (window.getComputedStyle(target).position === 'static') target.style.position = 'relative';
    target.style.overflow = 'hidden';
    const rect = target.getBoundingClientRect();
    const size = Math.max(rect.width, rect.height) * 0.65;
    const ripple = document.createElement('span');
    ripple.className = 'soft-ripple';
    ripple.style.width = ripple.style.height = `${size}px`;
    ripple.style.left = `${e.clientX - rect.left - size / 2}px`;
    ripple.style.top = `${e.clientY - rect.top - size / 2}px`;
    target.appendChild(ripple);
    setTimeout(() => ripple.remove(), 580);
  });
});
