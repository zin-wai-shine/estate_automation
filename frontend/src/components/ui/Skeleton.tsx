import React from 'react';

export interface SkeletonProps {
  width?: string | number;
  height?: string | number;
  borderRadius?: string | number;
  muted?: boolean;
  style?: React.CSSProperties;
  className?: string;
}

/**
 * Base shimmer skeleton block adapted to the app's dark, charcoal, and light themes.
 */
export const Skeleton: React.FC<SkeletonProps> = ({
  width = '100%',
  height = '14px',
  borderRadius = '6px',
  muted = false,
  style,
  className = '',
}) => (
  <div
    aria-hidden="true"
    className={`${muted ? 'ea-skeleton-muted' : 'ea-skeleton'} ${className}`.trim()}
    style={{
      width,
      height,
      borderRadius,
      flexShrink: 0,
      ...style,
    }}
  />
);

/**
 * Renders shimmering table rows matching the active column count inside DataTable.
 */
export const DataTableSkeletonRows: React.FC<{
  columnsCount: number;
  rowsCount?: number;
  showRowAvatar?: boolean;
}> = ({ columnsCount, rowsCount = 6, showRowAvatar = true }) => {
  const safeCols = Math.max(1, columnsCount);
  return (
    <>
      {Array.from({ length: rowsCount }).map((_, rIdx) => (
        <tr
          key={rIdx}
          style={{
            borderBottom: '1px solid var(--border-color)',
          }}
        >
          {Array.from({ length: safeCols }).map((__, cIdx) => {
            const isCheckboxCol = cIdx === 0 && safeCols >= 5;
            const isActionCol = cIdx === safeCols - 1 && safeCols >= 4;
            const isAvatarCol = showRowAvatar && (cIdx === 0 || cIdx === 1);
            return (
              <td
                key={cIdx}
                style={{
                  padding: isCheckboxCol ? '0.85rem 0.5rem' : '0.85rem 1rem',
                  verticalAlign: 'middle',
                }}
              >
                {isCheckboxCol ? (
                  <div style={{ display: 'flex', justifyContent: 'center' }}>
                    <Skeleton width="15px" height="15px" borderRadius="4px" muted />
                  </div>
                ) : isActionCol ? (
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px' }}>
                    <Skeleton width="28px" height="28px" borderRadius="6px" muted />
                    <Skeleton width="28px" height="28px" borderRadius="6px" muted />
                  </div>
                ) : isAvatarCol ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <Skeleton width="38px" height="32px" borderRadius="6px" />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
                      <Skeleton width={rIdx % 2 === 0 ? '72%' : '58%'} height="13px" />
                      <Skeleton width={rIdx % 2 === 0 ? '48%' : '40%'} height="10px" muted />
                    </div>
                  </div>
                ) : (
                  <Skeleton
                    width={cIdx === 2 ? '140px' : cIdx % 2 === 0 ? '68%' : '82%'}
                    height="13px"
                    muted={cIdx > 5}
                  />
                )}
              </td>
            );
          })}
        </tr>
      ))}
    </>
  );
};

/**
 * Real-estate property cards grid skeleton (16:10 property photo slot + condo specs + price badge).
 */
export const PropertyCardsGridSkeleton: React.FC<{ count?: number }> = ({ count = 6 }) => (
  <div
    style={{
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
      gap: '1rem',
    }}
  >
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        style={{
          backgroundColor: 'var(--bg-secondary)',
          border: '1px solid var(--border-color)',
          borderRadius: '12px',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Property Cover Slot */}
        <Skeleton width="100%" height="146px" borderRadius="0px" muted />
        <div style={{ padding: '0.95rem 1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
            <Skeleton width="88px" height="20px" borderRadius="999px" />
            <Skeleton width="76px" height="16px" borderRadius="6px" />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <Skeleton width="78%" height="15px" />
            <Skeleton width="56%" height="11px" muted />
          </div>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            <Skeleton width="58px" height="20px" borderRadius="6px" muted />
            <Skeleton width="66px" height="20px" borderRadius="6px" muted />
            <Skeleton width="52px" height="20px" borderRadius="6px" muted />
          </div>
          <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '0.65rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Skeleton width="95px" height="11px" muted />
            <Skeleton width="72px" height="26px" borderRadius="6px" />
          </div>
        </div>
      </div>
    ))}
  </div>
);

/**
 * Photo thumbnail strip skeleton for folder/album/upload grids.
 */
export const PhotoStripSkeleton: React.FC<{ count?: number; tileSize?: number }> = ({
  count = 4,
  tileSize = 64,
}) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', overflow: 'hidden', padding: '2px 0' }}>
    {Array.from({ length: count }).map((_, idx) => (
      <Skeleton
        key={idx}
        width={`${tileSize}px`}
        height={`${tileSize}px`}
        borderRadius="8px"
      />
    ))}
  </div>
);

/**
 * Facebook Page discovery modal list skeleton.
 */
export const PageSelectionListSkeleton: React.FC<{ count?: number }> = ({ count = 4 }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', padding: '0.25rem 0' }}>
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          padding: '0.875rem 1rem',
          borderRadius: '10px',
          backgroundColor: 'var(--bg-secondary)',
          border: '1px solid var(--border-color)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1 }}>
          <Skeleton width="42px" height="42px" borderRadius="50%" />
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
            <Skeleton width={idx % 2 === 0 ? '48%' : '58%'} height="14px" />
            <Skeleton width="32%" height="11px" muted />
          </div>
        </div>
        <Skeleton width="88px" height="30px" borderRadius="7px" />
      </div>
    ))}
  </div>
);

