const crypto = require('crypto');

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const TRANSFER_EVENT_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const ZERO_EVM_ADDRESS = '0x0000000000000000000000000000000000000000';

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest();
}

function decodeBase58(str) {
  if (typeof str !== 'string' || !str.length) return null;
  const bytes = [0];
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    const value = BASE58_ALPHABET.indexOf(ch);
    if (value < 0) return null;
    for (let j = 0; j < bytes.length; j++) {
      bytes[j] *= 58;
    }
    bytes[0] += value;
    let carry = 0;
    for (let j = 0; j < bytes.length; j++) {
      bytes[j] += carry;
      carry = bytes[j] >> 8;
      bytes[j] &= 0xff;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  for (let i = 0; i < str.length && str[i] === '1'; i++) {
    bytes.push(0);
  }
  return Buffer.from(bytes.reverse());
}

function encodeBase58Check(payloadBuf) {
  const checksum = sha256(sha256(payloadBuf)).subarray(0, 4);
  const combined = Buffer.concat([payloadBuf, checksum]);
  const digits = [0];
  for (let i = 0; i < combined.length; i++) {
    for (let j = 0; j < digits.length; j++) {
      digits[j] <<= 8;
    }
    digits[0] += combined[i];
    let carry = 0;
    for (let j = 0; j < digits.length; j++) {
      digits[j] += carry;
      carry = (digits[j] / 58) | 0;
      digits[j] %= 58;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let res = '';
  for (let i = 0; i < combined.length && combined[i] === 0; i++) {
    res += '1';
  }
  for (let i = digits.length - 1; i >= 0; i--) {
    res += BASE58_ALPHABET[digits[i]];
  }
  return res;
}

function tronBase58ToHex41(address) {
  const clean = String(address || '').trim();
  if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(clean)) return null;
  const raw = decodeBase58(clean);
  if (!raw || raw.length !== 25) return null;
  const payload = raw.subarray(0, 21);
  const checksum = raw.subarray(21, 25);
  const expectedChecksum = sha256(sha256(payload)).subarray(0, 4);
  if (!checksum.equals(expectedChecksum)) return null;
  if (payload[0] !== 0x41) return null;
  return payload.toString('hex').toLowerCase();
}

function tronHex41ToBase58(hexStr) {
  let clean = String(hexStr || '').trim().toLowerCase().replace(/^0x/, '');
  if (clean.length === 40) clean = `41${clean}`;
  if (!/^41[0-9a-f]{40}$/.test(clean)) return null;
  return encodeBase58Check(Buffer.from(clean, 'hex'));
}

const NETWORK_CONFIGS = {
  TRC20: {
    key: 'TRC20',
    settingField: 'trc20',
    label: 'USDT (TRC20)',
    chainName: 'TRON Mainnet',
    tokenSymbol: 'USDT',
    tokenContractDisplay: 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t',
    tokenContractHex41: '41a614f803b6fd780986a42c78ec9c7f77e6ded13c',
    decimals: 6,
    minConfirmations: 19,
    explorerTxBase: 'https://tronscan.org/#/transaction/',
  },
  BEP20: {
    key: 'BEP20',
    settingField: 'bep20',
    label: 'USDT (BEP20)',
    chainName: 'BNB Smart Chain',
    tokenSymbol: 'USDT',
    tokenContractDisplay: '0x55d398326f99059ff775485246999027b3197955',
    decimals: 18,
    minConfirmations: 30,
    explorerTxBase: 'https://bscscan.com/tx/',
    rpcUrls: [
      process.env.BSC_RPC_URL,
      'https://bsc-rpc.publicnode.com',
      'https://bsc.drpc.org',
      'https://1rpc.io/bnb',
      'https://bsc-dataseed.binance.org',
      'https://bsc-dataseed1.defibit.io',
      'https://bsc-dataseed1.ninicoin.io',
    ].filter(Boolean),
  },
  POLYGON: {
    key: 'POLYGON',
    settingField: 'polygon',
    label: 'USDT (Polygon)',
    chainName: 'Polygon PoS',
    tokenSymbol: 'USDT',
    tokenContractDisplay: '0xc2132d05d31c914a87c6611c10748aeb04b58e8f',
    decimals: 6,
    minConfirmations: 30,
    explorerTxBase: 'https://polygonscan.com/tx/',
    rpcUrls: [
      process.env.POLYGON_RPC_URL,
      'https://polygon-bor-rpc.publicnode.com',
      'https://polygon-rpc.com',
      'https://1rpc.io/matic',
    ].filter(Boolean),
  },
};

function normalizeNetworkKey(networkInput) {
  const s = String(networkInput || '').trim().toUpperCase();
  if (s === 'TRC20' || s.includes('TRC20') || s.includes('TRON')) return 'TRC20';
  if (s === 'BEP20' || s.includes('BEP20') || s.includes('BSC') || s.includes('BNB')) return 'BEP20';
  if (s === 'POLYGON' || s.includes('POLYGON') || s.includes('MATIC')) return 'POLYGON';
  return null;
}

function validateWalletAddress(networkInput, address) {
  const netKey = normalizeNetworkKey(networkInput);
  const clean = String(address || '').trim();
  if (!netKey) return { valid: false, error: 'Unsupported blockchain network' };
  if (!clean) return { valid: false, error: 'Wallet address cannot be empty' };

  if (netKey === 'TRC20') {
    const hex41 = tronBase58ToHex41(clean);
    if (!hex41) {
      return { valid: false, error: 'Invalid TRON TRC20 address (must start with T and pass Base58Check checksum)' };
    }
    return { valid: true, normalized: clean, hex41 };
  }

  if (!/^0x[0-9a-fA-F]{40}$/.test(clean) || clean.toLowerCase() === ZERO_EVM_ADDRESS) {
    return { valid: false, error: `Invalid ${NETWORK_CONFIGS[netKey].label} EVM address (must be 0x followed by 40 hex chars)` };
  }
  return { valid: true, normalized: clean };
}

function normalizeTxHash(networkInput, rawInput) {
  const netKey = normalizeNetworkKey(networkInput);
  const raw = String(rawInput || '').trim();
  if (!netKey || !raw) return { valid: false, error: 'Transaction hash is required' };

  // Extract 64-hex hash if the customer pasted an explorer URL
  const match = raw.match(/(?:0x)?([0-9a-fA-F]{64})(?:[/?#&]|$)/);
  if (!match) {
    return {
      valid: false,
      error: `Invalid ${NETWORK_CONFIGS[netKey].label} transaction hash (expected 64 hexadecimal characters)`,
    };
  }
  const hex64 = match[1].toLowerCase();
  if (netKey === 'TRC20') {
    return { valid: true, txHash: hex64, explorerUrl: `${NETWORK_CONFIGS.TRC20.explorerTxBase}${hex64}` };
  }
  const prefixed = `0x${hex64}`;
  return { valid: true, txHash: prefixed, explorerUrl: `${NETWORK_CONFIGS[netKey].explorerTxBase}${prefixed}` };
}

function rawUnitsToUsdt4Floor(rawBigInt, decimals) {
  if (rawBigInt <= 0n) return 0;
  const divisor = 10n ** BigInt(Math.max(0, decimals - 4));
  const units4 = rawBigInt / divisor;
  return Number(units4) / 10000;
}

function rawUnitsToUsdtCentsFloor(rawBigInt, decimals) {
  if (rawBigInt <= 0n) return 0;
  const divisor = 10n ** BigInt(Math.max(0, decimals - 2));
  const cents = rawBigInt / divisor;
  return Number(cents) / 100;
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 8500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from ${new URL(url).hostname}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function callEvmRpcWithSource(rpcUrls, method, params = []) {
  let lastErr = null;
  for (const rpcUrl of rpcUrls) {
    try {
      const payload = await fetchJsonWithTimeout(
        rpcUrl,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        },
        7500
      );
      if (payload?.error) {
        lastErr = new Error(payload.error.message || 'RPC returned error');
        continue;
      }
      return { result: payload?.result ?? null, rpcUrl };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('All EVM RPC endpoints unavailable');
}

async function callEvmRpc(rpcUrls, method, params = []) {
  const res = await callEvmRpcWithSource(rpcUrls, method, params);
  return res.result;
}

async function verifyTronTrc20Tx({ txHash, expectedRecipient, intentCreatedAtMs, expectedSender }) {
  const cfg = NETWORK_CONFIGS.TRC20;
  const recipientHex41 = tronBase58ToHex41(expectedRecipient);
  if (!recipientHex41) {
    return { verdict: 'REJECTED', reason: 'Merchant TRC20 deposit address is invalid or unconfigured.' };
  }
  const recipientNo41 = recipientHex41.slice(2);
  const baseUrl = (process.env.TRONGRID_BASE_URL || 'https://api.trongrid.io').replace(/\/$/, '');
  const headers = { 'Content-Type': 'application/json' };
  if (process.env.TRONGRID_API_KEY) {
    headers['TRON-PRO-API-KEY'] = process.env.TRONGRID_API_KEY;
  }

  let txById, txInfo, nowBlock;
  try {
    [txById, txInfo, nowBlock] = await Promise.all([
      fetchJsonWithTimeout(`${baseUrl}/wallet/gettransactionbyid`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ value: txHash }),
      }),
      fetchJsonWithTimeout(`${baseUrl}/wallet/gettransactioninfobyid`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ value: txHash }),
      }),
      fetchJsonWithTimeout(`${baseUrl}/wallet/getnowblock`, {
        method: 'POST',
        headers,
        body: '{}',
      }),
    ]);
  } catch (err) {
    return {
      verdict: 'EXPLORER_UNAVAILABLE',
      reason: `TRON explorer check failed temporarily (${err.message}).`,
    };
  }

  if (!txById?.txID || !txInfo?.blockNumber) {
    return {
      verdict: 'NOT_FOUND_OR_UNMINED',
      reason: 'Transaction was not found in a confirmed TRON block yet. Wait 15 seconds after sending and click Verify again.',
    };
  }

  const contractRet = txById?.ret?.[0]?.contractRet || txInfo?.receipt?.result;
  if (contractRet && contractRet !== 'SUCCESS') {
    return {
      verdict: 'REJECTED',
      reason: `TRON transaction failed on-chain (${contractRet}).`,
    };
  }

  const blockMs = Number(txInfo.blockTimeStamp || 0);
  if (intentCreatedAtMs && blockMs > 0 && blockMs < intentCreatedAtMs - 120_000) {
    return {
      verdict: 'REJECTED',
      reason: 'Security check failed: this transaction occurred before your deposit session started.',
    };
  }

  const latestBlock = Number(nowBlock?.block_header?.raw_data?.number || txInfo.blockNumber);
  const confirmations = Math.max(1, latestBlock - Number(txInfo.blockNumber) + 1);

  const transferTopicNo0x = TRANSFER_EVENT_TOPIC.slice(2);
  let totalRaw = 0n;
  let observedSenderBase58 = '';

  const logs = Array.isArray(txInfo.log) ? txInfo.log : [];
  for (const log of logs) {
    let contractHex = String(log.address || '').toLowerCase().replace(/^0x/, '');
    if (contractHex.length === 40) contractHex = `41${contractHex}`;
    if (contractHex !== cfg.tokenContractHex41) continue;

    const topics = Array.isArray(log.topics) ? log.topics.map(t => String(t).toLowerCase().replace(/^0x/, '')) : [];
    if (topics.length < 3 || topics[0] !== transferTopicNo0x) continue;

    const toTopic40 = topics[2].slice(-40);
    if (toTopic40 !== recipientNo41) continue;

    const rawHex = String(log.data || '0').replace(/^0x/, '') || '0';
    totalRaw += BigInt(`0x${rawHex}`);
    if (!observedSenderBase58 && topics[1]) {
      observedSenderBase58 = tronHex41ToBase58(`41${topics[1].slice(-40)}`) || '';
    }
  }

  const receivedAmount = rawUnitsToUsdt4Floor(totalRaw, cfg.decimals);
  if (totalRaw <= 0n || receivedAmount <= 0) {
    return {
      verdict: 'REJECTED',
      reason: `No official USDT (TRC20) transfer to ${expectedRecipient} was found in this transaction.`,
    };
  }

  if (expectedSender && observedSenderBase58 && expectedSender.trim() !== observedSenderBase58) {
    return {
      verdict: 'REJECTED',
      reason: `Sender address mismatch: expected ${expectedSender.trim()}, observed ${observedSenderBase58}.`,
    };
  }

  if (confirmations < cfg.minConfirmations) {
    return {
      verdict: 'PENDING_CONFIRMATIONS',
      receivedAmount,
      confirmations,
      requiredConfirmations: cfg.minConfirmations,
      blockNumber: Number(txInfo.blockNumber),
      blockTimestamp: blockMs || null,
      senderAddress: observedSenderBase58,
      reason: `Waiting for TRON finality (${confirmations}/${cfg.minConfirmations} confirmations).`,
    };
  }

  return {
    verdict: 'VERIFIED_CONFIRMED',
    receivedAmount,
    confirmations,
    requiredConfirmations: cfg.minConfirmations,
    blockNumber: Number(txInfo.blockNumber),
    blockTimestamp: blockMs || null,
    senderAddress: observedSenderBase58,
    reason: `Verified on TRON (${confirmations} confirmations).`,
  };
}

async function verifyEvmUsdtTx({ networkKey, txHash, expectedRecipient, intentCreatedAtMs, expectedSender }) {
  const cfg = NETWORK_CONFIGS[networkKey];
  const addrCheck = validateWalletAddress(networkKey, expectedRecipient);
  if (!addrCheck.valid) {
    return { verdict: 'REJECTED', reason: `Merchant ${cfg.label} address is invalid or unconfigured.` };
  }
  const expectedLower = addrCheck.normalized.toLowerCase();

  let receipt, latestBlockHex, block;
  try {
    [receipt, latestBlockHex] = await Promise.all([
      callEvmRpc(cfg.rpcUrls, 'eth_getTransactionReceipt', [txHash]),
      callEvmRpc(cfg.rpcUrls, 'eth_blockNumber', []),
    ]);
    if (receipt?.blockNumber) {
      block = await callEvmRpc(cfg.rpcUrls, 'eth_getBlockByNumber', [receipt.blockNumber, false]);
    }
  } catch (err) {
    return {
      verdict: 'EXPLORER_UNAVAILABLE',
      reason: `${cfg.chainName} RPC check failed temporarily (${err.message}).`,
    };
  }

  if (!receipt || !receipt.blockNumber) {
    return {
      verdict: 'NOT_FOUND_OR_UNMINED',
      reason: `Transaction is not yet mined on ${cfg.chainName}. Wait 10 seconds after sending and click Verify again.`,
    };
  }

  if (String(receipt.status || '').toLowerCase() !== '0x1') {
    return {
      verdict: 'REJECTED',
      reason: `Transaction reverted/failed on ${cfg.chainName}.`,
    };
  }

  const blockNum = parseInt(receipt.blockNumber, 16);
  const latestBlock = parseInt(latestBlockHex || receipt.blockNumber, 16);
  const confirmations = Math.max(1, latestBlock - blockNum + 1);
  const blockMs = block?.timestamp ? parseInt(block.timestamp, 16) * 1000 : 0;

  if (intentCreatedAtMs && blockMs > 0 && blockMs < intentCreatedAtMs - 120_000) {
    return {
      verdict: 'REJECTED',
      reason: 'Security check failed: this transaction occurred before your deposit session started.',
    };
  }

  let totalRaw = 0n;
  let observedSender = '';
  const logs = Array.isArray(receipt.logs) ? receipt.logs : [];
  for (const log of logs) {
    if (String(log.address || '').toLowerCase() !== cfg.tokenContractDisplay.toLowerCase()) continue;
    const topics = Array.isArray(log.topics) ? log.topics.map(t => String(t).toLowerCase()) : [];
    if (topics.length < 3 || topics[0] !== TRANSFER_EVENT_TOPIC) continue;
    const toAddr = `0x${topics[2].slice(-40)}`;
    if (toAddr !== expectedLower) continue;

    const rawHex = String(log.data || '0x0');
    totalRaw += BigInt(rawHex === '0x' ? '0x0' : rawHex);
    if (!observedSender && topics[1]) {
      observedSender = `0x${topics[1].slice(-40)}`;
    }
  }

  const receivedAmount = rawUnitsToUsdt4Floor(totalRaw, cfg.decimals);
  if (totalRaw <= 0n || receivedAmount <= 0) {
    return {
      verdict: 'REJECTED',
      reason: `No official ${cfg.label} transfer to ${expectedRecipient} was found in this transaction.`,
    };
  }

  if (expectedSender && observedSender && expectedSender.trim().toLowerCase() !== observedSender.toLowerCase()) {
    return {
      verdict: 'REJECTED',
      reason: `Sender address mismatch: expected ${expectedSender.trim()}, observed ${observedSender}.`,
    };
  }

  if (confirmations < cfg.minConfirmations) {
    return {
      verdict: 'PENDING_CONFIRMATIONS',
      receivedAmount,
      confirmations,
      requiredConfirmations: cfg.minConfirmations,
      blockNumber: blockNum,
      blockTimestamp: blockMs || null,
      senderAddress: observedSender,
      reason: `Waiting for ${cfg.chainName} finality (${confirmations}/${cfg.minConfirmations} confirmations).`,
    };
  }

  return {
    verdict: 'VERIFIED_CONFIRMED',
    receivedAmount,
    confirmations,
    requiredConfirmations: cfg.minConfirmations,
    blockNumber: blockNum,
    blockTimestamp: blockMs || null,
    senderAddress: observedSender,
    reason: `Verified on ${cfg.chainName} (${confirmations} confirmations).`,
  };
}

async function verifyCryptoDepositOnChain({ network, txHash, expectedRecipient, intentCreatedAtMs, expectedSender }) {
  const netKey = normalizeNetworkKey(network);
  if (!netKey) {
    return { verdict: 'REJECTED', reason: 'Unsupported crypto network' };
  }
  const normTx = normalizeTxHash(netKey, txHash);
  if (!normTx.valid) {
    return { verdict: 'REJECTED', reason: normTx.error };
  }

  const res =
    netKey === 'TRC20'
      ? await verifyTronTrc20Tx({
          txHash: normTx.txHash,
          expectedRecipient,
          intentCreatedAtMs,
          expectedSender,
        })
      : await verifyEvmUsdtTx({
          networkKey: netKey,
          txHash: normTx.txHash,
          expectedRecipient,
          intentCreatedAtMs,
          expectedSender,
        });

  return {
    ...res,
    networkKey: netKey,
    networkLabel: NETWORK_CONFIGS[netKey].label,
    txHash: normTx.txHash,
    explorerUrl: normTx.explorerUrl,
  };
}

async function getLatestBep20BlockNumber() {
  const cfg = NETWORK_CONFIGS.BEP20;
  const hexBlock = await callEvmRpc(cfg.rpcUrls, 'eth_blockNumber', []);
  return parseInt(hexBlock || '0x0', 16) || 0;
}

/**
 * Scans official BSC-USD (USDT BEP20) Transfer logs sent directly to `expectedRecipient`.
 * Supports any sender address (Binance, Bybit, OKX, MetaMask, Trust Wallet) without needing a TxHash.
 */
async function scanIncomingBep20Transfers({ expectedRecipient, fromBlock = 0, toBlock = null }) {
  const cfg = NETWORK_CONFIGS.BEP20;
  const addrCheck = validateWalletAddress('BEP20', expectedRecipient);
  if (!addrCheck.valid) {
    throw new Error(`Invalid merchant BEP20 address: ${addrCheck.error}`);
  }

  const latestBlock = toBlock != null ? Number(toBlock) : await getLatestBep20BlockNumber();
  if (!latestBlock || latestBlock <= 0) {
    throw new Error('Could not read latest BNB Smart Chain block number');
  }

  const minFloorBlock = Math.max(1, latestBlock - 2700);
  const startBlock = fromBlock > 0 ? Math.max(Number(fromBlock), minFloorBlock) : Math.max(1, latestBlock - 900);
  const paddedToTopic = `0x${'0'.repeat(24)}${addrCheck.normalized.slice(2).toLowerCase()}`;

  const rawLogs = [];
  const tryFetchRange = async (fromB, toB, chunkSize) => {
    const out = [];
    for (let b = fromB; b <= toB; b += chunkSize) {
      const endB = Math.min(toB, b + chunkSize - 1);
      const logs = await callEvmRpc(cfg.rpcUrls, 'eth_getLogs', [
        {
          fromBlock: `0x${b.toString(16)}`,
          toBlock: `0x${endB.toString(16)}`,
          address: cfg.tokenContractDisplay,
          topics: [TRANSFER_EVENT_TOPIC, null, paddedToTopic],
        },
      ]);
      if (Array.isArray(logs) && logs.length > 0) {
        out.push(...logs);
      }
    }
    return out;
  };

  try {
    rawLogs.push(...(await tryFetchRange(startBlock, latestBlock, 450)));
  } catch (err) {
    // Some fallback free BSC RPCs cap getLogs ranges at 50-100 blocks; adapt cleanly
    rawLogs.push(...(await tryFetchRange(startBlock, latestBlock, 45)));
  }

  if (rawLogs.length === 0) {
    return { latestBlock, transfers: [] };
  }

  // Group Transfer logs by transactionHash (protects against split transfers & gives exact per-TX sum)
  const byTxHash = new Map();
  for (const log of rawLogs) {
    if (!log || log.removed) continue;
    const txHash = String(log.transactionHash || '').toLowerCase();
    if (!/^0x[0-9a-f]{64}$/.test(txHash)) continue;
    const valHex = String(log.data || '0x0');
    const valBig = BigInt(valHex === '0x' ? '0x0' : valHex);
    if (valBig <= 0n) continue;

    const fromTopic = Array.isArray(log.topics) && log.topics[1] ? `0x${String(log.topics[1]).slice(-40).toLowerCase()}` : '';
    const existing = byTxHash.get(txHash);
    if (existing) {
      existing.rawUnits += valBig;
    } else {
      byTxHash.set(txHash, {
        txHash,
        blockNumberHex: log.blockNumber,
        blockNumber: parseInt(log.blockNumber, 16),
        rawUnits: valBig,
        senderAddress: fromTopic,
      });
    }
  }

  const blockTimeCache = new Map();
  const transfers = [];
  for (const item of byTxHash.values()) {
    const amount4 = rawUnitsToUsdt4Floor(item.rawUnits, cfg.decimals);
    if (amount4 <= 0) continue;

    try {
      const receiptRes = await callEvmRpcWithSource(cfg.rpcUrls, 'eth_getTransactionReceipt', [item.txHash]);
      const receipt = receiptRes.result;
      if (!receipt || String(receipt.status || '').toLowerCase() !== '0x1') continue;

      let blockTimestampMs = blockTimeCache.get(item.blockNumberHex);
      if (blockTimestampMs === undefined) {
        const blk = await callEvmRpc(cfg.rpcUrls, 'eth_getBlockByNumber', [item.blockNumberHex, false]);
        blockTimestampMs = blk?.timestamp ? parseInt(blk.timestamp, 16) * 1000 : 0;
        blockTimeCache.set(item.blockNumberHex, blockTimestampMs);
      }

      const confirmations = Math.max(1, latestBlock - item.blockNumber + 1);
      transfers.push({
        txHash: item.txHash,
        blockNumber: item.blockNumber,
        confirmations,
        requiredConfirmations: cfg.minConfirmations,
        blockTimestampMs,
        rawUnits: item.rawUnits,
        amount4,
        senderAddress: item.senderAddress,
        primaryRpcUrl: receiptRes.rpcUrl,
        explorerUrl: `${cfg.explorerTxBase}${item.txHash}`,
      });
    } catch {
      // Skip transient single-receipt RPC hiccup; next scan pass retries cleanly
    }
  }

  return { latestBlock, transfers };
}

/**
 * Dual-RPC Quorum Verification: cross-checks receipt finality against a DIFFERENT
 * independent BSC RPC provider before crediting wallet balances automatically.
 */
async function verifyBep20ReceiptQuorum({ txHash, expectedRecipient, expectedAmount4, expectedBlockNumber, excludeRpcUrl = '' }) {
  const cfg = NETWORK_CONFIGS.BEP20;
  const addrCheck = validateWalletAddress('BEP20', expectedRecipient);
  if (!addrCheck.valid) return { consensus: false, reason: 'Invalid merchant address' };
  const expectedLower = addrCheck.normalized.toLowerCase();

  const secondaryPool = cfg.rpcUrls.filter(u => u !== excludeRpcUrl);
  const candidates = secondaryPool.length > 0 ? secondaryPool : cfg.rpcUrls;

  for (const rpcUrl of candidates) {
    try {
      const [receiptPayload, blkNumPayload] = await Promise.all([
        fetchJsonWithTimeout(
          rpcUrl,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getTransactionReceipt', params: [txHash] }),
          },
          7000
        ),
        fetchJsonWithTimeout(
          rpcUrl,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'eth_blockNumber', params: [] }),
          },
          7000
        ),
      ]);

      const receipt = receiptPayload?.result;
      const latestHex = blkNumPayload?.result;
      if (!receipt || !receipt.blockNumber || receiptPayload?.error || blkNumPayload?.error) continue;
      if (String(receipt.status || '').toLowerCase() !== '0x1') {
        return { consensus: false, rejected: true, reason: `Secondary RPC (${rpcUrl}) reported failed TX status` };
      }

      const txBlk = parseInt(receipt.blockNumber, 16);
      if (expectedBlockNumber && txBlk !== Number(expectedBlockNumber)) {
        return { consensus: false, rejected: true, reason: 'Block mismatch detected across RPC quorum (possible reorg)' };
      }

      const latestBlk = parseInt(latestHex || receipt.blockNumber, 16);
      const confirmations = Math.max(1, latestBlk - txBlk + 1);
      if (confirmations < cfg.minConfirmations) {
        return { consensus: false, confirmations, reason: `Secondary RPC sees ${confirmations}/${cfg.minConfirmations} confirmations` };
      }

      let totalRaw = 0n;
      for (const log of Array.isArray(receipt.logs) ? receipt.logs : []) {
        if (String(log.address || '').toLowerCase() !== cfg.tokenContractDisplay.toLowerCase()) continue;
        const topics = Array.isArray(log.topics) ? log.topics.map(t => String(t).toLowerCase()) : [];
        if (topics.length < 3 || topics[0] !== TRANSFER_EVENT_TOPIC) continue;
        if (`0x${topics[2].slice(-40)}` !== expectedLower) continue;
        const rawHex = String(log.data || '0x0');
        totalRaw += BigInt(rawHex === '0x' ? '0x0' : rawHex);
      }

      const amt4 = rawUnitsToUsdt4Floor(totalRaw, cfg.decimals);
      if (Math.abs(amt4 - Number(expectedAmount4)) >= 0.00005) {
        return { consensus: false, rejected: true, reason: 'Transfer amount mismatch on secondary RPC' };
      }

      return { consensus: true, secondRpcUrl: rpcUrl, confirmations, amount4: amt4 };
    } catch {
      // Try next independent secondary RPC
    }
  }

  return { consensus: false, reason: 'Awaiting second independent BSC RPC confirmation' };
}

module.exports = {
  NETWORK_CONFIGS,
  normalizeNetworkKey,
  validateWalletAddress,
  normalizeTxHash,
  tronBase58ToHex41,
  tronHex41ToBase58,
  rawUnitsToUsdt4Floor,
  rawUnitsToUsdtCentsFloor,
  getLatestBep20BlockNumber,
  scanIncomingBep20Transfers,
  verifyBep20ReceiptQuorum,
  verifyCryptoDepositOnChain,
};
