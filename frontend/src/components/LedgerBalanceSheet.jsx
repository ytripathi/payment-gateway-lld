function formatCurrency(minorUnits, currency = 'INR') {
  const major = (minorUnits / 100).toFixed(2);
  return `${currency} ${major}`;
}

export default function LedgerBalanceSheet({ entries }) {
  const totalDebits = entries
    .filter((e) => e.type === 'DEBIT')
    .reduce((sum, e) => sum + e.amount, 0);

  const totalCredits = entries
    .filter((e) => e.type === 'CREDIT')
    .reduce((sum, e) => sum + e.amount, 0);

  const isBalanced = totalDebits === totalCredits;

  const accountSummary = entries.reduce((acc, entry) => {
    if (!acc[entry.accountId]) {
      acc[entry.accountId] = { accountId: entry.accountId, debits: 0, credits: 0 };
    }
    if (entry.type === 'DEBIT') {
      acc[entry.accountId].debits += entry.amount;
    } else {
      acc[entry.accountId].credits += entry.amount;
    }
    return acc;
  }, {});

  const accounts = Object.values(accountSummary);

  return (
    <div style={styles.container}>
      {/* Double-Entry Accounting Invariant Banner */}
      <div style={isBalanced ? styles.balancedBanner : styles.unbalancedBanner}>
        <div>
          <div style={styles.bannerTitle}>
            {isBalanced ? '✓ Double-Entry Invariant Satisfied' : '⚠ Ledger Imbalance Detected'}
          </div>
          <div style={styles.bannerSub}>
            Every settled payment and refund creates paired DEBIT &amp; CREDIT entries (∑ Debits === ∑ Credits).
          </div>
        </div>
        <div style={styles.totalsPill}>
          <span>Debits: <strong>{formatCurrency(totalDebits)}</strong></span>
          <span style={{ opacity: 0.4 }}>|</span>
          <span>Credits: <strong>{formatCurrency(totalCredits)}</strong></span>
        </div>
      </div>

      {/* Account Balance Cards */}
      {accounts.length > 0 ? (
        <div style={styles.accountsGrid}>
          {accounts.map((acc) => {
            const net = acc.credits - acc.debits;
            return (
              <div key={acc.accountId} style={styles.accountCard}>
                <div style={styles.accountName}>{acc.accountId}</div>
                <div style={styles.netValue}>
                  {net >= 0 ? '+' : ''}
                  {formatCurrency(net)}
                </div>
                <div style={styles.accountMeta}>
                  <span style={{ color: '#b91c1c' }}>DR {formatCurrency(acc.debits)}</span>
                  <span style={{ color: '#15803d' }}>CR {formatCurrency(acc.credits)}</span>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div style={styles.emptyState}>
          No ledger entries yet. Approve a payment (or click <strong>Full Payment + Settlement</strong>) to record paired double-entry settlement rows.
        </div>
      )}

      {/* Full Ledger Journal */}
      {entries.length > 0 && (
        <div style={styles.tableWrap}>
          <table style={styles.table}>
            <thead>
              <tr>
                <th style={styles.th}>Type</th>
                <th style={styles.th}>Account</th>
                <th style={styles.th}>Amount</th>
                <th style={styles.th}>Transaction</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id} style={styles.tr}>
                  <td style={styles.td}>
                    <span style={entry.type === 'DEBIT' ? styles.debitTag : styles.creditTag}>
                      {entry.type}
                    </span>
                  </td>
                  <td style={{ ...styles.td, fontFamily: 'ui-monospace, monospace', fontSize: '12px' }}>
                    {entry.accountId}
                  </td>
                  <td style={{ ...styles.td, fontWeight: 600 }}>
                    {formatCurrency(entry.amount, entry.currency || 'INR')}
                  </td>
                  <td style={{ ...styles.td, fontFamily: 'ui-monospace, monospace', fontSize: '11px', color: '#64748b' }}>
                    {String(entry.transactionId).slice(0, 8)}…
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const styles = {
  container: {
    display: 'flex',
    flexDirection: 'column',
    gap: '14px',
  },
  balancedBanner: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '10px',
    padding: '12px 14px',
    borderRadius: '8px',
    backgroundColor: '#ecfdf5',
    border: '1px solid #a7f3d0',
    color: '#065f46',
  },
  unbalancedBanner: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '10px',
    padding: '12px 14px',
    borderRadius: '8px',
    backgroundColor: '#fef2f2',
    border: '1px solid #fecaca',
    color: '#991b1b',
  },
  bannerTitle: {
    fontWeight: 700,
    fontSize: '13px',
  },
  bannerSub: {
    fontSize: '12px',
    opacity: 0.9,
    marginTop: '2px',
  },
  totalsPill: {
    display: 'flex',
    gap: '8px',
    fontSize: '12px',
    backgroundColor: 'rgba(255,255,255,0.75)',
    padding: '5px 10px',
    borderRadius: '6px',
  },
  accountsGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
    gap: '10px',
  },
  accountCard: {
    padding: '12px',
    borderRadius: '8px',
    border: '1px solid #e2e8f0',
    backgroundColor: '#f8fafc',
  },
  accountName: {
    fontSize: '11px',
    fontWeight: 700,
    fontFamily: 'ui-monospace, monospace',
    color: '#475569',
    marginBottom: '4px',
  },
  netValue: {
    fontSize: '18px',
    fontWeight: 700,
    color: '#0f172a',
    marginBottom: '6px',
  },
  accountMeta: {
    display: 'flex',
    justifyContent: 'space-between',
    fontSize: '11px',
    fontWeight: 600,
  },
  emptyState: {
    padding: '28px 16px',
    textAlign: 'center',
    color: '#64748b',
    backgroundColor: '#f8fafc',
    borderRadius: '8px',
    border: '1px dashed #cbd5e1',
    fontSize: '13px',
  },
  tableWrap: {
    maxHeight: '340px',
    overflowY: 'auto',
    border: '1px solid #e2e8f0',
    borderRadius: '8px',
  },
  table: {
    width: '100%',
    borderCollapse: 'collapse',
    fontSize: '13px',
  },
  th: {
    textAlign: 'left',
    padding: '8px 10px',
    backgroundColor: '#f8fafc',
    borderBottom: '1px solid #e2e8f0',
    fontSize: '11px',
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
    color: '#64748b',
    position: 'sticky',
    top: 0,
  },
  tr: {
    borderBottom: '1px solid #f1f5f9',
  },
  td: {
    padding: '8px 10px',
  },
  debitTag: {
    backgroundColor: '#fee2e2',
    color: '#b91c1c',
    padding: '2px 7px',
    borderRadius: '4px',
    fontSize: '11px',
    fontWeight: 700,
  },
  creditTag: {
    backgroundColor: '#dcfce7',
    color: '#15803d',
    padding: '2px 7px',
    borderRadius: '4px',
    fontSize: '11px',
    fontWeight: 700,
  },
};