const WorkflowCardSkeleton: React.FC = () => (
  <div
    style={{
      backgroundColor: 'var(--bg-surface)',
      border: '0.5px solid var(--border-color)',
      borderRadius: '16px',
      padding: '14px 16px',
      minHeight: '112px',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      boxShadow: 'var(--shadow-sm)',
    }}
  >
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
      <Skeleton width="62%" height="14px" borderRadius="9999px" />
      <Skeleton width="28px" height="28px" borderRadius="9999px" muted />
    </div>
    <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', paddingTop: '6px' }}>
      <Skeleton width="44px" height="44px" borderRadius="14px" muted />
    </div>
  </div>
);

const MOBILE_WORKFLOW_SKELETON_WIDTHS = ['38%', '46%', '36%', '48%', '62%', '50%', '39%', '47%', '58%', '54%'];

/**
 * Matches the exact Create Workflow -> Workflow Formats page layout (Pinned, Groups, Other Workflows on desktop;
 * Import/Group pills + All Workflows single-row Apple cards on mobile).
 */
export const WorkflowListSkeleton: React.FC = () => (
  <>
    <div className="ea-wf-list-skeleton-desktop" style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
      {/* Workflow Formats Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', paddingBottom: '0.25rem' }}>
        <Skeleton width="36px" height="36px" borderRadius="11px" />
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
          <Skeleton width="154px" height="18px" borderRadius="9999px" />
          <Skeleton width="78px" height="24px" borderRadius="9999px" muted />
        </div>
      </div>

      {/* Pinned / Short Group Section */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Skeleton width="14px" height="14px" borderRadius="4px" muted />
            <Skeleton width="92px" height="13px" borderRadius="9999px" />
            <Skeleton width="24px" height="19px" borderRadius="9999px" muted />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Skeleton width="84px" height="28px" borderRadius="9999px" muted />
            <Skeleton width="28px" height="28px" borderRadius="9999px" muted />
            <Skeleton width="28px" height="28px" borderRadius="9999px" muted />
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '0.75rem' }}>
          <WorkflowCardSkeleton />
          <WorkflowCardSkeleton />
        </div>
      </div>

      {/* Group Section */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Skeleton width="14px" height="14px" borderRadius="4px" muted />
            <Skeleton width="108px" height="13px" borderRadius="9999px" />
            <Skeleton width="24px" height="19px" borderRadius="9999px" muted />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Skeleton width="84px" height="28px" borderRadius="9999px" muted />
            <Skeleton width="28px" height="28px" borderRadius="9999px" muted />
            <Skeleton width="28px" height="28px" borderRadius="9999px" muted />
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '0.75rem' }}>
          <WorkflowCardSkeleton />
          <WorkflowCardSkeleton />
        </div>
      </div>

      {/* Other Workflows Section */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem' }}>
          <Skeleton width="14px" height="14px" borderRadius="4px" muted />
          <Skeleton width="118px" height="13px" borderRadius="9999px" />
          <Skeleton width="24px" height="19px" borderRadius="9999px" muted />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '0.75rem' }}>
          <WorkflowCardSkeleton />
          <WorkflowCardSkeleton />
          <WorkflowCardSkeleton />
          <WorkflowCardSkeleton />
          <WorkflowCardSkeleton />
        </div>
      </div>
    </div>

    <div className="ea-wf-list-skeleton-mobile" style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
      {/* Mobile Action Pills: Import Project & New Group */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        <Skeleton style={{ flex: '1 1 0' }} width="100%" height="46px" borderRadius="9999px" />
        <Skeleton style={{ flex: '1 1 0' }} width="100%" height="46px" borderRadius="9999px" />
      </div>

      {/* All Workflows Section Header */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginBottom: '0.75rem' }}>
          <Skeleton width="14px" height="14px" borderRadius="4px" muted />
          <Skeleton width="96px" height="13px" />
          <Skeleton width="26px" height="20px" borderRadius="9999px" muted />
        </div>

        {/* Single-row Apple Grouped Workflow Cards */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {MOBILE_WORKFLOW_SKELETON_WIDTHS.map((titleWidth, idx) => (
            <div key={idx} className="ea-wf-list-skeleton-mobile-card">
              <Skeleton width="22px" height="22px" borderRadius="6px" />
              <Skeleton width={titleWidth} height="15px" style={{ marginRight: 'auto' }} />
              <Skeleton width="6px" height="18px" borderRadius="9999px" muted />
            </div>
          ))}
        </div>
      </div>
    </div>
  </>
);

/**
 * Matches the full-height Workflow Node Canvas layout while loading:
 * dotted background, floating top-left/top-right circular chrome, General edge tab,
 * bottom-right zoom pill, and the branching real-estate workflow graph.
 */
