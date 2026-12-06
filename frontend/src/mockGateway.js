// In-browser mirror of the Spring Boot Payment Gateway LLD backend
// (Idempotency, Strategy Pattern, Adapter Pattern, State Pattern, Double-Entry Ledger).
// Used automatically on static deployments (e.g., GitHub Pages) when no live backend URL is configured.

const transactionsById = new Map();
const transactionsByIdempotencyKey = new Map();
const ledgerEntriesByTxId = new Map();

function errorResponse(message) {
  return {
    ok: false,
    status: 400,
    data: {
      timestamp: new Date().toISOString(),
      error: 'Bad Request',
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
  // 1. Idempotency Check
  if (transactionsByIdempotencyKey.has(idempotencyKey)) {
    return okResponse(toPaymentResponse(transactionsByIdempotencyKey.get(idempotencyKey)));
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
      merchantId: request.merchantId,
      amount: request.amount,
      currency: request.currency,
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
    return errorResponse(err.message);
  }
}

export async function mockProcessWebhook(webhook) {
  const tx = transactionsById.get(webhook.transactionId);
  if (!tx) {
    return errorResponse(`Transaction not found: ${webhook.transactionId}`);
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
    return errorResponse(err.message);
  }
}

export async function mockRefundPayment(transactionId) {
  const tx = transactionsById.get(transactionId);
  if (!tx) {
    return errorResponse(`Transaction not found: ${transactionId}`);
  }

  try {
    transition(tx, 'markRefunded', 'REFUNDED');
    recordRefundSettlement(tx);
    return okResponse(toPaymentResponse(tx));
  } catch (err) {
    return errorResponse(err.message);
  }
}

export async function mockGetLedgerEntries(transactionId) {
  return okResponse(ledgerEntriesByTxId.get(transactionId) || []);
}
