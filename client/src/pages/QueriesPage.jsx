import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import AlertBanner from '../components/AlertBanner';
import '../styles/subpages.css';

export default function QueriesPage() {
  const { user, openAuthModal } = useAuth();
  const { showToast } = useToast();

  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState('Order Delivery');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  const [tickets, setTickets] = useState([]);
  const [unauth, setUnauth] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const data = await apiRequest('/api/tickets');
      setTickets(Array.isArray(data.tickets) ? data.tickets : []);
      setUnauth(false);
    } catch (err) {
      if (err.status === 401) setUnauth(true);
      else setLoadError(err.message || 'Could not load tickets.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTickets();
  }, [user, loadTickets]);

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitError('');
    setSubmitting(true);
    try {
      const data = await apiRequest('/api/tickets', {
        method: 'POST',
        body: { subject: subject.trim(), category, message: message.trim() },
      });
      setSubject('');
      setMessage('');
      showToast(data.message || 'Support ticket submitted!', 'success');
      loadTickets();
    } catch (err) {
      const msg = err.message || 'Could not submit ticket';
      setSubmitError(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="subpage-shell">
      <div className="page-header-card">
        <div>
          <h1>💬 My Queries &amp; Support Tickets</h1>
          <p>Submit a support request regarding an order or wallet balance recharge and track replies here.</p>
        </div>
      </div>

      <div className="subpage-grid-2">
        <div className="page-card">
          <h2>Submit a New Query</h2>
          <form className="subpage-form" onSubmit={handleSubmit}>
            {submitError && (
              <AlertBanner
                variant="error"
                title="Could Not Submit Ticket"
                message={submitError}
                onDismiss={() => setSubmitError('')}
              />
            )}
            <div>
              <label htmlFor="querySubject">Subject / Order ID</label>
              <input
                id="querySubject"
                type="text"
                className="subpage-input"
                placeholder="e.g. Order 1TOPUPZONE2381683MSN Delay"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="queryCategory">Category</label>
              <select
                id="queryCategory"
                className="subpage-select"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="Order Delivery">Order Delivery</option>
                <option value="Balance Recharge">Balance Recharge Request</option>
                <option value="Account Issue">Account Issue</option>
                <option value="General Inquiry">General Inquiry</option>
              </select>
            </div>
            <div>
              <label htmlFor="queryMessage">Message</label>
              <textarea
                id="queryMessage"
                rows={4}
                className="subpage-textarea"
                placeholder="Describe your issue clearly..."
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="neu-btn pink-btn" style={{ alignSelf: 'flex-start' }} disabled={submitting}>
              {submitting ? 'Submitting...' : 'Submit Query'}
            </button>
          </form>
        </div>

        <div className="page-card">
          <h2>My Open &amp; Past Tickets</h2>
          <div className="orders-list-wrap">
            {loading ? (
              <div style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>
                Loading your tickets...
              </div>
            ) : loadError ? (
              <AlertBanner
                variant="error"
                title="Could Not Load Tickets"
                message={loadError}
                actionLabel="Retry"
                onAction={loadTickets}
              />
            ) : unauth ? (
              <div style={{ textAlign: 'center', padding: '1.5rem', fontSize: '0.88rem', color: 'var(--text-muted)' }}>
                Please{' '}
                <button
                  type="button"
                  onClick={() => openAuthModal('login')}
                  style={{ background: 'none', border: 'none', color: 'var(--hot-pink)', fontWeight: 700, cursor: 'pointer' }}
                >
                  sign in
                </button>{' '}
                to view your support ticket history.
              </div>
            ) : tickets.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-muted)' }}>
                No support tickets yet.
              </div>
            ) : (
              tickets.map((t) => (
                <div key={t.id} className="order-row-card" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center', gap: 8 }}>
                    <strong style={{ color: 'var(--forest-green)' }}>
                      #{t.id} • {t.subject} ({t.category})
                    </strong>
                    <span className="order-status-pill">{t.status}</span>
                  </div>
                  <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>{t.message}</div>
                  {t.adminReply && (
                    <div
                      style={{
                        fontSize: '0.82rem',
                        background: 'rgba(16,185,129,0.1)',
                        padding: '7px 10px',
                        borderRadius: 8,
                        color: 'var(--forest-green)',
                        width: '100%',
                      }}
                    >
                      <strong>Support Reply:</strong> {t.adminReply}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