export const WorkflowCanvasSkeleton: React.FC = () => (
  <div
    className="ea-canvas-dot-bg ea-canvas-skeleton"
    style={{
      position: 'relative',
      width: '100%',
      height: '100%',
      minHeight: 'calc(100vh - 20px)',
      overflow: 'hidden',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
    }}
  >
    {/* Top-Left Floating Back Circle & Workflow Name Pill */}
    <div
      className="ea-canvas-skeleton-top-left"
      style={{ position: 'absolute', top: '16px', left: '16px', display: 'flex', alignItems: 'center', gap: '10px', zIndex: 10 }}
    >
      <Skeleton className="ea-canvas-skeleton-back-btn" width="40px" height="40px" borderRadius="50%" />
      <Skeleton className="ea-canvas-skeleton-title-pill" width="186px" height="40px" borderRadius="20px" />
    </div>

    {/* Top-Right Vertical Circular Action Stack (Run / Center / Trash) */}
    <div
      className="ea-canvas-skeleton-top-right"
      style={{
        position: 'absolute',
        top: '16px',
        right: '16px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '10px',
        zIndex: 10,
      }}
    >
      <Skeleton width="40px" height="40px" borderRadius="50%" />
      <Skeleton width="40px" height="40px" borderRadius="50%" muted />
      <Skeleton width="40px" height="40px" borderRadius="50%" muted />
    </div>

    {/* Right-Edge Vertical General Settings Handle */}
    <div
      className="ea-canvas-skeleton-edge-tab"
      style={{
        position: 'absolute',
        top: '50%',
        right: 0,
        transform: 'translateY(-50%)',
        zIndex: 10,
      }}
    >
      <Skeleton
        width="36px"
        height="116px"
        borderRadius="10px 0 0 10px"
        style={{ border: '1px solid var(--border-color)', borderRight: 'none' }}
      />
    </div>

    {/* Bottom-Right Zoom Indicator Pill */}
    <div className="ea-canvas-skeleton-zoom" style={{ position: 'absolute', bottom: '16px', right: '16px', zIndex: 10 }}>
      <Skeleton width="58px" height="32px" borderRadius="999px" muted />
    </div>

    {/* Mobile-Only Subtle Bottom-Left Title Pill */}
    <div className="ea-canvas-skeleton-bottom-title">
      <Skeleton width="124px" height="12px" borderRadius="999px" muted />
    </div>

    {/* Mobile-Only Bottom-Right SpeedDial FAB Skeleton (matches 48px mobile-canvas-fab) */}
    <div className="ea-canvas-skeleton-fab">
      <Skeleton width="48px" height="48px" borderRadius="50%" />
    </div>

    {/* Mobile-Only Clean Apple 3-Box Connected Graph Skeleton (Start -> 2 Branches) */}
    <div className="ea-canvas-skeleton-mobile-graph" aria-hidden="true">
      <svg
        viewBox="0 0 316 176"
        width="316"
        height="176"
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
      >
        <path
          d="M 104 88 C 130 88, 130 42, 156 42"
          fill="none"
          stroke="var(--border-color)"
          strokeWidth="1.75"
          strokeLinecap="round"
        />
        <path
          d="M 104 88 C 130 88, 130 134, 156 134"
          fill="none"
          stroke="var(--border-color)"
          strokeWidth="1.75"
          strokeLinecap="round"
        />
        <circle cx="104" cy="88" r="3" fill="var(--border-color)" />
        <circle cx="156" cy="42" r="3" fill="var(--border-color)" />
        <circle cx="156" cy="134" r="3" fill="var(--border-color)" />
      </svg>

      {/* Start Node Box */}
      <div
        className="ea-canvas-skeleton-node-card ea-canvas-skeleton-node-start"
        style={{
          position: 'absolute',
          left: 0,
          top: '44px',
          width: '104px',
          height: '88px',
        }}
      >
        <Skeleton width="34px" height="34px" borderRadius="10px" />
        <Skeleton width="58px" height="10px" borderRadius="999px" />
        <Skeleton width="38px" height="7px" borderRadius="999px" muted />
      </div>

      {/* Top Branch Box */}
      <div
        className="ea-canvas-skeleton-node-card ea-canvas-skeleton-node-branch"
        style={{
          position: 'absolute',
          left: '156px',
          top: '8px',
          width: '160px',
          height: '68px',
        }}
      >
        <Skeleton width="34px" height="34px" borderRadius="10px" />
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
          <Skeleton width="76%" height="10px" borderRadius="999px" />
          <Skeleton width="50%" height="7px" borderRadius="999px" muted />
        </div>
      </div>

      {/* Bottom Branch Box */}
      <div
        className="ea-canvas-skeleton-node-card ea-canvas-skeleton-node-branch"
        style={{
          position: 'absolute',
          left: '156px',
          top: '100px',
          width: '160px',
          height: '68px',
        }}
      >
        <Skeleton width="34px" height="34px" borderRadius="10px" />
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
          <Skeleton width="70%" height="10px" borderRadius="999px" />
          <Skeleton width="54%" height="7px" borderRadius="999px" muted />
        </div>
      </div>
    </div>

    {/* Centered Branching Workflow Graph Skeleton matching the real canvas (Desktop) */}
    <div
      className="ea-canvas-skeleton-graph"
      style={{
        position: 'relative',
        width: '660px',
        maxWidth: '94vw',
        height: '490px',
        flexShrink: 0,
      }}
    >
      {/* Bezier Connection Lines */}
      <svg
        viewBox="0 0 660 490"
        width="100%"
        height="100%"
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
      >
        {/* Trigger -> Get Content & Get Images */}
        <path d="M 88 212 C 130 212, 130 156, 174 156" fill="none" stroke="var(--border-color)" strokeWidth="1.75" />
        <path d="M 88 212 C 130 212, 130 264, 174 264" fill="none" stroke="var(--border-color)" strokeWidth="1.75" />
        {/* Get Content -> AI Model */}
        <path d="M 232 156 L 315 156" fill="none" stroke="var(--border-color)" strokeWidth="1.75" />
        {/* 5 Top Format Preset Circles -> AI Model */}
        <path d="M 216 74 C 216 112, 398 102, 398 132" fill="none" stroke="var(--border-color)" strokeWidth="1.5" />
        <path d="M 306 52 C 306 96, 398 96, 398 132" fill="none" stroke="var(--border-color)" strokeWidth="1.5" />
        <path d="M 398 46 L 398 132" fill="none" stroke="var(--border-color)" strokeWidth="1.5" />
        <path d="M 490 52 C 490 96, 398 96, 398 132" fill="none" stroke="var(--border-color)" strokeWidth="1.5" />
        <path d="M 580 74 C 580 112, 398 102, 398 132" fill="none" stroke="var(--border-color)" strokeWidth="1.5" />
        {/* Get Images -> Insite Browser */}
        <path d="M 232 264 L 315 264" fill="none" stroke="var(--border-color)" strokeWidth="1.75" />
        {/* Insite Browser -> Profile Node */}
        <path d="M 398 288 L 398 338" fill="none" stroke="var(--border-color)" strokeWidth="1.75" />
        {/* Profile Node -> 4 Tab Group Circles */}
        <path d="M 398 394 C 398 416, 260 404, 260 426" fill="none" stroke="var(--border-color)" strokeWidth="1.5" />
        <path d="M 398 394 C 398 416, 352 406, 352 426" fill="none" stroke="var(--border-color)" strokeWidth="1.5" />
        <path d="M 398 394 C 398 416, 444 406, 444 426" fill="none" stroke="var(--border-color)" strokeWidth="1.5" />
        <path d="M 398 394 C 398 416, 536 404, 536 426" fill="none" stroke="var(--border-color)" strokeWidth="1.5" />
      </svg>

      {/* Top Format Preset Circles (5 fanned nodes) */}
      {[
        { left: 190, top: 22 },
        { left: 280, top: 2 },
        { left: 372, top: -4 },
        { left: 464, top: 2 },
        { left: 554, top: 22 },
      ].map((pos, idx) => (
        <div
          key={`preset-${idx}`}
          style={{
            position: 'absolute',
            left: `${pos.left}px`,
            top: `${pos.top}px`,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          <Skeleton width="52px" height="52px" borderRadius="50%" style={{ border: '1px solid var(--border-color)' }} />
          <Skeleton width="44px" height="8px" muted />
        </div>
      ))}

      {/* Trigger Circle (Left) */}
      <div
        style={{
          position: 'absolute',
          left: '28px',
          top: '182px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '7px',
        }}
      >
        <Skeleton width="60px" height="60px" borderRadius="50%" style={{ border: '1px solid var(--border-color)' }} />
        <Skeleton width="64px" height="9px" muted />
      </div>

      {/* Get Content Square Node */}
      <div
        style={{
          position: 'absolute',
          left: '174px',
          top: '127px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '6px',
        }}
      >
        <Skeleton width="58px" height="58px" borderRadius="14px" style={{ border: '1px solid var(--border-color)' }} />
        <Skeleton width="52px" height="9px" muted />
      </div>

      {/* Get Images Square Node */}
      <div
        style={{
          position: 'absolute',
          left: '174px',
          top: '235px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '6px',
        }}
      >
        <Skeleton width="58px" height="58px" borderRadius="14px" style={{ border: '1px solid var(--border-color)' }} />
        <Skeleton width="52px" height="9px" muted />
      </div>

      {/* AI Model Wide Card */}
      <div
        style={{
          position: 'absolute',
          left: '315px',
          top: '132px',
          width: '166px',
          height: '48px',
          padding: '0 12px',
          borderRadius: '12px',
          backgroundColor: 'var(--bg-secondary)',
          border: '1px solid var(--border-color)',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
        }}
      >
        <Skeleton width="28px" height="28px" borderRadius="7px" />
        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', flex: 1 }}>
          <Skeleton width="72%" height="11px" />
          <Skeleton width="48%" height="8px" muted />
        </div>
      </div>

      {/* Insite Browser Wide Card */}
      <div
        style={{
          position: 'absolute',
          left: '315px',
          top: '240px',
          width: '166px',
          height: '48px',
          padding: '0 12px',
          borderRadius: '12px',
          backgroundColor: 'var(--bg-secondary)',
          border: '1px solid var(--border-color)',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
        }}
      >
        <Skeleton width="28px" height="28px" borderRadius="7px" />
        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', flex: 1 }}>
          <Skeleton width="74%" height="11px" />
          <Skeleton width="50%" height="8px" muted />
        </div>
      </div>

      {/* Chrome Profile Square Node */}
      <div
        style={{
          position: 'absolute',
          left: '370px',
          top: '338px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '6px',
        }}
      >
        <Skeleton width="56px" height="56px" borderRadius="14px" style={{ border: '1px solid var(--border-color)' }} />
        <Skeleton width="38px" height="9px" muted />
      </div>

      {/* Bottom 4 Tab-Group Circles */}
      {[234, 326, 418, 510].map((leftPx, idx) => (
        <div
          key={`tab-${idx}`}
          style={{
            position: 'absolute',
            left: `${leftPx}px`,
            top: '426px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          <Skeleton width="52px" height="52px" borderRadius="50%" style={{ border: '1px solid var(--border-color)' }} />
          <Skeleton width="54px" height="8px" muted />
        </div>
      ))}
    </div>
  </div>
);

/**
 * Matches Facebook Property Scan (Property Leads, Monitored Condos, Sources, AI Settings).
 */
export const PropertyFinderSkeleton: React.FC = () => (
  <div style={{ padding: '1.5rem 2rem', maxWidth: '1440px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
    {/* Header */}
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <Skeleton width="24px" height="24px" borderRadius="6px" />
          <Skeleton width="220px" height="22px" />
          <Skeleton width="104px" height="20px" borderRadius="6px" muted />
        </div>
        <Skeleton width="360px" height="13px" muted />
      </div>
      <div style={{ display: 'flex', gap: '8px' }}>
        <Skeleton width="140px" height="34px" borderRadius="6px" muted />
        <Skeleton width="160px" height="34px" borderRadius="6px" />
      </div>
    </div>

    {/* 5 Stat KPI Cards */}
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '12px' }}>
      {Array.from({ length: 5 }).map((_, i) => (
        <div
          key={i}
          style={{
            backgroundColor: 'var(--bg-secondary)',
            border: '1px solid var(--border-color)',
            borderRadius: '10px',
            padding: '1rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <Skeleton width="70%" height="10px" muted />
          <Skeleton width="45%" height="22px" />
        </div>
      ))}
    </div>

    {/* 4 Sub-Nav Tabs */}
    <div style={{ display: 'flex', gap: '6px' }}>
      <Skeleton width="150px" height="32px" borderRadius="8px" />
      <Skeleton width="155px" height="32px" borderRadius="8px" muted />
      <Skeleton width="165px" height="32px" borderRadius="8px" muted />
      <Skeleton width="145px" height="32px" borderRadius="8px" muted />
    </div>

    {/* Filter Toolbar */}
    <div
      style={{
        padding: '12px 14px',
        borderRadius: '12px',
        backgroundColor: 'var(--bg-secondary)',
        border: '1px solid var(--border-color)',
        display: 'flex',
        gap: '10px',
        flexWrap: 'wrap',
        alignItems: 'center',
      }}
    >
      <Skeleton width="280px" height="38px" borderRadius="6px" />
      <Skeleton width="180px" height="38px" borderRadius="6px" muted />
      <Skeleton width="170px" height="38px" borderRadius="6px" muted />
      <Skeleton width="110px" height="38px" borderRadius="8px" muted style={{ marginLeft: 'auto' }} />
    </div>

    {/* Data Table Skeleton */}
    <div
      style={{
        backgroundColor: 'var(--bg-secondary)',
        borderRadius: '12px',
        border: '1px solid var(--border-color)',
        overflow: 'hidden',
      }}
    >
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <tbody>
          <DataTableSkeletonRows columnsCount={6} rowsCount={6} />
        </tbody>
      </table>
    </div>
  </div>
);

/**
 * Matches General URL, Remaining Posts, Property Inbox, and Post History table views.
 */
export const TableWorkspaceSkeleton: React.FC = () => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '1.125rem' }}>
    {/* Action Header / Filter Row */}
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '0.75rem',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
        <Skeleton width="280px" height="38px" borderRadius="8px" />
        <Skeleton width="140px" height="38px" borderRadius="8px" muted />
      </div>
      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <Skeleton width="110px" height="36px" borderRadius="8px" muted />
        <Skeleton width="135px" height="36px" borderRadius="8px" />
      </div>
    </div>

    {/* Table Container */}
    <div
      style={{
        width: '100%',
        backgroundColor: 'var(--bg-surface)',
        border: '1px solid var(--border-color)',
        borderRadius: '0.75rem',
        overflow: 'hidden',
      }}
    >
      <div style={{ padding: '0.8rem 1rem', backgroundColor: 'var(--bg-secondary)', borderBottom: '1px solid var(--border-color)', display: 'flex', gap: '1.5rem' }}>
        <Skeleton width="110px" height="12px" />
        <Skeleton width="150px" height="12px" muted />
        <Skeleton width="90px" height="12px" muted />
        <Skeleton width="120px" height="12px" muted />
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <tbody>
          <DataTableSkeletonRows columnsCount={5} rowsCount={6} />
        </tbody>
      </table>
    </div>
  </div>
);

/**
 * Matches Dashboard metrics + overview table layout.
 */
export const DashboardSkeleton: React.FC = () => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '1rem' }}>
      {Array.from({ length: 4 }).map((_, i) => (
        <div
          key={i}
          style={{
            padding: '1rem',
            borderRadius: '0.5rem',
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-color)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.6rem',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Skeleton width="110px" height="12px" muted />
            <Skeleton width="18px" height="18px" borderRadius="4px" muted />
          </div>
          <Skeleton width="52px" height="26px" />
        </div>
      ))}
    </div>
    <TableWorkspaceSkeleton />
  </div>
);

/**
 * Matches Prompt Templates card grid layout.
 */
export const PromptsGridSkeleton: React.FC = () => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
      <div style={{ display: 'flex', gap: '0.5rem' }}>
        <Skeleton width="240px" height="36px" borderRadius="8px" />
        <Skeleton width="140px" height="36px" borderRadius="8px" muted />
      </div>
      <Skeleton width="145px" height="36px" borderRadius="8px" />
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))', gap: '1rem' }}>
      {Array.from({ length: 6 }).map((_, i) => (
        <div
          key={i}
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-color)',
            borderRadius: '0.75rem',
            padding: '1rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.75rem',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Skeleton width="55%" height="15px" />
            <Skeleton width="68px" height="20px" borderRadius="999px" muted />
          </div>
          <Skeleton width="100%" height="58px" borderRadius="8px" muted />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Skeleton width="70px" height="22px" borderRadius="6px" muted />
            <div style={{ display: 'flex', gap: '6px' }}>
              <Skeleton width="28px" height="28px" borderRadius="6px" muted />
              <Skeleton width="28px" height="28px" borderRadius="6px" muted />
            </div>
          </div>
        </div>
      ))}
    </div>
  </div>
);

