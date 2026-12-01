import { Link, Navigate } from 'react-router-dom';
import AuthForm from '../components/AuthForm';
import { useAuth } from '../context/AuthContext';
import '../styles/subpages.css';

export default function AuthPage({ defaultMode = 'login' }) {
  const { user, authLoading } = useAuth();

  if (!authLoading && user) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className="auth-page-shell">
      <div className="auth-split-card neu-card">
        <div className="auth-aside">
          <span className="auth-aside-badge">1TopupZone Member Portal</span>
          <h2>Fast, Direct Game Recharges in USDT</h2>
          <p>
            Manage your wallet, verify in-game nicknames before paying, track every recharge live, and keep your account protected.
          </p>

          <ul className="auth-perks-list">
            <li>
              <div>
                <strong>Instant Automated Delivery</strong>
                <span>Publisher API dispatch in seconds with live tracking</span>
              </div>
            </li>
            <li>
              <div>
                <strong>Verified Phone Protection</strong>
                <span>Valid phone screening prevents spam and secures recovery</span>
              </div>
            </li>
            <li>
              <div>
                <strong>Zero Game Password Required</strong>
                <span>Only your public Player ID or Server ID is needed</span>
              </div>
            </li>
          </ul>

          <div className="auth-aside-foot">
            Need help? <Link to="/contact" className="pink-text" style={{ fontWeight: 700 }}>Contact 24/7 Support</Link>
          </div>
        </div>

        <div className="auth-form-pane">
          <AuthForm initialMode={defaultMode} />
        </div>
      </div>
    </div>
  );
}
