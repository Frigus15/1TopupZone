import { Link } from 'react-router-dom';
import '../styles/subpages.css';

export function AboutPage() {
  return (
    <div className="subpage-shell">
      <div className="page-header-card">
        <div>
          <h1>ℹ️ About 1TopupZone</h1>
          <p>The global automated digital gaming recharge platform powered by direct publisher APIs &amp; USDT settlements.</p>
        </div>
      </div>
      <div className="page-card">
        <h2>Who We Are</h2>
        <p>
          1TopupZone is an international instant gaming digital recharge platform engineered for competitive gamers. We
          provide automated in-game direct player ID top-ups for titles including Free Fire, PUBG Mobile, Mobile
          Legends Bang Bang, Honor of Kings, Genshin Impact, and more.
        </p>
        <h3>Our Core Pillars</h3>
        <ul>
          <li>
            <strong>Automated Direct API Delivery:</strong> Recharges are delivered straight into the player&apos;s game
            account within 30 seconds via direct publisher APIs.
          </li>
          <li>
            <strong>Zero Account Risk:</strong> We only require your public Player ID and Server/Zone ID. We never ask
            for your game password or login credentials.
          </li>
          <li>
            <strong>Instant Wallet Balance Checkout:</strong> Pay directly from your 1TopupZone Wallet once funded by
            platform Administrators.
          </li>
          <li>
            <strong>24/7/365 Dedicated Live Support:</strong> Real-time human support and automated order tracking for
            every transaction.
          </li>
        </ul>
      </div>
    </div>
  );
}

export function TermsPage() {
  return (
    <div className="subpage-shell">
      <div className="page-header-card">
        <div>
          <h1>📜 Terms &amp; Conditions</h1>
          <p>Effective Date: 2026 • Governing all USDT digital recharges on 1TopupZone.</p>
        </div>
      </div>
      <div className="page-card">
        <h3>1. Acceptance of Terms</h3>
        <p>
          By accessing and placing orders on 1TopupZone, you agree to be bound by these Terms &amp; Conditions. All
          digital game currency top-ups are executed via automated direct Player ID APIs.
        </p>
        <h3>2. Currency &amp; Pricing</h3>
        <p>
          All product prices and wallet balances on 1TopupZone are displayed in <strong>USDT (USD equivalent credits)</strong>.
          Wallet funds are added by platform Administrators upon direct payment confirmation.
        </p>
        <h3>3. Player ID Accuracy</h3>
        <p>
          Users are solely responsible for verifying the exact Player ID and Zone/Server ID before confirming payment.
          Once digital credits are injected into an account, the transaction cannot be reversed.
        </p>
        <h3>4. Prohibited Activities</h3>
        <p>
          Any attempt to abuse payment gateways, submit fraudulent chargebacks, or exploit automated scripts will
          result in immediate account termination.
        </p>
      </div>
    </div>
  );
}

export function RefundPolicyPage() {
  return (
    <div className="subpage-shell">
      <div className="page-header-card">
        <div>
          <h1>💸 Refund &amp; Return Policy</h1>
          <p>Clear and fair guidelines for failed deliveries and USDT wallet refunds.</p>
        </div>
      </div>
      <div className="page-card">
        <h3>1. Completed Digital Deliveries</h3>
        <p>
          Because digital gaming items (Diamonds, UC, Gold, Vouchers) are delivered instantly and consumed immediately
          upon injection into a game account, <strong>all completed and successfully delivered orders are final and non-refundable</strong>.
        </p>
        <h3>2. Failed or Undelivered Orders</h3>
        <p>
          If a top-up fails due to game server downtime, invalid region rejection, or publisher API interruption, the
          exact order total in <strong>USDT</strong> is automatically refunded back to your 1TopupZone Wallet within 5 minutes.
        </p>
        <h3>3. Wrong Player ID Entered</h3>
        <p>
          If an order is successfully delivered to an incorrect Player ID submitted by the buyer, 1TopupZone cannot
          retrieve or refund the delivered digital goods. Always use our built-in Auto-Verify Nickname checker before
          checkout.
        </p>
        <h3>4. Refund Support</h3>
        <p>
          If you believe an error occurred, open a ticket in{' '}
          <Link to="/queries" className="pink-text" style={{ fontWeight: 700 }}>
            My Queries
          </Link>{' '}
          or reach out via{' '}
          <Link to="/contact" className="pink-text" style={{ fontWeight: 700 }}>
            Contact Us
          </Link>{' '}
          with your Order ID.
        </p>
      </div>
    </div>
  );
}

export function PrivacyPolicyPage() {
  return (
    <div className="subpage-shell">
      <div className="page-header-card">
        <div>
          <h1>🔒 Privacy Policy</h1>
          <p>How 1TopupZone protects your privacy and transaction details.</p>
        </div>
      </div>
      <div className="page-card">
        <h3>1. Minimal Data Collection</h3>
        <p>
          We strictly collect only the information required to process your game recharge: your public in-game Player ID,
          Zone/Server ID, and USDT transaction details. We never collect or request game account passwords.
        </p>
        <h3>2. Crypto Privacy &amp; Encryption</h3>
        <p>
          All platform communications are secured with end-to-end TLS encryption. Your USDT deposit history and order
          logs are kept confidential and are never sold or shared with third-party advertisers.
        </p>
        <h3>3. Data Retention</h3>
        <p>Order receipts are retained strictly for customer support, order tracking, and audit resolution.</p>
      </div>
    </div>
  );
}
