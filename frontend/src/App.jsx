import { useRef, useState } from 'react';
import StateMachineDiagram from './components/StateMachineDiagram';
import LedgerBalanceSheet from './components/LedgerBalanceSheet';
import {
  computeWebhookSignature,
  mockInitiatePayment,
  mockProcessWebhook,
  mockRefundPayment,
  mockGetLedgerEntries,
} from './mockGateway';

const CONFIGURED_API_URL = import.meta.env.VITE_API_BASE_URL;
const API_BASE_URL = CONFIGURED_API_URL || 'http://localhost:8080/api/v1';
const IS_LOCALHOST =
  typeof window !== 'undefined' &&
  (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
const DEFAULT_SANDBOX_MODE = !CONFIGURED_API_URL && !IS_LOCALHOST;

function formatAmount(minorUnits, currency = 'INR') {
  return `${currency} ${(minorUnits / 100).toFixed(2)}`;
}

export default function App() {
  const [sandboxMode, setSandboxMode] = useState(DEFAULT_SANDBOX_MODE);
  const [activeTab, setActiveTab] = useState('logs'); // 'logs' | 'transactions' | 'ledger'

  // Payment Form State
  const [amount, setAmount] = useState(1500);
  const [currency] = useState('INR');
  const [paymentMethod, setPaymentMethod] = useState('CARD');

  // Payment Details
  const [cardNumber, setCardNumber] = useState('4111222233334444');
  const [expiry, setExpiry] = useState('12/28');
  const [cvv, setCvv] = useState('123');
  const [upiId, setUpiId] = useState('user@okaxis');

  // LLD & Session State
  const seenTxIdsRef = useRef(new Set());
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [transaction, setTransaction] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [allLedgerEntries, setAllLedgerEntries] = useState([]);
  const [blockedTransition, setBlockedTransition] = useState(null);
  const [activeScenario, setActiveScenario] = useState(null);
  const [loading, setLoading] = useState(false);
  const [logs, setLogs] = useState(() => [
    {
      time: new Date().toLocaleTimeString(),
      source: 'SYSTEM',
      message: 'Sandbox initialized. Try a 1-click LLD scenario above or submit a custom checkout.',
      data: null,
    },
  ]);

  const addLog = (source, message, data = null) => {
    const time = new Date().toLocaleTimeString();
    setLogs((prev) => [{ time, source, message, data }, ...prev]);
  };

  const upsertTransaction = (tx) => {
    setTransaction(tx);
    setTransactions((prev) => {
      const exists = prev.some((item) => item.transactionId === tx.transactionId);
      if (exists) {
        return prev.map((item) => (item.transactionId === tx.transactionId ? tx : item));
      }
      return [tx, ...prev];
    });
  };

  const mergeLedgerEntries = (entries, txCurrency = 'INR') => {
    if (!Array.isArray(entries) || entries.length === 0) return;
    setAllLedgerEntries((prev) => {
      const seen = new Set(prev.map((e) => e.id));
      const fresh = entries
        .filter((e) => !seen.has(e.id))
        .map((e) => ({ ...e, currency: e.currency || txCurrency }));
      return [...fresh, ...prev];
    });
  };

  // Core API helpers (work identically in Sandbox & Spring Boot modes)
  const callInitiatePayment = async (key, payload) => {
    const targetLabel = sandboxMode ? 'FRONTEND -> SANDBOX' : 'FRONTEND -> BACKEND';
    const sourceLabel = sandboxMode ? 'SANDBOX -> FRONTEND' : 'BACKEND -> FRONTEND';
    addLog(targetLabel, `POST /payments (Idempotency-Key: ${key})`, payload);

    let ok;
    let status;
    let data;
    if (sandboxMode) {
      const res = await mockInitiatePayment(key, payload);
      ok = res.ok;
      status = res.status;
      data = res.data;
    } else {
      const response = await fetch(`${API_BASE_URL}/payments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': key,
        },
        body: JSON.stringify(payload),
      });
      ok = response.ok;
      status = response.status;
      data = await response.json();
    }

    if (!ok) {
      const label = status === 409 ? 'IDEMPOTENCY CONFLICT (409)' : 'STRATEGY VALIDATION';
      addLog(label, data.message || 'Payment validation failed', data);
      return { ok: false, status, data };
    }

    const alreadyExisted = seenTxIdsRef.current.has(data.transactionId);
    seenTxIdsRef.current.add(data.transactionId);
    setBlockedTransition(null);
    upsertTransaction(data);
    addLog(
      alreadyExisted ? 'IDEMPOTENCY HIT' : sourceLabel,
      alreadyExisted
        ? `Duplicate Idempotency-Key detected — returned cached transaction ${data.transactionId.slice(0, 8)}… (${data.status}) without double charging!`
        : `Created transaction in ${data.status} state (PSP Ref: ${data.pspReferenceId})`,
      data
    );
    return { ok: true, data };
  };

  const syncLedgerForTransaction = async (tx) => {
    let entries;
    if (sandboxMode) {
      const res = await mockGetLedgerEntries(tx.transactionId);
      entries = res.data;
    } else {
      const response = await fetch(`${API_BASE_URL}/payments/${tx.transactionId}/ledger`);
      entries = await response.json();
    }
    mergeLedgerEntries(entries, tx.currency);
    addLog('LEDGER', `Recorded & synced ${entries.length} double-entry record(s) for tx ${tx.transactionId.slice(0, 8)}…`, entries);
    return entries;
  };

  const callBankWebhook = async (tx, bankStatus, tamperSignature = false) => {
    const webhookPayload = {
      transactionId: tx.transactionId,
      pspReferenceId: `PSP_${Math.floor(Math.random() * 1000000)}`,
      status: bankStatus,
    };

    const signature = tamperSignature
      ? 'deadbeef_tampered_hmac_signature_0000'
      : await computeWebhookSignature(webhookPayload);

    const targetLabel = sandboxMode ? 'BANK SIMULATOR -> SANDBOX' : 'BANK SIMULATOR -> BACKEND';
    addLog(
      targetLabel,
      `POST /webhooks/bank (${bankStatus}) | X-Webhook-Signature: ${signature.slice(0, 16)}…${tamperSignature ? ' [TAMPERED]' : ''}`,
      webhookPayload
    );

    let ok;
    let status;
    let updatedTx;
    if (sandboxMode) {
      const res = await mockProcessWebhook(webhookPayload, signature);
      ok = res.ok;
      status = res.status;
      updatedTx = res.data;
    } else {
      const response = await fetch(`${API_BASE_URL}/webhooks/bank`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Webhook-Signature': signature,
        },
        body: JSON.stringify(webhookPayload),
      });
      ok = response.ok;
      status = response.status;
      updatedTx = await response.json();
    }

    if (!ok) {
      const label = status === 401 ? 'HMAC REJECTED (401)' : 'ERROR';
      addLog(label, updatedTx.message || 'Webhook processing failed', updatedTx);
      return { ok: false, status, data: updatedTx };
    }

    const wasAlreadyFinal = tx.status === 'SUCCESS' || tx.status === 'FAILED';
    setBlockedTransition(null);
    upsertTransaction(updatedTx);

    if (wasAlreadyFinal) {
      addLog(
        'WEBHOOK IDEMPOTENCY',
        `Ignored duplicate webhook (${bankStatus}) — transaction remained safely in ${updatedTx.status} state.`,
        updatedTx
      );
    } else {
      addLog('WEBHOOK', `State transitioned: ${tx.status} → ${updatedTx.status}`, updatedTx);
      if (updatedTx.status === 'SUCCESS') {
        await syncLedgerForTransaction(updatedTx);
      }
    }
    return { ok: true, data: updatedTx };
  };

  const callRefund = async (tx) => {
    const targetLabel = sandboxMode ? 'FRONTEND -> SANDBOX' : 'FRONTEND -> BACKEND';
    addLog(targetLabel, `POST /payments/${tx.transactionId}/refund`);

    let ok;
    let updatedTx;
    if (sandboxMode) {
      const res = await mockRefundPayment(tx.transactionId);
      ok = res.ok;
      updatedTx = res.data;
    } else {
      const response = await fetch(`${API_BASE_URL}/payments/${tx.transactionId}/refund`, {
        method: 'POST',
      });
      ok = response.ok;
      updatedTx = await response.json();
    }

    if (!ok) {
      const msg = updatedTx.message || `Cannot transition to REFUNDED from ${tx.status}`;
      setBlockedTransition({
        id: Date.now(),
        from: tx.status,
        to: 'REFUNDED',
        message: msg,
      });
      addLog('STATE MACHINE BLOCKED', msg, updatedTx);
      return { ok: false, data: updatedTx };
    }

    setBlockedTransition(null);
    upsertTransaction(updatedTx);
    addLog('STATE MACHINE', `Refund processed: ${tx.status} → ${updatedTx.status}`, updatedTx);
    await syncLedgerForTransaction(updatedTx);
    return { ok: true, data: updatedTx };
  };

  // UI Event Handlers
  const generateNewOrder = () => {
    const newKey = crypto.randomUUID();
    setIdempotencyKey(newKey);
    setTransaction(null);
    setBlockedTransition(null);
    addLog('SYSTEM', `Generated new Idempotency-Key: ${newKey}`);
  };

  const toggleMode = () => {
    const nextMode = !sandboxMode;
    setSandboxMode(nextMode);
    setTransaction(null);
    setBlockedTransition(null);
    addLog(
      'SYSTEM',
      nextMode
        ? 'Switched to In-Browser Sandbox Mode (mirrors Spring Boot LLD patterns)'
        : `Switched to Spring Boot Backend Mode (${API_BASE_URL})`
    );
  };

  const handleInitiatePayment = async (e) => {
    e.preventDefault();
    setLoading(true);
    setActiveScenario(null);
    const payload = {
      merchantId: 'MERCH_001',
      amount: Math.round(Number(amount) * 100),
      currency,
      paymentMethod,
      paymentDetails: paymentMethod === 'CARD' ? { cardNumber, expiry, cvv } : { upiId },
    };
    try {
      await callInitiatePayment(idempotencyKey, payload);
    } catch {
      addLog(
        'ERROR',
        `Failed to connect to Spring Boot backend (${API_BASE_URL}). Start it locally or switch to Browser Sandbox Mode.`
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSimulateBankWebhook = async (bankStatus, tamperSignature = false) => {
    if (!transaction) return;
    setLoading(true);
    try {
      await callBankWebhook(transaction, bankStatus, tamperSignature);
    } catch {
      addLog('ERROR', 'Webhook call failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRefund = async () => {
    if (!transaction) return;
    setLoading(true);
    try {
      await callRefund(transaction);
    } catch {
      addLog('ERROR', 'Refund request failed.');
    } finally {
      setLoading(false);
    }
  };

  // 1-Click Recruiter LLD Scenarios
  const runScenario = async (scenarioId) => {
    setLoading(true);
    setActiveScenario(scenarioId);
    setBlockedTransition(null);

    try {
      if (scenarioId === 'full-settlement') {
        const key = crypto.randomUUID();
        setIdempotencyKey(key);
        setPaymentMethod('CARD');
        setAmount(2500);
        addLog('SCENARIO', '▶ Running: Full Payment + Bank Settlement + Double-Entry Ledger');
        const initRes = await callInitiatePayment(key, {
          merchantId: 'MERCH_001',
          amount: 250000,
          currency: 'INR',
          paymentMethod: 'CARD',
          paymentDetails: { cardNumber: '4111222233334444', expiry: '12/28', cvv: '123' },
        });
        if (initRes.ok) {
          await callBankWebhook(initRes.data, 'SUCCESS');
          setActiveTab('ledger');
        }
      } else if (scenarioId === 'idempotency-replay') {
        const key = crypto.randomUUID();
        setIdempotencyKey(key);
        setPaymentMethod('UPI');
        setAmount(999);
        const payload = {
          merchantId: 'MERCH_001',
          amount: 99900,
          currency: 'INR',
          paymentMethod: 'UPI',
          paymentDetails: { upiId: 'recruiter@okaxis' },
        };
        addLog('SCENARIO', '▶ Running: Idempotency Replay (sending 2 identical POST /payments calls)');
        const first = await callInitiatePayment(key, payload);
        if (first.ok) {
          // Second call with the exact same Idempotency-Key
          const second = await callInitiatePayment(key, payload);
          if (second.ok && second.data.transactionId === first.data.transactionId) {
            addLog(
              'IDEMPOTENCY HIT',
              `Verified! Both requests returned the exact same transactionId (${second.data.transactionId}). Zero duplicate charges.`
            );
          }
          setActiveTab('logs');
        }
      } else if (scenarioId === 'invalid-state') {
        const key = crypto.randomUUID();
        setIdempotencyKey(key);
        setPaymentMethod('CARD');
        setAmount(1200);
        addLog('SCENARIO', '▶ Running: Invalid State Transition (attempting Refund while PENDING)');
        const initRes = await callInitiatePayment(key, {
          merchantId: 'MERCH_001',
          amount: 120000,
          currency: 'INR',
          paymentMethod: 'CARD',
          paymentDetails: { cardNumber: '4111222233334444', expiry: '12/28', cvv: '123' },
        });
        if (initRes.ok) {
          await callRefund(initRes.data);
          setActiveTab('logs');
        }
      } else if (scenarioId === 'strategy-validation') {
        const key = crypto.randomUUID();
        setIdempotencyKey(key);
        setPaymentMethod('UPI');
        setUpiId('invalid-upi-missing-at');
        addLog('SCENARIO', '▶ Running: Strategy Pattern Validation (invalid UPI ID format)');
        await callInitiatePayment(key, {
          merchantId: 'MERCH_001',
          amount: 50000,
          currency: 'INR',
          paymentMethod: 'UPI',
          paymentDetails: { upiId: 'invalid-upi-missing-at' },
        });
        setActiveTab('logs');
      } else if (scenarioId === 'webhook-replay') {
        const key = crypto.randomUUID();
        setIdempotencyKey(key);
        setPaymentMethod('CARD');
        setAmount(1800);
        addLog('SCENARIO', '▶ Running: Duplicate Webhook Idempotency (SUCCESS followed by stale FAILED webhook)');
        const initRes = await callInitiatePayment(key, {
          merchantId: 'MERCH_001',
          amount: 180000,
          currency: 'INR',
          paymentMethod: 'CARD',
          paymentDetails: { cardNumber: '4111222233334444', expiry: '12/28', cvv: '123' },
        });
        if (initRes.ok) {
          const settled = await callBankWebhook(initRes.data, 'SUCCESS');
          if (settled.ok) {
            await callBankWebhook(settled.data, 'FAILED');
          }
          setActiveTab('logs');
        }
      } else if (scenarioId === 'hmac-tamper') {
        const key = crypto.randomUUID();
        setIdempotencyKey(key);
        setPaymentMethod('CARD');
        setAmount(3100);
        addLog('SCENARIO', '▶ Running: HMAC-SHA256 Webhook Tampering (spoofed signature → 401 Unauthorized)');
        const initRes = await callInitiatePayment(key, {
          merchantId: 'MERCH_001',
          amount: 310000,
          currency: 'INR',
          paymentMethod: 'CARD',
          paymentDetails: { cardNumber: '4111222233334444', expiry: '12/28', cvv: '123' },
        });
        if (initRes.ok) {
          await callBankWebhook(initRes.data, 'SUCCESS', true);
          setActiveTab('logs');
        }
      } else if (scenarioId === 'idempotency-conflict') {
        const key = crypto.randomUUID();
        setIdempotencyKey(key);
        setPaymentMethod('UPI');
        setAmount(1500);
        addLog('SCENARIO', '▶ Running: Stripe-Style Idempotency Conflict (reusing key with different amount → 409 Conflict)');
        const first = await callInitiatePayment(key, {
          merchantId: 'MERCH_001',
          amount: 150000,
          currency: 'INR',
          paymentMethod: 'UPI',
          paymentDetails: { upiId: 'user@okaxis' },
        });
        if (first.ok) {
          await callInitiatePayment(key, {
            merchantId: 'MERCH_001',
            amount: 999900,
            currency: 'INR',
            paymentMethod: 'UPI',
            paymentDetails: { upiId: 'user@okaxis' },
          });
          setActiveTab('logs');
        }
      }
    } catch {
      addLog(
        'ERROR',
        `Scenario failed to connect to ${API_BASE_URL}. Switch to Browser Sandbox Mode or start Spring Boot locally.`
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={styles.page}>
      <div style={styles.container}>
        {/* TOP HEADER */}
        <header style={styles.header}>
          <div>
            <h1 style={styles.title}>💳 Payment Gateway LLD Sandbox</h1>
            <p style={styles.subtitle}>
              Interactive Low-Level Design showcase: <strong>Idempotency</strong> · <strong>Strategy</strong> · <strong>Adapter</strong> · <strong>State Machine</strong> · <strong>Double-Entry Ledger</strong>
            </p>
          </div>
          <div style={styles.headerActions}>
            <span style={sandboxMode ? styles.sandboxBadge : styles.liveBadge}>
              {sandboxMode ? '● Browser Sandbox' : '● Spring Boot API'}
            </span>
            <button onClick={toggleMode} style={styles.secondaryBtn}>
              Switch to {sandboxMode ? 'Spring Boot API' : 'Browser Sandbox'}
            </button>
            <a
              href="https://github.com/ytripathi/payment-gateway-lld"
              target="_blank"
              rel="noreferrer"
              style={styles.repoBtn}
            >
              GitHub Source ↗
            </a>
          </div>
        </header>

        {/* 1-CLICK LLD SCENARIOS BAR */}
        <section style={styles.scenariosCard}>
          <div style={styles.scenariosHeader}>
            <span style={styles.scenariosLabel}>⚡ 1-Click LLD Scenarios (Try instantly)</span>
            {activeScenario && (
              <span style={styles.scenarioActiveTag}>Last run: {activeScenario}</span>
            )}
          </div>
          <div style={styles.scenariosGrid}>
            <button
              className="scenario-btn"
              disabled={loading}
              onClick={() => runScenario('full-settlement')}
            >
              <strong style={styles.scenarioTitle}>✅ Full Settlement + Ledger</strong>
              <span style={styles.scenarioDesc}>Pay → Approve → Double-Entry Ledger</span>
            </button>
            <button
              className="scenario-btn"
              disabled={loading}
              onClick={() => runScenario('idempotency-replay')}
            >
              <strong style={styles.scenarioTitle}>🔁 Idempotency Replay</strong>
              <span style={styles.scenarioDesc}>Send same key twice → 0 double charges</span>
            </button>
            <button
              className="scenario-btn"
              disabled={loading}
              onClick={() => runScenario('invalid-state')}
            >
              <strong style={styles.scenarioTitle}>🛡️ Invalid State Transition</strong>
              <span style={styles.scenarioDesc}>Refund PENDING tx → Blocked by State Pattern</span>
            </button>
            <button
              className="scenario-btn"
              disabled={loading}
              onClick={() => runScenario('strategy-validation')}
            >
              <strong style={styles.scenarioTitle}>🎯 Strategy Validation</strong>
              <span style={styles.scenarioDesc}>Invalid UPI VPA → Rejected pre-DB</span>
            </button>
            <button
              className="scenario-btn"
              disabled={loading}
              onClick={() => runScenario('idempotency-conflict')}
            >
              <strong style={styles.scenarioTitle}>⚠️ Idempotency Conflict (409)</strong>
              <span style={styles.scenarioDesc}>Same key, different amount → 409 Conflict</span>
            </button>
            <button
              className="scenario-btn"
              disabled={loading}
              onClick={() => runScenario('hmac-tamper')}
            >
              <strong style={styles.scenarioTitle}>🔐 Tampered Webhook (401)</strong>
              <span style={styles.scenarioDesc}>Invalid HMAC-SHA256 signature rejected</span>
            </button>
          </div>
        </section>

        {/* LIVE STATE MACHINE DIAGRAM */}
        <StateMachineDiagram
          currentStatus={transaction?.status || null}
          blockedTransition={blockedTransition}
        />

        {/* MAIN 2-COLUMN WORKSPACE */}
        <div style={styles.grid}>
          {/* LEFT COLUMN: CHECKOUT + ACTIVE TRANSACTION */}
          <div style={styles.column}>
            <div style={styles.card}>
              <div style={styles.rowBetween}>
                <h2 style={styles.cardTitle}>Checkout</h2>
                <button onClick={generateNewOrder} style={styles.secondaryBtn}>
                  + New Order (Reset Key)
                </button>
              </div>

              <div style={styles.idempotencyBox}>
                <div style={styles.idempotencyTop}>
                  <span style={styles.monoLabel}>Idempotency-Key</span>
                  <span style={styles.monoValue}>{idempotencyKey}</span>
                </div>
                <p style={{ marginTop: '4px', fontSize: '12px', color: '#475569' }}>
                  Click <strong>Pay</strong> multiple times with this same key to verify idempotent caching.
                </p>
              </div>

              <form onSubmit={handleInitiatePayment}>
                <div style={styles.row}>
                  <div style={{ ...styles.formGroup, flex: 1 }}>
                    <label style={styles.label}>Amount ({currency})</label>
                    <input
                      type="number"
                      min="1"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      style={styles.input}
                      required
                    />
                  </div>
                  <div style={{ ...styles.formGroup, flex: 1 }}>
                    <label style={styles.label}>Method (Strategy Pattern)</label>
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value)}
                      style={styles.input}
                    >
                      <option value="CARD">Credit / Debit Card</option>
                      <option value="UPI">UPI</option>
                    </select>
                  </div>
                </div>

                {paymentMethod === 'CARD' ? (
                  <>
                    <div style={styles.formGroup}>
                      <label style={styles.label}>Card Number</label>
                      <input
                        type="text"
                        value={cardNumber}
                        onChange={(e) => setCardNumber(e.target.value)}
                        style={styles.input}
                      />
                    </div>
                    <div style={styles.row}>
                      <div style={{ ...styles.formGroup, flex: 1 }}>
                        <label style={styles.label}>Expiry</label>
                        <input
                          type="text"
                          value={expiry}
                          onChange={(e) => setExpiry(e.target.value)}
                          style={styles.input}
                        />
                      </div>
                      <div style={{ ...styles.formGroup, flex: 1 }}>
                        <label style={styles.label}>CVV</label>
                        <input
                          type="password"
                          value={cvv}
                          onChange={(e) => setCvv(e.target.value)}
                          style={styles.input}
                        />
                      </div>
                    </div>
                  </>
                ) : (
                  <div style={styles.formGroup}>
                    <label style={styles.label}>UPI ID (e.g. user@okaxis)</label>
                    <input
                      type="text"
                      value={upiId}
                      onChange={(e) => setUpiId(e.target.value)}
                      style={styles.input}
                    />
                  </div>
                )}

                <button type="submit" disabled={loading} style={styles.primaryBtn}>
                  {loading ? 'Processing...' : `Pay ${currency} ${amount}`}
                </button>
              </form>

              {/* ACTIVE TRANSACTION CONTROLS */}
              {transaction && (
                <div style={styles.statusBox}>
                  <div style={styles.rowBetween}>
                    <h3 style={{ fontSize: '15px' }}>
                      Active Transaction
                    </h3>
                    <span style={getBadgeStyle(transaction.status)}>{transaction.status}</span>
                  </div>

                  <div style={styles.metaGrid}>
                    <div>
                      <span style={styles.metaKey}>Transaction ID</span>
                      <div style={styles.metaVal}>{transaction.transactionId}</div>
                    </div>
                    <div>
                      <span style={styles.metaKey}>PSP Reference</span>
                      <div style={styles.metaVal}>{transaction.pspReferenceId}</div>
                    </div>
                    <div>
                      <span style={styles.metaKey}>Amount</span>
                      <div style={styles.metaVal}>
                        {formatAmount(transaction.amount, transaction.currency)}{' '}
                        <span style={{ color: '#64748b', fontSize: '11px' }}>({transaction.amount} minor)</span>
                      </div>
                    </div>
                    <div>
                      <span style={styles.metaKey}>Method</span>
                      <div style={styles.metaVal}>{transaction.paymentMethod}</div>
                    </div>
                  </div>

                  {/* Mock Bank Webhook Simulator */}
                  {transaction.status === 'PENDING' && (
                    <div style={styles.bankSimulator}>
                      <h4 style={{ fontSize: '13px', marginBottom: '4px' }}>
                        🏦 Mock Bank / PSP Webhook Callback
                      </h4>
                      <p style={{ fontSize: '12px', color: '#78350f', marginBottom: '10px' }}>
                        Gateway is waiting asynchronously for the bank&apos;s webhook. Simulate the bank response:
                      </p>
                      <div style={{ ...styles.row, flexWrap: 'wrap' }}>
                        <button
                          onClick={() => handleSimulateBankWebhook('SUCCESS')}
                          disabled={loading}
                          style={styles.approveBtn}
                        >
                          ✅ Approve (Signed)
                        </button>
                        <button
                          onClick={() => handleSimulateBankWebhook('FAILED')}
                          disabled={loading}
                          style={styles.declineBtn}
                        >
                          ❌ Decline (Signed)
                        </button>
                        <button
                          onClick={() => handleSimulateBankWebhook('SUCCESS', true)}
                          disabled={loading}
                          style={styles.tamperBtn}
                        >
                          🚫 Tamper HMAC (401)
                        </button>
                      </div>
                    </div>
                  )}

                  {/* State Pattern Refund & Ledger Controls */}
                  <div style={{ ...styles.row, marginTop: '12px', flexWrap: 'wrap' }}>
                    <button onClick={handleRefund} disabled={loading} style={styles.secondaryBtn}>
                      ↩ Request Refund (State Guard)
                    </button>
                    <button
                      onClick={() => setActiveTab('ledger')}
                      style={styles.secondaryBtn}
                    >
                      📒 Open Ledger Balance Sheet
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* RIGHT COLUMN: TABBED INSPECTOR */}
          <div style={styles.card}>
            <div style={styles.tabHeader}>
              <div style={styles.tabList}>
                <button
                  className={`tab-btn ${activeTab === 'logs' ? 'active' : ''}`}
                  onClick={() => setActiveTab('logs')}
                >
                  Audit Logs <span style={styles.countPill}>{logs.length}</span>
                </button>
                <button
                  className={`tab-btn ${activeTab === 'transactions' ? 'active' : ''}`}
                  onClick={() => setActiveTab('transactions')}
                >
                  Transactions <span style={styles.countPill}>{transactions.length}</span>
                </button>
                <button
                  className={`tab-btn ${activeTab === 'ledger' ? 'active' : ''}`}
                  onClick={() => setActiveTab('ledger')}
                >
                  Double-Entry Ledger <span style={styles.countPill}>{allLedgerEntries.length}</span>
                </button>
              </div>
              {activeTab === 'logs' && (
                <button onClick={() => setLogs([])} style={styles.clearBtn}>
                  Clear
                </button>
              )}
            </div>

            {/* TAB 1: AUDIT LOGS */}
            {activeTab === 'logs' && (
              <div style={styles.logContainer}>
                {logs.length === 0 ? (
                  <div style={{ color: '#94a3b8', textAlign: 'center', padding: '40px 16px' }}>
                    Logs cleared. Trigger a payment or scenario to see live request/response traces.
                  </div>
                ) : (
                  logs.map((log, idx) => (
                    <div key={idx} style={styles.logItem}>
                      <div style={styles.logHeader}>
                        <span style={getLogSourceStyle(log.source)}>{log.source}</span>
                        <span style={styles.logTime}>{log.time}</span>
                      </div>
                      <div style={styles.logMessage}>{log.message}</div>
                      {log.data && (
                        <pre style={styles.pre}>{JSON.stringify(log.data, null, 2)}</pre>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {/* TAB 2: TRANSACTION HISTORY */}
            {activeTab === 'transactions' && (
              <div>
                {transactions.length === 0 ? (
                  <div style={styles.emptyPanel}>
                    No transactions in this session yet. Submit a checkout or run a 1-click scenario to populate history.
                  </div>
                ) : (
                  <div style={styles.tableWrap}>
                    <table style={styles.table}>
                      <thead>
                        <tr>
                          <th style={styles.th}>TX ID</th>
                          <th style={styles.th}>Method</th>
                          <th style={styles.th}>Amount</th>
                          <th style={styles.th}>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {transactions.map((tx) => {
                          const isSelected = transaction?.transactionId === tx.transactionId;
                          return (
                            <tr
                              key={tx.transactionId}
                              className="tx-row"
                              onClick={() => {
                                setTransaction(tx);
                                setBlockedTransition(null);
                              }}
                              style={{
                                ...styles.tr,
                                backgroundColor: isSelected ? '#eff6ff' : undefined,
                              }}
                            >
                              <td style={{ ...styles.td, fontFamily: 'ui-monospace, monospace', fontSize: '12px' }}>
                                {tx.transactionId.slice(0, 8)}…
                              </td>
                              <td style={styles.td}>{tx.paymentMethod}</td>
                              <td style={{ ...styles.td, fontWeight: 600 }}>
                                {formatAmount(tx.amount, tx.currency)}
                              </td>
                              <td style={styles.td}>
                                <span style={getBadgeStyle(tx.status, true)}>{tx.status}</span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    <p style={{ fontSize: '12px', color: '#64748b', padding: '10px 12px', margin: 0 }}>
                      Tip: Click any row to load it into the State Machine diagram and Active Transaction panel.
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: DOUBLE-ENTRY LEDGER BALANCE SHEET */}
            {activeTab === 'ledger' && <LedgerBalanceSheet entries={allLedgerEntries} />}
          </div>
        </div>
      </div>
    </div>
  );
}

const getBadgeStyle = (status, small = false) => {
  const colors = {
    INITIATED: '#64748b',
    PENDING: '#d97706',
    SUCCESS: '#059669',
    FAILED: '#dc2626',
    REFUNDED: '#4f46e5',
  };
  return {
    backgroundColor: colors[status] || '#334155',
    color: '#fff',
    padding: small ? '2px 7px' : '3px 10px',
    borderRadius: '999px',
    fontSize: small ? '11px' : '12px',
    fontWeight: 700,
    letterSpacing: '0.02em',
  };
};

const getLogSourceStyle = (source) => {
  const palette = {
    'IDEMPOTENCY HIT': { bg: '#1e3a8a', color: '#93c5fd' },
    'IDEMPOTENCY CONFLICT (409)': { bg: '#78350f', color: '#fde68a' },
    'HMAC REJECTED (401)': { bg: '#881337', color: '#fda4af' },
    'STATE MACHINE BLOCKED': { bg: '#7f1d1d', color: '#fca5a5' },
    'STRATEGY VALIDATION': { bg: '#7c2d12', color: '#fdba74' },
    'WEBHOOK IDEMPOTENCY': { bg: '#581c87', color: '#d8b4fe' },
    LEDGER: { bg: '#064e3b', color: '#6ee7b7' },
    SCENARIO: { bg: '#312e81', color: '#c7d2fe' },
    ERROR: { bg: '#7f1d1d', color: '#fca5a5' },
  };
  const match = palette[source] || { bg: '#1e293b', color: '#38bdf8' };
  return {
    backgroundColor: match.bg,
    color: match.color,
    padding: '2px 7px',
    borderRadius: '4px',
    fontSize: '11px',
    fontWeight: 700,
  };
};

const styles = {
  page: {
    minHeight: '100vh',
    backgroundColor: '#f1f5f9',
    padding: '20px 16px 40px',
  },
  container: {
    maxWidth: '1240px',
    margin: '0 auto',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '14px',
    marginBottom: '18px',
  },
  title: {
    fontSize: '24px',
    fontWeight: 800,
    color: '#0f172a',
    letterSpacing: '-0.02em',
  },
  subtitle: {
    fontSize: '13px',
    color: '#475569',
    marginTop: '4px',
  },
  headerActions: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    flexWrap: 'wrap',
  },
  sandboxBadge: {
    backgroundColor: '#eff6ff',
    color: '#1d4ed8',
    border: '1px solid #bfdbfe',
    padding: '5px 10px',
    borderRadius: '999px',
    fontSize: '12px',
    fontWeight: 600,
  },
  liveBadge: {
    backgroundColor: '#ecfdf5',
    color: '#047857',
    border: '1px solid #a7f3d0',
    padding: '5px 10px',
    borderRadius: '999px',
    fontSize: '12px',
    fontWeight: 600,
  },
  repoBtn: {
    padding: '6px 12px',
    backgroundColor: '#0f172a',
    color: '#ffffff',
    borderRadius: '8px',
    fontSize: '12px',
    fontWeight: 600,
    textDecoration: 'none',
  },
  scenariosCard: {
    backgroundColor: '#ffffff',
    border: '1px solid #e2e8f0',
    borderRadius: '12px',
    padding: '14px 18px',
    marginBottom: '16px',
    boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
  },
  scenariosHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '10px',
  },
  scenariosLabel: {
    fontSize: '13px',
    fontWeight: 700,
    color: '#0f172a',
  },
  scenarioActiveTag: {
    fontSize: '11px',
    color: '#2563eb',
    backgroundColor: '#eff6ff',
    padding: '2px 8px',
    borderRadius: '999px',
    fontWeight: 600,
  },
  scenariosGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
    gap: '10px',
  },
  scenarioTitle: {
    fontSize: '13px',
    color: '#0f172a',
  },
  scenarioDesc: {
    fontSize: '11px',
    color: '#64748b',
  },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))',
    gap: '20px',
    alignItems: 'start',
  },
  column: {
    display: 'flex',
    flexDirection: 'column',
    gap: '20px',
  },
  card: {
    backgroundColor: '#ffffff',
    border: '1px solid #e2e8f0',
    borderRadius: '12px',
    padding: '20px',
    boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
  },
  cardTitle: {
    fontSize: '17px',
    fontWeight: 700,
  },
  rowBetween: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: '10px',
    marginBottom: '14px',
  },
  row: {
    display: 'flex',
    gap: '10px',
  },
  idempotencyBox: {
    backgroundColor: '#f8fafc',
    border: '1px solid #e2e8f0',
    padding: '10px 12px',
    borderRadius: '8px',
    marginBottom: '14px',
  },
  idempotencyTop: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    flexWrap: 'wrap',
  },
  monoLabel: {
    fontSize: '11px',
    fontWeight: 700,
    textTransform: 'uppercase',
    color: '#475569',
  },
  monoValue: {
    fontFamily: 'ui-monospace, monospace',
    fontSize: '12px',
    color: '#0f172a',
    backgroundColor: '#e2e8f0',
    padding: '1px 6px',
    borderRadius: '4px',
    wordBreak: 'break-all',
  },
  formGroup: {
    marginBottom: '12px',
  },
  label: {
    display: 'block',
    fontSize: '12px',
    fontWeight: 600,
    color: '#475569',
    marginBottom: '4px',
  },
  input: {
    width: '100%',
    padding: '9px 10px',
    borderRadius: '8px',
    border: '1px solid #cbd5e1',
  },
  primaryBtn: {
    width: '100%',
    padding: '11px',
    backgroundColor: '#2563eb',
    color: '#ffffff',
    border: 'none',
    borderRadius: '8px',
    fontSize: '15px',
    fontWeight: 700,
    cursor: 'pointer',
    marginTop: '4px',
  },
  secondaryBtn: {
    padding: '6px 12px',
    backgroundColor: '#f1f5f9',
    color: '#0f172a',
    border: '1px solid #cbd5e1',
    borderRadius: '8px',
    cursor: 'pointer',
    fontSize: '12px',
    fontWeight: 600,
  },
  clearBtn: {
    padding: '4px 10px',
    backgroundColor: 'transparent',
    color: '#64748b',
    border: '1px solid #e2e8f0',
    borderRadius: '6px',
    cursor: 'pointer',
    fontSize: '12px',
  },
  statusBox: {
    marginTop: '18px',
    padding: '14px',
    border: '1px solid #cbd5e1',
    borderRadius: '10px',
    backgroundColor: '#f8fafc',
  },
  metaGrid: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: '10px',
    marginBottom: '12px',
  },
  metaKey: {
    fontSize: '11px',
    color: '#64748b',
    fontWeight: 600,
    textTransform: 'uppercase',
  },
  metaVal: {
    fontSize: '12px',
    fontFamily: 'ui-monospace, monospace',
    color: '#0f172a',
    wordBreak: 'break-all',
    marginTop: '2px',
  },
  bankSimulator: {
    marginTop: '10px',
    padding: '12px',
    backgroundColor: '#fffbeb',
    border: '1px solid #fcd34d',
    borderRadius: '8px',
  },
  approveBtn: {
    flex: 1,
    padding: '9px',
    backgroundColor: '#059669',
    color: '#fff',
    border: 'none',
    borderRadius: '8px',
    cursor: 'pointer',
    fontWeight: 700,
    fontSize: '13px',
  },
  declineBtn: {
    flex: 1,
    padding: '9px',
    backgroundColor: '#dc2626',
    color: '#fff',
    border: 'none',
    borderRadius: '8px',
    cursor: 'pointer',
    fontWeight: 700,
    fontSize: '13px',
  },
  tamperBtn: {
    flex: 1,
    padding: '9px',
    backgroundColor: '#7c2d12',
    color: '#fff',
    border: 'none',
    borderRadius: '8px',
    cursor: 'pointer',
    fontWeight: 700,
    fontSize: '13px',
  },
  tabHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottom: '1px solid #e2e8f0',
    marginBottom: '14px',
    gap: '8px',
  },
  tabList: {
    display: 'flex',
    gap: '2px',
    flexWrap: 'wrap',
  },
  countPill: {
    backgroundColor: '#f1f5f9',
    color: '#475569',
    padding: '1px 6px',
    borderRadius: '999px',
    fontSize: '11px',
    fontWeight: 700,
  },
  logContainer: {
    height: '520px',
    overflowY: 'auto',
    backgroundColor: '#0f172a',
    color: '#e2e8f0',
    padding: '12px',
    borderRadius: '8px',
    fontSize: '12px',
  },
  logItem: {
    borderBottom: '1px solid #1e293b',
    paddingBottom: '10px',
    marginBottom: '10px',
  },
  logHeader: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: '4px',
  },
  logTime: {
    color: '#64748b',
    fontSize: '11px',
    fontFamily: 'ui-monospace, monospace',
  },
  logMessage: {
    color: '#f1f5f9',
    lineHeight: 1.45,
  },
  pre: {
    backgroundColor: '#1e293b',
    padding: '8px',
    borderRadius: '6px',
    overflowX: 'auto',
    margin: '6px 0 0',
    fontSize: '11px',
    color: '#cbd5e1',
  },
  emptyPanel: {
    padding: '40px 16px',
    textAlign: 'center',
    color: '#64748b',
    backgroundColor: '#f8fafc',
    borderRadius: '8px',
    border: '1px dashed #cbd5e1',
    fontSize: '13px',
  },
  tableWrap: {
    border: '1px solid #e2e8f0',
    borderRadius: '8px',
    overflow: 'hidden',
  },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: '13px',
  },
  th: {
    textAlign: 'left',
    padding: '9px 10px',
    backgroundColor: '#f8fafc',
    borderBottom: '1px solid #e2e8f0',
    fontSize: '11px',
    textTransform: 'uppercase',
    color: '#64748b',
  },
  tr: {
    borderBottom: '1px solid #f1f5f9',
  },
  td: {
    padding: '9px 10px',
  },
};