/**
 * Matches Auth Manager 2-column Meta/Instagram/TikTok page cards layout.
 */
export const AuthManagerSkeleton: React.FC = () => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
      <Skeleton width="230px" height="36px" borderRadius="8px" />
      <div style={{ display: 'flex', gap: '8px' }}>
        <Skeleton width="120px" height="34px" borderRadius="8px" muted />
        <Skeleton width="140px" height="34px" borderRadius="8px" />
      </div>
    </div>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: '1rem' }}>
      {Array.from({ length: 4 }).map((_, i) => (
        <div
          key={i}
          style={{
            backgroundColor: 'var(--bg-secondary)',
            borderRadius: '10px',
            border: '1px solid var(--border-color)',
            padding: '1rem 1.25rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1 }}>
            <Skeleton width="40px" height="40px" borderRadius="50%" />
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
              <Skeleton width="58%" height="15px" />
              <Skeleton width="38%" height="11px" muted />
            </div>
          </div>
          <Skeleton width="78px" height="26px" borderRadius="999px" muted />
        </div>
      ))}
    </div>
  </div>
);

/**
 * Matches Settings & AI Models sidebar + card stack layout on desktop,
 * and Apple iOS Settings Master List (or subpage inset card) on mobile.
 */
export const SettingsSkeleton: React.FC<{ pathname?: string; search?: string }> = ({
  pathname = '/settings',
  search = '',
}) => {
  const p = pathname.toLowerCase();
  const params = new URLSearchParams(search);
  const tab = params.get('tab');
  const isSubpage =
    p.startsWith('/settings/browser-sync') ||
    p.startsWith('/ai-models') ||
    Boolean(tab && tab !== 'shortcuts');

  return (
    <>
      <div
        className="ea-settings-skel-desktop"
        style={{ display: 'flex', gap: '1.25rem', alignItems: 'flex-start', flexWrap: 'wrap' }}
      >
        <div
          style={{
            width: '240px',
            flexShrink: 0,
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-color)',
            borderRadius: '0.875rem',
            padding: '0.75rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.5rem',
          }}
        >
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} width="100%" height="36px" borderRadius="8px" muted={i !== 0} />
          ))}
        </div>
        <div style={{ flex: 1, minWidth: '300px', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-color)',
              borderRadius: '0.875rem',
              padding: '1.25rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <Skeleton width="38px" height="38px" borderRadius="8px" />
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <Skeleton width="180px" height="15px" />
                  <Skeleton width="260px" height="11px" muted />
                </div>
              </div>
              <Skeleton width="240px" height="36px" borderRadius="8px" muted />
            </div>
            {Array.from({ length: 3 }).map((_, r) => (
              <div
                key={r}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingTop: '0.75rem',
                  borderTop: '1px solid var(--border-color)',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <Skeleton width="160px" height="14px" />
                  <Skeleton width="280px" height="11px" muted />
                </div>
                <Skeleton width="260px" height="36px" borderRadius="8px" muted />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Mobile Apple Settings Master List Skeleton (or Inset Subpage Skeleton) */}
      <div
        className="ea-settings-skel-mobile"
        style={{ padding: '0.65rem 0.25rem 2.25rem', width: '100%', boxSizing: 'border-box' }}
      >
        {isSubpage ? (
          <div className="ea-set-stack">
            <section className="ea-set-section">
              <div className="ea-set-section-head">
                <Skeleton width="112px" height="12px" borderRadius="9999px" muted style={{ marginLeft: '0.35rem' }} />
              </div>
              <div className="ea-set-card">
                <div className="ea-set-row">
                  <Skeleton width="40px" height="40px" borderRadius="9999px" />
                  <div className="ea-set-row-main" style={{ gap: '6px' }}>
                    <Skeleton width="148px" height="15px" borderRadius="9999px" />
                    <Skeleton width="124px" height="12px" borderRadius="9999px" muted />
                  </div>
                </div>
                <div className="ea-set-actions-grid ea-set-divider">
                  <span className="ea-skeleton ea-set-skel-pill" />
                  <span className="ea-skeleton-muted ea-set-skel-pill" />
                  <span className="ea-skeleton-muted ea-set-skel-pill" />
                </div>
              </div>
            </section>
          </div>
        ) : (
          <div className="ea-set-stack">
            {/* Account Summary Row Skeleton */}
            <section className="ea-set-section">
              <div className="ea-set-card">
                <div className="ea-mob-menu-row" style={{ cursor: 'default' }}>
                  <Skeleton width="44px" height="44px" borderRadius="9999px" />
                  <div className="ea-set-row-main" style={{ gap: '6px' }}>
                    <Skeleton width="154px" height="15px" borderRadius="9999px" />
                    <Skeleton width="118px" height="11px" borderRadius="9999px" muted />
                  </div>
                  <Skeleton width="8px" height="14px" borderRadius="9999px" muted />
                </div>
              </div>
            </section>

            {/* Connections Group Skeleton (2 rows) */}
            <section className="ea-set-section">
              <div className="ea-set-section-head">
                <Skeleton width="82px" height="12px" borderRadius="9999px" muted style={{ marginLeft: '0.35rem' }} />
              </div>
              <div className="ea-set-card">
                {[
                  { titleW: '128px', metaW: '66px' },
                  { titleW: '104px', metaW: null },
                ].map((row, idx) => (
                  <div key={idx} className="ea-mob-menu-row" style={{ cursor: 'default' }}>
                    <Skeleton width="30px" height="30px" borderRadius="8px" />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <Skeleton width={row.titleW} height="14px" borderRadius="9999px" />
                    </div>
                    {row.metaW && <Skeleton width={row.metaW} height="12px" borderRadius="9999px" muted />}
                    <Skeleton width="8px" height="14px" borderRadius="9999px" muted />
                  </div>
                ))}
              </div>
            </section>

            {/* Workflow & AI Group Skeleton (2 rows) */}
            <section className="ea-set-section">
              <div className="ea-set-section-head">
                <Skeleton width="90px" height="12px" borderRadius="9999px" muted style={{ marginLeft: '0.35rem' }} />
              </div>
              <div className="ea-set-card">
                {[
                  { titleW: '112px', metaW: '72px' },
                  { titleW: '142px', metaW: null },
                ].map((row, idx) => (
                  <div key={idx} className="ea-mob-menu-row" style={{ cursor: 'default' }}>
                    <Skeleton width="30px" height="30px" borderRadius="8px" />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <Skeleton width={row.titleW} height="14px" borderRadius="9999px" />
                    </div>
                    {row.metaW && <Skeleton width={row.metaW} height="12px" borderRadius="9999px" muted />}
                    <Skeleton width="8px" height="14px" borderRadius="9999px" muted />
                  </div>
                ))}
              </div>
            </section>

            {/* Preferences Group Skeleton (1 row) */}
            <section className="ea-set-section">
              <div className="ea-set-section-head">
                <Skeleton width="76px" height="12px" borderRadius="9999px" muted style={{ marginLeft: '0.35rem' }} />
              </div>
              <div className="ea-set-card">
                <div className="ea-mob-menu-row" style={{ cursor: 'default' }}>
                  <Skeleton width="30px" height="30px" borderRadius="8px" />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Skeleton width="144px" height="14px" borderRadius="9999px" />
                  </div>
                  <Skeleton width="58px" height="12px" borderRadius="9999px" muted />
                  <Skeleton width="8px" height="14px" borderRadius="9999px" muted />
                </div>
              </div>
            </section>
          </div>
        )}
      </div>
    </>
  );
};

/**
 * Matches Properties List DataTable on desktop and Apple mobile card list on mobile.
 */
export const PropertiesListRouteSkeleton: React.FC = () => (
  <>
    <div className="ea-prop-skel-desktop">
      <TableWorkspaceSkeleton />
    </div>
    <div className="ea-prop-skel-mobile ea-prop-mob-root">
      <Skeleton width="100%" height="40px" borderRadius="9999px" muted />
      <div className="ea-prop-mob-search-row">
        <Skeleton style={{ flex: '1 1 0' }} width="100%" height="40px" borderRadius="9999px" />
        <Skeleton width="40px" height="40px" borderRadius="9999px" muted />
        <Skeleton width="68px" height="40px" borderRadius="9999px" muted />
      </div>
      <Skeleton width="100%" height="36px" borderRadius="12px" muted />
      <div className="ea-prop-mob-list">
        {[0, 1, 2, 3].map((idx) => (
          <div key={idx} className="ea-prop-mob-card">
            <div className="ea-prop-mob-card-main">
              <Skeleton width="68px" height="68px" borderRadius="12px" />
              <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '7px' }}>
                <Skeleton width="78%" height="15px" borderRadius="9999px" />
                <div style={{ display: 'flex', gap: '6px' }}>
                  <Skeleton width="92px" height="14px" borderRadius="9999px" />
                  <Skeleton width="58px" height="18px" borderRadius="9999px" muted />
                </div>
                <Skeleton width="64%" height="12px" borderRadius="9999px" muted />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  </>
);

/**
 * Matches the Contracts Files & Templates library landing page layout.
 */
export const ContractFilesSkeleton: React.FC = () => (
  <div className="contract-files-page">
    <div className="contract-files-container">
      <div className="contract-files-section">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <Skeleton width="180px" height="18px" />
          <Skeleton width="310px" height="12px" muted />
        </div>
        <div className="contract-files-templates-strip">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                padding: '10px 12px',
                borderRadius: '12px',
                border: '1px solid var(--border-color)',
                backgroundColor: 'var(--bg-secondary)',
              }}
            >
              <Skeleton width="44px" height="54px" borderRadius="6px" />
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
                <Skeleton width="76%" height="13px" />
                <Skeleton width="52%" height="10px" muted />
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="contract-files-section">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Skeleton width="128px" height="18px" />
            <Skeleton width="28px" height="22px" borderRadius="9999px" muted />
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Skeleton width="220px" height="34px" borderRadius="9px" muted />
            <Skeleton width="62px" height="34px" borderRadius="8px" muted />
          </div>
        </div>
        <div className="contract-files-grid">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px' }}
            >
              <Skeleton
                width="100%"
                height="auto"
                borderRadius="12px"
                muted={i === 0}
                style={{ aspectRatio: '3 / 4' }}
              />
              <Skeleton width="72%" height="13px" muted />
            </div>
          ))}
        </div>
      </div>
    </div>
  </div>
);

