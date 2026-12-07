// In-browser mirror of the Spring Boot Payment Gateway LLD backend
// (Idempotency + Conflict Detection, Strategy Pattern, Adapter Pattern, State Pattern,
// HMAC-SHA256 Webhook Verification, Double-Entry Ledger).

const WEBHOOK_SECRET = import.meta.env.VITE_WEBHOOK_SECRET || 'whsec_payment_gateway_lld_demo';

const transactionsById = new Map();
const transactionsByIdempotencyKey = new Map();
const ledgerEntriesByTxId = new Map();

function errorResponse(status, error, message) {
  return {
    ok: false,
    status,
    data: {
      timestamp: new Date().toISOString(),
      status,
      error,
      message,
    },
  };
}

function okResponse(data) {
  return { ok: true, status: 200, data };
}

function toPaymentResponse(tx) {
  return {
    transactionId: tx.transactionId,
    idempotencyKey: tx.idempotencyKey,
    merchantId: tx.merchantId,
    amount: tx.amount,
    currency: tx.currency,
    paymentMethod: tx.paymentMethod,
    status: tx.status,
    pspReferenceId: tx.pspReferenceId,
  };
}

function toHex(buffer) {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function computeRequestHash(request) {
  const canonical = [
    String(request.merchantId || '').trim(),
    String(request.amount),
    String(request.currency || '').trim().toUpperCase(),
    String(request.paymentMethod || '').trim().toUpperCase(),
  ].join('|');
  const encoded = new TextEncoder().encode(canonical);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return toHex(digest);
}

export async function computeWebhookSignature(webhook) {
  const canonical = `${webhook.transactionId || ''}:${webhook.pspReferenceId || ''}:${String(webhook.status || '').toUpperCase()}`;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(WEBHOOK_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(canonical));
  return toHex(sig);
}

// Strategy Pattern: Validation & Tokenization
const paymentStrategies = {
  CARD: {
    validate(details = {}) {
      const { cardNumber, cvv } = details;
      if (!cardNumber || cardNumber.length < 12) {
        throw new Error('Invalid card number');
      }
      if (!cvv || cvv.length !== 3) {
        throw new Error('Invalid CVV');
      }
    },
    tokenizeOrFormat(details) {
      return `tok_card_${details.cardNumber.slice(-4)}`;
    },
  },
  UPI: {
    validate(details = {}) {
      const { upiId } = details;
      if (!upiId || !upiId.includes('@')) {
        throw new Error('Invalid UPI ID format (expected user@bank)');
      }
    },
    tokenizeOrFormat(details) {
      return `upi_vpa_${details.upiId}`;
    },
  },
};

// State Pattern: Explicit Allowed Transitions
const stateTransitions = {
  INITIATED: {
    markPending: (tx) => { tx.status = 'PENDING'; },
  },
  PENDING: {
    markSuccess: (tx) => { tx.status = 'SUCCESS'; },
    markFailed: (tx) => { tx.status = 'FAILED'; },
  },
  SUCCESS: {
    markRefunded: (tx) => { tx.status = 'REFUNDED'; },
  },
  FAILED: {},
  REFUNDED: {},
};

function transition(tx, action, targetStatus) {
  const handler = stateTransitions[tx.status]?.[action];
  if (!handler) {
    throw new Error(`Cannot transition to ${targetStatus} from ${tx.status}`);
  }
  handler(tx);
}

// Double-Entry Ledger Service
function appendLedgerEntries(txId, entries) {
  const existing = ledgerEntriesByTxId.get(txId) || [];
  ledgerEntriesByTxId.set(txId, [...existing, ...entries]);
}

function recordPaymentSettlement(tx) {
  const createdAt = new Date().toISOString();
  appendLedgerEntries(tx.transactionId, [
    {
      id: crypto.randomUUID(),
      transactionId: tx.transactionId,
      accountId: 'CUSTOMER_CLEARING_POOL',
      type: 'DEBIT',
      amount: tx.amount,
      createdAt,
    },
    {
      id: crypto.randomUUID(),
      transactionId: tx.transactionId,
      accountId: tx.merchantId,
      type: 'CREDIT',
      amount: tx.amount,
      createdAt,
    },
  ]);
}

function recordRefundSettlement(tx) {
  const createdAt = new Date().toISOString();
  appendLedgerEntries(tx.transactionId, [
    {
      id: crypto.randomUUID(),
      transactionId: tx.transactionId,
      accountId: tx.merchantId,
      type: 'DEBIT',
      amount: tx.amount,
      createdAt,
    },
    {
      id: crypto.randomUUID(),
      transactionId: tx.transactionId,
      accountId: 'CUSTOMER_CLEARING_POOL',
      type: 'CREDIT',
      amount: tx.amount,
      createdAt,
    },
  ]);
}

export async function mockInitiatePayment(idempotencyKey, request) {
  if (!idempotencyKey || !idempotencyKey.trim()) {
    return errorResponse(400, 'Bad Request', 'Idempotency-Key header is required');
  }
  if (!request || !request.amount || request.amount <= 0) {
    return errorResponse(400, 'Bad Request', 'Payment amount must be greater than zero');
  }

  const requestHash = await computeRequestHash(request);

  // 1. Idempotency Check (with Stripe-style 409 Conflict detection on payload mismatch)
  if (transactionsByIdempotencyKey.has(idempotencyKey)) {
    const existing = transactionsByIdempotencyKey.get(idempotencyKey);
    if (existing.requestHash !== requestHash) {
      return errorResponse(
        409,
        'Conflict',
        `Idempotency-Key '${idempotencyKey}' was already used with different payment parameters`
      );
    }
    return okResponse(toPaymentResponse(existing));
  }

  try {
    // 2. Strategy Pattern
    const method = (request.paymentMethod || '').toUpperCase();
    const strategy = paymentStrategies[method];
    if (!strategy) {
      throw new Error(`Unsupported payment method: ${request.paymentMethod}`);
    }
    strategy.validate(request.paymentDetails);
    strategy.tokenizeOrFormat(request.paymentDetails);

    // 3. Create Transaction in INITIATED state
    const tx = {
      transactionId: crypto.randomUUID(),
      idempotencyKey,
      requestHash,
      merchantId: request.merchantId,
      amount: request.amount,
      currency: request.currency.toUpperCase(),
      paymentMethod: method,
      status: 'INITIATED',
      pspReferenceId: null,
    };

    // 4. Adapter Pattern (MockBankAdapter)
    tx.pspReferenceId = `PSP_${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

    // 5. State Pattern: INITIATED -> PENDING
    transition(tx, 'markPending', 'PENDING');

    transactionsById.set(tx.transactionId, tx);
    transactionsByIdempotencyKey.set(idempotencyKey, tx);

    return okResponse(toPaymentResponse(tx));
  } catch (err) {
    return errorResponse(400, 'Bad Request', err.message);
  }
}

export async function mockProcessWebhook(webhook, providedSignature) {
  if (!providedSignature || !providedSignature.trim()) {
    return errorResponse(401, 'Unauthorized', 'Missing X-Webhook-Signature header');
  }
  const expectedSignature = await computeWebhookSignature(webhook);
  if (providedSignature.trim().toLowerCase() !== expectedSignature) {
    return errorResponse(401, 'Unauthorized', 'Invalid HMAC-SHA256 webhook signature');
  }

  const tx = transactionsById.get(webhook.transactionId);
  if (!tx) {
    return errorResponse(400, 'Bad Request', `Transaction not found: ${webhook.transactionId}`);
  }

  // Idempotent webhook handling
  if (tx.status === 'SUCCESS' || tx.status === 'FAILED') {
    return okResponse(toPaymentResponse(tx));
  }

  try {
    if (webhook.pspReferenceId) {
      tx.pspReferenceId = webhook.pspReferenceId;
    }

    if (String(webhook.status).toUpperCase() === 'SUCCESS') {
      transition(tx, 'markSuccess', 'SUCCESS');
      recordPaymentSettlement(tx);
    } else {
      transition(tx, 'markFailed', 'FAILED');
    }

    return okResponse(toPaymentResponse(tx));
  } catch (err) {
    return errorResponse(400, 'Bad Request', err.message);
  }
}

export async function mockRefundPayment(transactionId) {
  const tx = transactionsById.get(transactionId);
  if (!tx) {
    return errorResponse(400, 'Bad Request', `Transaction not found: ${transactionId}`);
  }

  try {
    transition(tx, 'markRefunded', 'REFUNDED');
    recordRefundSettlement(tx);
    return okResponse(toPaymentResponse(tx));
  } catch (err) {
    return errorResponse(400, 'Bad Request', err.message);
  }
}

export async function mockGetLedgerEntries(transactionId) {
  return okResponse(ledgerEntriesByTxId.get(transactionId) || []);
}
