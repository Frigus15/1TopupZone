const mongoose = require('mongoose');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

/**
 * Escapes RegExp metacharacters so user-provided strings match literally.
 */
function escapeRegex(value) {
  return String(value ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Normalizes and sanitizes plain-text form fields by rejecting non-primitives,
 * stripping control characters and angle brackets, and enforcing a length cap.
 */
function sanitizeText(value, { maxLen = 200, allowNewlines = false } = {}) {
  if (value === undefined || value === null) return '';
  if (typeof value === 'object') return '';
  let str = String(value);
  str = allowNewlines
    ? str.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    : str.replace(/[\u0000-\u001F\u007F]/g, ' ');
  str = str.replace(/[<>]/g, '').trim();
  return maxLen > 0 ? str.slice(0, maxLen) : str;
}

function hashSecret(secret, existingSalt = null) {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(secret), salt, 64).toString('hex');
  return { salt, hash };
}

function verifySecret(plain, hash, salt) {
  if (!plain || !hash || !salt) return false;
  try {
    const derived = crypto.scryptSync(String(plain), salt, 64).toString('hex');
    const a = Buffer.from(derived, 'hex');
    const b = Buffer.from(String(hash), 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch (e) {
    return false;
  }
}

function hasSequentialRun(digits, minLen = 6) {
  if (!digits || digits.length < minLen) return false;
  let asc = 1;
  let desc = 1;
  for (let i = 1; i < digits.length; i++) {
    const prev = digits.charCodeAt(i - 1) - 48;
    const curr = digits.charCodeAt(i) - 48;
    asc = curr === (prev + 1) % 10 ? asc + 1 : 1;
    desc = curr === (prev + 9) % 10 ? desc + 1 : 1;
    if (asc >= minLen || desc >= minLen) return true;
  }
  return false;
}

function isFakeDigitSequence(digits) {
  if (!digits || digits.length < 6) return true;
  if (/^0+$/.test(digits)) return true;
  if (/^(\d)\1+$/.test(digits)) return true;
  if (/(\d)\1{4,}/.test(digits)) return true;
  if (new Set(digits.split('')).size <= 2) return true;
  if (/^(\d{2,4})\1{2,}\d{0,2}$/.test(digits)) return true;
  if (hasSequentialRun(digits, 6)) return true;
  const blocked = new Set([
    '1234567890', '0123456789', '9876543210', '0987654321',
    '1234512345', '9876598765', '1231231234', '5555555555'
  ]);
  if (blocked.has(digits)) return true;
  return false;
}

function validateAndNormalizePhone(rawPhone, { required = true } = {}) {
  const raw = String(rawPhone || '').trim();
  if (!raw) {
    if (required) throw new Error('Phone number is required');
    return '';
  }
  const stripped = raw.replace(/[\s\-().]/g, '');
  if (!/^\+?\d+$/.test(stripped)) {
    throw new Error('Phone number may only contain digits');
  }
  const hasPlus = stripped.startsWith('+');
  const digits = hasPlus ? stripped.slice(1) : stripped;
  if (digits.length < 7 || digits.length > 15) {
    throw new Error('Invalid phone number length');
  }

  const candidates = [digits];
  if (hasPlus && digits.length >= 10) {
    [1, 2, 3].forEach((ccLen) => {
      const sub = digits.slice(ccLen);
      if (sub.length >= 6) candidates.push(sub);
    });
  }
  if (candidates.some((c) => isFakeDigitSequence(c))) {
    throw new Error('Suspicious phone number detected (e.g. 111111, 222222, 123456789)');
  }

  return hasPlus ? `+${digits}` : digits;
}

// Load environment variables from .env if present
const envPath = path.join(__dirname, '../.env');
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, 'utf8');
  envContent.split('\n').forEach(line => {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith('#')) {
      const idx = trimmed.indexOf('=');
      if (idx > -1) {
        const key = trimmed.substring(0, idx).trim();
        const val = trimmed.substring(idx + 1).trim();
        if (!process.env[key]) {
          process.env[key] = val.replace(/^["']|["']$/g, '');
        }
      }
    }
  });
}

const DB_FILE_PATH = path.join(__dirname, 'db.json');
const TEMP_FILE_PATH = path.join(__dirname, 'db.tmp');

// ==================== MONGOOSE SCHEMAS ====================
const UserSchema = new mongoose.Schema({
  id: { type: String, unique: true, index: true, required: true },
  username: { type: String, required: true },
  fullName: { type: String, default: '' },
  email: { type: String, index: true },
  phone: { type: String, default: '', index: true },
  passwordHash: { type: String, default: null },
  passwordSalt: { type: String, default: null },
  walletBalance: { type: Number, default: 0.00 },
  currency: { type: String, default: 'USDT' },
  status: { type: String, default: 'Active', index: true },
  role: { type: String, default: 'Customer' },
  notes: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

const OrderSchema = new mongoose.Schema({
  orderId: { type: String, unique: true, index: true, required: true },
  reference: { type: String, unique: true, index: true, required: true },
  topixOrderId: { type: String, index: true },
  userId: { type: String, default: null },
  gameId: { type: String, required: true },
  gameName: { type: String, required: true },
  packageTitle: { type: String, required: true },
  amount: { type: Number, required: true },
  currency: { type: String, default: 'USDT' },
  playerId: { type: String, required: true },
  zoneId: { type: String },
  ign: { type: String },
  paymentMethod: { type: String, default: '1Topupzone USDT Wallet' },
  status: { type: String, default: 'Processing', index: true },
  topixStatus: { type: String, default: 'pending' },
  voucher: { type: String },
  sn: { type: String },
  apiLatency: { type: String, default: '0.9s' },
  txHash: { type: String },
  refunded: { type: Boolean, default: false },
  externalRef: { type: String, default: null, index: true },
  viaApi: { type: Boolean, default: false },
  apiKeyId: { type: String, default: null },
  webhookUrl: { type: String, default: null },
  webhookSecret: { type: String, default: null },
  webhookDeliveredAt: { type: Date, default: null },
  deliverySteps: [{
    step: String,
    status: { type: String, default: 'done' },
    timestamp: String
  }],
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

const TransactionSchema = new mongoose.Schema({
  id: { type: String, unique: true, index: true, required: true },
  userId: { type: String, default: null, index: true },
  type: { type: String, enum: ['Credit', 'Debit'], required: true },
  title: { type: String, required: true },
  amount: { type: Number, required: true },
  currency: { type: String, default: 'USDT' },
  status: { type: String, default: 'Completed' },
  createdAt: { type: Date, default: Date.now }
});

const AdminSessionSchema = new mongoose.Schema({
  token: { type: String, unique: true, index: true, required: true },
  username: { type: String, default: 'admin' },
  email: { type: String, default: '' },
  role: { type: String, default: 'superadmin' },
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true }
});

const TopixLogSchema = new mongoose.Schema({
  id: { type: String, unique: true, index: true, required: true },
  type: { type: String, required: true },
  payload: { type: mongoose.Schema.Types.Mixed },
  result: { type: mongoose.Schema.Types.Mixed },
  createdAt: { type: Date, default: Date.now }
});

const AuditLogSchema = new mongoose.Schema({
  id: { type: String, unique: true, index: true, required: true },
  action: { type: String, required: true },
  category: { type: String, default: 'General', index: true },
  actor: { type: String, default: 'Admin' },
  details: { type: String, required: true },
  metadata: { type: mongoose.Schema.Types.Mixed },
  createdAt: { type: Date, default: Date.now, index: true }
});

const PackageSchema = new mongoose.Schema({
  id: { type: String, required: true },
  denom: { type: String, required: true },
  name: { type: String, required: true },
  amount: { type: Number, required: true },
  price: { type: Number, required: true },
  rawPrice: { type: Number, default: null },
  coinRate: { type: Number, default: null },
  rawUpdatedAt: { type: Date, default: null },
  basePrice: { type: Number, default: null },
  profitPercent: { type: Number, default: null },
  resellerPrice: { type: Number, default: null },
  resellerProfitPercent: { type: Number, default: null },
  discount: { type: String, default: null }
}, { _id: false });

const SettingSchema = new mongoose.Schema({
  key: { type: String, unique: true, index: true, required: true },
  value: { type: mongoose.Schema.Types.Mixed },
  updatedAt: { type: Date, default: Date.now }
});

const CouponSchema = new mongoose.Schema({
  code: { type: String, unique: true, index: true, required: true, uppercase: true },
  title: { type: String, default: 'Promotional Discount' },
  discountType: { type: String, default: 'percent' }, // 'percent' or 'fixed'
  discountValue: { type: Number, required: true },
  minSpend: { type: Number, default: 0 },
  maxDiscount: { type: Number, default: null },
  expiryDate: { type: String, default: null },
  usageLimit: { type: Number, default: 100 },
  usedCount: { type: Number, default: 0 },
  isActive: { type: Boolean, default: true },
  createdAt: { type: Date, default: Date.now }
});

const GameSchema = new mongoose.Schema({
  id: { type: String, unique: true, index: true, required: true },
  name: { type: String, required: true },
  category: { type: String, default: 'Games' },
  isTrending: { type: Boolean, default: false, index: true },
  apiProvider: { type: String, default: 'topix' },
  smileRegion: { type: String, default: 'br' },
  publisher: { type: String, default: 'Official Publisher' },
  type: { type: String, default: 'Player ID Top-Up' },
  badge: { type: String, default: 'Popular' },
  instant: { type: Boolean, default: true },
  requiresZone: { type: Boolean, default: false },
  requiresCharname: { type: Boolean, default: false },
  isVoucher: { type: Boolean, default: false },
  requiredFields: { type: [String], default: ['userid'] },
  inputSchema: { type: [mongoose.Schema.Types.Mixed], default: [] },
  fieldNotes: { type: String, default: '' },
  topixGameCode: { type: String },
  image: { type: String, required: true },
  coverArt: { type: String },
  currencyName: { type: String, default: 'Diamonds 💎' },
  startingPrice: { type: Number, default: 0.99 },
  packages: [PackageSchema],
  isActive: { type: Boolean, default: true },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

const UserSessionSchema = new mongoose.Schema({
  token: { type: String, unique: true, index: true, required: true },
  userId: { type: String, required: true, index: true },
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true }
});

const DepositSchema = new mongoose.Schema({
  id: { type: String, unique: true, index: true, required: true },
  userId: { type: String, required: true, index: true },
  username: { type: String, default: '' },
  intentId: { type: String, default: '', index: true },
  amount: { type: Number, required: true },
  expectedAmount: { type: Number, default: 0 },
  network: { type: String, required: true },
  networkKey: { type: String, default: '' },
  recipientAddress: { type: String, default: '' },
  txHash: { type: String, unique: true, index: true, required: true },
  senderAddress: { type: String, default: '' },
  explorerUrl: { type: String, default: '' },
  confirmations: { type: Number, default: 0 },
  requiredConfirmations: { type: Number, default: 19 },
  blockNumber: { type: Number, default: null },
  blockTimestamp: { type: Date, default: null },
  verificationStatus: { type: String, default: 'Pending' },
  verificationDetails: { type: String, default: '' },
  autoCredited: { type: Boolean, default: false },
  status: { type: String, enum: ['Pending', 'Confirming', 'Approved', 'Rejected'], default: 'Pending', index: true },
  adminNote: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

const DepositIntentSchema = new mongoose.Schema({
  id: { type: String, unique: true, index: true, required: true },
  userId: { type: String, required: true, index: true },
  networkKey: { type: String, required: true },
  networkLabel: { type: String, required: true },
  recipientAddress: { type: String, required: true },
  requestedAmount: { type: Number, required: true },
  exactAmount: { type: Number, required: true, index: true },
  startBlock: { type: Number, default: 0 },
  matchedTxHash: { type: String, default: '' },
  confirmations: { type: Number, default: 0 },
  requiredConfirmations: { type: Number, default: 30 },
  depositId: { type: String, default: '' },
  senderAddress: { type: String, default: '' },
  status: {
    type: String,
    enum: ['Active', 'Confirming', 'Completed', 'Submitted', 'Expired'],
    default: 'Active',
    index: true
  },
  expiresAt: { type: Date, required: true },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

const TicketSchema = new mongoose.Schema({
  id: { type: String, unique: true, index: true, required: true },
  userId: { type: String, default: null, index: true },
  name: { type: String, default: '' },
  email: { type: String, default: '' },
  subject: { type: String, required: true },
  category: { type: String, default: 'General Inquiry' },
  message: { type: String, required: true },
  status: { type: String, enum: ['Open', 'Replied', 'Resolved'], default: 'Open', index: true },
  adminReply: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

const ApiKeySchema = new mongoose.Schema({
  id: { type: String, unique: true, index: true, required: true },
  userId: { type: String, required: true, index: true },
  label: { type: String, default: 'Default API Key' },
  keyHash: { type: String, unique: true, index: true, required: true },
  keyPrefix: { type: String, required: true },
  rawKey: { type: String, default: '' },
  isActive: { type: Boolean, default: true, index: true },
  allowedIps: { type: [String], default: [] },
  webhookUrl: { type: String, default: '' },
  webhookSecret: { type: String, default: '' },
  requestCount: { type: Number, default: 0 },
  lastUsedAt: { type: Date, default: null },
  lastIp: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now }
});

let User, Order, Transaction, AdminSession, UserSession, DepositRequest, DepositIntent, SupportTicket, TopixLog, AuditLog, Game, Setting, Coupon, ApiKey;
try {
  User = mongoose.model('User', UserSchema);
  Order = mongoose.model('Order', OrderSchema);
  Transaction = mongoose.model('Transaction', TransactionSchema);
  AdminSession = mongoose.model('AdminSession', AdminSessionSchema);
  UserSession = mongoose.model('UserSession', UserSessionSchema);
  DepositRequest = mongoose.model('DepositRequest', DepositSchema);
  DepositIntent = mongoose.model('DepositIntent', DepositIntentSchema);
  SupportTicket = mongoose.model('SupportTicket', TicketSchema);
  TopixLog = mongoose.model('TopixLog', TopixLogSchema);
  AuditLog = mongoose.model('AuditLog', AuditLogSchema);
  Game = mongoose.model('Game', GameSchema);
  Setting = mongoose.model('Setting', SettingSchema);
  Coupon = mongoose.model('Coupon', CouponSchema);
  ApiKey = mongoose.model('ApiKey', ApiKeySchema);
} catch (e) {
  User = mongoose.model('User');
  Order = mongoose.model('Order');
  Transaction = mongoose.model('Transaction');
  AdminSession = mongoose.model('AdminSession');
  UserSession = mongoose.model('UserSession');
  DepositRequest = mongoose.model('DepositRequest');
  DepositIntent = mongoose.model('DepositIntent');
  SupportTicket = mongoose.model('SupportTicket');
  TopixLog = mongoose.model('TopixLog');
  AuditLog = mongoose.model('AuditLog');
  Game = mongoose.model('Game');
  Setting = mongoose.model('Setting');
  Coupon = mongoose.model('Coupon');
  ApiKey = mongoose.model('ApiKey');
}

// Clean empty baseline structure if offline (no dummy users, fake transactions, or dummy games)
const INITIAL_FALLBACK_DATA = {
  users: [],
  transactions: [],
  orders: [],
  games: [],
  topix_logs: [],
  admin_sessions: [],
  user_sessions: [],
  deposit_requests: [],
  deposit_intents: [],
  support_tickets: [],
  coupons: [],
  api_keys: [],
  audit_logs: [],
  settings: {}
};

class DatabaseManager {
  constructor() {
    this.isMongoConnected = false;
    this.mongoUri = process.env.MONGODB_URI ||
      (process.env.DATABASE_URL && process.env.DATABASE_URL.startsWith('mongodb') ? process.env.DATABASE_URL : null);
    this.lastMongoAttemptAt = 0;
    this.localData = this.loadLocalFallback();
    this.gameCache = new Map();
    this.gamesListCache = new Map();
    this.GAME_CACHE_TTL_MS = 15000;
    this.readyPromise = this.init();
  }

  invalidateGameCache(gameId = null) {
    this.gamesListCache.clear();
    if (gameId) {
      this.gameCache.delete(String(gameId).trim().toLowerCase());
    } else {
      this.gameCache.clear();
    }
  }

  async ensureReady() {
    if (this.readyPromise) {
      await this.readyPromise;
    }
    if (this.mongoUri && !this.isMongoConnected && mongoose.connection.readyState !== 1) {
      if ((Date.now() - this.lastMongoAttemptAt) > 10000) {
        await this.connectMongo();
      }
    }
    return true;
  }

  loadLocalFallback() {
    try {
      if (fs.existsSync(DB_FILE_PATH)) {
        const parsed = JSON.parse(fs.readFileSync(DB_FILE_PATH, 'utf8'));
        return {
          ...JSON.parse(JSON.stringify(INITIAL_FALLBACK_DATA)),
          ...parsed
        };
      }
    } catch (e) {}
    return JSON.parse(JSON.stringify(INITIAL_FALLBACK_DATA));
  }

  saveLocalFallback(data) {
    // Only persist db.json when MongoDB is intentionally omitted or local fallback is explicitly allowed
    if (this.mongoUri && process.env.ALLOW_LOCAL_FALLBACK !== 'true') return;
    try {
      fs.writeFileSync(TEMP_FILE_PATH, JSON.stringify(data, null, 2), 'utf8');
      fs.renameSync(TEMP_FILE_PATH, DB_FILE_PATH);
    } catch (e) {}
  }

  async connectMongo() {
    if (!this.mongoUri) return false;
    if (mongoose.connection.readyState === 1) {
      this.isMongoConnected = true;
      return true;
    }
    this.lastMongoAttemptAt = Date.now();
    try {
      console.log('🔄 [MongoDB] Connecting to MongoDB Atlas cluster...');
      await mongoose.connect(this.mongoUri, {
        serverSelectionTimeoutMS: 20000,
        connectTimeoutMS: 20000,
        socketTimeoutMS: 45000,
        family: 4
      });
      this.isMongoConnected = true;
      console.log('✅ [MongoDB] CONNECTED TO MONGODB ATLAS CLUSTER SUCCESSFULLY!');
      return true;
    } catch (err) {
      console.warn(`⚠️ [MongoDB] Connection warning: ${err.message}`);
      this.isMongoConnected = false;
      return false;
    }
  }

  async init() {
    if (!this.mongoUri) {
      console.log('⚡ [MongoDB] No MONGODB_URI specified in .env. Running on persistent local storage engine.');
      return;
    }

    mongoose.connection.on('connected', () => {
      this.isMongoConnected = true;
    });
    mongoose.connection.on('disconnected', () => {
      this.isMongoConnected = false;
      console.warn('⚠️ [MongoDB] Connection lost; will retry on next request.');
    });

    const connected = await this.connectMongo();
    if (!connected) {
      if (process.env.ALLOW_LOCAL_FALLBACK === 'true') {
        console.log('⚡ [MongoDB] Operating in explicit local fallback mode.');
      } else {
        console.error('❌ [MongoDB] Could not connect to Atlas. Check internet/Atlas IP whitelist (local file split-brain disabled).');
      }
    }
  }

  requirePrimaryDb() {
    if (this.mongoUri && !this.isMongoConnected && process.env.ALLOW_LOCAL_FALLBACK !== 'true') {
      throw new Error('Database connection unavailable (MongoDB Atlas disconnected). Please try again shortly.');
    }
  }

  sanitizeUser(u) {
    if (!u) return null;
    const obj = typeof u.toObject === 'function' ? u.toObject() : { ...u };
    delete obj.passwordHash;
    delete obj.passwordSalt;
    delete obj.__v;
    return obj;
  }

  // ==================== USER & AUTH OPERATIONS ====================
  async getUser(id) {
    if (!id) return null;
    if (this.isMongoConnected) {
      try {
        const u = await User.findOne({ id }).lean();
        return this.sanitizeUser(u);
      } catch (e) {
        console.error('[MongoDB] getUser error:', e.message);
      }
    }
    const found = (this.localData.users || []).find(u => u.id === id) || null;
    return this.sanitizeUser(found);
  }

  async getUserByEmailOrUsername(identifier) {
    if (!identifier || typeof identifier !== 'string') return null;
    const raw = sanitizeText(identifier, { maxLen: 120 });
    if (!raw) return null;
    const clean = raw.toLowerCase();
    const phoneStripped = raw.replace(/[\s\-().]/g, '');
    const looksLikePhone = /^\+?\d{7,15}$/.test(phoneStripped);
    if (this.isMongoConnected) {
      try {
        const ors = [
          { email: new RegExp(`^${escapeRegex(clean)}$`, 'i') },
          { username: new RegExp(`^${escapeRegex(clean)}$`, 'i') }
        ];
        if (looksLikePhone) {
          ors.push({ phone: phoneStripped });
          if (!phoneStripped.startsWith('+')) ors.push({ phone: `+${phoneStripped}` });
        }
        const u = await User.findOne({ $or: ors }).lean();
        return u || null;
      } catch (e) {
        console.error('[MongoDB] getUserByEmailOrUsername error:', e.message);
      }
    }
    return (this.localData.users || []).find(
      u =>
        (u.email && u.email.toLowerCase() === clean) ||
        (u.username && u.username.toLowerCase() === clean) ||
        (looksLikePhone && u.phone && (u.phone === phoneStripped || u.phone === `+${phoneStripped}`))
    ) || null;
  }

  async getUserByPhone(normalizedPhone) {
    if (!normalizedPhone) return null;
    const digitsOnly = normalizedPhone.replace(/^\+/, '');
    if (this.isMongoConnected) {
      try {
        return await User.findOne({
          $or: [{ phone: normalizedPhone }, { phone: digitsOnly }, { phone: `+${digitsOnly}` }]
        }).lean();
      } catch (e) {
        console.error('[MongoDB] getUserByPhone error:', e.message);
      }
    }
    return (this.localData.users || []).find(
      u => u.phone && (u.phone === normalizedPhone || u.phone.replace(/^\+/, '') === digitsOnly)
    ) || null;
  }

  async registerCustomer({ username, fullName, email, phone, password, skipPhone = false }) {
    this.requirePrimaryDb();
    if (typeof username !== 'string' || typeof email !== 'string' || typeof password !== 'string') {
      throw new Error('Invalid registration payload');
    }
    const cleanUsername = sanitizeText(username, { maxLen: 32 });
    const cleanFullName = sanitizeText(fullName, { maxLen: 80 }) || cleanUsername;
    const cleanEmail = sanitizeText(email, { maxLen: 120 }).toLowerCase();
    if (!cleanUsername || cleanUsername.length < 3 || cleanUsername.length > 32 || !/^[a-zA-Z0-9_.-]+$/.test(cleanUsername)) {
      throw new Error('Username must be 3 to 32 letters, numbers, underscores, dots, or hyphens');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error('Please enter a valid email address');
    }
    const cleanPhone = skipPhone
      ? validateAndNormalizePhone(phone, { required: false })
      : validateAndNormalizePhone(phone, { required: true });
    if (!password || String(password).length < 6) {
      throw new Error('Password must be at least 6 characters');
    }

    const existingUser = await this.getUserByEmailOrUsername(cleanEmail);
    const existingName = await this.getUserByEmailOrUsername(cleanUsername);
    if (existingUser || existingName) {
      throw new Error('Username or email is already registered');
    }
    if (cleanPhone) {
      const existingPhone = await this.getUserByPhone(cleanPhone);
      if (existingPhone) {
        throw new Error('This phone number is already registered to another account');
      }
    }

    const { salt, hash } = hashSecret(password);
    const id = `USR-${Math.floor(100000 + Math.random() * 900000)}`;
    const userObj = {
      id,
      username: cleanUsername,
      fullName: cleanFullName,
      email: cleanEmail,
      phone: cleanPhone,
      passwordHash: hash,
      passwordSalt: salt,
      walletBalance: 0.00,
      currency: 'USDT',
      status: 'Active',
      role: 'Customer',
      notes: 'Self-registered customer',
      createdAt: new Date(),
      updatedAt: new Date()
    };

    if (this.isMongoConnected) {
      const created = await User.create(userObj);
      await this.logAuditEvent({
        action: 'CUSTOMER_REGISTER',
        category: 'Users',
        actor: cleanUsername,
        details: `New customer registered: ${cleanUsername} (${id})`,
        metadata: { userId: id, fullName: cleanFullName, email: cleanEmail, phone: cleanPhone }
      });
      return this.sanitizeUser(created.toObject());
    }

    if (!this.localData.users) this.localData.users = [];
    this.localData.users.unshift({ ...userObj, createdAt: userObj.createdAt.toISOString(), updatedAt: userObj.updatedAt.toISOString() });
    this.saveLocalFallback(this.localData);
    return this.sanitizeUser(userObj);
  }

  async authenticateCustomer(identifier, password) {
    this.requirePrimaryDb();
    if (typeof identifier !== 'string' || typeof password !== 'string') {
      return { success: false, error: 'Invalid username/email or password' };
    }
    const user = await this.getUserByEmailOrUsername(identifier);
    if (!user) return { success: false, error: 'Invalid username/email or password' };
    if ((user.status || '').toLowerCase() === 'suspended') {
      return { success: false, error: 'Your account has been suspended. Please contact support.' };
    }
    if (!user.passwordHash || !user.passwordSalt) {
      return { success: false, error: 'Password login not enabled on this legacy account. Contact support.' };
    }
    if (!verifySecret(password, user.passwordHash, user.passwordSalt)) {
      return { success: false, error: 'Invalid username/email or password' };
    }
    return { success: true, user: this.sanitizeUser(user) };
  }

  async changeCustomerPassword(userId, currentPassword, newPassword, keepToken = null) {
    if (!userId) throw new Error('User ID required');
    if (!currentPassword) throw new Error('Current password is required');
    if (!newPassword || String(newPassword).length < 6) {
      throw new Error('New password must be at least 6 characters');
    }
    const user = this.isMongoConnected
      ? await User.findOne({ id: userId }).lean()
      : (this.localData.users || []).find(u => u.id === userId);
    if (!user) throw new Error('Account not found');
    if (!user.passwordHash || !user.passwordSalt || !verifySecret(currentPassword, user.passwordHash, user.passwordSalt)) {
      throw new Error('Current password is incorrect');
    }

    const { salt, hash } = hashSecret(newPassword);
    if (this.isMongoConnected) {
      await User.updateOne({ id: userId }, { $set: { passwordHash: hash, passwordSalt: salt, updatedAt: new Date() } });
      const sessFilter = keepToken ? { userId, token: { $ne: keepToken } } : { userId };
      await UserSession.deleteMany(sessFilter);
    } else {
      const localU = (this.localData.users || []).find(u => u.id === userId);
      if (localU) {
        localU.passwordHash = hash;
        localU.passwordSalt = salt;
        localU.updatedAt = new Date().toISOString();
      }
      this.localData.user_sessions = (this.localData.user_sessions || []).filter(
        s => s.userId !== userId || (keepToken && s.token === keepToken)
      );
      this.saveLocalFallback(this.localData);
    }

    await this.logAuditEvent({
      action: 'CUSTOMER_PASSWORD_CHANGE',
      category: 'Security',
      actor: user.username,
      details: `Customer ${user.username} (${userId}) updated account password`,
      metadata: { userId }
    });
    return true;
  }

  async adminSetCustomerPassword(userId, newPassword) {
    if (!userId) throw new Error('User ID required');
    if (!newPassword || String(newPassword).length < 6) {
      throw new Error('Password must be at least 6 characters');
    }
    const { salt, hash } = hashSecret(newPassword);
    if (this.isMongoConnected) {
      const updated = await User.findOneAndUpdate(
        { id: userId },
        { $set: { passwordHash: hash, passwordSalt: salt, updatedAt: new Date() } },
        { returnDocument: 'after' }
      ).lean();
      if (!updated) throw new Error('Customer not found');
      await UserSession.deleteMany({ userId });
      await this.logAuditEvent({
        action: 'ADMIN_USER_PASSWORD_RESET',
        category: 'Security',
        details: `Admin set/reset password for customer ${updated.username} (${userId})`,
        metadata: { userId }
      });
      return this.sanitizeUser(updated);
    }

    const u = (this.localData.users || []).find(x => x.id === userId);
    if (!u) throw new Error('Customer not found');
    u.passwordHash = hash;
    u.passwordSalt = salt;
    u.updatedAt = new Date().toISOString();
    this.localData.user_sessions = (this.localData.user_sessions || []).filter(s => s.userId !== userId);
    this.saveLocalFallback(this.localData);
    return this.sanitizeUser(u);
  }

  async insertUserSession(session) {
    this.requirePrimaryDb();
    if (this.isMongoConnected) {
      try {
        await UserSession.create(session);
        return session;
      } catch (e) {
        console.error('[MongoDB] insertUserSession error:', e.message);
      }
    }
    if (!this.localData.user_sessions) this.localData.user_sessions = [];
    this.localData.user_sessions.unshift(session);
    this.saveLocalFallback(this.localData);
    return session;
  }

  async getUserSession(token) {
    if (!token) return null;
    if (this.isMongoConnected) {
      try {
        const s = await UserSession.findOne({ token, expiresAt: { $gt: new Date() } }).lean();
        if (s) return s;
      } catch (e) {}
    }
    return (this.localData.user_sessions || []).find(s => s.token === token && new Date(s.expiresAt) > new Date()) || null;
  }

  async deleteUserSession(token) {
    if (!token) return;
    if (this.isMongoConnected) {
      try {
        await UserSession.deleteOne({ token });
      } catch (e) {}
    }
    this.localData.user_sessions = (this.localData.user_sessions || []).filter(s => s.token !== token);
    this.saveLocalFallback(this.localData);
  }

  async getAllUsers() {
    if (this.isMongoConnected) {
      try {
        const list = await User.find({}).sort({ createdAt: -1 }).lean();
        return list.map(u => this.sanitizeUser(u));
      } catch (e) {
        console.error('[MongoDB] getAllUsers error:', e.message);
      }
    }
    return (this.localData.users || []).map(u => this.sanitizeUser(u));
  }

  async updateUserBalance(userId, newBalance) {
    const balNum = parseFloat(Number(newBalance).toFixed(2));
    if (this.isMongoConnected) {
      try {
        const u = await User.findOneAndUpdate(
          { id: userId },
          { $set: { walletBalance: balNum, updatedAt: new Date() } },
          { returnDocument: 'after' }
        ).lean();
        if (u) return this.sanitizeUser(u);
      } catch (e) {
        console.error('[MongoDB] updateUserBalance error:', e.message);
      }
    }

    const u = (this.localData.users || []).find(user => user.id === userId);
    if (u) {
      u.walletBalance = balNum;
      this.saveLocalFallback(this.localData);
    }
    return this.sanitizeUser(u);
  }

  async atomicDeductBalance(userId, amount) {
    this.requirePrimaryDb();
    const amt = parseFloat(Number(amount).toFixed(4));
    if (isNaN(amt) || amt <= 0) return null;

    if (this.isMongoConnected) {
      const updated = await User.findOneAndUpdate(
        { id: userId, status: { $ne: 'Suspended' }, walletBalance: { $gte: amt } },
        { $inc: { walletBalance: -amt }, $set: { updatedAt: new Date() } },
        { returnDocument: 'after' }
      ).lean();
      if (!updated) return null;
      // Fix floating-point precision cleanly (preserve up to 4 decimals for crypto micro-tags)
      const rounded = parseFloat(Number(updated.walletBalance).toFixed(4));
      if (rounded !== updated.walletBalance) {
        await User.updateOne({ id: userId }, { $set: { walletBalance: rounded } });
        updated.walletBalance = rounded;
      }
      return this.sanitizeUser(updated);
    }

    const u = (this.localData.users || []).find(user => user.id === userId);
    if (!u || (u.status || '').toLowerCase() === 'suspended' || Number(u.walletBalance) < amt) {
      return null;
    }
    u.walletBalance = parseFloat((Number(u.walletBalance) - amt).toFixed(4));
    this.saveLocalFallback(this.localData);
    return this.sanitizeUser(u);
  }

  async atomicCreditBalance(userId, amount) {
    this.requirePrimaryDb();
    const amt = parseFloat(Number(amount).toFixed(4));
    if (isNaN(amt) || amt <= 0) return null;

    if (this.isMongoConnected) {
      const updated = await User.findOneAndUpdate(
        { id: userId },
        { $inc: { walletBalance: amt }, $set: { updatedAt: new Date() } },
        { returnDocument: 'after' }
      ).lean();
      if (!updated) return null;
      const rounded = parseFloat(Number(updated.walletBalance).toFixed(4));
      if (rounded !== updated.walletBalance) {
        await User.updateOne({ id: userId }, { $set: { walletBalance: rounded } });
        updated.walletBalance = rounded;
      }
      return this.sanitizeUser(updated);
    }

    const u = (this.localData.users || []).find(user => user.id === userId);
    if (!u) return null;
    u.walletBalance = parseFloat((Number(u.walletBalance) + amt).toFixed(4));
    this.saveLocalFallback(this.localData);
    return this.sanitizeUser(u);
  }

  // ==================== TRANSACTION OPERATIONS ====================
  async insertTransaction(tx) {
    const txObj = {
      id: tx.id || `TX-${Math.floor(1000 + Math.random() * 9000)}`,
      userId: tx.userId || null,
      type: tx.type || 'Credit',
      title: tx.title,
      amount: parseFloat(Number(tx.amount).toFixed(2)),
      currency: tx.currency || 'USDT',
      status: tx.status || 'Completed',
      createdAt: tx.createdAt ? new Date(tx.createdAt) : new Date()
    };

    if (this.isMongoConnected) {
      try {
        const created = await Transaction.create(txObj);
        return created.toObject();
      } catch (e) {
        console.error('[MongoDB] insertTransaction error:', e.message);
      }
    }

    this.localData.transactions.unshift({ ...txObj, createdAt: txObj.createdAt.toISOString() });
    this.saveLocalFallback(this.localData);
    return txObj;
  }

  async getTransactions(userId = null, limit = 50) {
    if (!userId) return [];
    if (this.isMongoConnected) {
      try {
        const list = await Transaction.find({ userId }).sort({ createdAt: -1 }).limit(limit).lean();
        return list.map(t => ({
          ...t,
          date: new Date(t.createdAt).toLocaleDateString()
        }));
      } catch (e) {
        console.error('[MongoDB] getTransactions error:', e.message);
      }
    }
    return this.localData.transactions.filter(t => t.userId === userId).slice(0, limit);
  }

  async getRecentWalletAdjustments(limit = 60) {
    let list = [];
    if (this.isMongoConnected) {
      try {
        list = await Transaction.find({ title: { $regex: '^Admin Adjustment:', $options: 'i' } })
          .sort({ createdAt: -1 })
          .limit(limit)
          .lean();
      } catch (e) {
        console.error('[MongoDB] getRecentWalletAdjustments error:', e.message);
      }
    } else {
      list = (this.localData.transactions || [])
        .filter(t => /^Admin Adjustment:/i.test(String(t.title || '')))
        .slice(0, limit);
    }

    const userIds = [...new Set(list.map(t => t.userId).filter(Boolean))];
    const userMap = new Map();
    if (userIds.length > 0) {
      if (this.isMongoConnected) {
        try {
          const users = await User.find({ id: { $in: userIds } }, { id: 1, username: 1, email: 1, walletBalance: 1 }).lean();
          users.forEach(u => userMap.set(u.id, u));
        } catch (e) {
          console.error('[MongoDB] adjustment user lookup error:', e.message);
        }
      } else {
        (this.localData.users || []).forEach(u => {
          if (userIds.includes(u.id)) userMap.set(u.id, u);
        });
      }
    }

    return list.map(t => {
      const u = userMap.get(t.userId);
      return {
        ...t,
        username: u ? u.username : t.userId,
        currentBalance: u ? Number(u.walletBalance || 0) : null,
        reason: String(t.title || '').replace(/^Admin Adjustment:\s*/i, '')
      };
    });
  }

  // ==================== ORDER OPERATIONS ====================
  async insertOrder(order) {
    const o = {
      orderId: order.orderId,
      reference: order.reference,
      topixOrderId: order.topixOrderId || null,
      userId: order.userId || null,
      gameId: order.gameId,
      gameName: order.gameName,
      packageTitle: order.packageTitle,
      amount: parseFloat(Number(order.amount).toFixed(2)),
      currency: order.currency || 'USDT',
      playerId: sanitizeText(order.playerId, { maxLen: 80 }),
      zoneId: order.zoneId ? sanitizeText(order.zoneId, { maxLen: 64 }) : null,
      ign: order.ign ? sanitizeText(order.ign, { maxLen: 80 }) : null,
      paymentMethod: order.paymentMethod || '1Topupzone USDT Wallet',
      status: order.status || 'Processing',
      topixStatus: order.topixStatus || 'pending',
      voucher: order.voucher || null,
      sn: order.sn || null,
      apiLatency: order.apiLatency || '0.9s',
      txHash: order.txHash || null,
      refunded: Boolean(order.refunded),
      externalRef: order.externalRef || null,
      viaApi: Boolean(order.viaApi),
      apiKeyId: order.apiKeyId || null,
      webhookUrl: order.webhookUrl || null,
      webhookSecret: order.webhookSecret || null,
      webhookDeliveredAt: order.webhookDeliveredAt || null,
      deliverySteps: order.deliverySteps || [],
      createdAt: order.createdAt ? new Date(order.createdAt) : new Date(),
      updatedAt: order.updatedAt ? new Date(order.updatedAt) : new Date()
    };

    if (this.isMongoConnected) {
      try {
        const created = await Order.create(o);
        return created.toObject();
      } catch (e) {
        console.error('[MongoDB] insertOrder error:', e.message);
      }
    }

    this.localData.orders.unshift({ ...o, createdAt: o.createdAt.toISOString(), updatedAt: o.updatedAt.toISOString() });
    this.saveLocalFallback(this.localData);
    return o;
  }

  async getOrder(queryId) {
    if (!queryId || typeof queryId !== 'string') return null;
    const q = sanitizeText(queryId, { maxLen: 120 });
    if (!q) return null;

    if (this.isMongoConnected) {
      try {
        const regex = new RegExp(`^${escapeRegex(q)}$`, 'i');
        const o = await Order.findOne({
          $or: [
            { orderId: regex },
            { reference: regex },
            { topixOrderId: regex }
          ]
        }).lean();
        if (o) return o;
      } catch (e) {
        console.error('[MongoDB] getOrder error:', e.message);
      }
    }

    return this.localData.orders.find(o => 
      o.orderId.toUpperCase() === q.toUpperCase() ||
      (o.reference && o.reference.toUpperCase() === q.toUpperCase()) ||
      (o.topixOrderId && o.topixOrderId.toUpperCase() === q.toUpperCase())
    ) || null;
  }

  async getOrderByExternalRef(userId, externalRef) {
    const cleanRef = String(externalRef || '').trim();
    if (!userId || !cleanRef) return null;
    if (this.isMongoConnected) {
      try {
        return await Order.findOne({ userId, externalRef: cleanRef }).lean();
      } catch (e) {
        console.error('[MongoDB] getOrderByExternalRef error:', e.message);
      }
    }
    return (this.localData.orders || []).find(
      o => o.userId === userId && o.externalRef === cleanRef
    ) || null;
  }

  async getOrders({ status, search, userId, limit = 50, offset = 0 } = {}) {
    if (this.isMongoConnected) {
      try {
        const query = {};
        if (userId) {
          query.userId = userId;
        }
        if (status && status !== 'all') {
          const safeStatus = escapeRegex(String(status));
          query.status = new RegExp(`^${safeStatus}$`, 'i');
        }
        if (search) {
          const safeSearch = escapeRegex(sanitizeText(search, { maxLen: 100 }));
          const sRegex = new RegExp(safeSearch, 'i');
          query.$or = [
            { orderId: sRegex },
            { reference: sRegex },
            { topixOrderId: sRegex },
            { playerId: sRegex },
            { ign: sRegex },
            { gameName: sRegex }
          ];
        }

        const total = await Order.countDocuments(query);
        const orders = await Order.find(query).sort({ createdAt: -1 }).skip(offset).limit(limit).lean();

        return { total, orders };
      } catch (e) {
        console.error('[MongoDB] getOrders error:', e.message);
      }
    }

    let list = this.localData.orders || [];
    if (userId) {
      list = list.filter(o => o.userId === userId);
    }
    if (status && status !== 'all') {
      list = list.filter(o => (o.status || '').toLowerCase() === status.toLowerCase());
    }
    if (search) {
      const s = search.toLowerCase();
      list = list.filter(o => 
        (o.orderId && o.orderId.toLowerCase().includes(s)) ||
        (o.reference && o.reference.toLowerCase().includes(s)) ||
        (o.topixOrderId && o.topixOrderId.toLowerCase().includes(s)) ||
        (o.playerId && o.playerId.toLowerCase().includes(s)) ||
        (o.ign && o.ign.toLowerCase().includes(s)) ||
        (o.gameName && o.gameName.toLowerCase().includes(s))
      );
    }

    return {
      total: list.length,
      orders: list.slice(offset, offset + limit)
    };
  }

  async updateOrder(orderId, updates) {
    if (this.isMongoConnected) {
      try {
        const regex = new RegExp(`^${orderId}$`, 'i');
        const o = await Order.findOneAndUpdate(
          { orderId: regex },
          { $set: { ...updates, updatedAt: new Date() } },
          { returnDocument: 'after' }
        ).lean();
        if (o) return o;
      } catch (e) {
        console.error('[MongoDB] updateOrder error:', e.message);
      }
    }

    const order = this.localData.orders.find(o => o.orderId.toUpperCase() === orderId.toUpperCase());
    if (order) {
      Object.assign(order, updates, { updatedAt: new Date().toISOString() });
      this.saveLocalFallback(this.localData);
      return order;
    }
    return null;
  }

  // ==================== ADMIN SESSIONS ====================
  async insertAdminSession(session) {
    if (this.isMongoConnected) {
      try {
        const created = await AdminSession.create(session);
        return created.toObject();
      } catch (e) {
        console.error('[MongoDB] insertAdminSession error:', e.message);
      }
    }
    this.localData.admin_sessions.unshift(session);
    this.saveLocalFallback(this.localData);
    return session;
  }

  async getAdminSession(token) {
    if (!token) return null;
    if (this.isMongoConnected) {
      try {
        const s = await AdminSession.findOne({
          token,
          expiresAt: { $gt: new Date() }
        }).lean();
        if (s) return s;
      } catch (e) {
        console.error('[MongoDB] getAdminSession error:', e.message);
      }
    }
    return this.localData.admin_sessions.find(s => s.token === token && new Date(s.expiresAt) > new Date()) || null;
  }

  async deleteAdminSession(token) {
    if (this.isMongoConnected) {
      try {
        await AdminSession.deleteOne({ token });
      } catch (e) {}
    }
    this.localData.admin_sessions = this.localData.admin_sessions.filter(s => s.token !== token);
    this.saveLocalFallback(this.localData);
  }

  // ==================== TOPIX AUDIT LOGS ====================
  async logTopixEvent(type, payload, result = null) {
    const logItem = {
      id: `LOG-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      type,
      payload,
      result,
      createdAt: new Date()
    };

    if (this.isMongoConnected) {
      try {
        await TopixLog.create(logItem);
      } catch (e) {
        console.error('[MongoDB] logTopixEvent error:', e.message);
      }
      this.localData.topix_logs.unshift({ ...logItem, timestamp: logItem.createdAt.toISOString() });
      if (this.localData.topix_logs.length > 100) this.localData.topix_logs.pop();
      return logItem;
    }

    this.localData.topix_logs.unshift({ ...logItem, timestamp: logItem.createdAt.toISOString() });
    if (this.localData.topix_logs.length > 100) this.localData.topix_logs.pop();
    this.saveLocalFallback(this.localData);
    return logItem;
  }

  async getTopixLogs(limit = 50) {
    if (this.isMongoConnected) {
      try {
        const logs = await TopixLog.find({}).sort({ createdAt: -1 }).limit(limit).lean();
        return logs.map(l => ({
          ...l,
          timestamp: l.createdAt
        }));
      } catch (e) {
        console.error('[MongoDB] getTopixLogs error:', e.message);
      }
    }
    return this.localData.topix_logs.slice(0, limit);
  }

  // ==================== AGGREGATED STATS ====================
  async getOverviewStats() {
    if (this.isMongoConnected) {
      try {
        const totalOrders = await Order.countDocuments();
        const completedOrders = await Order.countDocuments({ status: 'Completed' });
        const processingOrders = await Order.countDocuments({ status: 'Processing' });
        const failedOrders = await Order.countDocuments({ status: 'Failed' });
        const cancelledOrders = await Order.countDocuments({ status: 'Cancelled' });

        const volumeAggr = await Order.aggregate([
          { $match: { status: 'Completed' } },
          { $group: { _id: null, total: { $sum: '$amount' } } }
        ]);
        const totalVolumeUSDT = volumeAggr[0] ? parseFloat(volumeAggr[0].total.toFixed(2)) : 0;

        const usersAggr = await User.aggregate([
          { $group: { _id: null, liabilities: { $sum: '$walletBalance' } } }
        ]);
        const totalUserLiabilities = usersAggr[0] ? parseFloat(usersAggr[0].liabilities.toFixed(2)) : 0;

        return {
          totalOrders,
          completedOrders,
          processingOrders,
          failedOrders,
          cancelledOrders,
          totalVolumeUSDT,
          totalUserLiabilities
        };
      } catch (e) {
        console.error('[MongoDB] getOverviewStats error:', e.message);
      }
    }

    const allOrders = this.localData.orders;
    const allUsers = this.localData.users;
    return {
      totalOrders: allOrders.length,
      completedOrders: allOrders.filter(o => o.status === 'Completed').length,
      processingOrders: allOrders.filter(o => o.status === 'Processing').length,
      failedOrders: allOrders.filter(o => o.status === 'Failed').length,
      cancelledOrders: allOrders.filter(o => o.status === 'Cancelled').length,
      totalVolumeUSDT: allOrders.filter(o => o.status === 'Completed').reduce((sum, o) => sum + (Number(o.amount) || 0), 0),
      totalUserLiabilities: allUsers.reduce((sum, u) => sum + (Number(u.walletBalance) || 0), 0)
    };
  }

  // ==================== PRODUCT / GAME CATALOG OPERATIONS ====================
  async getGames(includeInactive = false) {
    const sortByNameAlpha = (arr) => [...arr].sort((a, b) => {
      const cmp = String(a?.name || '').trim().localeCompare(String(b?.name || '').trim(), undefined, { sensitivity: 'base' });
      return cmp !== 0 ? cmp : String(a?.id || '').localeCompare(String(b?.id || ''));
    });

    const cacheKey = includeInactive ? 'all' : 'active';
    const cached = this.gamesListCache.get(cacheKey);
    if (cached && (Date.now() - cached.ts) < this.GAME_CACHE_TTL_MS) {
      return cached.list;
    }

    if (this.isMongoConnected) {
      try {
        const query = includeInactive ? {} : { isActive: { $ne: false } };
        const rawList = await Game.find(query).lean();
        const list = sortByNameAlpha(rawList);
        const now = Date.now();
        this.gamesListCache.set(cacheKey, { ts: now, list });
        list.forEach(g => {
          if (g && g.id) this.gameCache.set(String(g.id).trim().toLowerCase(), { ts: now, game: g });
        });
        return list;
      } catch (e) {
        console.error('[MongoDB] getGames error:', e.message);
      }
    }
    const local = this.localData.games || [];
    const filtered = includeInactive ? local : local.filter(g => g.isActive !== false);
    return sortByNameAlpha(filtered);
  }

  async getGame(id) {
    if (!id) return null;
    const cleanId = String(id).trim().toLowerCase();
    const cached = this.gameCache.get(cleanId);
    if (cached && (Date.now() - cached.ts) < this.GAME_CACHE_TTL_MS) {
      return cached.game;
    }

    if (this.isMongoConnected) {
      try {
        const g = await Game.findOne({ id: cleanId }).lean();
        if (g) {
          this.gameCache.set(cleanId, { ts: Date.now(), game: g });
          return g;
        }
      } catch (e) {
        console.error('[MongoDB] getGame error:', e.message);
      }
    }
    const local = this.localData.games || [];
    return local.find(g => g.id.toLowerCase() === cleanId) || null;
  }

  async addGame(gameData) {
    const rawId = gameData.id || gameData.name;
    const cleanId = String(rawId).toLowerCase().replace(/[^a-z0-9_-]/g, '').trim();
    const packages = Array.isArray(gameData.packages) ? gameData.packages : [];
    const startingPrice = packages.length > 0 
      ? Math.min(...packages.map(p => Number(p.price) || 0.99))
      : Number(gameData.startingPrice) || 0.99;

    const inputSchema = Array.isArray(gameData.inputSchema) ? gameData.inputSchema : [];
    const requiredFields = Array.isArray(gameData.requiredFields)
      ? gameData.requiredFields
      : (inputSchema.length > 0 ? inputSchema.map(f => f.key) : (gameData.isVoucher ? [] : (gameData.requiresZone ? ['userid', 'serverid'] : ['userid'])));
    const isVoucher = Boolean(gameData.isVoucher || (inputSchema.length === 0 && requiredFields.length === 0 && /voucher|gift/i.test(String(gameData.type || ''))));
    const requiresZone = !isVoucher && Boolean(gameData.requiresZone || requiredFields.includes('serverid') || inputSchema.some(f => f.key === 'serverid'));
    const requiresCharname = !isVoucher && Boolean(gameData.requiresCharname || requiredFields.includes('charname') || inputSchema.some(f => f.key === 'charname'));
    const resolvedType = isVoucher ? 'Voucher Code' : (requiresZone ? 'Player ID + Zone ID' : (gameData.type || 'Player ID Top-Up'));

    const newGame = {
      id: cleanId,
      name: gameData.name,
      category: String(gameData.category || '').trim() || 'Games',
      isTrending: Boolean(gameData.isTrending),
      apiProvider: String(gameData.apiProvider || 'topix').trim().toLowerCase() || 'topix',
      smileRegion: String(gameData.smileRegion || 'br').trim().toLowerCase() === 'ph' ? 'ph' : 'br',
      publisher: gameData.publisher || 'Official Publisher',
      type: resolvedType,
      badge: gameData.badge || 'Popular',
      instant: gameData.instant !== false,
      requiresZone,
      requiresCharname,
      isVoucher,
      requiredFields,
      inputSchema,
      fieldNotes: String(gameData.fieldNotes || '').trim(),
      topixGameCode: gameData.topixGameCode || null,
      image: gameData.image || 'https://images.unsplash.com/photo-1542751371-adc38448a05e?auto=format&fit=crop&w=600&q=80',
      coverArt: gameData.coverArt || 'https://images.unsplash.com/photo-1511512578047-dfb367046420?auto=format&fit=crop&w=1200&q=80',
      currencyName: gameData.currencyName || 'Diamonds 💎',
      startingPrice: Number(startingPrice.toFixed(2)),
      packages: packages.map((p, idx) => {
        const raw = normalizeRawRate(p.rawPrice ?? p.basePrice ?? p.price, 0.99);
        const coinRate = (p.coinRate !== undefined && p.coinRate !== null && Number(p.coinRate) > 0)
          ? normalizeRawRate(p.coinRate)
          : null;
        const custProfit = (p.profitPercent !== undefined && p.profitPercent !== null) ? Number(p.profitPercent) : 1.5;
        const custPrice = Number(p.price) > 0 ? Number(p.price) : computeRetailFromRaw(raw, custProfit);
        const resProfit = (p.resellerProfitPercent !== undefined && p.resellerProfitPercent !== null)
          ? Number(p.resellerProfitPercent)
          : custProfit;
        const resPrice = (p.resellerPrice !== undefined && p.resellerPrice !== null && Number(p.resellerPrice) > 0)
          ? Number(p.resellerPrice)
          : computeRetailFromRaw(raw, resProfit);
        return {
          id: p.id || `${cleanId}-pkg-${idx + 1}`,
          denom: String(p.denom || p.amount || idx + 1),
          name: p.name || `${p.amount || 100} ${gameData.currencyName || 'Units'}`,
          amount: Number(p.amount) || 100,
          price: custPrice,
          rawPrice: raw,
          coinRate,
          rawUpdatedAt: p.rawUpdatedAt ? new Date(p.rawUpdatedAt) : new Date(),
          basePrice: raw,
          profitPercent: custProfit,
          resellerPrice: resPrice,
          resellerProfitPercent: resProfit,
          discount: p.discount || null
        };
      }),
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date()
    };

    if (this.isMongoConnected) {
      try {
        const doc = await Game.findOneAndUpdate(
          { id: cleanId },
          { $set: newGame },
          { upsert: true, returnDocument: 'after' }
        ).lean();
        this.invalidateGameCache(cleanId);
        return doc;
      } catch (e) {
        console.error('[MongoDB] addGame error:', e.message);
      }
    }

    if (!this.localData.games) this.localData.games = [];
    const existingIdx = this.localData.games.findIndex(g => g.id === cleanId);
    if (existingIdx > -1) {
      this.localData.games[existingIdx] = newGame;
    } else {
      this.localData.games.push(newGame);
    }
    this.saveLocalFallback(this.localData);
    return newGame;
  }

  async updateGame(id, updateData) {
    const cleanId = String(id).trim().toLowerCase();
    updateData.updatedAt = new Date();

    if (Array.isArray(updateData.inputSchema)) {
      updateData.requiredFields = Array.isArray(updateData.requiredFields)
        ? updateData.requiredFields
        : updateData.inputSchema.map(f => f.key);
      if (updateData.isVoucher !== undefined) {
        updateData.isVoucher = Boolean(updateData.isVoucher);
      }
      if (!updateData.isVoucher) {
        updateData.requiresZone = Boolean(
          updateData.requiresZone ||
          updateData.inputSchema.some(f => f.key === 'serverid') ||
          updateData.requiredFields.includes('serverid')
        );
        updateData.requiresCharname = Boolean(
          updateData.requiresCharname ||
          updateData.inputSchema.some(f => f.key === 'charname') ||
          updateData.requiredFields.includes('charname')
        );
      } else {
        updateData.requiresZone = false;
        updateData.requiresCharname = false;
      }
    }

    if (Array.isArray(updateData.packages) && updateData.packages.length > 0) {
      updateData.packages = updateData.packages.map((p, idx) => {
        const raw = normalizeRawRate(p.rawPrice ?? p.basePrice ?? p.price, 0.99);
        const coinRate = (p.coinRate !== undefined && p.coinRate !== null && Number(p.coinRate) > 0)
          ? normalizeRawRate(p.coinRate)
          : null;
        const custProfit = (p.profitPercent !== undefined && p.profitPercent !== null) ? Number(p.profitPercent) : 1.5;
        const custPrice = Number(p.price) > 0 ? Number(p.price) : computeRetailFromRaw(raw, custProfit);
        const resProfit = (p.resellerProfitPercent !== undefined && p.resellerProfitPercent !== null)
          ? Number(p.resellerProfitPercent)
          : custProfit;
        const resPrice = (p.resellerPrice !== undefined && p.resellerPrice !== null && Number(p.resellerPrice) > 0)
          ? Number(p.resellerPrice)
          : computeRetailFromRaw(raw, resProfit);
        return {
          ...p,
          id: p.id || `${cleanId}-p${idx + 1}`,
          denom: String(p.denom || p.amount || idx + 1),
          amount: Number(p.amount) || 100,
          price: custPrice,
          rawPrice: raw,
          coinRate,
          basePrice: raw,
          rawUpdatedAt: p.rawUpdatedAt || new Date(),
          profitPercent: custProfit,
          resellerPrice: resPrice,
          resellerProfitPercent: resProfit
        };
      });
      updateData.startingPrice = Math.min(...updateData.packages.map(p => Number(p.price) || 0.99));
    }

    if (this.isMongoConnected) {
      try {
        const updated = await Game.findOneAndUpdate(
          { id: cleanId },
          { $set: updateData },
          { returnDocument: 'after' }
        ).lean();
        this.invalidateGameCache(cleanId);
        return updated;
      } catch (e) {
        console.error('[MongoDB] updateGame error:', e.message);
      }
    }

    if (!this.localData.games) this.localData.games = [];
    const idx = this.localData.games.findIndex(g => g.id === cleanId);
    if (idx > -1) {
      this.localData.games[idx] = { ...this.localData.games[idx], ...updateData };
      this.saveLocalFallback(this.localData);
      return this.localData.games[idx];
    }
    return null;
  }

  async deleteGame(id) {
    const cleanId = String(id).trim().toLowerCase();
    if (this.isMongoConnected) {
      try {
        await Game.deleteOne({ id: cleanId });
        this.invalidateGameCache(cleanId);
        return true;
      } catch (e) {
        console.error('[MongoDB] deleteGame error:', e.message);
      }
    }

    if (!this.localData.games) this.localData.games = [];
    this.localData.games = this.localData.games.filter(g => g.id !== cleanId);
    this.saveLocalFallback(this.localData);
    return true;
  }

  // ==================== SETTINGS & WHOLESALE PRICE SYNC ====================
  async getSetting(key, defaultValue = null) {
    if (this.isMongoConnected) {
      try {
        const doc = await Setting.findOne({ key }).lean();
        if (doc && doc.value !== undefined) return doc.value;
      } catch (e) {
        console.error('[MongoDB] getSetting error:', e.message);
      }
    }
    if (!this.localData.settings) this.localData.settings = {};
    return this.localData.settings[key] !== undefined ? this.localData.settings[key] : defaultValue;
  }

  async setSetting(key, value) {
    if (this.isMongoConnected) {
      try {
        await Setting.findOneAndUpdate(
          { key },
          { $set: { value, updatedAt: new Date() } },
          { upsert: true, returnDocument: 'after' }
        );
      } catch (e) {
        console.error('[MongoDB] setSetting error:', e.message);
      }
    }
    if (!this.localData.settings) this.localData.settings = {};
    this.localData.settings[key] = value;
    this.saveLocalFallback(this.localData);
    return value;
  }

  async persistUpdatedGamePackages(cleanId, updatedPackages, fallbackStartingPrice = 0.99) {
    const newStartingPrice = updatedPackages.length > 0
      ? Math.min(...updatedPackages.map(p => Number(p.price) || 0.99))
      : fallbackStartingPrice;

    if (this.isMongoConnected) {
      try {
        const doc = await Game.findOneAndUpdate(
          { id: cleanId },
          {
            $set: {
              packages: updatedPackages,
              startingPrice: newStartingPrice,
              updatedAt: new Date()
            }
          },
          { returnDocument: 'after' }
        ).lean();
        this.invalidateGameCache(cleanId);
        return doc;
      } catch (e) {
        console.error('[MongoDB] persistUpdatedGamePackages error:', e.message);
      }
    }

    if (!this.localData.games) this.localData.games = [];
    const idx = this.localData.games.findIndex(g => g.id === cleanId);
    if (idx > -1) {
      this.localData.games[idx].packages = updatedPackages;
      this.localData.games[idx].startingPrice = newStartingPrice;
      this.localData.games[idx].updatedAt = new Date().toISOString();
      this.saveLocalFallback(this.localData);
      return this.localData.games[idx];
    }
    return null;
  }

  // Sync rawPrice (Topix live API or Smile.One Coin Rate * Product Coin Rate) and recalculate Customer + Reseller prices
  async syncCatalogWithTopixRates({
    gameId = 'all',
    profitPercent = 0,
    resellerProfitPercent = null,
    smileCoinRate = null,
    pricelistsByGameId = {},
    updateRetailPrices = true
  } = {}) {
    const margin = parseFloat(profitPercent) || 0;
    const savedResellerMargin = (resellerProfitPercent !== null && resellerProfitPercent !== undefined && !isNaN(parseFloat(resellerProfitPercent)))
      ? parseFloat(resellerProfitPercent)
      : Number(await this.getSetting('resellerProfitPercent', margin));
    const effectiveSmileRate = (smileCoinRate !== null && smileCoinRate !== undefined && !isNaN(Number(smileCoinRate)))
      ? Number(smileCoinRate)
      : Number(await this.getSetting('smileCoinRate', 0));
    const isAll = !gameId || gameId === 'all';
    const isSmileScope = String(gameId || '').trim().toLowerCase() === 'smileone';
    const targetGames = isAll
      ? await this.getGames(true)
      : isSmileScope
      ? (await this.getGames(true)).filter(g => String(g.apiProvider || 'topix').trim().toLowerCase() === 'smileone')
      : [await this.getGame(gameId)];

    const now = new Date();
    let totalUpdated = 0;
    let syncedGamesCount = 0;
    let liveMatchedCount = 0;
    let rawChangedCount = 0;
    const items = [];

    for (const game of targetGames) {
      if (!game || !Array.isArray(game.packages)) continue;

      const cleanId = String(game.id).trim().toLowerCase();
      const isSmileOne = String(game.apiProvider || 'topix').trim().toLowerCase() === 'smileone';
      const topixKey = game.topixGameCode ? String(game.topixGameCode).trim().toLowerCase() : null;
      const pricelist = (!isSmileOne && (pricelistsByGameId[cleanId] || (topixKey ? pricelistsByGameId[topixKey] : null))) || null;

      const updatedPackages = game.packages.map(p => {
        const pkgObj = typeof p.toObject === 'function' ? p.toObject() : { ...p };
        const previousRaw = resolvePackageRawPrice(pkgObj);
        const match = pricelist ? findWholesaleMatch(pkgObj, pricelist) : null;

        let nextRaw = previousRaw;
        let rawSource = 'stored_fallback';
        let rawChanged = false;
        let coinRate = (pkgObj.coinRate !== undefined && pkgObj.coinRate !== null && Number(pkgObj.coinRate) > 0)
          ? normalizeRawRate(pkgObj.coinRate)
          : null;

        if (isSmileOne) {
          if (coinRate && effectiveSmileRate > 0) {
            nextRaw = normalizeRawRate(effectiveSmileRate * coinRate);
            rawSource = 'smile_coin_formula';
            rawChanged = Math.abs(nextRaw - previousRaw) > 0.00005;
            if (rawChanged) rawChangedCount++;
          }
        } else if (match && Number.isFinite(Number(match.rawPrice)) && Number(match.rawPrice) > 0) {
          nextRaw = normalizeRawRate(match.rawPrice);
          rawSource = 'topix_live';
          rawChanged = Math.abs(nextRaw - previousRaw) > 0.00005;
          liveMatchedCount++;
          if (rawChanged) rawChangedCount++;
        }

        const currentPrice = Number(pkgObj.price) || nextRaw;
        const currentResellerPrice = (pkgObj.resellerPrice !== undefined && pkgObj.resellerPrice !== null && Number(pkgObj.resellerPrice) > 0)
          ? Number(pkgObj.resellerPrice)
          : currentPrice;
        const effectiveMargin = updateRetailPrices
          ? margin
          : (pkgObj.profitPercent !== null && pkgObj.profitPercent !== undefined ? Number(pkgObj.profitPercent) : margin);
        const effectiveResellerMargin = updateRetailPrices
          ? savedResellerMargin
          : (pkgObj.resellerProfitPercent !== null && pkgObj.resellerProfitPercent !== undefined ? Number(pkgObj.resellerProfitPercent) : savedResellerMargin);
        const newRetail = computeRetailFromRaw(nextRaw, effectiveMargin);
        const newResellerRetail = computeRetailFromRaw(nextRaw, effectiveResellerMargin);

        pkgObj.rawPrice = nextRaw;
        pkgObj.basePrice = nextRaw;
        if (coinRate !== null) pkgObj.coinRate = coinRate;
        if (rawSource === 'topix_live' || rawSource === 'smile_coin_formula') {
          pkgObj.rawUpdatedAt = now;
        }
        if (updateRetailPrices) {
          pkgObj.profitPercent = effectiveMargin;
          pkgObj.price = newRetail;
          pkgObj.resellerProfitPercent = effectiveResellerMargin;
          pkgObj.resellerPrice = newResellerRetail;
        }

        const profitAmount = Number((pkgObj.price - nextRaw).toFixed(2));
        const priceDiff = Number((pkgObj.price - currentPrice).toFixed(2));
        const activeResellerPrice = Number((pkgObj.resellerPrice || pkgObj.price).toFixed(2));
        const resellerProfitAmount = Number((activeResellerPrice - nextRaw).toFixed(2));

        items.push({
          gameId: game.id,
          gameName: game.name,
          apiProvider: game.apiProvider || 'topix',
          topixCode: game.topixGameCode || null,
          packageId: pkgObj.id,
          packageName: pkgObj.name,
          denom: pkgObj.denom,
          coinRate,
          rawPrice: nextRaw,
          previousRawPrice: previousRaw,
          rawSource,
          rawChanged,
          basePrice: nextRaw,
          currentPrice: Number(currentPrice.toFixed(2)),
          currentResellerPrice: Number(currentResellerPrice.toFixed(2)),
          profitPercent: effectiveMargin,
          resellerProfitPercent: effectiveResellerMargin,
          newPrice: Number(pkgObj.price.toFixed(2)),
          newResellerPrice: activeResellerPrice,
          profitAmount,
          resellerProfitAmount,
          priceDiff
        });

        totalUpdated++;
        return pkgObj;
      });

      const persisted = await this.persistUpdatedGamePackages(cleanId, updatedPackages, game.startingPrice || 0.99);
      if (persisted) syncedGamesCount++;
    }

    return {
      success: true,
      updatedCount: totalUpdated,
      syncedGamesCount,
      liveMatchedCount,
      rawChangedCount,
      profitPercent: margin,
      resellerProfitPercent: savedResellerMargin,
      smileCoinRate: effectiveSmileRate,
      items,
      syncedAt: now.toISOString()
    };
  }

  // Sync retail prices using the website's rawPrice/base rates + profit margin %
  async syncGamePricesFromWebsite(gameId = 'all', profitPercent = 0) {
    return this.syncCatalogWithTopixRates({
      gameId,
      profitPercent,
      pricelistsByGameId: {},
      updateRetailPrices: true
    });
  }

  // Update a single package's rawPrice / baseline price (exact up to 4 decimals)
  async updatePackageBasePrice(gameId, packageId, newBasePrice) {
    const cleanId = String(gameId).trim().toLowerCase();
    const game = await this.getGame(cleanId);
    if (!game) return null;

    const rawNum = normalizeRawRate(newBasePrice, 0.01);
    let found = false;

    const updatedPackages = (game.packages || []).map(p => {
      const pkgObj = typeof p.toObject === 'function' ? p.toObject() : { ...p };
      if (pkgObj.id === packageId) {
        found = true;
        pkgObj.rawPrice = rawNum;
        pkgObj.basePrice = rawNum;
        pkgObj.rawUpdatedAt = new Date();
        const margin = Number(pkgObj.profitPercent) || 0;
        pkgObj.price = computeRetailFromRaw(rawNum, margin);
      }
      return pkgObj;
    });

    if (!found) return null;
    return this.persistUpdatedGamePackages(cleanId, updatedPackages, game.startingPrice || 0.99);
  }

  async addPackage(gameId, newPkg) {
    const cleanId = String(gameId).trim().toLowerCase();
    const game = await this.getGame(cleanId);
    if (!game) return null;

    const pkgId = newPkg.id || `${cleanId}_${Date.now()}`;
    const rawPrice = normalizeRawRate(newPkg.rawPrice ?? newPkg.basePrice ?? newPkg.price, 0.99);
    const coinRate = (newPkg.coinRate !== undefined && newPkg.coinRate !== null && Number(newPkg.coinRate) > 0)
      ? normalizeRawRate(newPkg.coinRate)
      : null;
    const profitPercent = (newPkg.profitPercent !== undefined && newPkg.profitPercent !== null)
      ? Number(newPkg.profitPercent)
      : 1.5;
    const resellerProfitPercent = (newPkg.resellerProfitPercent !== undefined && newPkg.resellerProfitPercent !== null)
      ? Number(newPkg.resellerProfitPercent)
      : profitPercent;
    const price = Number(newPkg.price) || computeRetailFromRaw(rawPrice, profitPercent);
    const resellerPrice = (newPkg.resellerPrice !== undefined && newPkg.resellerPrice !== null && Number(newPkg.resellerPrice) > 0)
      ? Number(newPkg.resellerPrice)
      : computeRetailFromRaw(rawPrice, resellerProfitPercent);

    const pkgObj = {
      id: pkgId,
      name: newPkg.name || 'New Denomination',
      denom: String(newPkg.denom || newPkg.name || pkgId),
      amount: Number(newPkg.amount) || 1,
      rawPrice,
      coinRate,
      rawUpdatedAt: new Date(),
      basePrice: rawPrice,
      price: Math.max(0.01, parseFloat(price.toFixed(2))),
      profitPercent: parseFloat(profitPercent.toFixed(2)),
      resellerPrice: Math.max(0.01, parseFloat(resellerPrice.toFixed(2))),
      resellerProfitPercent: parseFloat(resellerProfitPercent.toFixed(2)),
      discount: newPkg.discount ? String(newPkg.discount).trim() : null
    };

    const updatedPackages = [...(game.packages || []), pkgObj];
    const newStartingPrice = Math.min(...updatedPackages.map(p => Number(p.price) || 0.99));

    if (this.isMongoConnected) {
      try {
        const updated = await Game.findOneAndUpdate(
          { id: cleanId },
          { $set: { packages: updatedPackages, startingPrice: newStartingPrice, updatedAt: new Date() } },
          { returnDocument: 'after' }
        ).lean();
        this.invalidateGameCache(cleanId);
        await this.logAuditEvent({
          action: 'PACKAGE_ADD',
          category: 'Catalog',
          details: `Added new package "${pkgObj.name}" to ${game.name} ($${pkgObj.price} USDT)`,
          metadata: { gameId: cleanId, package: pkgObj }
        });
        return updated;
      } catch (e) {
        console.error('[MongoDB] addPackage error:', e.message);
      }
    }

    if (!this.localData.games) this.localData.games = [];
    const idx = this.localData.games.findIndex(g => g.id === cleanId);
    if (idx > -1) {
      this.localData.games[idx].packages = updatedPackages;
      this.localData.games[idx].startingPrice = newStartingPrice;
      this.saveLocalFallback(this.localData);
      return this.localData.games[idx];
    }
    return null;
  }

  async deletePackage(gameId, packageId) {
    const cleanId = String(gameId).trim().toLowerCase();
    const game = await this.getGame(cleanId);
    if (!game) return null;

    const updatedPackages = (game.packages || []).filter(p => p.id !== packageId);
    const newStartingPrice = updatedPackages.length > 0
      ? Math.min(...updatedPackages.map(p => Number(p.price) || 0.99))
      : 0.99;

    if (this.isMongoConnected) {
      try {
        const updated = await Game.findOneAndUpdate(
          { id: cleanId },
          { $set: { packages: updatedPackages, startingPrice: newStartingPrice, updatedAt: new Date() } },
          { returnDocument: 'after' }
        ).lean();
        this.invalidateGameCache(cleanId);
        await this.logAuditEvent({
          action: 'PACKAGE_DELETE',
          category: 'Catalog',
          details: `Deleted package ${packageId} from ${game.name}`,
          metadata: { gameId: cleanId, packageId }
        });
        return updated;
      } catch (e) {
        console.error('[MongoDB] deletePackage error:', e.message);
      }
    }

    if (!this.localData.games) this.localData.games = [];
    const idx = this.localData.games.findIndex(g => g.id === cleanId);
    if (idx > -1) {
      this.localData.games[idx].packages = updatedPackages;
      this.localData.games[idx].startingPrice = newStartingPrice;
      this.saveLocalFallback(this.localData);
      return this.localData.games[idx];
    }
    return null;
  }

  async syncGamePrices(gameId, profitPercent, wholesalePricelist) {
    const cleanId = String(gameId).trim().toLowerCase();
    return this.syncCatalogWithTopixRates({
      gameId: cleanId,
      profitPercent,
      pricelistsByGameId: wholesalePricelist ? { [cleanId]: wholesalePricelist } : {},
      updateRetailPrices: true
    });
  }

  // ==================== ADVANCED AUDIT LOGGING ====================
  async logAuditEvent({ action, category = 'General', actor = 'Admin', details, metadata = null }) {
    const logEntry = {
      id: `AUDIT-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
      action,
      category,
      actor,
      details: String(details || action),
      metadata: metadata || null,
      createdAt: new Date()
    };

    if (this.isMongoConnected) {
      try {
        await AuditLog.create(logEntry);
        return logEntry;
      } catch (e) {
        console.error('[MongoDB] logAuditEvent error:', e.message);
      }
    }

    if (!this.localData.audit_logs) this.localData.audit_logs = [];
    this.localData.audit_logs.unshift({ ...logEntry, createdAt: logEntry.createdAt.toISOString() });
    if (this.localData.audit_logs.length > 500) this.localData.audit_logs.pop();
    this.saveLocalFallback(this.localData);
    return logEntry;
  }

  async getAuditLogs({ category, search, limit = 50, offset = 0 } = {}) {
    if (this.isMongoConnected) {
      try {
        const query = {};
        if (category && category !== 'all') {
          const safeCat = String(category).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          query.category = new RegExp(`^${safeCat}$`, 'i');
        }
        if (search) {
          const safeS = String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const sRegex = new RegExp(safeS, 'i');
          query.$or = [
            { action: sRegex },
            { details: sRegex },
            { actor: sRegex }
          ];
        }
        const [logs, total] = await Promise.all([
          AuditLog.find(query).sort({ createdAt: -1 }).skip(offset).limit(limit).lean(),
          AuditLog.countDocuments(query)
        ]);
        return { logs, total };
      } catch (e) {
        console.error('[MongoDB] getAuditLogs error:', e.message);
      }
    }

    let list = this.localData.audit_logs || [];
    if (category && category !== 'all') {
      list = list.filter(l => (l.category || '').toLowerCase() === category.toLowerCase());
    }
    if (search) {
      const s = search.toLowerCase();
      list = list.filter(l => (l.action && l.action.toLowerCase().includes(s)) || (l.details && l.details.toLowerCase().includes(s)));
    }
    return {
      logs: list.slice(offset, offset + limit),
      total: list.length
    };
  }

  // ==================== ADVANCED USER MANAGEMENT ====================
  async createUser(userData) {
    this.requirePrimaryDb();
    const cleanUsername = String(userData.username || '').trim();
    const cleanEmail = String(userData.email || '').trim().toLowerCase();
    const cleanPhone = validateAndNormalizePhone(userData.phone, { required: false });
    const rawPassword = String(userData.password || '');

    if (!cleanUsername || cleanUsername.length < 3 || cleanUsername.length > 32) {
      throw new Error('Username must be 3 to 32 characters');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error('Please enter a valid email address');
    }
    if (!rawPassword || rawPassword.length < 6) {
      throw new Error('Initial password must be at least 6 characters so the customer can sign in');
    }

    const existingEmail = await this.getUserByEmailOrUsername(cleanEmail);
    const existingName = await this.getUserByEmailOrUsername(cleanUsername);
    if (existingEmail || existingName) {
      throw new Error('Username or email is already registered');
    }
    if (cleanPhone) {
      const existingPhone = await this.getUserByPhone(cleanPhone);
      if (existingPhone) {
        throw new Error('This phone number is already registered to another account');
      }
    }

    const requestedRole = String(userData.role || 'Customer').trim() || 'Customer';
    const initialVolume = Number(userData.sellingVolume || 0);
    if (requestedRole.toLowerCase() === 'vip' && initialVolume < 9999) {
      throw new Error('VIP tier requires a minimum selling volume of $9,999');
    }

    const { salt, hash } = hashSecret(rawPassword);
    const id = `USR-${Math.floor(100000 + Math.random() * 900000)}`;
    const bal = Math.max(0, parseFloat(Number(userData.walletBalance || 0).toFixed(2)));
    const userObj = {
      id,
      username: cleanUsername,
      email: cleanEmail,
      phone: cleanPhone,
      passwordHash: hash,
      passwordSalt: salt,
      walletBalance: bal,
      currency: userData.currency || 'USDT',
      status: userData.status || 'Active',
      role: requestedRole,
      notes: userData.notes || '',
      createdAt: new Date(),
      updatedAt: new Date()
    };

    if (this.isMongoConnected) {
      const created = await User.create(userObj);
      if (bal > 0) {
        await this.insertTransaction({
          userId: id,
          type: 'Credit',
          title: 'Initial Wallet Balance Deposit',
          amount: bal,
          currency: 'USDT',
          status: 'Completed'
        });
      }
      await this.logAuditEvent({
        action: 'USER_CREATE',
        category: 'Users',
        details: `Created customer account ${cleanUsername} (${id}) with ${bal} USDT`,
        metadata: { userId: id, username: cleanUsername, balance: bal }
      });
      return this.sanitizeUser(created.toObject());
    }

    if (!this.localData.users) this.localData.users = [];
    this.localData.users.unshift({ ...userObj, createdAt: userObj.createdAt.toISOString(), updatedAt: userObj.updatedAt.toISOString() });
    if (bal > 0) {
      await this.insertTransaction({
        userId: id,
        type: 'Credit',
        title: 'Initial Wallet Balance Deposit',
        amount: bal,
        currency: 'USDT',
        status: 'Completed'
      });
    }
    this.saveLocalFallback(this.localData);
    return this.sanitizeUser(userObj);
  }

  async updateUserRole(userId, role) {
    const cleanRole = ['Customer', 'Reseller', 'VIP'].find(
      (r) => r.toLowerCase() === String(role || '').trim().toLowerCase()
    ) || 'Customer';
    if (this.isMongoConnected) {
      try {
        const updated = await User.findOneAndUpdate(
          { id: userId },
          { $set: { role: cleanRole, updatedAt: new Date() } },
          { returnDocument: 'after' }
        ).lean();
        await this.logAuditEvent({
          action: 'USER_ROLE_CHANGE',
          category: 'Users',
          details: `Updated user ${userId} role to ${cleanRole}`,
          metadata: { userId, role: cleanRole }
        });
        return this.sanitizeUser(updated);
      } catch (e) {
        console.error('[MongoDB] updateUserRole error:', e.message);
      }
    }
    const u = this.localData.users.find(u => u.id === userId);
    if (u) {
      u.role = cleanRole;
      u.updatedAt = new Date();
      this.saveLocalFallback(this.localData);
    }
    return this.sanitizeUser(u);
  }

  async updateUserStatus(userId, status) {
    if (this.isMongoConnected) {
      try {
        const updated = await User.findOneAndUpdate(
          { id: userId },
          { $set: { status, updatedAt: new Date() } },
          { returnDocument: 'after' }
        ).lean();
        await this.logAuditEvent({
          action: 'USER_STATUS_CHANGE',
          category: 'Users',
          details: `Updated user ${userId} status to ${status}`,
          metadata: { userId, status }
        });
        return updated;
      } catch (e) {
        console.error('[MongoDB] updateUserStatus error:', e.message);
      }
    }
    const u = this.localData.users.find(u => u.id === userId);
    if (u) {
      u.status = status;
      this.saveLocalFallback(this.localData);
    }
    return u;
  }

  async getUserStats(userId) {
    let orderCount = 0;
    let totalSpent = 0;
    if (this.isMongoConnected) {
      try {
        const orders = await Order.find({ userId }).lean();
        orderCount = orders.length;
        totalSpent = orders.filter(o => o.status === 'Completed').reduce((sum, o) => sum + (Number(o.amount) || 0), 0);
      } catch (e) {
        console.error('[MongoDB] getUserStats error:', e.message);
      }
    } else {
      const orders = this.localData.orders.filter(o => o.userId === userId);
      orderCount = orders.length;
      totalSpent = orders.filter(o => o.status === 'Completed').reduce((sum, o) => sum + (Number(o.amount) || 0), 0);
    }
    return {
      orderCount,
      totalSpent: Number(totalSpent.toFixed(2))
    };
  }

  // ==================== ADVANCED CATALOG OPERATIONS ====================
  async toggleGameActive(gameId) {
    const cleanId = String(gameId).trim().toLowerCase();
    const existing = await this.getGame(cleanId);
    if (!existing) return null;
    const nextState = existing.isActive !== undefined ? !existing.isActive : false;

    if (this.isMongoConnected) {
      try {
        const updated = await Game.findOneAndUpdate(
          { id: cleanId },
          { $set: { isActive: nextState, updatedAt: new Date() } },
          { returnDocument: 'after' }
        ).lean();
        this.invalidateGameCache(cleanId);
        await this.logAuditEvent({
          action: 'GAME_VISIBILITY_TOGGLE',
          category: 'Catalog',
          details: `Toggled game ${existing.name} (${cleanId}) visibility to ${nextState ? 'Active' : 'Inactive'}`,
          metadata: { gameId: cleanId, isActive: nextState }
        });
        return updated;
      } catch (e) {
        console.error('[MongoDB] toggleGameActive error:', e.message);
      }
    }

    if (!this.localData.games) this.localData.games = [];
    const g = this.localData.games.find(g => g.id === cleanId);
    if (g) {
      g.isActive = nextState;
      this.saveLocalFallback(this.localData);
      return g;
    }
    return null;
  }

  async updatePackage(gameId, packageId, updateData) {
    const cleanId = String(gameId).trim().toLowerCase();
    const game = await this.getGame(cleanId);
    if (!game) return null;

    let found = false;
    const updatedPackages = (game.packages || []).map(p => {
      const pObj = typeof p.toObject === 'function' ? p.toObject() : { ...p };
      if (pObj.id === packageId) {
        found = true;
        if (updateData.name) pObj.name = updateData.name.trim();
        if (updateData.denom) pObj.denom = String(updateData.denom).trim();
        if (updateData.amount !== undefined && updateData.amount !== null && !isNaN(Number(updateData.amount))) {
          pObj.amount = Number(updateData.amount);
        }
        if (updateData.price !== undefined && updateData.price !== null && !isNaN(Number(updateData.price))) {
          pObj.price = Math.max(0.01, parseFloat(Number(updateData.price).toFixed(2)));
        }
        if (updateData.coinRate !== undefined && updateData.coinRate !== null && !isNaN(Number(updateData.coinRate))) {
          pObj.coinRate = normalizeRawRate(updateData.coinRate, 0.0001);
        }
        const rawInput = updateData.rawPrice !== undefined && updateData.rawPrice !== null ? updateData.rawPrice : updateData.basePrice;
        if (rawInput !== undefined && rawInput !== null && !isNaN(Number(rawInput))) {
          const rawNum = normalizeRawRate(rawInput, 0.0001);
          pObj.rawPrice = rawNum;
          pObj.basePrice = rawNum;
          pObj.rawUpdatedAt = new Date();
        }
        if (updateData.profitPercent !== undefined && !isNaN(parseFloat(updateData.profitPercent))) {
          pObj.profitPercent = parseFloat(updateData.profitPercent);
        }
        if (updateData.resellerPrice !== undefined && updateData.resellerPrice !== null && !isNaN(Number(updateData.resellerPrice))) {
          pObj.resellerPrice = Math.max(0.01, parseFloat(Number(updateData.resellerPrice).toFixed(2)));
        }
        if (updateData.resellerProfitPercent !== undefined && !isNaN(parseFloat(updateData.resellerProfitPercent))) {
          pObj.resellerProfitPercent = parseFloat(updateData.resellerProfitPercent);
        }
        if (updateData.discount !== undefined) {
          pObj.discount = updateData.discount ? String(updateData.discount).trim() : null;
        }
      }
      return pObj;
    });

    if (!found) return null;

    const newStartingPrice = Math.min(...updatedPackages.map(p => Number(p.price) || 0.99));

    if (this.isMongoConnected) {
      try {
        const updated = await Game.findOneAndUpdate(
          { id: cleanId },
          { $set: { packages: updatedPackages, startingPrice: newStartingPrice, updatedAt: new Date() } },
          { returnDocument: 'after' }
        ).lean();
        this.invalidateGameCache(cleanId);
        await this.logAuditEvent({
          action: 'PACKAGE_UPDATE',
          category: 'Catalog',
          details: `Updated package ${packageId} in ${game.name}`,
          metadata: { gameId: cleanId, packageId, updateData }
        });
        return updated;
      } catch (e) {
        console.error('[MongoDB] updatePackage error:', e.message);
      }
    }

    if (!this.localData.games) this.localData.games = [];
    const idx = this.localData.games.findIndex(g => g.id === cleanId);
    if (idx > -1) {
      this.localData.games[idx].packages = updatedPackages;
      this.localData.games[idx].startingPrice = newStartingPrice;
      this.saveLocalFallback(this.localData);
      return this.localData.games[idx];
    }
    return null;
  }

  // ==================== ADVANCED SETTINGS MANAGEMENT ====================
  async getAllSettings() {
    const defaults = {
      storefront_announcement: {
        active: false,
        message: '⚡ Instant automated game top-ups 24/7. Lowest USDT wholesale rates guaranteed!',
        type: 'info'
      },
      support_contacts: {
        whatsapp: '+1 234 567 8900',
        telegram: '@topupzone_official',
        discord: 'https://discord.gg/1topupzone',
        email: 'support@1topupzone.com'
      },
      manual_topup_config: {
        enabled: true,
        instructions: 'Send your Account ID & Username to the Admin via WhatsApp, Telegram, Discord, or a Support Ticket. Once payment is verified, the Admin will credit your wallet balance manually.'
      },
      deposit_addresses: {
        trc20: '',
        bep20: '',
        polygon: ''
      },
      crypto_gateway_config: {
        enabled: false,
        autoCreditVerified: true,
        minDepositUSDT: 1,
        maxAutoCreditUSDT: 2500,
        intentTtlMinutes: 15,
        requireSenderMatch: false
      },
      maintenance_mode: {
        active: false,
        message: '1Topupzone is performing scheduled high-speed server upgrades. Checkout will resume shortly.'
      },
      custom_categories: [],
      order_prefix: '1TOPUPZONE',
      default_profit_margin: 15
    };

    const hiddenKeys = new Set(['admin_password', 'admin_password_hash', 'admin_password_salt']);

    if (this.isMongoConnected) {
      try {
        const docs = await Setting.find({}).lean();
        const settingsMap = { ...defaults };
        docs.forEach(doc => {
          if (doc.key && !hiddenKeys.has(doc.key) && doc.value !== undefined) {
            settingsMap[doc.key] = doc.value;
          }
        });
        return settingsMap;
      } catch (e) {
        console.error('[MongoDB] getAllSettings error:', e.message);
      }
    }

    if (!this.localData.settings) this.localData.settings = defaults;
    const localFiltered = { ...defaults };
    for (const [k, v] of Object.entries(this.localData.settings)) {
      if (!hiddenKeys.has(k)) localFiltered[k] = v;
    }
    return localFiltered;
  }

  async saveSettings(settingsObj) {
    if (!settingsObj || typeof settingsObj !== 'object') return null;

    if (this.isMongoConnected) {
      try {
        for (const [key, value] of Object.entries(settingsObj)) {
          await Setting.findOneAndUpdate(
            { key },
            { $set: { value, updatedAt: new Date() } },
            { upsert: true }
          );
        }
        await this.logAuditEvent({
          action: 'SETTINGS_UPDATE',
          category: 'Settings',
          details: `Updated platform settings: ${Object.keys(settingsObj).join(', ')}`,
          metadata: settingsObj
        });
      } catch (e) {
        console.error('[MongoDB] saveSettings error:', e.message);
      }
    }

    if (!this.localData.settings) this.localData.settings = {};
    Object.assign(this.localData.settings, settingsObj);
    this.saveLocalFallback(this.localData);
    return await this.getAllSettings();
  }

  // ==================== ADVANCED EXPORT & TELEMETRY ====================
  async exportAllOrders({ status, search, limit = 1000 } = {}) {
    if (this.isMongoConnected) {
      try {
        const query = {};
        if (status && status !== 'all') {
          query.status = new RegExp(`^${status}$`, 'i');
        }
        if (search) {
          const sRegex = new RegExp(search, 'i');
          query.$or = [
            { orderId: sRegex },
            { reference: sRegex },
            { topixOrderId: sRegex },
            { playerId: sRegex },
            { ign: sRegex },
            { gameName: sRegex }
          ];
        }
        return await Order.find(query).sort({ createdAt: -1 }).limit(limit).lean();
      } catch (e) {
        console.error('[MongoDB] exportAllOrders error:', e.message);
      }
    }
    let orders = this.localData.orders || [];
    if (status && status !== 'all') {
      orders = orders.filter(o => (o.status || '').toLowerCase() === status.toLowerCase());
    }
    return orders.slice(0, limit);
  }

  async getSystemTelemetry() {
    const memory = process.memoryUsage();
    const uptimeSeconds = Math.floor(process.uptime());

    let dbStats = {
      isMongo: this.isMongoConnected,
      status: this.isMongoConnected ? 'Connected (Atlas Cluster)' : 'Active (Local Fallback)',
      host: 'cluster0.i0vfbca.mongodb.net',
      database: '1topupzone_production'
    };

    let counts = {
      totalOrders: 0,
      completedOrders: 0,
      processingOrders: 0,
      failedOrders: 0,
      totalRevenue: 0,
      totalUsers: 0,
      activeGames: 0
    };

    if (this.isMongoConnected) {
      try {
        const [orders, users, games] = await Promise.all([
          Order.find({}).lean(),
          User.countDocuments({}),
          Game.find({}).lean()
        ]);
        counts.totalOrders = orders.length;
        counts.completedOrders = orders.filter(o => o.status === 'Completed').length;
        counts.processingOrders = orders.filter(o => o.status === 'Processing').length;
        counts.failedOrders = orders.filter(o => o.status === 'Failed').length;
        counts.totalRevenue = orders.filter(o => o.status === 'Completed').reduce((sum, o) => sum + (Number(o.amount) || 0), 0);
        counts.totalUsers = users;
        counts.activeGames = games.filter(g => g.isActive !== false).length;
      } catch (e) {
        console.error('[MongoDB] getSystemTelemetry counts error:', e.message);
      }
    } else {
      const orders = this.localData.orders || [];
      counts.totalOrders = orders.length;
      counts.completedOrders = orders.filter(o => o.status === 'Completed').length;
      counts.processingOrders = orders.filter(o => o.status === 'Processing').length;
      counts.failedOrders = orders.filter(o => o.status === 'Failed').length;
      counts.totalRevenue = orders.filter(o => o.status === 'Completed').reduce((sum, o) => sum + (Number(o.amount) || 0), 0);
      counts.totalUsers = (this.localData.users || []).length;
      counts.activeGames = (this.localData.games || []).filter(g => g.isActive !== false).length;
    }

    counts.totalRevenue = Number(counts.totalRevenue.toFixed(2));

    // 7-day Sales Analytics Trend
    const salesTrend = await this.get7DaySalesAnalytics();

    return {
      system: {
        nodeVersion: process.version,
        platform: process.platform,
        uptimeSeconds,
        uptimeFormatted: `${Math.floor(uptimeSeconds / 3600)}h ${Math.floor((uptimeSeconds % 3600) / 60)}m ${uptimeSeconds % 60}s`,
        memoryRssMb: Number((memory.rss / (1024 * 1024)).toFixed(1)),
        heapUsedMb: Number((memory.heapUsed / (1024 * 1024)).toFixed(1)),
        heapTotalMb: Number((memory.heapTotal / (1024 * 1024)).toFixed(1))
      },
      database: dbStats,
      counts,
      salesTrend
    };
  }

  async get7DaySalesAnalytics() {
    const days = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-US', { weekday: 'short', month: 'numeric', day: 'numeric' });
      days.push({ date: dateStr, label, revenue: 0, orders: 0, completed: 0 });
    }

    let allOrders = [];
    if (this.isMongoConnected) {
      try {
        allOrders = await Order.find({}).sort({ createdAt: -1 }).limit(500).lean();
      } catch (e) {}
    } else {
      allOrders = this.localData.orders || [];
    }

    allOrders.forEach(o => {
      const oDate = new Date(o.createdAt).toISOString().slice(0, 10);
      const bucket = days.find(d => d.date === oDate);
      if (bucket) {
        bucket.orders += 1;
        if (o.status === 'Completed') {
          bucket.completed += 1;
          bucket.revenue = Number((bucket.revenue + (Number(o.amount) || 0)).toFixed(2));
        }
      }
    });

    return days;
  }

  async bulkUpdateOrderStatus(orderIds = [], newStatus, adminNote) {
    if (!Array.isArray(orderIds) || orderIds.length === 0) return { count: 0 };
    let count = 0;

    if (this.isMongoConnected) {
      try {
        const res = await Order.updateMany(
          { orderId: { $in: orderIds } },
          { $set: { status: newStatus, adminNotes: adminNote, updatedAt: new Date() } }
        );
        count = res.modifiedCount || 0;
        await this.logAuditEvent({
          action: 'BULK_ORDER_STATUS_UPDATE',
          category: 'Orders',
          details: `Bulk updated ${count} orders to ${newStatus}`,
          metadata: { orderIds, newStatus, adminNote }
        });
        return { count };
      } catch (e) {
        console.error('[MongoDB] bulkUpdateOrderStatus error:', e.message);
      }
    }

    const orders = this.localData.orders || [];
    orders.forEach(o => {
      if (orderIds.includes(o.orderId)) {
        o.status = newStatus;
        if (adminNote) o.adminNotes = adminNote;
        count++;
      }
    });
    this.saveLocalFallback(this.localData);
    return { count };
  }

  // ==================== PROMOTIONS & DISCOUNT COUPONS ====================
  async getCoupons() {
    if (this.isMongoConnected) {
      try {
        return await Coupon.find({}).sort({ createdAt: -1 }).lean();
      } catch (e) {
        console.error('[MongoDB] getCoupons error:', e.message);
      }
    }
    return this.localData.coupons || [];
  }

  async createCoupon(data) {
    const cleanCode = String(data.code || '').trim().toUpperCase();
    if (!cleanCode) throw new Error('Coupon code is required');

    const couponObj = {
      code: cleanCode,
      title: data.title || `${cleanCode} Promo Code`,
      discountType: data.discountType === 'fixed' ? 'fixed' : 'percent',
      discountValue: Math.max(0.1, Number(data.discountValue) || 5),
      minSpend: Math.max(0, Number(data.minSpend) || 0),
      maxDiscount: data.maxDiscount ? Number(data.maxDiscount) : null,
      expiryDate: data.expiryDate || null,
      usageLimit: Number(data.usageLimit) || 100,
      usedCount: 0,
      isActive: true,
      createdAt: new Date()
    };

    if (this.isMongoConnected) {
      try {
        const created = await Coupon.findOneAndUpdate(
          { code: cleanCode },
          { $set: couponObj },
          { upsert: true, returnDocument: 'after' }
        ).lean();
        await this.logAuditEvent({
          action: 'COUPON_CREATE',
          category: 'Settings',
          details: `Created promotional coupon code "${cleanCode}" (${couponObj.discountValue}${couponObj.discountType === 'percent' ? '%' : ' USDT'} OFF)`,
          metadata: couponObj
        });
        return created;
      } catch (e) {
        console.error('[MongoDB] createCoupon error:', e.message);
      }
    }

    if (!this.localData.coupons) this.localData.coupons = [];
    const existingIdx = this.localData.coupons.findIndex(c => c.code === cleanCode);
    if (existingIdx > -1) {
      this.localData.coupons[existingIdx] = couponObj;
    } else {
      this.localData.coupons.push(couponObj);
    }
    this.saveLocalFallback(this.localData);
    return couponObj;
  }

  async deleteCoupon(code) {
    const cleanCode = String(code || '').trim().toUpperCase();
    if (this.isMongoConnected) {
      try {
        await Coupon.deleteOne({ code: cleanCode });
        await this.logAuditEvent({
          action: 'COUPON_DELETE',
          category: 'Settings',
          details: `Deleted promotional coupon code "${cleanCode}"`,
          metadata: { code: cleanCode }
        });
        return true;
      } catch (e) {
        console.error('[MongoDB] deleteCoupon error:', e.message);
      }
    }
    if (this.localData.coupons) {
      this.localData.coupons = this.localData.coupons.filter(c => c.code !== cleanCode);
      this.saveLocalFallback(this.localData);
    }
    return true;
  }

  async toggleCoupon(code) {
    const cleanCode = String(code || '').trim().toUpperCase();
    if (this.isMongoConnected) {
      try {
        const c = await Coupon.findOne({ code: cleanCode });
        if (c) {
          c.isActive = !c.isActive;
          await c.save();
          return c.toObject();
        }
      } catch (e) {
        console.error('[MongoDB] toggleCoupon error:', e.message);
      }
    }
    if (this.localData.coupons) {
      const c = this.localData.coupons.find(x => x.code === cleanCode);
      if (c) {
        c.isActive = !c.isActive;
        this.saveLocalFallback(this.localData);
        return c;
      }
    }
    return null;
  }

  async validateCoupon(code, orderAmount = 0) {
    if (typeof code !== 'string') {
      return { valid: false, error: 'Invalid promotional code format' };
    }
    const cleanCode = sanitizeText(code, { maxLen: 40 }).toUpperCase();
    if (!cleanCode) {
      return { valid: false, error: 'Invalid or expired promotional code' };
    }
    let coupon = null;
    if (this.isMongoConnected) {
      try {
        coupon = await Coupon.findOne({ code: cleanCode, isActive: true }).lean();
      } catch (e) {}
    } else {
      coupon = (this.localData.coupons || []).find(c => c.code === cleanCode && c.isActive);
    }

    if (!coupon) {
      return { valid: false, error: 'Invalid or expired promotional code' };
    }

    if (coupon.expiryDate) {
      const expStr = String(coupon.expiryDate);
      const expDate = expStr.length === 10 ? new Date(`${expStr}T23:59:59.999Z`) : new Date(expStr);
      if (!isNaN(expDate.getTime()) && expDate < new Date()) {
        return { valid: false, error: 'This coupon code has expired' };
      }
    }

    if (coupon.usageLimit && coupon.usedCount >= coupon.usageLimit) {
      return { valid: false, error: 'Coupon usage limit has been reached' };
    }

    if (coupon.minSpend && orderAmount < coupon.minSpend) {
      return { valid: false, error: `Minimum order amount of ${coupon.minSpend} USDT required for this coupon` };
    }

    let discountAmount = 0;
    if (coupon.discountType === 'percent') {
      discountAmount = Number(((orderAmount * coupon.discountValue) / 100).toFixed(2));
      if (coupon.maxDiscount && discountAmount > coupon.maxDiscount) {
        discountAmount = coupon.maxDiscount;
      }
    } else {
      discountAmount = Math.min(orderAmount, coupon.discountValue);
    }

    return {
      valid: true,
      code: coupon.code,
      title: coupon.title,
      discountAmount,
      finalAmount: Number(Math.max(0.01, orderAmount - discountAmount).toFixed(2))
    };
  }

  async incrementCouponUsage(code) {
    const cleanCode = String(code || '').trim().toUpperCase();
    if (!cleanCode) return;
    if (this.isMongoConnected) {
      try {
        await Coupon.updateOne({ code: cleanCode }, { $inc: { usedCount: 1 } });
        return;
      } catch (e) {}
    }
    if (this.localData.coupons) {
      const c = this.localData.coupons.find(x => x.code === cleanCode);
      if (c) {
        c.usedCount = (c.usedCount || 0) + 1;
        this.saveLocalFallback(this.localData);
      }
    }
  }

  // ==================== USDT CRYPTO GATEWAY & VERIFICATION QUEUE ====================
  async runWithMongoTransaction(workFn) {
    const session = await mongoose.startSession();
    try {
      let result = null;
      await session.withTransaction(async () => {
        result = await workFn(session);
      });
      return result;
    } catch (err) {
      const msg = String(err?.message || '');
      if (msg.includes('Transaction numbers are only allowed on a replica set') || err?.code === 20) {
        return await workFn(null);
      }
      throw err;
    } finally {
      await session.endSession();
    }
  }

  async allocateUniqueMicroAmount(requestedAmount, recipientAddress) {
    const base = parseFloat(Number(requestedAmount).toFixed(2));
    const cutoffPaidOrOpen = new Date(Date.now() - 45 * 60 * 1000);
    const cutoffExpired = new Date(Date.now() - 20 * 60 * 1000);
    let taken = new Set();

    if (this.isMongoConnected) {
      const recent = await DepositIntent.find({
        recipientAddress,
        $or: [
          { status: { $in: ['Active', 'Confirming', 'Completed', 'Submitted'] }, createdAt: { $gte: cutoffPaidOrOpen } },
          { status: 'Expired', createdAt: { $gte: cutoffExpired } }
        ]
      })
        .select('exactAmount')
        .lean();
      taken = new Set(recent.filter(r => r.exactAmount != null).map(r => Number(r.exactAmount).toFixed(4)));
    } else {
      const list = this.localData.deposit_intents || [];
      taken = new Set(
        list
          .filter(
            i =>
              i.recipientAddress === recipientAddress &&
              i.exactAmount != null &&
              new Date(i.createdAt).getTime() >=
                (i.status === 'Expired' ? cutoffExpired.getTime() : cutoffPaidOrOpen.getTime())
          )
          .map(i => Number(i.exactAmount).toFixed(4))
      );
    }

    if (taken.size >= 850) {
      throw new Error('Too many concurrent deposit sessions right now. Please try again in a few minutes.');
    }

    for (let attempt = 0; attempt < 60; attempt++) {
      // Unique small 4-decimal micro-tag (+0.0001 to +0.0999) so exact on-chain matching stays 1-to-1
      const offsetUnits = crypto.randomInt(1, 1000);
      const candidate = parseFloat((base + offsetUnits / 10000).toFixed(4));
      if (!taken.has(candidate.toFixed(4))) {
        return candidate;
      }
    }
    throw new Error('Could not allocate a unique decimal amount right now. Please try another amount.');
  }

  async createDepositIntent({
    userId,
    networkKey = 'BEP20',
    networkLabel = 'USDT (BEP20)',
    recipientAddress,
    requestedAmount,
    startBlock = 0,
    senderAddress = '',
    ttlMinutes = 15
  }) {
    this.requirePrimaryDb();
    if (!userId) throw new Error('User authentication required');
    const cleanNetKey = String(networkKey || 'BEP20').trim().toUpperCase();
    const cleanAddr = String(recipientAddress || '').trim();
    const numAmt = parseFloat(Number(requestedAmount).toFixed(2));
    if (!cleanNetKey || !cleanAddr) throw new Error('BEP20 receiving wallet address is not configured');
    if (isNaN(numAmt) || numAmt < 1 || numAmt > 50000) {
      throw new Error('Requested deposit amount must be between 1 and 50,000 USDT');
    }
    if (!Number(startBlock) || Number(startBlock) <= 0) {
      throw new Error('Unable to sync latest BNB Smart Chain block height. Please try again.');
    }

    const exactAmount = await this.allocateUniqueMicroAmount(numAmt, cleanAddr);
    const now = Date.now();
    const ttl = Math.max(5, Math.min(60, Number(ttlMinutes) || 15));
    const intentObj = {
      id: `DEPINT-${now.toString().slice(-6)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      userId,
      networkKey: cleanNetKey,
      networkLabel: String(networkLabel || `USDT (${cleanNetKey})`),
      recipientAddress: cleanAddr,
      requestedAmount: numAmt,
      exactAmount,
      startBlock: Number(startBlock),
      matchedTxHash: '',
      confirmations: 0,
      requiredConfirmations: 30,
      depositId: '',
      senderAddress: String(senderAddress || '').trim(),
      status: 'Active',
      expiresAt: new Date(now + ttl * 60 * 1000),
      createdAt: new Date(now),
      updatedAt: new Date(now)
    };

    // Expire any previous unpaid Active sessions for this user so concurrent requests never clash
    if (this.isMongoConnected) {
      await DepositIntent.updateMany(
        { userId, status: 'Active' },
        { $set: { status: 'Expired', updatedAt: new Date() } }
      );
      const created = await DepositIntent.create(intentObj);
      return created.toObject();
    }

    if (!this.localData.deposit_intents) this.localData.deposit_intents = [];
    for (const prev of this.localData.deposit_intents) {
      if (prev.userId === userId && prev.status === 'Active') {
        prev.status = 'Expired';
        prev.updatedAt = new Date().toISOString();
      }
    }
    this.localData.deposit_intents.unshift({
      ...intentObj,
      expiresAt: intentObj.expiresAt.toISOString(),
      createdAt: intentObj.createdAt.toISOString(),
      updatedAt: intentObj.updatedAt.toISOString()
    });
    if (this.localData.deposit_intents.length > 300) this.localData.deposit_intents.pop();
    this.saveLocalFallback(this.localData);
    return intentObj;
  }

  async getActiveBep20Intents() {
    // Allow 10-min grace past expiry only for Confirming TXs still gathering block confirmations,
    // and mark stale un-paid Active intents as Expired
    const now = new Date();
    const staleCutoff = new Date(Date.now() - 25 * 60 * 1000);
    if (this.isMongoConnected) {
      await DepositIntent.updateMany(
        { status: 'Active', expiresAt: { $lt: now } },
        { $set: { status: 'Expired', updatedAt: now } }
      );
      return await DepositIntent.find({
        networkKey: 'BEP20',
        status: { $in: ['Active', 'Confirming'] },
        exactAmount: { $gt: 0 },
        createdAt: { $gte: staleCutoff }
      })
        .sort({ createdAt: 1 })
        .lean();
    }

    const list = this.localData.deposit_intents || [];
    let dirty = false;
    for (const i of list) {
      if (i.status === 'Active' && new Date(i.expiresAt).getTime() < now.getTime()) {
        i.status = 'Expired';
        i.updatedAt = now.toISOString();
        dirty = true;
      }
    }
    if (dirty) this.saveLocalFallback(this.localData);
    return list.filter(
      i =>
        i.networkKey === 'BEP20' &&
        ['Active', 'Confirming'].includes(i.status) &&
        Number(i.exactAmount || 0) > 0 &&
        new Date(i.createdAt).getTime() >= staleCutoff.getTime()
    );
  }

  async getLatestUserActiveIntent(userId) {
    if (!userId) return null;
    const now = new Date();
    if (this.isMongoConnected) {
      await DepositIntent.updateMany(
        { userId, status: 'Active', expiresAt: { $lt: now } },
        { $set: { status: 'Expired', updatedAt: now } }
      );
      return await DepositIntent.findOne({
        userId,
        networkKey: 'BEP20',
        status: { $in: ['Active', 'Confirming'] },
        exactAmount: { $gt: 0 }
      })
        .sort({ createdAt: -1 })
        .lean();
    }
    const found = (this.localData.deposit_intents || []).find(
      i =>
        i.userId === userId &&
        i.networkKey === 'BEP20' &&
        Number(i.exactAmount || 0) > 0 &&
        (i.status === 'Confirming' || (i.status === 'Active' && new Date(i.expiresAt).getTime() >= now.getTime()))
    );
    return found || null;
  }

  async updateDepositIntentState(intentId, updates = {}) {
    if (!intentId) return null;
    const allowed = {};
    if (updates.status) allowed.status = updates.status;
    if (updates.matchedTxHash !== undefined) allowed.matchedTxHash = String(updates.matchedTxHash);
    if (updates.confirmations !== undefined) allowed.confirmations = Number(updates.confirmations);
    if (updates.requiredConfirmations !== undefined) allowed.requiredConfirmations = Number(updates.requiredConfirmations);
    if (updates.depositId !== undefined) allowed.depositId = String(updates.depositId);
    if (updates.senderAddress !== undefined) allowed.senderAddress = String(updates.senderAddress);
    allowed.updatedAt = new Date();

    if (this.isMongoConnected) {
      return await DepositIntent.findOneAndUpdate(
        { id: intentId },
        { $set: allowed },
        { returnDocument: 'after' }
      ).lean();
    }
    const found = (this.localData.deposit_intents || []).find(i => i.id === intentId);
    if (!found) return null;
    Object.assign(found, { ...allowed, updatedAt: new Date().toISOString() });
    this.saveLocalFallback(this.localData);
    return found;
  }

  async getDepositIntent(intentId, userId) {
    const cleanId = String(intentId || '').trim();
    if (!cleanId) return null;
    if (this.isMongoConnected) {
      const query = { id: cleanId };
      if (userId) query.userId = userId;
      const doc = await DepositIntent.findOne(query).lean();
      if (doc && doc.status === 'Active' && new Date(doc.expiresAt).getTime() < Date.now()) {
        await DepositIntent.updateOne({ id: cleanId, status: 'Active' }, { $set: { status: 'Expired', updatedAt: new Date() } });
        doc.status = 'Expired';
      }
      return doc;
    }
    const found = (this.localData.deposit_intents || []).find(
      i => i.id === cleanId && (!userId || i.userId === userId)
    );
    if (found && found.status === 'Active' && new Date(found.expiresAt).getTime() < Date.now()) {
      found.status = 'Expired';
      found.updatedAt = new Date().toISOString();
      this.saveLocalFallback(this.localData);
    }
    return found || null;
  }

  async markDepositIntentSubmitted(intentId) {
    if (!intentId) return;
    if (this.isMongoConnected) {
      await DepositIntent.updateOne(
        { id: intentId, status: 'Active' },
        { $set: { status: 'Submitted', updatedAt: new Date() } }
      );
      return;
    }
    const found = (this.localData.deposit_intents || []).find(i => i.id === intentId);
    if (found) {
      found.status = 'Submitted';
      found.updatedAt = new Date().toISOString();
      this.saveLocalFallback(this.localData);
    }
  }

  async getDepositById(depositId) {
    const cleanId = String(depositId || '').trim();
    if (!cleanId) return null;
    if (this.isMongoConnected) {
      return await DepositRequest.findOne({ id: cleanId }).lean();
    }
    return (this.localData.deposit_requests || []).find(d => d.id === cleanId) || null;
  }

  async createDepositRequest({
    userId,
    username,
    intentId = '',
    amount,
    expectedAmount = 0,
    network,
    networkKey = '',
    recipientAddress = '',
    txHash,
    senderAddress = '',
    explorerUrl = '',
    confirmations = 0,
    requiredConfirmations = 30,
    blockNumber = null,
    blockTimestamp = null,
    verificationStatus = 'Pending',
    verificationDetails = '',
    initialStatus = 'Pending',
    autoCredit = false,
    adminNote = ''
  }) {
    this.requirePrimaryDb();
    const cleanTx = String(txHash || '').trim().toLowerCase();
    const numAmt = parseFloat(Number(amount).toFixed(4));
    if (!userId) throw new Error('User authentication required');
    if (isNaN(numAmt) || numAmt < 1 || numAmt > 50000) throw new Error('Deposit amount must be between 1 and 50,000 USDT');
    if (!cleanTx || cleanTx.length < 10) throw new Error('Please enter a valid blockchain Transaction Hash / TxID');

    const finalStatus = autoCredit ? 'Approved' : (['Pending', 'Confirming'].includes(initialStatus) ? initialStatus : 'Pending');
    const depositObj = {
      id: `DEP-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`,
      userId,
      username: username || '',
      intentId: String(intentId || ''),
      amount: numAmt,
      expectedAmount: parseFloat(Number(expectedAmount || numAmt).toFixed(4)),
      network: String(network || 'USDT (BEP20)').trim(),
      networkKey: String(networkKey || 'BEP20').trim(),
      recipientAddress: String(recipientAddress || '').trim(),
      txHash: cleanTx,
      senderAddress: String(senderAddress || '').trim(),
      explorerUrl: String(explorerUrl || '').trim(),
      confirmations: Number(confirmations || 0),
      requiredConfirmations: Number(requiredConfirmations || 30),
      blockNumber: blockNumber != null ? Number(blockNumber) : null,
      blockTimestamp: blockTimestamp ? new Date(blockTimestamp) : null,
      verificationStatus: String(verificationStatus || 'Pending'),
      verificationDetails: String(verificationDetails || ''),
      autoCredited: Boolean(autoCredit),
      status: finalStatus,
      adminNote: String(adminNote || ''),
      createdAt: new Date(),
      updatedAt: new Date()
    };

    const txTitle = autoCredit
      ? `${depositObj.network} Deposit (Auto-Verified)`
      : finalStatus === 'Confirming'
      ? `${depositObj.network} Deposit (Confirming ${depositObj.confirmations}/${depositObj.requiredConfirmations})`
      : `${depositObj.network} Deposit (Pending Verification)`;

    if (this.isMongoConnected) {
      const dup = await DepositRequest.findOne({ txHash: cleanTx }).lean();
      if (dup) throw new Error('This Transaction Hash (TxID) has already been claimed');
      if (intentId) {
        const dupIntent = await DepositRequest.findOne({ intentId: String(intentId) }).lean();
        if (dupIntent) throw new Error('This deposit session already has a claimed transaction');
      }

      const txResult = await this.runWithMongoTransaction(async (session) => {
        const sOpt = session ? { session } : {};
        let createdDocs;
        try {
          createdDocs = await DepositRequest.create([depositObj], sOpt);
        } catch (err) {
          if (err && err.code === 11000) {
            throw new Error('This Transaction Hash (TxID) has already been claimed');
          }
          throw err;
        }
        const created = Array.isArray(createdDocs) ? createdDocs[0] : createdDocs;

        await Transaction.create(
          [
            {
              id: `TX-${depositObj.id}`,
              userId,
              type: 'Credit',
              title: txTitle,
              amount: numAmt,
              currency: 'USDT',
              status: autoCredit ? 'Completed' : 'Pending',
              date: new Date().toLocaleDateString(),
              createdAt: new Date()
            }
          ],
          sOpt
        );

        let updatedUser = null;
        if (autoCredit) {
          const uDoc = await User.findOneAndUpdate(
            { id: userId },
            { $inc: { walletBalance: numAmt }, $set: { updatedAt: new Date() } },
            { returnDocument: 'after', ...sOpt }
          ).lean();
          if (!uDoc) throw new Error('Target customer account not found during credit');
          const rounded = parseFloat(Number(uDoc.walletBalance).toFixed(4));
          if (rounded !== uDoc.walletBalance) {
            await User.updateOne({ id: userId }, { $set: { walletBalance: rounded } }, sOpt);
            uDoc.walletBalance = rounded;
          }
          updatedUser = this.sanitizeUser(uDoc);
        }

        return { deposit: created.toObject(), user: updatedUser };
      });

      await this.logAuditEvent({
        action: autoCredit ? 'DEPOSIT_AUTO_CREDITED' : 'DEPOSIT_SUBMIT',
        category: 'Wallets',
        actor: username || userId,
        details: autoCredit
          ? `Auto-verified & credited +${numAmt} USDT (${depositObj.network}) for ${userId}`
          : `Customer ${userId} submitted ${numAmt} USDT deposit (${depositObj.network}) [${finalStatus}]`,
        metadata: { depositId: depositObj.id, txHash: cleanTx, confirmations, verificationStatus }
      });

      return txResult;
    }

    throw new Error('Primary database required for crypto deposits');
  }

  async updateDepositVerificationState(depositId, fields = {}) {
    const allowedUpdates = {};
    if (fields.confirmations !== undefined) allowedUpdates.confirmations = Number(fields.confirmations);
    if (fields.requiredConfirmations !== undefined) allowedUpdates.requiredConfirmations = Number(fields.requiredConfirmations);
    if (fields.verificationStatus !== undefined) allowedUpdates.verificationStatus = String(fields.verificationStatus);
    if (fields.verificationDetails !== undefined) allowedUpdates.verificationDetails = String(fields.verificationDetails);
    if (fields.status && ['Pending', 'Confirming'].includes(fields.status)) allowedUpdates.status = fields.status;
    if (fields.senderAddress !== undefined && fields.senderAddress) allowedUpdates.senderAddress = String(fields.senderAddress);
    if (fields.blockNumber !== undefined && fields.blockNumber != null) allowedUpdates.blockNumber = Number(fields.blockNumber);
    allowedUpdates.updatedAt = new Date();

    if (this.isMongoConnected) {
      const updated = await DepositRequest.findOneAndUpdate(
        { id: depositId, status: { $in: ['Pending', 'Confirming'] } },
        { $set: allowedUpdates },
        { returnDocument: 'after' }
      ).lean();
      if (updated && updated.status === 'Confirming') {
        await Transaction.updateOne(
          { id: `TX-${updated.id}` },
          { $set: { title: `${updated.network} Deposit (Confirming ${updated.confirmations}/${updated.requiredConfirmations})` } }
        );
      }
      return updated;
    }

    const dep = (this.localData.deposit_requests || []).find(
      d => d.id === depositId && ['Pending', 'Confirming'].includes(d.status)
    );
    if (!dep) return null;
    Object.assign(dep, { ...allowedUpdates, updatedAt: new Date().toISOString() });
    this.saveLocalFallback(this.localData);
    return dep;
  }

  async getDepositRequests({ status, userId, limit = 100 } = {}) {
    if (this.isMongoConnected) {
      const query = {};
      if (status && status !== 'all') query.status = status;
      if (userId) query.userId = userId;
      return await DepositRequest.find(query).sort({ createdAt: -1 }).limit(limit).lean();
    }
    let list = this.localData.deposit_requests || [];
    if (userId) list = list.filter(d => d.userId === userId);
    if (status && status !== 'all') list = list.filter(d => d.status === status);
    return list.slice(0, limit);
  }

  async approveDepositRequest(depositId, adminNote = '', { autoCredited = false, verifiedMeta = null } = {}) {
    this.requirePrimaryDb();
    const extraSet = {};
    if (verifiedMeta) {
      if (verifiedMeta.amount > 0) extraSet.amount = parseFloat(Number(verifiedMeta.amount).toFixed(4));
      if (verifiedMeta.confirmations != null) extraSet.confirmations = Number(verifiedMeta.confirmations);
      if (verifiedMeta.verificationStatus) extraSet.verificationStatus = String(verifiedMeta.verificationStatus);
      if (verifiedMeta.verificationDetails) extraSet.verificationDetails = String(verifiedMeta.verificationDetails);
      if (verifiedMeta.blockNumber != null) extraSet.blockNumber = Number(verifiedMeta.blockNumber);
      if (verifiedMeta.senderAddress) extraSet.senderAddress = String(verifiedMeta.senderAddress);
    }

    const result = await this.runWithMongoTransaction(async (session) => {
      const sOpt = session ? { session } : {};
      const dep = await DepositRequest.findOneAndUpdate(
        { id: depositId, status: { $in: ['Pending', 'Confirming'] } },
        {
          $set: {
            ...extraSet,
            status: 'Approved',
            autoCredited: Boolean(autoCredited),
            adminNote,
            updatedAt: new Date()
          }
        },
        { returnDocument: 'after', ...sOpt }
      ).lean();
      if (!dep) return null;

      await Transaction.updateOne(
        { id: `TX-${dep.id}` },
        {
          $set: {
            amount: dep.amount,
            status: 'Completed',
            title: autoCredited ? `${dep.network} Deposit (Auto-Verified)` : `${dep.network} Deposit Approved`
          }
        },
        sOpt
      );

      const creditAmt = parseFloat(Number(dep.amount).toFixed(4));
      const uDoc = await User.findOneAndUpdate(
        { id: dep.userId },
        { $inc: { walletBalance: creditAmt }, $set: { updatedAt: new Date() } },
        { returnDocument: 'after', ...sOpt }
      ).lean();
      if (!uDoc) throw new Error('Customer account not found while crediting deposit');
      const rounded = parseFloat(Number(uDoc.walletBalance).toFixed(4));
      if (rounded !== uDoc.walletBalance) {
        await User.updateOne({ id: dep.userId }, { $set: { walletBalance: rounded } }, sOpt);
        uDoc.walletBalance = rounded;
      }

      return { deposit: dep, user: this.sanitizeUser(uDoc) };
    });

    if (!result) return null;

    await this.logAuditEvent({
      action: autoCredited ? 'DEPOSIT_AUTO_CREDITED' : 'DEPOSIT_APPROVED',
      category: 'Wallets',
      details: `${autoCredited ? 'Auto-verified' : 'Approved'} deposit ${result.deposit.id}: +${result.deposit.amount} USDT credited to ${result.deposit.userId}`,
      metadata: {
        depositId: result.deposit.id,
        userId: result.deposit.userId,
        amount: result.deposit.amount,
        txHash: result.deposit.txHash
      }
    });
    return result;
  }

  async rejectDepositRequest(depositId, adminNote = 'TxID could not be verified on-chain') {
    this.requirePrimaryDb();
    const dep = await DepositRequest.findOneAndUpdate(
      { id: depositId, status: { $in: ['Pending', 'Confirming'] } },
      { $set: { status: 'Rejected', adminNote, updatedAt: new Date() } },
      { returnDocument: 'after' }
    ).lean();
    if (!dep) return null;
    await Transaction.updateOne(
      { id: `TX-${dep.id}` },
      { $set: { status: 'Failed', title: `${dep.network} Deposit Rejected` } }
    );

    await this.logAuditEvent({
      action: 'DEPOSIT_REJECTED',
      category: 'Wallets',
      details: `Rejected deposit ${dep.id} (${dep.amount} USDT) for ${dep.userId}: ${adminNote}`,
      metadata: { depositId: dep.id, userId: dep.userId }
    });
    return dep;
  }

  // ==================== SUPPORT TICKETS & CONTACT MESSAGES ====================
  async createTicket({ userId = null, name = '', email = '', subject, category = 'General Inquiry', message }) {
    const cleanSubject = sanitizeText(subject, { maxLen: 140 });
    const cleanMsg = sanitizeText(message, { maxLen: 2000, allowNewlines: true });
    if (!cleanSubject || !cleanMsg) throw new Error('Subject and message are required');

    const ticket = {
      id: `TKT-${Math.floor(10000 + Math.random() * 90000)}`,
      userId,
      name: sanitizeText(name, { maxLen: 80 }),
      email: sanitizeText(email, { maxLen: 120 }).toLowerCase(),
      subject: cleanSubject,
      category: sanitizeText(category || 'General Inquiry', { maxLen: 60 }) || 'General Inquiry',
      message: cleanMsg,
      status: 'Open',
      adminReply: '',
      createdAt: new Date(),
      updatedAt: new Date()
    };

    if (this.isMongoConnected) {
      const created = await SupportTicket.create(ticket);
      return created.toObject();
    }
    if (!this.localData.support_tickets) this.localData.support_tickets = [];
    this.localData.support_tickets.unshift({ ...ticket, createdAt: ticket.createdAt.toISOString(), updatedAt: ticket.updatedAt.toISOString() });
    this.saveLocalFallback(this.localData);
    return ticket;
  }

  async getTickets({ userId = null, status = 'all', limit = 100 } = {}) {
    if (this.isMongoConnected) {
      const query = {};
      if (userId) query.userId = userId;
      if (status && status !== 'all') query.status = status;
      return await SupportTicket.find(query).sort({ createdAt: -1 }).limit(limit).lean();
    }
    let list = this.localData.support_tickets || [];
    if (userId) list = list.filter(t => t.userId === userId);
    if (status && status !== 'all') list = list.filter(t => t.status === status);
    return list.slice(0, limit);
  }

  async replyTicket(ticketId, adminReply, status = 'Resolved') {
    const cleanReply = String(adminReply || '').trim();
    if (this.isMongoConnected) {
      const updated = await SupportTicket.findOneAndUpdate(
        { id: ticketId },
        { $set: { adminReply: cleanReply, status, updatedAt: new Date() } },
        { returnDocument: 'after' }
      ).lean();
      if (updated) {
        await this.logAuditEvent({
          action: 'TICKET_REPLY',
          category: 'Users',
          details: `Replied to support ticket ${ticketId} (${status})`,
          metadata: { ticketId, status }
        });
      }
      return updated;
    }
    const t = (this.localData.support_tickets || []).find(x => x.id === ticketId);
    if (t) {
      t.adminReply = cleanReply;
      t.status = status;
      t.updatedAt = new Date().toISOString();
      this.saveLocalFallback(this.localData);
    }
    return t || null;
  }

  // ==================== RESELLER / DEVELOPER API KEYS ====================
  _sanitizeApiKey(doc, { includeRawKey = false } = {}) {
    if (!doc) return null;
    const obj = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
    delete obj.keyHash;
    if (!includeRawKey) {
      delete obj.rawKey;
    }
    delete obj._id;
    delete obj.__v;
    return obj;
  }

  async createUserApiKey(userId, { label = 'Default API Key', allowedIps = [], webhookUrl = '' } = {}) {
    if (!userId) throw new Error('User ID is required');
    const existing = await this.listUserApiKeys(userId);
    if (existing.length >= 5) {
      throw new Error('Maximum of 5 API keys allowed per account. Revoke an unused key first.');
    }

    const rawKey = `tz_live_${crypto.randomBytes(20).toString('hex')}`;
    const keyHash = hashApiKey(rawKey);
    const keyPrefix = `${rawKey.slice(0, 14)}...${rawKey.slice(-6)}`;
    const webhookSecret = `whsec_${crypto.randomBytes(16).toString('hex')}`;
    const doc = {
      id: `KEY-${crypto.randomBytes(5).toString('hex').toUpperCase()}`,
      userId,
      label: sanitizeText(label || 'Default API Key', { maxLen: 60 }) || 'Default API Key',
      keyHash,
      keyPrefix,
      rawKey,
      isActive: true,
      allowedIps: normalizeAllowedIps(allowedIps),
      webhookUrl: String(webhookUrl || '').trim().slice(0, 400),
      webhookSecret,
      requestCount: 0,
      lastUsedAt: null,
      lastIp: '',
      createdAt: new Date(),
      updatedAt: new Date()
    };

    if (this.isMongoConnected) {
      const created = await ApiKey.create(doc);
      return { apiKey: rawKey, keyMeta: this._sanitizeApiKey(created, { includeRawKey: true }) };
    }
    if (!this.localData.api_keys) this.localData.api_keys = [];
    this.localData.api_keys.unshift({
      ...doc,
      createdAt: doc.createdAt.toISOString(),
      updatedAt: doc.updatedAt.toISOString()
    });
    this.saveLocalFallback(this.localData);
    return { apiKey: rawKey, keyMeta: this._sanitizeApiKey(doc, { includeRawKey: true }) };
  }

  async listUserApiKeys(userId) {
    if (!userId) return [];
    if (this.isMongoConnected) {
      try {
        const list = await ApiKey.find({ userId }).sort({ createdAt: -1 }).lean();
        return list.map(k => this._sanitizeApiKey(k, { includeRawKey: true }));
      } catch (e) {
        console.error('[MongoDB] listUserApiKeys error:', e.message);
      }
    }
    return (this.localData.api_keys || [])
      .filter(k => k.userId === userId)
      .map(k => this._sanitizeApiKey(k, { includeRawKey: true }));
  }

  async listAllApiKeys() {
    if (this.isMongoConnected) {
      try {
        const list = await ApiKey.find({}).sort({ createdAt: -1 }).lean();
        return list.map(k => this._sanitizeApiKey(k));
      } catch (e) {
        console.error('[MongoDB] listAllApiKeys error:', e.message);
      }
    }
    return (this.localData.api_keys || []).map(k => this._sanitizeApiKey(k));
  }

  async updateUserApiKey(keyId, ownerUserId = null, patch = {}) {
    if (!keyId) return null;
    const updates = { updatedAt: new Date() };
    let newRawKey = null;

    if (patch.label !== undefined) {
      updates.label = sanitizeText(patch.label || 'API Key', { maxLen: 60 }) || 'API Key';
    }
    if (patch.isActive !== undefined) {
      updates.isActive = Boolean(patch.isActive);
    }
    if (patch.allowedIps !== undefined) {
      updates.allowedIps = normalizeAllowedIps(patch.allowedIps);
    }
    if (patch.webhookUrl !== undefined) {
      updates.webhookUrl = String(patch.webhookUrl || '').trim().slice(0, 400);
    }
    if (patch.regenerateKey) {
      newRawKey = `tz_live_${crypto.randomBytes(20).toString('hex')}`;
      updates.keyHash = hashApiKey(newRawKey);
      updates.keyPrefix = `${newRawKey.slice(0, 14)}...${newRawKey.slice(-6)}`;
      updates.rawKey = newRawKey;
    }
    if (patch.regenerateWebhookSecret) {
      updates.webhookSecret = `whsec_${crypto.randomBytes(16).toString('hex')}`;
    }

    const includeRawKey = Boolean(ownerUserId);
    if (this.isMongoConnected) {
      try {
        const query = ownerUserId ? { id: keyId, userId: ownerUserId } : { id: keyId };
        const updated = await ApiKey.findOneAndUpdate(
          query,
          { $set: updates },
          { returnDocument: 'after' }
        ).lean();
        if (!updated) return null;
        return { keyMeta: this._sanitizeApiKey(updated, { includeRawKey }), apiKey: newRawKey };
      } catch (e) {
        console.error('[MongoDB] updateUserApiKey error:', e.message);
      }
    }

    const list = this.localData.api_keys || [];
    const idx = list.findIndex(k => k.id === keyId && (!ownerUserId || k.userId === ownerUserId));
    if (idx === -1) return null;
    list[idx] = { ...list[idx], ...updates, updatedAt: new Date().toISOString() };
    this.saveLocalFallback(this.localData);
    return { keyMeta: this._sanitizeApiKey(list[idx], { includeRawKey }), apiKey: newRawKey };
  }

  async revokeUserApiKey(keyId, ownerUserId = null) {
    if (!keyId) return false;
    if (this.isMongoConnected) {
      try {
        const query = ownerUserId ? { id: keyId, userId: ownerUserId } : { id: keyId };
        const res = await ApiKey.deleteOne(query);
        return Boolean(res && res.deletedCount > 0);
      } catch (e) {
        console.error('[MongoDB] revokeUserApiKey error:', e.message);
      }
    }
    const before = (this.localData.api_keys || []).length;
    this.localData.api_keys = (this.localData.api_keys || []).filter(
      k => !(k.id === keyId && (!ownerUserId || k.userId === ownerUserId))
    );
    const removed = this.localData.api_keys.length < before;
    if (removed) this.saveLocalFallback(this.localData);
    return removed;
  }

  async findApiKeyByRawKey(rawKey) {
    const clean = String(rawKey || '').trim();
    if (!clean.startsWith('tz_live_')) return null;
    const keyHash = hashApiKey(clean);
    if (this.isMongoConnected) {
      try {
        const doc = await ApiKey.findOne({ keyHash }).lean();
        if (doc) return doc;
      } catch (e) {
        console.error('[MongoDB] findApiKeyByRawKey error:', e.message);
      }
    }
    return (this.localData.api_keys || []).find(k => k.keyHash === keyHash) || null;
  }

  async touchApiKeyUsage(keyId, ip = '') {
    if (!keyId) return;
    const now = new Date();
    if (this.isMongoConnected) {
      ApiKey.updateOne(
        { id: keyId },
        { $set: { lastUsedAt: now, lastIp: String(ip || '').slice(0, 64) }, $inc: { requestCount: 1 } }
      ).catch(() => {});
      return;
    }
    const hit = (this.localData.api_keys || []).find(k => k.id === keyId);
    if (hit) {
      hit.lastUsedAt = now.toISOString();
      hit.lastIp = String(ip || '').slice(0, 64);
      hit.requestCount = (Number(hit.requestCount) || 0) + 1;
      this.saveLocalFallback(this.localData);
    }
  }
}

function hashApiKey(rawKey) {
  return crypto.createHash('sha256').update(String(rawKey || '')).digest('hex');
}

function normalizeAllowedIps(input) {
  const arr = Array.isArray(input)
    ? input
    : String(input || '').split(/[\s,;]+/);
  const cleaned = arr
    .map(ip => String(ip || '').trim().replace(/^::ffff:/i, ''))
    .filter(ip => Boolean(ip) && /^[0-9a-fA-F.:/]{3,45}$/.test(ip));
  return Array.from(new Set(cleaned)).slice(0, 20);
}

function normalizeRawRate(val, fallback = 0.99) {
  const num = Number(val);
  if (Number.isFinite(num) && num > 0) {
    return Math.max(0.0001, Number(num.toFixed(4)));
  }
  if (fallback === 0) return 0;
  const fb = Number(fallback);
  return (Number.isFinite(fb) && fb > 0) ? Math.max(0.0001, Number(fb.toFixed(4))) : 0.99;
}

/**
 * Normalizes unit Smile Coin rate (USDT per 1 SC) to 6 decimal places without
 * coercing 0 into a positive default fallback.
 */
function normalizeSmileRate(val) {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.max(0.000001, Number(num.toFixed(6)));
}

function computeRetailFromRaw(rawPrice, profitPercent = 0) {
  const raw = normalizeRawRate(rawPrice, 0.99);
  const margin = Number.isFinite(Number(profitPercent)) ? Number(profitPercent) : 0;
  const exact = Number((raw * (1 + margin / 100)).toFixed(6));
  const cents = Math.floor(Number((exact * 100).toFixed(6)));
  return Math.max(0.01, Number((cents / 100).toFixed(2)));
}

function resolvePackageRawPrice(p) {
  if (!p) return 0.99;
  if (p.rawPrice !== undefined && p.rawPrice !== null && Number(p.rawPrice) > 0) {
    return normalizeRawRate(p.rawPrice);
  }
  if (p.basePrice !== undefined && p.basePrice !== null && Number(p.basePrice) > 0) {
    return normalizeRawRate(p.basePrice);
  }
  return normalizeRawRate(p.price, 0.99);
}

// Wholesale denomination matching utility
function findWholesaleMatch(p, wholesalePricelist) {
  if (!wholesalePricelist || typeof wholesalePricelist !== 'object') return null;

  const IGNORED_KEYS = new Set(['code', 'status', 'message', 'error', 'detail', 'success']);
  const toValidPrice = (k, v) => {
    if (IGNORED_KEYS.has(String(k).trim().toLowerCase())) return null;
    const n = Number(v);
    return (Number.isFinite(n) && n > 0) ? n : null;
  };

  const denom = p.denom ? String(p.denom).trim() : '';
  const amountStr = p.amount !== undefined && p.amount !== null ? String(p.amount).trim() : '';
  const name = p.name ? String(p.name).trim() : '';

  // 1. Direct match on denom, amount, or name
  for (const key of [denom, amountStr, name]) {
    if (key && wholesalePricelist[key] !== undefined) {
      const val = toValidPrice(key, wholesalePricelist[key]);
      if (val !== null) return { key, basePrice: val, rawPrice: val };
    }
  }

  // 2. Case-insensitive lookup
  const denomLower = denom.toLowerCase();
  const nameLower = name.toLowerCase();
  const entries = Object.entries(wholesalePricelist);

  for (const [key, rawVal] of entries) {
    const val = toValidPrice(key, rawVal);
    if (val === null) continue;
    const keyTrim = String(key).trim();
    const keyLower = keyTrim.toLowerCase();
    if (keyLower === denomLower || keyLower === nameLower || (amountStr && keyLower === amountStr.toLowerCase())) {
      return { key: keyTrim, basePrice: val, rawPrice: val };
    }
  }

  // 3. Substring / digits match (e.g. key "300 Robux" vs amount "300", or key "60" vs "60 UC")
  for (const [key, rawVal] of entries) {
    const val = toValidPrice(key, rawVal);
    if (val === null) continue;
    const keyTrim = String(key).trim();
    const keyLower = keyTrim.toLowerCase();
    if (amountStr && (keyLower.startsWith(amountStr + ' ') || keyLower.startsWith(amountStr + 'x') || keyLower === amountStr)) {
      return { key: keyTrim, basePrice: val, rawPrice: val };
    }
    if (denomLower && (keyLower.startsWith(denomLower + ' ') || denomLower.startsWith(keyLower + ' '))) {
      return { key: keyTrim, basePrice: val, rawPrice: val };
    }
  }

  return null;
}

const db = new DatabaseManager();
db.findWholesaleMatch = findWholesaleMatch;
db.normalizeRawRate = normalizeRawRate;
db.normalizeSmileRate = normalizeSmileRate;
db.computeRetailFromRaw = computeRetailFromRaw;
db.resolvePackageRawPrice = resolvePackageRawPrice;
db.hashSecret = hashSecret;
db.verifySecret = verifySecret;
db.escapeRegex = escapeRegex;
db.sanitizeText = sanitizeText;

module.exports = db;
