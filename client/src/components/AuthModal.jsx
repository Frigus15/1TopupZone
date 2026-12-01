import { useState } from 'react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';

export function ChangePasswordModal() {
  const { changePassOpen, closeChangePasswordModal } = useAuth();
  const { showToast } = useToast();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!changePassOpen) return null;

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const data = await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      setCurrentPassword('');
      setNewPassword('');
      closeChangePasswordModal();
      showToast(data.message || 'Password updated successfully!', 'pink');
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="modal-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeChangePasswordModal();
      }}
    >
      <div className="modal-card neu-convex auth-modal-card">
        <button type="button" className="modal-close-btn" onClick={closeChangePasswordModal} aria-label="Close">
          ✕
        </button>

        <div className="auth-modal-head">
          <h3>Change Password</h3>
          <p>Update your account login password</p>
        </div>

        {error && <div className="auth-error-box">{error}</div>}

        <form className="subpage-form" onSubmit={handleSubmit}>
          <div>
            <label htmlFor="custCurrPass">Current Password</label>
            <input
              id="custCurrPass"
              type="password"
              className="subpage-input"
              placeholder="Enter current password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
            />
          </div>
          <div>
            <label htmlFor="custNewPass">New Password (6+ characters)</label>
            <input
              id="custNewPass"
              type="password"
              className="subpage-input"
              placeholder="Enter new password"
              autoComplete="new-password"
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
          </div>
          <button type="submit" className="neu-btn pink-btn full-width" disabled={submitting}>
            {submitting ? 'Updating...' : 'Update Password'}
          </button>
        </form>
      </div>
    </div>
  );
}
