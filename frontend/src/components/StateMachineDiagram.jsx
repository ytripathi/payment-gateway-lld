const NODE_W = 128;
const NODE_H = 40;

const STATE_META = {
  INITIATED: { x: 96, y: 112, color: '#475569', bg: '#f8fafc', border: '#94a3b8', label: 'INITIATED' },
  PENDING: { x: 356, y: 112, color: '#b45309', bg: '#fffbeb', border: '#f59e0b', label: 'PENDING' },
  SUCCESS: { x: 636, y: 74, color: '#047857', bg: '#ecfdf5', border: '#10b981', label: 'SUCCESS' },
  FAILED: { x: 636, y: 152, color: '#b91c1c', bg: '#fef2f2', border: '#ef4444', label: 'FAILED' },
  REFUNDED: { x: 890, y: 74, color: '#4338ca', bg: '#eef2ff', border: '#6366f1', label: 'REFUNDED' },
};

const EDGES = [
  {
    from: 'INITIATED',
    to: 'PENDING',
    label: 'submitPayment()',
    labelX: 226,
    labelY: 98,
    labelW: 112,
    path: `M ${96 + NODE_W / 2} 112 L ${356 - NODE_W / 2 - 4} 112`,
  },
  {
    from: 'PENDING',
    to: 'SUCCESS',
    label: 'webhook(SUCCESS)',
    labelX: 496,
    labelY: 74,
    labelW: 124,
    path: `M ${356 + NODE_W / 2} 104 C 455 104, 470 74, ${636 - NODE_W / 2 - 4} 74`,
  },
  {
    from: 'PENDING',
    to: 'FAILED',
    label: 'webhook(FAILED)',
    labelX: 496,
    labelY: 152,
    labelW: 118,
    path: `M ${356 + NODE_W / 2} 120 C 455 120, 470 152, ${636 - NODE_W / 2 - 4} 152`,
  },
  {
    from: 'SUCCESS',
    to: 'REFUNDED',
    label: 'refund()',
    labelX: 763,
    labelY: 60,
    labelW: 68,
    path: `M ${636 + NODE_W / 2} 74 L ${890 - NODE_W / 2 - 4} 74`,
  },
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
            Legal transitions enforced by <code style={styles.code}>TransactionState</code> — illegal transitions are rejected at the domain layer.
          </p>
        </div>
        <div style={styles.currentPill}>
          Active State:{' '}
          <strong style={{ color: currentStatus ? STATE_META[currentStatus]?.color : '#64748b' }}>
            {currentStatus || 'IDLE'}
          </strong>
        </div>
      </div>

      <div style={styles.svgWrap}>
        <svg
          viewBox="0 0 990 192"
          style={styles.svg}
          role="img"
          aria-label="Transaction state machine diagram"
        >
          <defs>
            <marker id="arrow-muted" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#94a3b8" />
            </marker>
            <marker id="arrow-active" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#2563eb" />
            </marker>
            <marker id="arrow-blocked" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M 0 1.5 L 8.5 5 L 0 8.5 z" fill="#dc2626" />
            </marker>
          </defs>

          {/* Transition edges */}
          {EDGES.map((edge) => {
            const traversed = isEdgeTraversed(edge.from, edge.to, currentStatus);
            return (
              <g key={`${edge.from}-${edge.to}`}>
                <path
                  d={edge.path}
                  fill="none"
                  stroke={traversed ? '#2563eb' : '#cbd5e1'}
                  strokeWidth={traversed ? 2.2 : 1.6}
                  markerEnd={traversed ? 'url(#arrow-active)' : 'url(#arrow-muted)'}
                />
                <rect
                  x={edge.labelX - edge.labelW / 2}
                  y={edge.labelY - 10}
                  width={edge.labelW}
                  height={20}
                  rx="6"
                  fill={traversed ? '#eff6ff' : '#f8fafc'}
                  stroke={traversed ? '#bfdbfe' : '#e2e8f0'}
                  strokeWidth="1"
                />
                <text
                  x={edge.labelX}
                  y={edge.labelY + 3.5}
                  textAnchor="middle"
                  fontSize="10.5"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  fill={traversed ? '#1d4ed8' : '#64748b'}
                  fontWeight={traversed ? '600' : '500'}
                >
                  {edge.label}
                </text>
              </g>
            );
          })}

          {/* Blocked invalid transition arc */}
          {blockedTransition && STATE_META[blockedTransition.from] && STATE_META[blockedTransition.to] && (
            (() => {
              const from = STATE_META[blockedTransition.from];
              const to = STATE_META[blockedTransition.to];
              const isSelfLoop = blockedTransition.from === blockedTransition.to;
              const isFromFailed = blockedTransition.from === 'FAILED' && blockedTransition.to === 'REFUNDED';

              let pathD;
              let badgeX;
              let badgeY;
              if (isSelfLoop) {
                pathD = `M ${from.x - 24} ${from.y - NODE_H / 2 - 2} C ${from.x - 24} 16, ${from.x + 24} 16, ${from.x + 24} ${from.y - NODE_H / 2 - 4}`;
                badgeX = from.x - 36;
                badgeY = 17;
              } else if (isFromFailed) {
                pathD = `M ${from.x + NODE_W / 2 + 2} ${from.y} C 830 ${from.y}, ${to.x} 140, ${to.x} ${to.y + NODE_H / 2 + 5}`;
                badgeX = 835;
                badgeY = 166;
              } else {
                const startX = from.x;
                const startY = from.y - NODE_H / 2 - 2;
                const endX = to.x;
                const endY = to.y - NODE_H / 2 - 4;
                pathD = `M ${startX} ${startY} C ${startX} 16, ${endX} 16, ${endX} ${endY}`;
                badgeX = (startX + endX) / 2;
                badgeY = 17;
              }

              const badgeText = `✕ BLOCKED: ${blockedTransition.from} → ${blockedTransition.to}`;
              const badgeW = 216;
              return (
                <g>
                  <path
                    d={pathD}
                    fill="none"
                    stroke="#dc2626"
                    strokeWidth="2"
                    strokeDasharray="6 4"
                    markerEnd="url(#arrow-blocked)"
                  />
                  <rect
                    x={badgeX - badgeW / 2}
                    y={badgeY - 11}
                    width={badgeW}
                    height={22}
                    rx="11"
                    fill="#fef2f2"
                    stroke="#fca5a5"
                    strokeWidth="1"
                  />
                  <text
                    x={badgeX}
                    y={badgeY + 3.5}
                    textAnchor="middle"
                    fontSize="10.5"
                    fontWeight="700"
                    fill="#b91c1c"
                  >
                    {badgeText}
                  </text>
                </g>
              );
            })()
          )}

          {/* State nodes */}
          {Object.entries(STATE_META).map(([key, node]) => {
            const isActive = currentStatus === key;
            const isBlockedFrom = blockedTransition?.from === key;
            const halfW = NODE_W / 2;
            const halfH = NODE_H / 2;
            return (
              <g key={key} transform={`translate(${node.x}, ${node.y})`}>
                {isActive && (
                  <rect
                    x={-halfW - 4}
                    y={-halfH - 4}
                    width={NODE_W + 8}
                    height={NODE_H + 8}
                    rx="12"
                    fill="none"
                    stroke={node.border}
                    strokeWidth="2.5"
                    className="state-pulse"
                  />
                )}
                <rect
                  x={-halfW}
                  y={-halfH}
                  width={NODE_W}
                  height={NODE_H}
                  rx="10"
                  fill={isActive ? node.color : node.bg}
                  stroke={isBlockedFrom ? '#dc2626' : isActive ? node.color : node.border}
                  strokeWidth={isActive || isBlockedFrom ? 2 : 1.5}
                />
                <circle
                  cx={-halfW + 18}
                  cy={0}
                  r="4"
                  fill={isActive ? '#ffffff' : node.border}
                />
                <text
                  x={8}
                  y="4"
                  textAnchor="middle"
                  fontSize="11.5"
                  fontWeight="700"
                  letterSpacing="0.03em"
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
    padding: '14px 20px',
    marginBottom: '18px',
    boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
  },
  headerRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: '10px',
    marginBottom: '6px',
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
    padding: '4px 10px',
    borderRadius: '999px',
    color: '#475569',
  },
  svgWrap: {
    width: '100%',
    overflowX: 'auto',
    paddingTop: '4px',
  },
  svg: {
    width: '100%',
    maxWidth: '960px',
    maxHeight: '190px',
    minWidth: '640px',
    margin: '0 auto',
    display: 'block',
  },
  blockedBanner: {
    marginTop: '8px',
    padding: '9px 12px',
    borderRadius: '8px',
    border: '1px solid #fca5a5',
    backgroundColor: '#fef2f2',
    color: '#991b1b',
    fontSize: '13px',
  },
};
