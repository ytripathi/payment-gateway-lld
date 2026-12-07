const STATE_META = {
  INITIATED: { x: 80, y: 78, color: '#64748b', bg: '#f1f5f9', label: 'INITIATED' },
  PENDING: { x: 260, y: 78, color: '#d97706', bg: '#fffbeb', label: 'PENDING' },
  SUCCESS: { x: 460, y: 42, color: '#059669', bg: '#ecfdf5', label: 'SUCCESS' },
  FAILED: { x: 460, y: 122, color: '#dc2626', bg: '#fef2f2', label: 'FAILED' },
  REFUNDED: { x: 660, y: 42, color: '#4f46e5', bg: '#eef2ff', label: 'REFUNDED' },
};

const EDGES = [
  { from: 'INITIATED', to: 'PENDING', label: 'submitPayment()' },
  { from: 'PENDING', to: 'SUCCESS', label: 'webhook(SUCCESS)' },
  { from: 'PENDING', to: 'FAILED', label: 'webhook(FAILED)' },
  { from: 'SUCCESS', to: 'REFUNDED', label: 'refundPayment()' },
];

function isEdgeTraversed(from, to, currentStatus) {
  if (!currentStatus) return false;
  if (from === 'INITIATED' && to === 'PENDING') {
    return ['PENDING', 'SUCCESS', 'FAILED', 'REFUNDED'].includes(currentStatus);
  }
  if (from === 'PENDING' && to === 'SUCCESS') {
    return ['SUCCESS', 'REFUNDED'].includes(currentStatus);
  }
  if (from === 'PENDING' && to === 'FAILED') {
    return currentStatus === 'FAILED';
  }
  if (from === 'SUCCESS' && to === 'REFUNDED') {
    return currentStatus === 'REFUNDED';
  }
  return false;
}

