// Shared utilities: XSS escaping, Customer Auth Modal, navigation, drawer, wallet sync, and platform settings
window.escapeHtml = function (str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

window.currentCustomer = null;
window.publicSettings = null;
window.isMaintenanceMode = false;

document.addEventListener('DOMContentLoaded', () => {
  const isAdminPage = window.location.pathname.includes('admin');
  const mobileMenuToggle = document.getElementById('mobileMenuToggle');
  const mobileDrawer = document.getElementById('mobileDrawer');
  const closeMobileDrawer = document.getElementById('closeMobileDrawer');
  const headerBalance = document.getElementById('headerBalance');
  const drawerNavSignout = document.getElementById('drawerNavSignout');
  const headerWalletPill = document.getElementById('headerWalletPill');

  window.safeUnlockScroll = function () {
    document.body.classList.remove('drawer-locked', 'page-leaving');
    document.body.style.opacity = '';
    document.body.style.transform = '';
    document.body.style.overflow = '';
    document.documentElement.style.overflow = '';
    document.body.style.pointerEvents = '';
  };

  window.addEventListener('pageshow', () => {
    window.safeUnlockScroll();
  });

  function openDrawer() {
    if (!mobileDrawer) return;
    mobileDrawer.style.display = '';
    requestAnimationFrame(() => {
      mobileDrawer.classList.remove('hidden');
      document.body.classList.add('drawer-locked');
    });
  }

  function closeDrawer() {
    if (mobileDrawer) {
      mobileDrawer.classList.add('hidden');
      mobileDrawer.style.display = '';
    }
    window.safeUnlockScroll();
  }

  if (mobileMenuToggle) {
    mobileMenuToggle.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openDrawer();
    });
  }

  if (closeMobileDrawer) {
    closeMobileDrawer.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeDrawer();
    });
  }

  if (mobileDrawer) {
    mobileDrawer.addEventListener('click', (e) => {
      if (e.target === mobileDrawer) closeDrawer();
    });
  }

  if (headerWalletPill && !document.getElementById('walletModal')) {
    headerWalletPill.addEventListener('click', () => {
      window.location.href = 'wallet.html';
    });
  }

  window.showToast = function (message, type = 'normal') {
    let container = document.getElementById('toastContainer');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toastContainer';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    toast.className = `toast ${type === 'error' ? 'toast-error' : type === 'pink' ? 'toast-pink' : ''}`;
    toast.innerHTML = `<span>⚡</span><span>${window.escapeHtml(message)}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px)';
      toast.style.transition = 'all 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, 3200);
  };

  // ==================== CUSTOMER AUTH MODAL & SESSION SYNC ====================
  function ensureAuthModalDOM() {
    if (document.getElementById('custAuthModal')) return;
    const modal = document.createElement('div');
    modal.id = 'custAuthModal';
    modal.className = 'modal-overlay hidden';
    modal.innerHTML = `
      <div class="modal-card neu-convex" style="max-width:420px; width:92%; padding:1.6rem; border-radius:18px; position:relative;">
        <button class="modal-close-btn" id="closeCustAuthModal" aria-label="Close">✕</button>
        <div style="text-align:center; margin-bottom:1.1rem;">
          <div class="brand-logo-badge neu-pressed" style="margin:0 auto 0.6rem; width:44px; height:44px; display:flex; align-items:center; justify-content:center; border-radius:12px;">⚡</div>
          <h3 id="custAuthTitle" style="margin:0; font-size:1.3rem; font-weight:800; color:var(--forest-green);">Sign In to 1Topupzone</h3>
          <p id="custAuthSub" style="margin:0.25rem 0 0; font-size:0.8rem; color:var(--text-muted);">Access your USDT wallet, orders, and instant top-ups</p>
        </div>

        <div style="display:flex; gap:0.5rem; margin-bottom:0.85rem;">
          <button type="button" id="custAuthTabLogin" class="neu-btn pink-btn" style="flex:1; padding:0.55rem; font-size:0.85rem;">Sign In</button>
          <button type="button" id="custAuthTabRegister" class="neu-btn" style="flex:1; padding:0.55rem; font-size:0.85rem;">Create Account</button>
        </div>

        <div id="custAuthError" style="display:none; margin-bottom:0.8rem; padding:0.65rem 0.85rem; border-radius:10px; background:rgba(220,38,38,0.08); border:1px solid rgba(220,38,38,0.28); color:#b91c1c; font-size:0.8rem; font-weight:700;"></div>

        <form id="custLoginForm" style="display:flex; flex-direction:column; gap:0.8rem;">
          <div>
            <label style="font-size:0.78rem; font-weight:700; color:var(--forest-green); display:block; margin-bottom:4px;">Email or Username</label>
            <input type="text" id="custLoginId" class="subpage-input" placeholder="e.g. player@email.com" autocomplete="username" required style="width:100%; padding:0.7rem 0.9rem; border-radius:10px; border:1.5px solid rgba(20,66,52,0.16); background:var(--butter-cream-bg);" />
          </div>
          <div>
            <label style="font-size:0.78rem; font-weight:700; color:var(--forest-green); display:block; margin-bottom:4px;">Password</label>
            <input type="password" id="custLoginPass" class="subpage-input" placeholder="Enter password" autocomplete="current-password" required style="width:100%; padding:0.7rem 0.9rem; border-radius:10px; border:1.5px solid rgba(20,66,52,0.16); background:var(--butter-cream-bg);" />
          </div>
          <button type="submit" id="custLoginSubmitBtn" class="neu-btn pink-btn" style="padding:0.75rem; font-weight:800;">⚡ Sign In</button>
        </form>

        <form id="custRegisterForm" style="display:none; flex-direction:column; gap:0.8rem;">
          <div>
            <label style="font-size:0.78rem; font-weight:700; color:var(--forest-green); display:block; margin-bottom:4px;">Username</label>
            <input type="text" id="custRegUsername" class="subpage-input" placeholder="Choose username (3+ chars)" autocomplete="username" minlength="3" required style="width:100%; padding:0.7rem 0.9rem; border-radius:10px; border:1.5px solid rgba(20,66,52,0.16); background:var(--butter-cream-bg);" />
          </div>
          <div>
            <label style="font-size:0.78rem; font-weight:700; color:var(--forest-green); display:block; margin-bottom:4px;">Email Address</label>
            <input type="email" id="custRegEmail" class="subpage-input" placeholder="you@example.com" autocomplete="email" required style="width:100%; padding:0.7rem 0.9rem; border-radius:10px; border:1.5px solid rgba(20,66,52,0.16); background:var(--butter-cream-bg);" />
          </div>
          <div>
            <label style="font-size:0.78rem; font-weight:700; color:var(--forest-green); display:block; margin-bottom:4px;">Password (6+ characters)</label>
            <input type="password" id="custRegPass" class="subpage-input" placeholder="Create strong password" autocomplete="new-password" minlength="6" required style="width:100%; padding:0.7rem 0.9rem; border-radius:10px; border:1.5px solid rgba(20,66,52,0.16); background:var(--butter-cream-bg);" />
          </div>
          <button type="submit" id="custRegSubmitBtn" class="neu-btn pink-btn" style="padding:0.75rem; font-weight:800;">✨ Create Account</button>
        </form>
      </div>
    `;
    document.body.appendChild(modal);

    const closeBtn = document.getElementById('closeCustAuthModal');
    const tabLogin = document.getElementById('custAuthTabLogin');
    const tabReg = document.getElementById('custAuthTabRegister');
    const loginForm = document.getElementById('custLoginForm');
    const regForm = document.getElementById('custRegisterForm');
    const errBox = document.getElementById('custAuthError');

    function setAuthError(msg) {
      if (!errBox) return;
      if (!msg) {
        errBox.style.display = 'none';
        errBox.textContent = '';
      } else {
        errBox.style.display = 'block';
        errBox.textContent = msg;
      }
    }

    function setMode(mode) {
      const isReg = mode === 'register';
      setAuthError('');
      loginForm.style.display = isReg ? 'none' : 'flex';
      regForm.style.display = isReg ? 'flex' : 'none';
      tabLogin.className = `neu-btn ${isReg ? '' : 'pink-btn'}`;
      tabReg.className = `neu-btn ${isReg ? 'pink-btn' : ''}`;
      document.getElementById('custAuthTitle').textContent = isReg ? 'Create Your Account' : 'Sign In to 1Topupzone';
    }

    tabLogin.addEventListener('click', () => setMode('login'));
    tabReg.addEventListener('click', () => setMode('register'));
    closeBtn.addEventListener('click', () => {
      setAuthError('');
      modal.classList.add('hidden');
      window.safeUnlockScroll();
    });
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        setAuthError('');
        modal.classList.add('hidden');
        window.safeUnlockScroll();
      }
    });

    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      setAuthError('');
      const identifier = document.getElementById('custLoginId').value.trim();
      const password = document.getElementById('custLoginPass').value;
      const btn = document.getElementById('custLoginSubmitBtn');
      btn.disabled = true;
      btn.textContent = 'Signing in...';
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ identifier, password })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success && data.user) {
          document.getElementById('custLoginPass').value = '';
          window.currentCustomer = data.user;
          modal.classList.add('hidden');
          window.safeUnlockScroll();
          window.showToast(`Welcome back, ${data.user.username}!`, 'pink');
          await window.syncCustomerSession();
          if (typeof window.onCustomerAuthChanged === 'function') window.onCustomerAuthChanged(window.currentCustomer);
          const nextParam = new URLSearchParams(window.location.search).get('next');
          if (nextParam === 'admin' && window.currentCustomer) {
            if (window.currentCustomer.isAdmin) {
              window.location.href = 'admin.html';
              return;
            }
            window.showToast('Signed in, but this email is not authorized for the Admin Panel.', 'error');
          }
        } else {
          const msg = data.error || `Sign in failed (${res.status})`;
          setAuthError(msg);
          window.showToast(msg, 'error');
        }
      } catch (err) {
        setAuthError('Connection error during sign in');
        window.showToast('Connection error during sign in', 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = '⚡ Sign In';
      }
    });

    regForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      setAuthError('');
      const username = document.getElementById('custRegUsername').value.trim();
      const email = document.getElementById('custRegEmail').value.trim();
      const password = document.getElementById('custRegPass').value;
      const btn = document.getElementById('custRegSubmitBtn');
      btn.disabled = true;
      btn.textContent = 'Creating account...';
      try {
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ username, email, password })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success && data.user) {
          document.getElementById('custRegPass').value = '';
          window.currentCustomer = data.user;
          modal.classList.add('hidden');
          window.safeUnlockScroll();
          window.showToast(`Account created! Welcome, ${data.user.username}`, 'pink');
          await window.syncCustomerSession();
          if (typeof window.onCustomerAuthChanged === 'function') window.onCustomerAuthChanged(window.currentCustomer);
        } else {
          const msg = data.error || `Registration failed (${res.status})`;
          setAuthError(msg);
          window.showToast(msg, 'error');
        }
      } catch (err) {
        setAuthError('Connection error during registration');
        window.showToast('Connection error during registration', 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = '✨ Create Account';
      }
    });

    modal._setMode = setMode;
  }

  function ensureChangePassModalDOM() {
    if (document.getElementById('custChangePassModal')) return;
    const modal = document.createElement('div');
    modal.id = 'custChangePassModal';
    modal.className = 'modal-overlay hidden';
    modal.innerHTML = `
      <div class="modal-card neu-convex" style="max-width:410px; width:92%; padding:1.6rem; border-radius:18px; position:relative;">
        <button class="modal-close-btn" id="closeChangePassModal" aria-label="Close">✕</button>
        <div style="text-align:center; margin-bottom:1.1rem;">
          <div class="brand-logo-badge neu-pressed" style="margin:0 auto 0.6rem; width:44px; height:44px; display:flex; align-items:center; justify-content:center; border-radius:12px;">🔒</div>
          <h3 style="margin:0; font-size:1.25rem; font-weight:800; color:var(--forest-green);">Change Password</h3>
          <p style="margin:0.25rem 0 0; font-size:0.8rem; color:var(--text-muted);">Update your account login password</p>
        </div>
        <div id="custChangePassErr" style="display:none; margin-bottom:0.8rem; padding:0.65rem 0.85rem; border-radius:10px; background:rgba(220,38,38,0.08); border:1px solid rgba(220,38,38,0.28); color:#b91c1c; font-size:0.8rem; font-weight:700;"></div>
        <form id="custChangePassForm" style="display:flex; flex-direction:column; gap:0.8rem;">
          <div>
            <label style="font-size:0.78rem; font-weight:700; color:var(--forest-green); display:block; margin-bottom:4px;">Current Password</label>
            <input type="password" id="custCurrPass" class="subpage-input" placeholder="Enter current password" autocomplete="current-password" required style="width:100%; padding:0.7rem 0.9rem; border-radius:10px; border:1.5px solid rgba(20,66,52,0.16); background:var(--butter-cream-bg);" />
          </div>
          <div>
            <label style="font-size:0.78rem; font-weight:700; color:var(--forest-green); display:block; margin-bottom:4px;">New Password (6+ characters)</label>
            <input type="password" id="custNewPass" class="subpage-input" placeholder="Enter new password" autocomplete="new-password" minlength="6" required style="width:100%; padding:0.7rem 0.9rem; border-radius:10px; border:1.5px solid rgba(20,66,52,0.16); background:var(--butter-cream-bg);" />
          </div>
          <button type="submit" id="custChangePassSubmitBtn" class="neu-btn pink-btn" style="padding:0.75rem; font-weight:800;">🔐 Update Password</button>
        </form>
      </div>
    `;
    document.body.appendChild(modal);

    const errBox = document.getElementById('custChangePassErr');
    const close = () => {
      errBox.style.display = 'none';
      modal.classList.add('hidden');
      window.safeUnlockScroll();
    };
    document.getElementById('closeChangePassModal').addEventListener('click', close);
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });

    document.getElementById('custChangePassForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      errBox.style.display = 'none';
      const currentPassword = document.getElementById('custCurrPass').value;
      const newPassword = document.getElementById('custNewPass').value;
      const btn = document.getElementById('custChangePassSubmitBtn');
      btn.disabled = true;
      btn.textContent = 'Updating...';
      try {
        const res = await fetch('/api/auth/change-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ currentPassword, newPassword })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success) {
          document.getElementById('custChangePassForm').reset();
          close();
          window.showToast(data.message || 'Password updated successfully!', 'pink');
        } else {
          errBox.textContent = data.error || 'Could not update password';
          errBox.style.display = 'block';
        }
      } catch (err) {
        errBox.textContent = 'Connection error updating password';
        errBox.style.display = 'block';
      } finally {
        btn.disabled = false;
        btn.textContent = '🔐 Update Password';
      }
    });
  }

  window.openChangePasswordModal = function () {
    if (!window.currentCustomer) {
      window.openCustomerAuthModal('login');
      return;
    }
    ensureChangePassModalDOM();
    document.getElementById('custChangePassModal').classList.remove('hidden');
  };

  window.logoutCustomer = async function () {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch (err) {}
    window.currentCustomer = null;
    await window.syncCustomerSession();
    if (typeof window.onCustomerAuthChanged === 'function') window.onCustomerAuthChanged(null);
    window.showToast('Signed out successfully.', 'pink');
  };

  window.openCustomerAuthModal = function (mode = 'login') {
    ensureAuthModalDOM();
    const modal = document.getElementById('custAuthModal');
    if (modal._setMode) modal._setMode(mode);
    modal.classList.remove('hidden');
  };

  function updateAdminNavVisibility(user) {
    const isAdminUser = Boolean(user && user.isAdmin);
    const navRight = document.querySelector('.nav-right');
    let navBtn = document.getElementById('navAdminPanelBtn');
    if (isAdminUser && navRight) {
      if (!navBtn) {
        navBtn = document.createElement('a');
        navBtn.id = 'navAdminPanelBtn';
        navBtn.href = 'admin.html';
        navBtn.className = 'neu-btn pink-btn nav-admin-btn';
        navBtn.textContent = '🛡️ Admin Panel';
        const profileBtn = navRight.querySelector('.nav-profile-btn');
        if (profileBtn) navRight.insertBefore(navBtn, profileBtn);
        else navRight.appendChild(navBtn);
      }
    } else if (navBtn) {
      navBtn.remove();
    }

    const drawerList = document.querySelector('.clean-drawer-nav');
    let drawerBtn = document.getElementById('drawerAdminPanelBtn');
    if (isAdminUser && drawerList) {
      if (!drawerBtn) {
        drawerBtn = document.createElement('a');
        drawerBtn.id = 'drawerAdminPanelBtn';
        drawerBtn.href = 'admin.html';
        drawerBtn.className = 'drawer-nav-item';
        drawerBtn.innerHTML = '<span class="nav-item-icon">🛡️</span><span style="color:var(--hot-pink); font-weight:800;">Admin Panel</span>';
        const signoutEl = document.getElementById('drawerNavSignout');
        if (signoutEl) drawerList.insertBefore(drawerBtn, signoutEl);
        else drawerList.appendChild(drawerBtn);
      }
    } else if (drawerBtn) {
      drawerBtn.remove();
    }
  }

  window.syncCustomerSession = async function () {
    if (isAdminPage) return null;
    try {
      const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
      const data = await res.json().catch(() => ({}));
      const profileLabels = document.querySelectorAll('.nav-profile-btn .profile-label');
      const bal = data && data.authenticated && data.user ? Number(data.user.walletBalance || 0) : 0;
      const fmt = `${bal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USDT`;

      if (headerBalance) headerBalance.textContent = fmt;
      const widgetBal = document.getElementById('widgetBalance');
      if (widgetBal) widgetBal.textContent = bal.toFixed(2);
      const summaryBal = document.getElementById('summaryWalletBal');
      if (summaryBal) summaryBal.textContent = fmt;

      if (data && data.authenticated && data.user) {
        window.currentCustomer = data.user;
        profileLabels.forEach(el => { el.textContent = data.user.username; });
        if (drawerNavSignout) drawerNavSignout.style.display = 'flex';
        updateAdminNavVisibility(data.user);
      } else {
        window.currentCustomer = null;
        profileLabels.forEach(el => { el.textContent = 'Sign In'; });
        if (drawerNavSignout) drawerNavSignout.style.display = 'none';
        updateAdminNavVisibility(null);
      }
      return window.currentCustomer;
    } catch (e) {
      updateAdminNavVisibility(null);
      return null;
    }
  };

  if (!isAdminPage) {
    // Clicking profile button when signed out opens Sign In modal cleanly
    document.querySelectorAll('.nav-profile-btn').forEach(btn => {
      if (btn.id === 'openProfileBtn') return; // Handled in app.js with auth check
      btn.addEventListener('click', (e) => {
        if (!window.currentCustomer) {
          e.preventDefault();
          window.openCustomerAuthModal('login');
        }
      });
    });

    if (drawerNavSignout) {
      drawerNavSignout.addEventListener('click', async (e) => {
        e.preventDefault();
        closeDrawer();
        await window.logoutCustomer();
      });
    }

    window.syncCustomerSession().then(user => {
      const params = new URLSearchParams(window.location.search);
      if (params.get('login') === '1' && !user) {
        window.openCustomerAuthModal('login');
      } else if (params.get('next') === 'admin' && user && user.isAdmin) {
        window.location.href = 'admin.html';
      }
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeDrawer();
      const authModal = document.getElementById('custAuthModal');
      if (authModal) authModal.classList.add('hidden');
      const passModal = document.getElementById('custChangePassModal');
      if (passModal) passModal.classList.add('hidden');
    }
  });

  // Soft Animation Enhancer: Stagger delays, sticky header lift, and tap ripple
  const applyStagger = (selector, step = 45) => {
    document.querySelectorAll(selector).forEach((el, idx) => {
      el.style.animationDelay = `${Math.min(idx * step, 450)}ms`;
    });
  };
  applyStagger('.stat-tile', 60);
  applyStagger('.page-card', 70);
  applyStagger('.order-row-card', 55);
  applyStagger('.contact-channel-card', 55);

  const header = document.querySelector('.site-header-container');
  if (header) {
    window.addEventListener('scroll', () => {
      if (window.scrollY > 10) {
        header.style.boxShadow = '0 8px 26px rgba(20, 66, 52, 0.1)';
      } else {
        header.style.boxShadow = '0 4px 18px rgba(20, 66, 52, 0.05)';
      }
    }, { passive: true });
  }

  document.addEventListener('click', (e) => {
    const target = e.target.closest('.neu-btn, .buy-pill-btn, .pack-tile, .drawer-nav-item');
    if (!target) return;
    const style = window.getComputedStyle(target);
    if (style.position === 'static') target.style.position = 'relative';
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

// Auto-load interactive soft animations engine on every subpage
(function () {
  if (!document.querySelector('script[src="animations.js"]')) {
    const s = document.createElement('script');
    s.src = 'animations.js';
    document.body.appendChild(s);
  }
})();

// Dynamic Storefront Settings Sync (Announcement Banner & Maintenance Mode)
(async function initPublicPlatformSettings() {
  if (window.location.pathname.includes('admin')) return;
  try {
    const res = await fetch('/api/settings/public');
    if (!res.ok) return;
    const data = await res.json();
    if (!data.success) return;
    window.publicSettings = data;

    // 1. Maintenance Mode Banner + Checkout Lock
    if (data.maintenance && data.maintenance.active) {
      window.isMaintenanceMode = true;
      const maintBanner = document.createElement('div');
      maintBanner.id = 'storefrontMaintenanceBanner';
      maintBanner.style.cssText = 'position:fixed; top:0; left:0; width:100%; z-index:99999; background:#DC2626; color:#FFF; font-weight:700; padding:10px 16px; text-align:center; font-size:0.9rem; box-shadow:0 4px 15px rgba(0,0,0,0.3);';
      maintBanner.innerHTML = `⚠️ <span>${window.escapeHtml(data.maintenance.message || 'Scheduled platform maintenance in progress. Checkout is temporarily paused.')}</span>`;
      document.body.prepend(maintBanner);
      const payBtn = document.getElementById('payNowBtn');
      const reviewBtn = document.getElementById('reviewOrderBtn');
      if (payBtn) { payBtn.disabled = true; payBtn.textContent = 'Maintenance Mode Active'; }
      if (reviewBtn) { reviewBtn.disabled = true; }
      return;
    }

    // 2. Announcement Banner
    if (data.announcement && data.announcement.active && data.announcement.message) {
      let bg = '#10B981';
      let color = '#FFFFFF';
      if (data.announcement.type === 'promo') { bg = '#FF6584'; color = '#FFFFFF'; }
      else if (data.announcement.type === 'alert') { bg = '#F59E0B'; color = '#FFFFFF'; }
      else if (data.announcement.type === 'info') { bg = '#2563EB'; color = '#FFFFFF'; }

      const banner = document.createElement('div');
      banner.id = 'storefrontAnnouncementBar';
      banner.style.cssText = `background:${bg}; color:${color}; font-size:0.85rem; font-weight:600; padding:8px 16px; text-align:center; display:flex; align-items:center; justify-content:center; gap:8px; box-shadow:0 2px 10px rgba(0,0,0,0.08); position:relative; z-index:1000;`;
      banner.innerHTML = `<span>📢 ${window.escapeHtml(data.announcement.message)}</span><button style="background:transparent; border:none; color:inherit; font-size:1.1rem; cursor:pointer; margin-left:12px; line-height:1;" onclick="this.parentElement.remove();">&times;</button>`;

      const header = document.querySelector('.site-header-container');
      if (header) {
        header.parentNode.insertBefore(banner, header);
      } else {
        document.body.prepend(banner);
      }
    }
  } catch (e) {}
})();
