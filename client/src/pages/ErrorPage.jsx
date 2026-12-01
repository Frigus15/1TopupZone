import { Link, useNavigate } from 'react-router-dom';
import '../styles/subpages.css';

const ERROR_PRESETS = {
  404: {
    badge: '404 • Not Found',
    title: 'Page Not Found',
    message: 'The page or product you are looking for does not exist, may have been moved, or is no longer active.',
  },
  403: {
    badge: '403 • Restricted',
    title: 'Access Denied',
    message: 'You do not have permission to view this resource. Sign in with an authorized account if needed.',
  },
  500: {
    badge: '500 • Application Error',
    title: 'Something Went Wrong',
    message: 'An unexpected error occurred while rendering this page. You can retry or return to the storefront.',
  },
  503: {
    badge: '503 • Connection Issue',
    title: 'Service Temporarily Unavailable',
    message: 'We could not reach the platform gateway right now. Please check your connection and try again.',
  },
};

export default function ErrorPage({
  code = '404',
  title = '',
  message = '',
  details = '',
  onRetry = null,
}) {
  const navigate = useNavigate();
  const preset = ERROR_PRESETS[String(code)] || ERROR_PRESETS[404];

  return (
    <div className="subpage-shell">
      <div className="page-card error-page-card">
        <span className="error-code-pill">{preset.badge}</span>
        <div className="error-code-big">{code}</div>
        <h1>{title || preset.title}</h1>
        <p className="error-page-msg">{message || preset.message}</p>

        {details && <div className="error-page-details">{details}</div>}

        <div className="error-page-actions">
          {onRetry && (
            <button type="button" className="neu-btn pink-btn" onClick={onRetry}>
              Try Again
            </button>
          )}
          <Link to="/" className="neu-btn primary-btn">
            Back to Storefront
          </Link>
          <button type="button" className="neu-btn" onClick={() => navigate(-1)}>
            Go Back
          </button>
          <Link to="/contact" className="neu-btn">
            Contact Support
          </Link>
        </div>
      </div>
    </div>
  );
}