export default function StateMachineDiagram({ currentStatus, blockedTransition }) {
  return (
    <div style={styles.card}>
      <div style={styles.headerRow}>
        <div>
          <h3 style={styles.title}>Live Transaction State Machine (State Pattern)</h3>
          <p style={styles.subtitle}>
            Enforces legal transitions in <code style={styles.code}>TransactionState</code> — terminal and non-settled states reject illegal transitions.
          </p>
        </div>
        <div style={styles.currentPill}>
          Active State:{' '}
          <strong style={{ color: currentStatus ? STATE_META[currentStatus]?.color : '#64748b' }}>
            {currentStatus || 'NONE (Create a payment)'}
          </strong>
        </div>
      </div>

      <div style={styles.svgWrap}>
        <svg viewBox="0 0 760 165" style={styles.svg} role="img" aria-label="Transaction state machine diagram">
          <defs>
            <marker id="arrow-muted" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#cbd5e1" />
            </marker>
            <marker id="arrow-active" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#2563eb" />
            </marker>
            <marker id="arrow-blocked" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#dc2626" />
            </marker>
          </defs>

          {/* Valid transition edges */}
          {EDGES.map((edge) => {
            const from = STATE_META[edge.from];
            const to = STATE_META[edge.to];
            const traversed = isEdgeTraversed(edge.from, edge.to, currentStatus);
            const x1 = from.x + 56;
            const y1 = from.y;
            const x2 = to.x - 58;
            const y2 = to.y;
            const midX = (x1 + x2) / 2;
            const midY = (y1 + y2) / 2 + (y1 === y2 ? -10 : edge.to === 'SUCCESS' ? -10 : 14);

            return (
              <g key={`${edge.from}-${edge.to}`}>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={traversed ? '#2563eb' : '#cbd5e1'}
                  strokeWidth={traversed ? 2.5 : 1.75}
                  markerEnd={traversed ? 'url(#arrow-active)' : 'url(#arrow-muted)'}
                />
                <text
                  x={midX}
                  y={midY}
                  textAnchor="middle"
                  fontSize="10"
                  fontFamily="ui-monospace, monospace"
                  fill={traversed ? '#1d4ed8' : '#64748b'}
                  fontWeight={traversed ? '600' : '400'}
                >
                  {edge.label}
                </text>
              </g>
            );
          })}

          {/* Blocked invalid transition dashed red arc */}
          {blockedTransition && STATE_META[blockedTransition.from] && STATE_META[blockedTransition.to] && (
            (() => {
              const from = STATE_META[blockedTransition.from];
              const to = STATE_META[blockedTransition.to];
              const controlY = Math.min(from.y, to.y) - 34;
              const pathD = `M ${from.x} ${from.y - 22} Q ${(from.x + to.x) / 2} ${controlY} ${to.x} ${to.y - 22}`;
              return (
                <g>
                  <path
                    d={pathD}
                    fill="none"
                    stroke="#dc2626"
                    strokeWidth="2.2"
                    strokeDasharray="5 4"
                    markerEnd="url(#arrow-blocked)"
                  />
                  <text
                    x={(from.x + to.x) / 2}
                    y={Math.max(12, controlY + 10)}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="700"
                    fill="#dc2626"
                  >
                    ✕ BLOCKED ({blockedTransition.from} → {blockedTransition.to})
                  </text>
                </g>
              );
            })()
          )}

          {/* State nodes */}
          {Object.entries(STATE_META).map(([key, node]) => {
            const isActive = currentStatus === key;
            const isBlockedFrom = blockedTransition?.from === key;
            return (
              <g key={key} transform={`translate(${node.x}, ${node.y})`}>
                {isActive && (
                  <rect
                    x="-58"
                    y="-22"
                    width="116"
                    height="44"
                    rx="11"
                    fill="none"
                    stroke={node.color}
                    strokeWidth="2.5"
                    className="state-pulse"
                  />
                )}
                <rect
                  x="-54"
                  y="-19"
                  width="108"
                  height="38"
                  rx="9"
                  fill={isActive ? node.color : node.bg}
                  stroke={isBlockedFrom ? '#dc2626' : node.color}
                  strokeWidth={isActive || isBlockedFrom ? 2.5 : 1.5}
                />
                <text
                  x="0"
                  y="4"
                  textAnchor="middle"
                  fontSize="12"
                  fontWeight="700"
                  fill={isActive ? '#ffffff' : node.color}
                >
                  {node.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {blockedTransition && (
        <div key={blockedTransition.id} className="blocked-alert" style={styles.blockedBanner}>
          <strong>🛡️ State Machine Guard Blocked Transition:</strong> {blockedTransition.message}
        </div>
      )}
    </div>
  );
}

const styles = {
  card: {
    backgroundColor: '#ffffff',
    border: '1px solid #e2e8f0',
    borderRadius: '12px',
    padding: '16px 20px',
    marginBottom: '20px',
    boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
  },
  headerRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '10px',
    marginBottom: '10px',
  },
  title: {
    fontSize: '15px',
    fontWeight: 700,
    color: '#0f172a',
  },
  subtitle: {
    fontSize: '12px',
    color: '#64748b',
    marginTop: '2px',
  },
  code: {
    fontFamily: 'ui-monospace, monospace',
    backgroundColor: '#f1f5f9',
    padding: '1px 5px',
    borderRadius: '4px',
    color: '#0f172a',
  },
  currentPill: {
    fontSize: '12px',
    backgroundColor: '#f8fafc',
    border: '1px solid #e2e8f0',
    padding: '5px 10px',
    borderRadius: '999px',
    color: '#475569',
  },
  svgWrap: {
    width: '100%',
    overflowX: 'auto',
  },
  svg: {
    width: '100%',
    minWidth: '580px',
    height: 'auto',
    display: 'block',
  },
  blockedBanner: {
    marginTop: '10px',
    padding: '10px 12px',
    borderRadius: '8px',
    border: '1px solid #fca5a5',
    backgroundColor: '#fef2f2',
    color: '#991b1b',
    fontSize: '13px',
  },
};
