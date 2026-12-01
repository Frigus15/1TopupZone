import { useState } from 'react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import AlertBanner from '../components/AlertBanner';
import '../styles/subpages.css';

export default function ContactPage() {
  const { publicSettings } = useAuth();
  const { showToast } = useToast();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [submitSuccess, setSubmitSuccess] = useState('');

  const support = publicSettings?.support || {};

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitError('');
    setSubmitSuccess('');
    setSending(true);
    try {
      const data = await apiRequest('/api/tickets', {
        method: 'POST',
        body: {
          name: name.trim(),
          email: email.trim(),
          subject: `Contact Form: ${name.trim()}`,
          category: 'General Inquiry',
          message: message.trim(),
        },
      });
      setName('');
      setEmail('');
      setMessage('');
      const msg = data.message || 'Message received! Our support team will respond shortly.';
      setSubmitSuccess(msg);
      showToast(msg, 'success');
    } catch (err) {
      const msg = err.message || 'Could not send message';
      setSubmitError(msg);
      showToast(msg, 'error');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="subpage-shell">
      <div className="page-header-card">
        <div>
          <h1>🎧 Contact Us</h1>
          <p>Our dedicated gaming support team is available 24/7/365 to resolve any order or USDT top-up inquiry.</p>
        </div>
      </div>

      <div className="subpage-grid-2">
        <div className="page-card">
          <h2>Direct Support Channels</h2>
          <div className="contact-channels-grid">
            <div className="contact-channel-card">
              <span className="contact-icon">💬</span>
              <div>
                <div className="contact-title">Telegram Live Support</div>
                <div className="contact-desc">{support.telegram || '@OneTopupZone'}</div>
              </div>
            </div>
            <div className="contact-channel-card">
              <span className="contact-icon">📱</span>
              <div>
                <div className="contact-title">WhatsApp Desk</div>
                <div className="contact-desc">{support.whatsapp || 'Available via Support Ticket'}</div>
              </div>
            </div>
            <div className="contact-channel-card">
              <span className="contact-icon">✉️</span>
              <div>
                <div className="contact-title">Official Email</div>
                <div className="contact-desc">{support.email || 'support@1topupzone.com'}</div>
              </div>
            </div>
            <div className="contact-channel-card">
              <span className="contact-icon">🎮</span>
              <div>
                <div className="contact-title">Discord Community</div>
                <div className="contact-desc">{support.discord || 'discord.gg/1topupzone'}</div>
              </div>
            </div>
          </div>
        </div>

        <div className="page-card">
          <h2>Send a Message</h2>
          <form className="subpage-form" onSubmit={handleSubmit}>
            {submitError && (
              <AlertBanner
                variant="error"
                title="Message Not Sent"
                message={submitError}
                onDismiss={() => setSubmitError('')}
              />
            )}
            {submitSuccess && (
              <AlertBanner
                variant="success"
                title="Message Received"
                message={submitSuccess}
                onDismiss={() => setSubmitSuccess('')}
              />
            )}
            <div>
              <label htmlFor="cName">Your Name / Gamer Tag</label>
              <input
                id="cName"
                type="text"
                className="subpage-input"
                placeholder="e.g. Alex"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="cEmail">Email Address</label>
              <input
                id="cEmail"
                type="email"
                className="subpage-input"
                placeholder="alex@gmail.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="cMsg">Message</label>
              <textarea
                id="cMsg"
                rows={4}
                className="subpage-textarea"
                placeholder="How can we assist you today?"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="neu-btn pink-btn" style={{ alignSelf: 'flex-start' }} disabled={sending}>
              {sending ? 'Sending...' : 'Send Message'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
