// 120fps GPU-Composited & Frame-Rate-Independent Physics Lerp Animation Engine
(function initSoftAnimations120() {
  if (window.__softAnimLoaded) return;
  window.__softAnimLoaded = true;

  function restoreVisiblePageState(event) {
    if (!document.body) return;
    document.body.classList.remove('page-leaving', 'drawer-locked');
    document.body.style.opacity = '';
    document.body.style.transform = '';
    document.body.style.overflow = '';
    document.body.style.pointerEvents = '';
    if (document.documentElement) {
      document.documentElement.style.overflow = '';
    }
    const mobileDrawer = document.getElementById('mobileDrawer');
    if (mobileDrawer) mobileDrawer.classList.add('hidden');
    const isBfcacheRestore = Boolean(event && event.persisted);
    document.querySelectorAll('.soft-reveal').forEach(el => {
      if (isBfcacheRestore || el.getBoundingClientRect().top < window.innerHeight + 120) {
        el.classList.add('revealed');
      }
    });
  }

  // Always clear exit-fade state when page is shown (normal load OR browser Back/Forward bfcache restore)
  window.addEventListener('pageshow', restoreVisiblePageState);
  window.addEventListener('pagehide', () => {
    if (document.body) document.body.classList.remove('page-leaving');
  });
  restoreVisiblePageState();

  const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (prefersReduced) return;

  function boot() {
    // 1. GPU-Composited Top Scroll Progress Bar (uses transform: scaleX — zero layout/paint)
    const progressBar = document.createElement('div');
    progressBar.className = 'scroll-progress-bar';
    document.body.appendChild(progressBar);

    let targetScrollPct = 0;
    let currentScrollPct = 0;
    let docHeight = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);

    const updateDocHeight = () => {
      docHeight = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    };
    window.addEventListener('resize', updateDocHeight, { passive: true });
    window.addEventListener('scroll', () => {
      targetScrollPct = Math.min(Math.max(window.scrollY / docHeight, 0), 1);
    }, { passive: true });

    // 2. Soft Floating Ambient Sparkle Particles (GPU translate3d only)
    document.querySelectorAll('.hero-carousel, .page-header-card').forEach(container => {
      for (let i = 0; i < 6; i++) {
        const dot = document.createElement('span');
        dot.className = 'soft-sparkle-dot';
        const size = 4 + Math.random() * 5;
        dot.style.width = `${size}px`;
        dot.style.height = `${size}px`;
        dot.style.left = `${10 + Math.random() * 80}%`;
        dot.style.bottom = `${-8 + Math.random() * 30}%`;
        dot.style.setProperty('--dur', `${6 + Math.random() * 4.5}s`);
        dot.style.setProperty('--delay', `${Math.random() * 3.5}s`);
        container.appendChild(dot);
      }
    });

    // 3. Unified 120Hz Delta-Time Lerp Engine for 3D Tilt & Magnetic Pull
    const tiltSelector = '.game-card, .pack-tile, .stat-tile, .contact-channel-card, .neu-card';
    const magSelector = '.pink-btn, .header-balance-pill';

    const activeItems = new Map(); // el -> { type, curX, curY, curZ, tgtX, tgtY, tgtZ, rect }
    let hoveredTilt = null;
    let hoveredMag = null;

    function registerItem(el, type) {
      if (!activeItems.has(el)) {
        el.style.transition = 'none'; // hand off transform smoothly to rAF physics
        activeItems.set(el, {
          type,
          curX: 0, curY: 0, curLift: 0,
          tgtX: 0, tgtY: 0, tgtLift: 0,
          rect: el.getBoundingClientRect()
        });
      }
      return activeItems.get(el);
    }

    document.addEventListener('pointermove', (e) => {
      const tiltEl = e.target.closest(tiltSelector);
      if (hoveredTilt && hoveredTilt !== tiltEl) {
        const st = activeItems.get(hoveredTilt);
        if (st) { st.tgtX = 0; st.tgtY = 0; st.tgtLift = 0; }
        hoveredTilt = null;
      }
      if (tiltEl) {
        const isNew = hoveredTilt !== tiltEl;
        hoveredTilt = tiltEl;
        const st = registerItem(tiltEl, 'tilt');
        if (isNew) st.rect = tiltEl.getBoundingClientRect();
        const nx = (e.clientX - st.rect.left) / st.rect.width - 0.5;
        const ny = (e.clientY - st.rect.top) / st.rect.height - 0.5;
        st.tgtX = -ny * 6.5; // rotateX
        st.tgtY = nx * 6.5;  // rotateY
        st.tgtLift = 1;
      }

      const magEl = e.target.closest(magSelector);
      if (hoveredMag && hoveredMag !== magEl) {
        const st = activeItems.get(hoveredMag);
        if (st) { st.tgtX = 0; st.tgtY = 0; st.tgtLift = 0; }
        hoveredMag = null;
      }
      if (magEl) {
        const isNew = hoveredMag !== magEl;
        hoveredMag = magEl;
        const st = registerItem(magEl, 'mag');
        if (isNew) st.rect = magEl.getBoundingClientRect();
        st.tgtX = (e.clientX - (st.rect.left + st.rect.width / 2)) * 0.14;
        st.tgtY = (e.clientY - (st.rect.top + st.rect.height / 2)) * 0.18;
        st.tgtLift = 1;
      }
    }, { passive: true });

    document.addEventListener('pointerleave', () => {
      activeItems.forEach(st => { st.tgtX = 0; st.tgtY = 0; st.tgtLift = 0; });
      hoveredTilt = null;
      hoveredMag = null;
    });

    // Single rAF loop with frame-rate-independent exponential smoothing (runs silky on 60/90/120/144/240Hz)
    let lastTime = performance.now();
    function frame(now) {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      // Exponential smoothing factor (butter-smooth regardless of Hz)
      const alphaFast = 1 - Math.exp(-16 * dt);
      const alphaSmooth = 1 - Math.exp(-12 * dt);

      // Update scroll progress bar via GPU scaleX
      const diffScroll = targetScrollPct - currentScrollPct;
      if (Math.abs(diffScroll) > 0.0005) {
        currentScrollPct += diffScroll * alphaFast;
        progressBar.style.transform = `scaleX(${currentScrollPct.toFixed(4)}) translateZ(0)`;
      }

      // Update active tilted cards & magnetic buttons
      activeItems.forEach((st, el) => {
        st.curX += (st.tgtX - st.curX) * alphaSmooth;
        st.curY += (st.tgtY - st.curY) * alphaSmooth;
        st.curLift += (st.tgtLift - st.curLift) * alphaSmooth;

        const settled =
          st.tgtLift === 0 &&
          Math.abs(st.curX) < 0.02 &&
          Math.abs(st.curY) < 0.02 &&
          Math.abs(st.curLift) < 0.01;

        if (settled) {
          el.style.transform = '';
          el.style.transition = '';
          activeItems.delete(el);
        } else if (st.type === 'tilt') {
          const yOffset = -5.5 * st.curLift;
          const sc = 1 + 0.018 * st.curLift;
          el.style.transform = `perspective(800px) translate3d(0, ${yOffset.toFixed(2)}px, 0) rotateX(${st.curX.toFixed(2)}deg) rotateY(${st.curY.toFixed(2)}deg) scale3d(${sc.toFixed(4)}, ${sc.toFixed(4)}, 1)`;
        } else {
          const sc = 1 + 0.02 * st.curLift;
          el.style.transform = `translate3d(${st.curX.toFixed(2)}px, ${st.curY.toFixed(2)}px, 0) scale3d(${sc.toFixed(4)}, ${sc.toFixed(4)}, 1)`;
        }
      });

      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);

    // 4. GPU-Composited Scroll Reveal Observer
    if ('IntersectionObserver' in window) {
      const revealEls = document.querySelectorAll('.clean-site-footer, .page-card, .order-row-card, .checkout-summary-card, .platform-marquee-wrap');
      const io = new IntersectionObserver((entries) => {
        entries.forEach(entry => {
          if (entry.isIntersecting) {
            entry.target.classList.add('revealed');
            io.unobserve(entry.target);
          }
        });
      }, { threshold: 0.06, rootMargin: '0px 0px -20px 0px' });

      revealEls.forEach(el => {
        el.classList.add('soft-reveal');
        io.observe(el);
      });
    }

    // 5. Smooth 120fps Roll-Up Counter for Numeric Stats
    function animateCount(el) {
      if (!el || el.dataset.counted) return;
      const raw = el.textContent.trim();
      const match = raw.match(/([\d,]+\.?\d*)/);
      if (!match) return;
      const numStr = match[1];
      const target = parseFloat(numStr.replace(/,/g, ''));
      if (isNaN(target) || target === 0) return;

      el.dataset.counted = '1';
      const decimals = (numStr.split('.')[1] || '').length;
      const prefix = raw.slice(0, match.index);
      const suffix = raw.slice(match.index + numStr.length);
      const duration = 680;
      const start = performance.now();

      function tick(now) {
        const progress = Math.min((now - start) / duration, 1);
        const eased = 1 - Math.pow(1 - progress, 4);
        const val = target * eased;
        el.textContent = `${prefix}${val.toLocaleString('en-US', {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals
        })}${suffix}`;
        if (progress < 1) requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    }

    setTimeout(() => {
      updateDocHeight();
    }, 180);

    // 6. Silky Page Transition Fade (bfcache-safe)
    document.addEventListener('click', (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = e.target.closest('a[href]');
      if (!link || link.hasAttribute('download')) return;
      const href = link.getAttribute('href');
      if (!href || href.startsWith('#') || href.startsWith('http') || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:') || link.target === '_blank') return;
      e.preventDefault();
      document.body.classList.add('page-leaving');
      setTimeout(() => document.body.classList.remove('page-leaving'), 1200);
      setTimeout(() => { window.location.href = href; }, 140);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
