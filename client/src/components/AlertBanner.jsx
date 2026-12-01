const BANNER_META = {
  error: { title: 'Something went wrong', glyph: '✕' },
  warning: { title: 'Attention needed', glyph: '!' },
  success: { title: 'Success', glyph: '✓' },
  info: { title: 'Information', glyph: 'i' },
};

export default function AlertBanner({
  variant = 'error',
  title = '',
  message,
  actionLabel = '',
  onAction = null,
  onDismiss = null,
  children = null,
}) {
  if (!message && !children) return null;
  const meta = BANNER_META[variant] || BANNER_META.info;

  return (
    <div className={`alert-banner alert-banner-${variant}`} role={variant === 'error' ? 'alert' : 'status'}>
      <div className="alert-banner-icon" aria-hidden="true">
        {meta.glyph}
      </div>
      <div className="alert-banner-content">
        <div className="alert-banner-title">{title || meta.title}</div>
        {message && <div className="alert-banner-msg">{message}</div>}
        {children}
      </div>

      {(actionLabel || onDismiss) && (
        <div className="alert-banner-actions">
          {actionLabel && onAction && (
            <button type="button" className="alert-banner-btn" onClick={onAction}>
              {actionLabel}
            </button>
          )}
          {onDismiss && (
            <button type="button" className="alert-banner-close" aria-label="Dismiss" onClick={onDismiss}>
              ✕
            </button>
          )}
        </div>
      )}
    </div>
  );
}
