# 1TopupZone • Automated Gaming Top-Up Platform

A modern, fully-automatic gaming top-up web platform built with a **Neumorphic UI** design, styled in **Poppins** font, and formatted to the requested 60-30-10 color palette:
- **Butter Cream (60%)** (`#FAF4E8` / `#F5EDDC`) – Main canvas, surfaces, and warm neumorphic bevels.
- **Forest Green (30%)** (`#144234` / `#1C5543`) – Primary headers, brand elements, navigation tabs, and primary action buttons.
- **Hot Pink (10%)** (`#FF1A75` / `#FF006E`) – High-energy gaming accents, "Instant" tags, discount chips, live pulse indicators, and CTAs.

---

## 🎮 Features & UI/UX Architecture

Inspired by top-tier modern gaming top-up platforms (like the reference concept):

1. **Header & Navigation**:
   - Brand Logo: **1TOPUPZONE** with neon gaming glyph.
   - Live Server Status Indicator: `0.8s Handshake • Direct API Active`.
   - Real-time Wallet Pill: `৳8,265.00 +` with instant deposit modal.
   - Global Instant Search bar & Order Tracker.

2. **Surrounding Futuristic Dashboard Widgets**:
   - **Total Balance Widget**: With dynamic daily volume sparkline chart.
   - **Direct Top-Up with Player ID Card**: Fast, Safe, Trusted 1-click top-up.
   - **100% Protected Secure Payment**: SSL 256-bit encrypted checkout.
   - **Active Orders Widget**: Live counter (`24 In Progress`) with animated wave graph.
   - **Monthly Top-Up Analytics Widget**: Interactive monthly volume bar chart (`৳125,680`).
   - **Live Delivery Ticker**: Animated stream showing in-game deliveries in real-time.

3. **Game Catalog & Filtering**:
   - Filter tabs: *🔥 Popular Games*, *🆔 Top-Up with Player ID*, *🎁 Gift Cards*, *👑 Passes & Subs*.
   - Includes **Free Fire**, **PUBG Mobile**, **Mobile Legends: Bang Bang**, **Honor of Kings**, **Blood Strike**, **EA Sports FC Mobile**, **Valorant**, and **Genshin Impact**.

4. **Fully Automated API Top-Up Checkout Flow**:
   - **Step 1: Account Information**: Enter Player ID & Zone ID. Includes an **"Auto-Verify Nickname"** button that hits the `/api/player/verify` API and fetches the player's in-game nickname (e.g. `DragonSlayer_BD`) with verified checkmark.
   - **Step 2: Recharge Denominations**: Interactive cards with badges (*Best Value*, *Hot*, *Popular*, *VIP*).
   - **Step 3: Instant Payment Gateway**: 1Topup Wallet (1-Click), bKash Automated API, Nagad Direct, Binance Crypto.
   - **Step 4: Automated 4-Step Pipeline**:
     1. Securing Payment Gateway & Token Handshake
     2. Validating In-Game Player ID with Publisher Server
     3. Authorizing In-App Purchase Dispatch
     4. Credited Items to Account (Delivered in ~1.1s!)
   - **Step 5: Official Printable Invoice Receipt**: Displays Order ID, TX hash, in-game nickname, amount paid, and server latency.

5. **Wallet Management**:
   - Real-time balance update.
   - USDT balance and deposits (TRC20 / BEP20) with instant wallet credit.
   - Complete transaction log with credit and debit history.

6. **Order Tracking**:
   - Search any Order ID (e.g., `1TOPUPZONE2381683MSN`) to view status, player IGN, and delivery logs.

---

## 🚀 Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Start the automated server
npm start
# or
node server.js
```

Then open **[http://localhost:3000](http://localhost:3000)** (or **[http://localhost:3001](http://localhost:3001)** if port 3000 is occupied).

---

## 📡 REST API Documentation

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/games` | Returns list of games, filtered by category or search query. |
| `GET` | `/api/games/:id` | Returns specific game details and denomination packages. |
| `POST` | `/api/player/verify` | Auto-verifies Player ID/Zone ID and returns the in-game nickname (IGN). |
| `POST` | `/api/orders/create` | Executes an instant automated top-up order and deducts wallet/processes gateway. |
| `GET` | `/api/orders/:orderId` | Tracks order status and server injection logs. |
| `GET` | `/api/wallet` | Retrieves user wallet balance and transaction ledger. |
| `POST` | `/api/wallet/topup` | Adds funds to the user wallet via simulated gateway. |
| `GET` | `/api/stats` | Live platform metrics (active orders, monthly volume, delivery feed). |