/**
 * Matches Auto Post / Watermark Studio / Facebook Import split workspace layout.
 */
export const SplitWorkspaceSkeleton: React.FC = () => (
  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '1.25rem' }}>
    <div
      style={{
        backgroundColor: 'var(--bg-surface)',
        border: '1px solid var(--border-color)',
        borderRadius: '0.875rem',
        padding: '1.25rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '1rem',
      }}
    >
      <Skeleton width="170px" height="16px" />
      <Skeleton width="100%" height="42px" borderRadius="8px" muted />
      <Skeleton width="100%" height="140px" borderRadius="8px" muted />
      <PhotoStripSkeleton count={4} tileSize={74} />
      <Skeleton width="100%" height="38px" borderRadius="8px" />
    </div>
    <div
      style={{
        backgroundColor: 'var(--bg-surface)',
        border: '1px solid var(--border-color)',
        borderRadius: '0.875rem',
        padding: '1.25rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '1rem',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Skeleton width="150px" height="16px" />
        <Skeleton width="90px" height="26px" borderRadius="6px" muted />
      </div>
      <Skeleton width="100%" height="260px" borderRadius="10px" muted />
      <Skeleton width="84%" height="12px" muted />
      <Skeleton width="66%" height="12px" muted />
    </div>
  </div>
);

/**
 * Standalone centered card/page skeleton for public/login routes before auth or chunk resolution.
 */
export const FullViewportAuthSkeleton: React.FC = () => (
  <div
    style={{
      minHeight: '100vh',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'var(--bg-main)',
      padding: '1.5rem',
    }}
  >
    <div
      style={{
        width: '100%',
        maxWidth: '400px',
        backgroundColor: 'var(--bg-surface)',
        border: '1px solid var(--border-color)',
        borderRadius: '0.75rem',
        padding: '2rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '1rem',
      }}
    >
      <Skeleton width="140px" height="22px" style={{ margin: '0 auto' }} />
      <Skeleton width="210px" height="12px" muted style={{ margin: '0 auto 0.5rem' }} />
      <Skeleton width="100%" height="40px" borderRadius="8px" muted />
      <Skeleton width="100%" height="40px" borderRadius="8px" muted />
      <Skeleton width="100%" height="40px" borderRadius="8px" />
    </div>
  </div>
);

/**
 * Route-aware skeleton dispatcher used by Suspense and route reloads across the entire site.
 * Automatically picks the skeleton matching the exact destination layout without altering app design.
 */
export const RouteSkeleton: React.FC<{
  pathname: string;
  search?: string;
  fullViewport?: boolean;
}> = ({ pathname, search = '', fullViewport = false }) => {
  if (fullViewport) {
    return <FullViewportAuthSkeleton />;
  }

  const p = pathname.toLowerCase();

  if (p.startsWith('/create-workflow')) {
    let canvasOpen = false;
    try {
      const sp = new URLSearchParams(search);
      if (sp.get('id') || sp.get('format') || sp.get('canvas') === 'true') {
        canvasOpen = true;
      } else if (typeof window !== 'undefined') {
        canvasOpen = localStorage.getItem('ea_workflow_canvas_open') === 'true';
      }
    } catch {}
    return canvasOpen ? <WorkflowCanvasSkeleton /> : <WorkflowListSkeleton />;
  }

  if (
    p.startsWith('/facebook-property-finder') ||
    p.startsWith('/property-leads') ||
    p.startsWith('/monitored-condos') ||
    p.startsWith('/collection-sources') ||
    p.startsWith('/scan-settings')
  ) {
    return <PropertyFinderSkeleton />;
  }

  if (p.startsWith('/dashboard')) {
    return <DashboardSkeleton />;
  }

  if (p.startsWith('/prompts')) {
    return <PromptsGridSkeleton />;
  }

  if (p.startsWith('/auth-manager') || p.startsWith('/facebook-tokens')) {
    return <AuthManagerSkeleton />;
  }

  if (p.startsWith('/settings') || p.startsWith('/ai-models')) {
    return <SettingsSkeleton pathname={pathname} search={search} />;
  }

  if (p.startsWith('/portal-properties')) {
    return <PropertiesListRouteSkeleton />;
  }

  if (p.startsWith('/contracts')) {
    return <ContractFilesSkeleton />;
  }

  if (p.startsWith('/watermark') || p.startsWith('/facebook-import') || p.startsWith('/testing')) {
    return <SplitWorkspaceSkeleton />;
  }

  return <TableWorkspaceSkeleton />;
};
