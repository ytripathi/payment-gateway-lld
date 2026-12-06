import { useState } from 'react';
import {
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

export default function App() {
  const [sandboxMode, setSandboxMode] = useState(DEFAULT_SANDBOX_MODE);

  // Payment Form State
  const [amount, setAmount] = useState(1500); // Stored in major unit in UI, converted to paise/cents for API
  const [currency] = useState('INR');
  const [paymentMethod, setPaymentMethod] = useState('CARD');

  // Payment Details
  const [cardNumber, setCardNumber] = useState('4111222233334444');
  const [expiry, setExpiry] = useState('12/28');
  const [cvv, setCvv] = useState('123');
  const [upiId, setUpiId] = useState('user@okaxis');

  // LLD Concepts State
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [transaction, setTransaction] = useState(null);
  const [ledgerEntries, setLedgerEntries] = useState([]);
  const [loading, setLoading] = useState(false);
  const [logs, setLogs] = useState(() => [
    {
      time: new Date().toLocaleTimeString(),
      source: 'SYSTEM',
      message: 'Sandbox initialized. Ready to process payments.',
      data: null,
    },
  ]);

  const addLog = (source, message, data = null) => {
    const time = new Date().toLocaleTimeString();
    setLogs((prev) => [{ time, source, message, data }, ...prev]);
  };

  // Generate a new Idempotency Key for a fresh order
  const generateNewOrder = () => {
    const newKey = crypto.randomUUID();
    setIdempotencyKey(newKey);
    setTransaction(null);
    setLedgerEntries([]);
    addLog('SYSTEM', `Generated new Idempotency-Key: ${newKey}`);
  };

  const toggleMode = () => {
    const nextMode = !sandboxMode;
    setSandboxMode(nextMode);
    setTransaction(null);
    setLedgerEntries([]);
    addLog(
      'SYSTEM',
      nextMode
        ? 'Switched to In-Browser Sandbox Mode (mirrors Spring Boot LLD patterns)'
        : `Switched to Spring Boot Backend Mode (${API_BASE_URL})`
    );
  };

  // Step 1: Initiate Payment (POST /payments)
  const handleInitiatePayment = async (e) => {
    e.preventDefault();
    setLoading(true);

    // Convert to smallest currency unit (e.g., 1500 INR -> 150000 paise)
    const amountInSmallestUnit = Math.round(Number(amount) * 100);

    const payload = {
      merchantId: 'MERCH_001',
      amount: amountInSmallestUnit,
      currency,
      paymentMethod,
      paymentDetails:
        paymentMethod === 'CARD'
          ? { cardNumber, expiry, cvv }
          : { upiId },
    };

    const targetLabel = sandboxMode ? 'FRONTEND -> SANDBOX' : 'FRONTEND -> BACKEND';
    const sourceLabel = sandboxMode ? 'SANDBOX -> FRONTEND' : 'BACKEND -> FRONTEND';
    addLog(targetLabel, `POST /payments (Idempotency-Key: ${idempotencyKey})`, payload);

    try {
      let ok;
      let data;

      if (sandboxMode) {
        const res = await mockInitiatePayment(idempotencyKey, payload);
        ok = res.ok;
        data = res.data;
      } else {
        const response = await fetch(`${API_BASE_URL}/payments`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': idempotencyKey,
          },
          body: JSON.stringify(payload),
        });
        ok = response.ok;
        data = await response.json();
      }

      if (!ok) {
        addLog('VALIDATION ERROR', data.message || 'Payment validation failed', data);
      } else {
        setTransaction(data);
        addLog(sourceLabel, `Response Status: ${data.status}`, data);
      }
    } catch {
      addLog(
        'ERROR',
        `Failed to connect to Spring Boot backend (${API_BASE_URL}). Start it locally or switch to Browser Sandbox Mode.`
      );
    } finally {
      setLoading(false);
    }
  };

  // Step 2: Simulate Bank Webhook Callback (POST /webhooks/bank)
  const handleSimulateBankWebhook = async (bankStatus) => {
    if (!transaction) return;
    setLoading(true);

    const webhookPayload = {
      transactionId: transaction.transactionId,
      pspReferenceId: `PSP_${Math.floor(Math.random() * 1000000)}`,
      status: bankStatus, // 'SUCCESS' or 'FAILED'
    };

    const targetLabel = sandboxMode ? 'BANK SIMULATOR -> SANDBOX' : 'BANK SIMULATOR -> BACKEND';
    const sourceLabel = sandboxMode ? 'SANDBOX -> FRONTEND' : 'BACKEND -> FRONTEND';
    addLog(targetLabel, `POST /webhooks/bank (${bankStatus})`, webhookPayload);

    try {
      let ok;
      let updatedTx;

      if (sandboxMode) {
        const res = await mockProcessWebhook(webhookPayload);
        ok = res.ok;
        updatedTx = res.data;
      } else {
        const response = await fetch(`${API_BASE_URL}/webhooks/bank`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(webhookPayload),
        });
        ok = response.ok;
        updatedTx = await response.json();
      }

      if (!ok) {
        addLog('BACKEND ERROR', updatedTx.message || 'Webhook processing failed', updatedTx);
      } else {
        setTransaction(updatedTx);
        addLog(sourceLabel, `Transaction Updated to: ${updatedTx.status}`, updatedTx);
      }
    } catch {
      addLog('ERROR', 'Webhook call failed.');
    } finally {
      setLoading(false);
    }
  };

  // Step 3: Trigger Refund (Tests State Pattern transitions)
  const handleRefund = async () => {
    if (!transaction) return;
    setLoading(true);
    const targetLabel = sandboxMode ? 'FRONTEND -> SANDBOX' : 'FRONTEND -> BACKEND';
    const sourceLabel = sandboxMode ? 'SANDBOX -> FRONTEND' : 'BACKEND -> FRONTEND';
    addLog(targetLabel, `POST /payments/${transaction.transactionId}/refund`);

    try {
      let ok;
      let updatedTx;

      if (sandboxMode) {
        const res = await mockRefundPayment(transaction.transactionId);
        ok = res.ok;
        updatedTx = res.data;
      } else {
        const response = await fetch(`${API_BASE_URL}/payments/${transaction.transactionId}/refund`, {
          method: 'POST',
        });
        ok = response.ok;
        updatedTx = await response.json();
      }

      if (!ok) {
        addLog('STATE MACHINE REJECTED', updatedTx.message || 'Refund rejected by State Machine', updatedTx);
      } else {
        setTransaction(updatedTx);
        addLog(sourceLabel, `Refund Processed: ${updatedTx.status}`, updatedTx);
      }
    } catch {
      addLog('ERROR', 'Refund request failed.');
    } finally {
      setLoading(false);
    }
  };

  // Step 4: Inspect Double-Entry Ledger Entries (GET /payments/{id}/ledger)
  const handleFetchLedger = async () => {
    if (!transaction) return;
    setLoading(true);
    const targetLabel = sandboxMode ? 'FRONTEND -> SANDBOX' : 'FRONTEND -> BACKEND';
    const sourceLabel = sandboxMode ? 'SANDBOX -> FRONTEND' : 'BACKEND -> FRONTEND';
    addLog(targetLabel, `GET /payments/${transaction.transactionId}/ledger`);

    try {
      let entries;
      if (sandboxMode) {
        const res = await mockGetLedgerEntries(transaction.transactionId);
        entries = res.data;
      } else {
        const response = await fetch(`${API_BASE_URL}/payments/${transaction.transactionId}/ledger`);
        entries = await response.json();
      }

      setLedgerEntries(entries);
      addLog(sourceLabel, `Loaded ${entries.length} double-entry ledger record(s)`, entries);
    } catch {
      addLog('ERROR', 'Failed to fetch ledger entries.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={styles.container}>
      <h1 style={styles.header}>💳 Payment Gateway LLD Sandbox</h1>

      <div style={styles.modeBanner}>
        <div>
          <span style={sandboxMode ? styles.sandboxBadge : styles.liveBadge}>
            {sandboxMode ? 'Interactive Browser Sandbox' : 'Spring Boot Backend'}
          </span>
          <span style={styles.modeDescription}>
            {sandboxMode
              ? 'Simulating Idempotency, Strategy, Adapter, State Machine & Double-Entry Ledger in-browser.'
              : `Connected to ${API_BASE_URL}`}
          </span>
        </div>
        <div style={styles.modeActions}>
          <button onClick={toggleMode} style={styles.secondaryBtn}>
            Switch to {sandboxMode ? 'Spring Boot API' : 'Browser Sandbox'}
          </button>
          <a
            href="https://github.com/ytripathi/payment-gateway-lld"
            target="_blank"
            rel="noreferrer"
            style={styles.repoLink}
          >
            View Source on GitHub ↗
          </a>
        </div>
      </div>

      <div style={styles.grid}>
        {/* LEFT COLUMN: CHECKOUT UI */}
        <div style={styles.card}>
          <div style={styles.rowBetween}>
            <h2>Checkout</h2>
            <button onClick={generateNewOrder} style={styles.secondaryBtn}>
              + New Order (Reset Key)
            </button>
          </div>

          <div style={styles.idempotencyBox}>
            <small><strong>Idempotency-Key:</strong> {idempotencyKey}</small>
            <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#555' }}>
              Tip: Click "Pay Now" multiple times with the same key to test Idempotency!
            </p>
          </div>

          <form onSubmit={handleInitiatePayment}>
            <div style={styles.formGroup}>
              <label>Amount ({currency})</label>
              <input
                type="number"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                style={styles.input}
                required
              />
            </div>

            <div style={styles.formGroup}>
              <label>Payment Method (Strategy Pattern)</label>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                style={styles.input}
              >
                <option value="CARD">Credit / Debit Card</option>
                <option value="UPI">UPI</option>
              </select>
            </div>

            {paymentMethod === 'CARD' ? (
              <>
                <div style={styles.formGroup}>
                  <label>Card Number</label>
                  <input
                    type="text"
                    value={cardNumber}
                    onChange={(e) => setCardNumber(e.target.value)}
                    style={styles.input}
                  />
                </div>
                <div style={styles.row}>
                  <div style={{ flex: 1 }}>
                    <label>Expiry</label>
                    <input
                      type="text"
                      value={expiry}
                      onChange={(e) => setExpiry(e.target.value)}
                      style={styles.input}
                    />
                  </div>
                  <div style={{ flex: 1 }}>
                    <label>CVV</label>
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
                <label>UPI ID</label>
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

          {/* TRANSACTION STATUS & BANK SIMULATOR */}
          {transaction && (
            <div style={styles.statusBox}>
              <h3>Transaction State: <span style={getBadgeStyle(transaction.status)}>{transaction.status}</span></h3>
              <p><strong>TX ID:</strong> {transaction.transactionId}</p>
              <p><strong>PSP Ref:</strong> {transaction.pspReferenceId}</p>
              <p><strong>Amount (Smallest Unit):</strong> {transaction.amount} {transaction.currency}</p>

              {/* Show Bank Simulator only when PENDING */}
              {transaction.status === 'PENDING' && (
                <div style={styles.bankSimulator}>
                  <h4>🏦 Mock Bank / PSP Simulator (Async Webhook)</h4>
                  <p style={{ fontSize: '13px' }}>
                    The gateway is waiting for the bank's webhook. Simulate the bank's response:
                  </p>
                  <div style={styles.row}>
                    <button
                      onClick={() => handleSimulateBankWebhook('SUCCESS')}
                      style={styles.approveBtn}
                    >
                      ✅ Approve Payment
                    </button>
                    <button
                      onClick={() => handleSimulateBankWebhook('FAILED')}
                      style={styles.declineBtn}
                    >
                      ❌ Decline Payment
                    </button>
                  </div>
                </div>
              )}

              {/* Test State Pattern & Double-Entry Ledger */}
              <div style={{ ...styles.row, marginTop: '15px', flexWrap: 'wrap' }}>
                <button onClick={handleRefund} style={styles.secondaryBtn}>
                  Test State Transition: Request Refund
                </button>
                <button onClick={handleFetchLedger} style={styles.secondaryBtn}>
                  📒 View Double-Entry Ledger
                </button>
              </div>

              {ledgerEntries.length > 0 && (
                <div style={styles.ledgerBox}>
                  <h4 style={{ margin: '0 0 8px' }}>Double-Entry Ledger</h4>
                  {ledgerEntries.map((entry) => (
                    <div key={entry.id} style={styles.ledgerRow}>
                      <span style={entry.type === 'DEBIT' ? styles.debitTag : styles.creditTag}>
                        {entry.type}
                      </span>
                      <span style={{ flex: 1 }}>{entry.accountId}</span>
                      <strong>{entry.amount} {transaction.currency}</strong>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: LLD AUDIT LOGS */}
        <div style={styles.card}>
          <div style={styles.rowBetween}>
            <h2>System & Network Logs</h2>
            <button onClick={() => setLogs([])} style={styles.secondaryBtn}>Clear</button>
          </div>
          <div style={styles.logContainer}>
            {logs.map((log, idx) => (
              <div key={idx} style={styles.logItem}>
                <div style={styles.logHeader}>
                  <span>[{log.time}] <strong>{log.source}</strong></span>
                </div>
                <div>{log.message}</div>
                {log.data && (
                  <pre style={styles.pre}>{JSON.stringify(log.data, null, 2)}</pre>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

const getBadgeStyle = (status) => {
  const colors = {
    INITIATED: '#6c757d',
    PENDING: '#f59e0b',
    SUCCESS: '#10b981',
    FAILED: '#ef4444',
    REFUNDED: '#6366f1',
  };
  return {
    backgroundColor: colors[status] || '#333',
    color: '#fff',
    padding: '3px 8px',
    borderRadius: '4px',
    fontSize: '14px',
  };
};

const styles = {
  container: { fontFamily: 'system-ui, sans-serif', maxWidth: '1200px', margin: '0 auto', padding: '20px', backgroundColor: '#f8fafc', minHeight: '100vh' },
  header: { textAlign: 'center', color: '#1e293b', marginBottom: '16px' },
  modeBanner: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', backgroundColor: '#fff', padding: '12px 16px', borderRadius: '10px', marginBottom: '20px', border: '1px solid #e2e8f0' },
  sandboxBadge: { backgroundColor: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe', padding: '3px 10px', borderRadius: '999px', fontSize: '12px', fontWeight: 600, marginRight: '10px' },
  liveBadge: { backgroundColor: '#ecfdf5', color: '#047857', border: '1px solid #a7f3d0', padding: '3px 10px', borderRadius: '999px', fontSize: '12px', fontWeight: 600, marginRight: '10px' },
  modeDescription: { fontSize: '13px', color: '#475569' },
  modeActions: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' },
  repoLink: { fontSize: '13px', color: '#2563eb', textDecoration: 'none', fontWeight: 600 },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '24px' },
  card: { backgroundColor: '#fff', padding: '24px', borderRadius: '12px', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' },
  rowBetween: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' },
  row: { display: 'flex', gap: '12px' },
  idempotencyBox: { backgroundColor: '#f1f5f9', padding: '10px', borderRadius: '6px', marginBottom: '16px', wordBreak: 'break-all' },
  formGroup: { marginBottom: '14px' },
  input: { width: '100%', padding: '10px', marginTop: '4px', borderRadius: '6px', border: '1px solid #cbd5e1', boxSizing: 'border-box' },
  primaryBtn: { width: '100%', padding: '12px', backgroundColor: '#2563eb', color: '#fff', border: 'none', borderRadius: '6px', fontSize: '16px', fontWeight: 'bold', cursor: 'pointer', marginTop: '8px' },
  secondaryBtn: { padding: '6px 12px', backgroundColor: '#e2e8f0', color: '#1e293b', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '13px' },
  statusBox: { marginTop: '20px', padding: '16px', border: '1px solid #e2e8f0', borderRadius: '8px', backgroundColor: '#f8fafc' },
  bankSimulator: { marginTop: '12px', padding: '12px', backgroundColor: '#fffbeb', border: '1px solid #fcd34d', borderRadius: '6px' },
  approveBtn: { flex: 1, padding: '10px', backgroundColor: '#10b981', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' },
  declineBtn: { flex: 1, padding: '10px', backgroundColor: '#ef4444', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold' },
  ledgerBox: { marginTop: '14px', padding: '12px', backgroundColor: '#fff', border: '1px solid #cbd5e1', borderRadius: '6px', fontSize: '13px' },
  ledgerRow: { display: 'flex', alignItems: 'center', gap: '8px', padding: '4px 0', borderBottom: '1px solid #f1f5f9' },
  debitTag: { backgroundColor: '#fee2e2', color: '#b91c1c', padding: '2px 6px', borderRadius: '4px', fontSize: '11px', fontWeight: 700 },
  creditTag: { backgroundColor: '#dcfce7', color: '#15803d', padding: '2px 6px', borderRadius: '4px', fontSize: '11px', fontWeight: 700 },
  logContainer: { height: '550px', overflowY: 'auto', backgroundColor: '#0f172a', color: '#e2e8f0', padding: '12px', borderRadius: '8px', fontSize: '12px' },
  logItem: { borderBottom: '1px solid #334155', paddingBottom: '8px', marginBottom: '8px' },
  logHeader: { color: '#38bdf8', marginBottom: '4px' },
  pre: { backgroundColor: '#1e293b', padding: '8px', borderRadius: '4px', overflowX: 'auto', margin: '4px 0 0' },
};
