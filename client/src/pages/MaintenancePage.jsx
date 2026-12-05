import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function MaintenancePage() {
  const { publicSettings, syncSession, user } = useAuth();
  const [checking, setChecking] = useState(false);
  const [muted, setMuted] = useState(false);
  const videoRef = useRef(null);

  const customMessage =
    publicSettings?.maintenance?.message ||
    'We are performing scheduled upgrades to improve server speed and reliability. We will be back online shortly.';

  const support = publicSettings?.support || {};
  const whatsappClean = String(support.whatsapp || '').replace(/[^\d]/g, '');
  const rawTelegram = String(support.telegram || '').trim();
  const telegramHandle =
    rawTelegram && !/^not\s*set$/i.test(rawTelegram)
      ? rawTelegram.replace(/^https?:\/\/t\.me\//i, '').replace(/^@/, '').trim()
      : '';

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid) return;
    let cancelled = false;
    async function startPlayback() {
      try {
        vid.muted = false;
        vid.volume = 0.85;
        await vid.play();
        if (!cancelled) setMuted(false);
      } catch {
        // Browsers block unmuted autoplay before user interaction; fall back to muted + prompt button
        try {
          vid.muted = true;
          if (!cancelled) setMuted(true);
          await vid.play();
        } catch {
          // Ignore
        }
      }
    }
    startPlayback();
    return () => {
      cancelled = true;
    };
  }, []);

  function toggleSound() {
    const vid = videoRef.current;
    if (!vid) return;
    const nextMuted = !vid.muted;
    vid.muted = nextMuted;
    if (!nextMuted) {
      vid.volume = 0.85;
      vid.play().catch(() => {});
    }
    setMuted(nextMuted);
  }

  async function handleRefreshStatus() {
    setChecking(true);
    try {
      await syncSession();
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="maintenance-page-shell">
      <div className="maintenance-card neu-convex">
        <div className="maintenance-brand-lockup">
          <span className="brand-title" style={{ fontSize: '1.65rem' }}>
            1Topup<span className="pink-text">Zone</span>
          </span>
        </div>

        <div className="maintenance-video-wrap">
          <video
            ref={videoRef}
            src="/videos/maintenance.mp4"
            className="maintenance-video"
            autoPlay
            loop
            muted={muted}
            playsInline
            preload="auto"
            disablePictureInPicture
            controlsList="nodownload noplaybackrate"
            onClick={toggleSound}
          />
          <button
            type="button"
            className={`maintenance-sound-btn ${muted ? 'is-muted' : 'is-unmuted'}`}
            onClick={toggleSound}
            aria-label={muted ? 'Unmute sound' : 'Mute sound'}
          >
            {muted ? '🔇 Unmute' : '🔊 Mute'}
          </button>
        </div>

        <span className="maintenance-status-pill">
          <span className="maintenance-status-dot" />
          Scheduled Maintenance in Progress
        </span>

        <h1>We&apos;ll Be Back Shortly</h1>

        <p className="maintenance-message-box">{customMessage}</p>

        <div className="maintenance-info-grid">
          <div className="maintenance-info-tile">
            <strong>🔒 Wallet Balances Safe</strong>
            <span>All user accounts and USDT wallet funds remain completely intact.</span>
          </div>
          <div className="maintenance-info-tile">
            <strong>🛡️ Order Protection</strong>
            <span>Pending top-ups continue processing or automatically refund if interrupted.</span>
          </div>
        </div>

        <div className="maintenance-actions">
          <button
            type="button"
            className="neu-btn pink-btn"
            disabled={checking}
            onClick={handleRefreshStatus}
          >
            {checking ? 'Checking Status...' : '↻ Check Live Status'}
          </button>

          {user?.isAdmin && (
            <Link to="/admin" className="neu-btn outline-btn">
              🛡️ Open Admin Panel
            </Link>
          )}
        </div>

        {(whatsappClean || telegramHandle) && (
          <div className="maintenance-support-bar">
            <span>Need assistance? Reach us on:</span>
            <div className="maintenance-support-links">
              {whatsappClean && (
                <a
                  href={`https://wa.me/${whatsappClean}`}
                  target="_blank"
                  rel="noreferrer"
                  className="maintenance-support-link whatsapp"
                >
                  💬 WhatsApp
                </a>
              )}
              {telegramHandle && (
                <a
                  href={`https://t.me/${telegramHandle}`}
                  target="_blank"
                  rel="noreferrer"
                  className="maintenance-support-link telegram"
                >
                  ✈️ Telegram
                </a>
              )}
            </div>
          </div>
        )}

        <div className="maintenance-footer-note">
          © 2026 1TopupZone • Automated Gaming Top-Up Platform
        </div>
      </div>
    </div>
  );
}
