import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { validatePhoneNumber } from '../utils/phone';

export default function AuthForm({ initialMode = 'login', onSuccess }) {
  const { syncSession } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [mode, setMode] = useState(initialMode);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [showPass, setShowPass] = useState(false);

  const [loginId, setLoginId] = useState('');
  const [loginPass, setLoginPass] = useState('');

  const [regFullName, setRegFullName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [regPass, setRegPass] = useState('');

  useEffect(() => {
    setMode(initialMode);
    setError('');
  }, [initialMode]);

  const isReg = mode === 'register';
  const phoneCheck = validatePhoneNumber(regPhone);

  function switchTab(nextMode) {
    setMode(nextMode);
    setError('');
    const params = new URLSearchParams(window.location.search);
    const next = params.get('next');
    const path = nextMode === 'register' ? '/register' : '/login';
    navigate(next ? `${path}?next=${encodeURIComponent(next)}` : path, { replace: true });
  }

  async function handleLogin(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const data = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: { identifier: loginId.trim(), password: loginPass },
      });
      setLoginPass('');
      showToast(`Welcome back, ${data.user.fullName || data.user.username}!`, 'pink');
      const synced = await syncSession();
      onSuccess?.(synced || data.user);
      const params = new URLSearchParams(window.location.search);
      if (params.get('next') === 'admin' && synced?.isAdmin) {
        navigate('/admin');
      } else {
        navigate('/dashboard');
      }
    } catch (err) {
      setError(err.message);
      showToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRegister(e) {
    e.preventDefault();
    setError('');
    setPhoneTouched(true);

    if (!phoneCheck.valid) {
      setError(phoneCheck.error);
      showToast(phoneCheck.error, 'error');
      return;
    }

    setSubmitting(true);
    try {
      const data = await apiRequest('/api/auth/register', {
        method: 'POST',
        body: {
          fullName: regFullName.trim(),
          username: regUsername.trim(),
          email: regEmail.trim(),
          phone: phoneCheck.normalized,
          password: regPass,
        },
      });
      setRegPass('');
      showToast(`Account created! Welcome, ${data.user.fullName || data.user.username}`, 'pink');
      const synced = await syncSession();
      onSuccess?.(synced || data.user);
      navigate('/dashboard');
    } catch (err) {
      setError(err.message);
      showToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div>
      <div className="auth-modal-head" style={{ textAlign: 'left' }}>
        <h3>{isReg ? 'Create Your Account' : 'Sign In to 1TopupZone'}</h3>
        <p>
          {isReg
            ? 'Fill in your details below to get started'
            : 'Use your email, username, or registered phone number'}
        </p>
      </div>

      <div className="auth-tabs-row">
        <button
          type="button"
          className={`neu-btn ${!isReg ? 'pink-btn' : ''}`}
          onClick={() => switchTab('login')}
        >
          Sign In
        </button>
        <button
          type="button"
          className={`neu-btn ${isReg ? 'pink-btn' : ''}`}
          onClick={() => switchTab('register')}
        >
          Create Account
        </button>
      </div>

      {error && <div className="auth-error-box">{error}</div>}

      {!isReg ? (
        <form className="subpage-form" onSubmit={handleLogin}>
          <div>
            <label htmlFor="authLoginId">Email, Username, or Phone</label>
            <input
              id="authLoginId"
              type="text"
              className="subpage-input"
              placeholder="e.g. player@email.com"
              autoComplete="username"
              value={loginId}
              onChange={(e) => setLoginId(e.target.value)}
              required
            />
          </div>

          <div>
            <label htmlFor="authLoginPass">Password</label>
            <div className="password-field-wrap">
              <input
                id="authLoginPass"
                type={showPass ? 'text' : 'password'}
                className="subpage-input"
                placeholder="Enter password"
                autoComplete="current-password"
                value={loginPass}
                onChange={(e) => setLoginPass(e.target.value)}
                required
              />
              <button
                type="button"
                className="password-toggle-btn"
                onClick={() => setShowPass((v) => !v)}
                aria-label={showPass ? 'Hide password' : 'Show password'}
              >
                {showPass ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>

          <button type="submit" className="neu-btn pink-btn full-width" disabled={submitting}>
            {submitting ? 'Signing in...' : 'Sign In'}
          </button>

          {/* TEMP DEMO CREDENTIALS - REMOVE BEFORE PRODUCTION DEPLOYMENT */}
          <div className="temp-demo-box">
            <div>
              <strong>Temporary Demo Login</strong>
              <span>
                Email: <code>demo@1topupzone.com</code> | Pass: <code>DemoPass123!</code>
              </span>
            </div>
            <button
              type="button"
              className="neu-btn"
              style={{ padding: '5px 10px', fontSize: '0.76rem' }}
              onClick={() => {
                setLoginId('demo@1topupzone.com');
                setLoginPass('DemoPass123!');
              }}
            >
              Fill Demo
            </button>
          </div>
        </form>
      ) : (
        <form className="subpage-form" onSubmit={handleRegister}>
          <div>
            <label htmlFor="authRegFullName">Full Name</label>
            <input
              id="authRegFullName"
              type="text"
              className="subpage-input"
              placeholder="Enter your name"
              autoComplete="name"
              minLength={2}
              value={regFullName}
              onChange={(e) => setRegFullName(e.target.value)}
              required
            />
          </div>

          <div>
            <label htmlFor="authRegUsername">Username</label>
            <input
              id="authRegUsername"
              type="text"
              className="subpage-input"
              placeholder="Choose username (3+ chars)"
              autoComplete="username"
              minLength={3}
              maxLength={32}
              value={regUsername}
              onChange={(e) => setRegUsername(e.target.value)}
              required
            />
          </div>

          <div>
            <label htmlFor="authRegEmail">Email Address</label>
            <input
              id="authRegEmail"
              type="email"
              className="subpage-input"
              placeholder="you@example.com"
              autoComplete="email"
              value={regEmail}
              onChange={(e) => setRegEmail(e.target.value)}
              required
            />
          </div>

          <div>
            <label htmlFor="authRegPhone">Phone Number</label>
            <input
              id="authRegPhone"
              type="tel"
              inputMode="tel"
              className="subpage-input"
              placeholder="Enter phone number"
              autoComplete="tel"
              value={regPhone}
              onChange={(e) => setRegPhone(e.target.value)}
              onBlur={() => setPhoneTouched(true)}
              required
            />
            {phoneTouched && regPhone.trim() && !phoneCheck.valid && (
              <p className="field-error-hint">{phoneCheck.error}</p>
            )}
          </div>

          <div>
            <label htmlFor="authRegPass">Password (6+ characters)</label>
            <div className="password-field-wrap">
              <input
                id="authRegPass"
                type={showPass ? 'text' : 'password'}
                className="subpage-input"
                placeholder="Create strong password"
                autoComplete="new-password"
                minLength={6}
                value={regPass}
                onChange={(e) => setRegPass(e.target.value)}
                required
              />
              <button
                type="button"
                className="password-toggle-btn"
                onClick={() => setShowPass((v) => !v)}
                aria-label={showPass ? 'Hide password' : 'Show password'}
              >
                {showPass ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>

          <button type="submit" className="neu-btn pink-btn full-width" disabled={submitting}>
            {submitting ? 'Creating account...' : 'Create Account'}
          </button>
        </form>
      )}
    </div>
  );
}
