import React, { useRef, useEffect, useState } from 'react';
import {
  ArrowUp,
  RotateCcw,
  LayoutGrid,
  Sparkles,
  MapPin,
  BedDouble,
  Building2,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import type { ChatTurn, PublicProperty, PublicSearchFilters } from '../types';
import { searchWithAIChat } from '../api';
import { PropertyCard } from './PropertyCard';
import { PropertyCardSkeleton } from './PropertyCardSkeleton';

const SUGGESTED_PROMPTS = [
  { icon: BedDouble, text: '2 bed condo near BTS Asok under 35k' },
  { icon: Sparkles, text: 'Pet friendly apartment in Thong Lo' },
  { icon: Building2, text: 'Condo for sale under 12M' },
  { icon: MapPin, text: 'Studio near BTS Phrom Phong' },
];

const SEARCH_PHASES = [
  'Analyzing your criteria...',
  'Searching matching Bangkok listings...',
  'Preparing property cards...',
];

interface StreamedTextProps {
  text: string;
  animate?: boolean;
  onComplete?: () => void;
}

const StreamedAssistantText: React.FC<StreamedTextProps> = ({ text, animate, onComplete }) => {
  const words = React.useMemo(() => text.split(/(\s+)/), [text]);
  const [visibleCount, setVisibleCount] = useState<number>(() => (animate ? 0 : words.length));
  const completedRef = useRef(false);

  useEffect(() => {
    if (!animate) {
      setVisibleCount(words.length);
      if (!completedRef.current) {
        completedRef.current = true;
        onComplete?.();
      }
      return;
    }

    setVisibleCount(0);
    completedRef.current = false;
    const step = Math.max(2, Math.ceil(words.length / 18));
    const timer = window.setInterval(() => {
      setVisibleCount((prev) => {
        const next = Math.min(words.length, prev + step);
        if (next >= words.length) {
          window.clearInterval(timer);
          if (!completedRef.current) {
            completedRef.current = true;
            window.setTimeout(() => onComplete?.(), 40);
          }
        }
        return next;
      });
    }, 22);

    return () => window.clearInterval(timer);
  }, [text, animate, words.length]);

  return (
    <div
      style={{
        fontSize: '15.5px',
        lineHeight: 1.65,
        letterSpacing: '-0.002em',
        color: 'var(--text-primary)',
        whiteSpace: 'pre-line',
      }}
    >
      {words.slice(0, visibleCount).join('')}
    </div>
  );
};

interface ChatModeViewProps {
  turns: ChatTurn[];
  setTurns: React.Dispatch<React.SetStateAction<ChatTurn[]>>;
  filters: PublicSearchFilters;
  onUpdateFilters: (next: PublicSearchFilters) => void;
  onSwitchToSiteMode: () => void;
  savedIds: Set<number>;
  onToggleSave: (property: PublicProperty, e: React.MouseEvent) => void;
  onSelectProperty: (property: PublicProperty) => void;
}

export const ChatModeView: React.FC<ChatModeViewProps> = ({
  turns,
  setTurns,
  filters,
  onUpdateFilters,
  onSwitchToSiteMode,
  savedIds,
  onToggleSave,
  onSelectProperty,
}) => {
  const [input, setInput] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [phaseIdx, setPhaseIdx] = useState(0);
  const [revealedTurns, setRevealedTurns] = useState<Record<string, boolean>>({});
  const [expandedNearbyTurns, setExpandedNearbyTurns] = useState<Record<string, boolean>>({});
  const [focusedComposer, setFocusedComposer] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!isSearching) {
      setPhaseIdx(0);
      return;
    }
    const id = window.setInterval(() => {
      setPhaseIdx((p) => (p + 1) % SEARCH_PHASES.length);
    }, 950);
    return () => window.clearInterval(id);
  }, [isSearching]);

  useEffect(() => {
    if (turns.length > 0 || isSearching) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [turns.length, isSearching]);

  // Auto-resize textarea height cleanly like ChatGPT
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [input]);

  const runSearch = async (rawText: string, reset = false) => {
    const trimmed = rawText.trim();
    if (!trimmed || isSearching) return;

    const userTurn: ChatTurn = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
    };
    setTurns((prev) => [...prev, userTurn]);
    setInput('');
    setIsSearching(true);

    try {
      const recentHistory = turns.slice(-4).map((t) => ({ role: t.role, text: t.text }));
      const res = await searchWithAIChat({
        message: trimmed,
        activeFilters: reset ? {} : filters,
        history: recentHistory,
        reset,
      });
      onUpdateFilters(res.filters || {});
      const turnId = `a-${Date.now()}`;
      const assistantTurn: ChatTurn = {
        id: turnId,
        role: 'assistant',
        text: res.reply,
        filters: res.filters,
        properties: res.properties,
        nearby_properties: res.nearby_properties,
        total: res.total,
        ai_used: res.ai_used,
        model_used: res.model_used,
        animateReveal: true,
      };
      setTurns((prev) => [...prev, assistantTurn]);
    } catch (err: any) {
      setTurns((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          text: err?.message || 'Unable to search listings right now. Please try again.',
          properties: [],
          total: 0,
          animateReveal: true,
        },
      ]);
    } finally {
      setIsSearching(false);
    }
  };

  const handleNewChat = () => {
    setTurns([]);
    setRevealedTurns({});
    setExpandedNearbyTurns({});
    onUpdateFilters({});
    setInput('');
    setTimeout(() => inputRef.current?.focus(), 60);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      runSearch(input);
    }
  };

  const isEmpty = turns.length === 0;

  const renderComposer = (placeholder: string, isHero = false) => (
    <div
      style={{
        width: '100%',
        borderRadius: isHero ? '20px' : '22px',
        backgroundColor: 'var(--bg-card)',
        border: focusedComposer
          ? '1px solid var(--text-muted)'
          : '1px solid var(--hairline-strong)',
        boxShadow: 'var(--shadow-composer)',
        padding: isHero ? '10px 10px 10px 16px' : '8px 8px 8px 16px',
        display: 'flex',
        alignItems: 'flex-end',
        gap: '10px',
        transition: 'border-color 0.16s ease, box-shadow 0.16s ease',
      }}
    >
      <textarea
        ref={inputRef}
        rows={1}
        value={input}
        onFocus={() => setFocusedComposer(true)}
        onBlur={() => setFocusedComposer(false)}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        style={{
          flex: 1,
          border: 'none',
          background: 'transparent',
          color: 'var(--text-primary)',
          fontSize: '15.5px',
          lineHeight: 1.5,
          resize: 'none',
          outline: 'none',
          fontFamily: 'inherit',
          padding: '5px 0',
          minHeight: '26px',
          maxHeight: '132px',
        }}
      />
      <button
        type="button"
        disabled={!input.trim() || isSearching}
        onClick={() => runSearch(input)}
        aria-label="Send query"
        style={{
          width: '32px',
          height: '32px',
          borderRadius: '999px',
          border: 'none',
          backgroundColor: input.trim() && !isSearching ? 'var(--accent)' : 'var(--bg-subtle)',
          color: input.trim() && !isSearching ? 'var(--accent-fg)' : 'var(--text-muted)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: input.trim() && !isSearching ? 'pointer' : 'default',
          flexShrink: 0,
          transition: 'background-color 0.15s ease, transform 0.12s ease',
        }}
      >
        <ArrowUp size={16} strokeWidth={2.2} />
      </button>
    </div>
  );

  return (
    <div
      style={{
        minHeight: 'calc(100dvh - 54px)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        width: '100%',
        maxWidth: '780px',
        margin: '0 auto',
        padding: isEmpty ? '16px 20px 64px' : '12px 20px 128px',
      }}
    >
      {isEmpty ? (
        <div
          className="animate-pop"
          style={{
            margin: 'auto 0',
            width: '100%',
            maxWidth: '640px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            gap: '20px',
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <h1
              style={{
                margin: 0,
                fontSize: '25px',
                fontWeight: 600,
                letterSpacing: '-0.025em',
                lineHeight: 1.25,
                color: 'var(--text-primary)',
              }}
            >
              What kind of place are you looking for?
            </h1>
            <p
              style={{
                margin: 0,
                fontSize: '15px',
                color: 'var(--text-secondary)',
                lineHeight: 1.55,
              }}
            >
              Ask in plain language by BTS station, neighborhood, bedrooms, or budget.
            </p>
          </div>

          {renderComposer('Ask for a 2 bed condo near BTS Asok under 35k...', true)}

          {/* ChatGPT-style Clean Suggestion Chips */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
              gap: '8px',
              width: '100%',
            }}
          >
            {SUGGESTED_PROMPTS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.text}
                  type="button"
                  onClick={() => runSearch(item.text)}
                  style={{
                    padding: '10px 13px',
                    borderRadius: '12px',
                    border: '1px solid var(--hairline)',
                    backgroundColor: 'var(--bg-card)',
                    color: 'var(--text-secondary)',
                    fontSize: '13.5px',
                    fontWeight: 500,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '9px',
                    textAlign: 'left',
                    transition: 'border-color 0.15s ease, background-color 0.15s ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.borderColor = 'var(--hairline-strong)';
                    e.currentTarget.style.backgroundColor = 'var(--bg-subtle)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.borderColor = 'var(--hairline)';
                    e.currentTarget.style.backgroundColor = 'var(--bg-card)';
                  }}
                >
                  <Icon size={14} strokeWidth={1.8} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                  <span style={{ lineHeight: 1.35 }}>{item.text}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '22px' }}>
          {/* Clean Top Conversation Actions */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              paddingBottom: '10px',
              borderBottom: '1px solid var(--hairline)',
            }}
          >
            <button
              type="button"
              onClick={handleNewChat}
              style={{
                height: '30px',
                padding: '0 11px',
                borderRadius: '8px',
                border: '1px solid var(--hairline)',
                backgroundColor: 'var(--bg-card)',
                color: 'var(--text-secondary)',
                fontSize: '12px',
                fontWeight: 500,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <RotateCcw size={12} />
              <span>New Chat</span>
            </button>

            <button
              type="button"
              onClick={onSwitchToSiteMode}
              style={{
                height: '30px',
                padding: '0 11px',
                borderRadius: '8px',
                border: '1px solid var(--hairline)',
                backgroundColor: 'var(--bg-card)',
                color: 'var(--text-primary)',
                fontSize: '12px',
                fontWeight: 500,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <LayoutGrid size={12} />
              <span>View in Site Mode</span>
            </button>
          </div>

          {/* Conversation Messages */}
          {turns.map((turn, idx) => {
            if (turn.role === 'user') {
              return (
                <div key={turn.id} className="animate-pop" style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <div
                    style={{
                      maxWidth: '78%',
                      padding: '10px 16px',
                      borderRadius: '18px',
                      backgroundColor: 'var(--bg-user-bubble)',
                      color: 'var(--text-user-bubble)',
                      border: '1px solid var(--hairline)',
                      fontSize: '15px',
                      fontWeight: 400,
                      lineHeight: 1.55,
                    }}
                  >
                    {turn.text}
                  </div>
                </div>
              );
            }

            const isLatestTurn = idx === turns.length - 1;
            const listToShow =
              turn.properties && turn.properties.length > 0
                ? turn.properties
                : turn.nearby_properties || [];
            const isNearbyOnly = (!turn.properties || turn.properties.length === 0) && listToShow.length > 0;
            const isNearbyExpanded = Boolean(expandedNearbyTurns[turn.id]);
            const isTextDone = !turn.animateReveal || Boolean(revealedTurns[turn.id]);

            return (
              <div
                key={turn.id}
                className="animate-pop"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                  width: '100%',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: '12px',
                    width: '100%',
                  }}
                >
                  {/* Monochrome ChatGPT-style Assistant Avatar */}
                  <div
                    aria-hidden="true"
                    style={{
                      width: '26px',
                      height: '26px',
                      borderRadius: '999px',
                      border: '1px solid var(--hairline-strong)',
                      backgroundColor: 'var(--bg-card)',
                      color: 'var(--text-primary)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                      marginTop: '2px',
                    }}
                  >
                    <Sparkles size={13} strokeWidth={1.8} />
                  </div>

                  {/* Borderless Prose */}
                  <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <StreamedAssistantText
                      text={turn.text}
                      animate={Boolean(turn.animateReveal && !revealedTurns[turn.id])}
                      onComplete={() => {
                        setRevealedTurns((prev) => (prev[turn.id] ? prev : { ...prev, [turn.id]: true }));
                      }}
                    />
                  </div>
                </div>

                {/* Skeleton while text finishes revealing (Full Width, exact matches only) */}
                {!isTextDone && (!isNearbyOnly && listToShow.length > 0) && (
                  <div
                    className="no-scrollbar"
                    style={{
                      display: 'flex',
                      alignItems: 'stretch',
                      gap: '12px',
                      overflowX: 'auto',
                      width: 'calc(100% + 40px)',
                      marginLeft: '-20px',
                      paddingLeft: '20px',
                      paddingRight: '20px',
                      paddingBottom: '4px',
                      boxSizing: 'border-box',
                    }}
                  >
                    {Array.from({ length: Math.min(3, listToShow.length) }).map((_, sIdx) => (
                      <div key={sIdx} style={{ display: 'flex', flexShrink: 0 }}>
                        <PropertyCardSkeleton compact />
                      </div>
                    ))}
                  </div>
                )}

                {/* Clickable Toggle Box when 0 exact matches & closest properties exist */}
                {isTextDone && isNearbyOnly && (
                  <div style={{ paddingLeft: '38px' }}>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedNearbyTurns((prev) => ({
                          ...prev,
                          [turn.id]: !prev[turn.id],
                        }))
                      }
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                        padding: '9px 13px',
                        borderRadius: '11px',
                        border: '1px solid var(--hairline-strong)',
                        backgroundColor: 'var(--bg-card)',
                        color: 'var(--text-primary)',
                        fontSize: '13.5px',
                        fontWeight: 500,
                        cursor: 'pointer',
                        transition: 'border-color 0.15s ease, background-color 0.15s ease',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.backgroundColor = 'var(--bg-subtle)';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.backgroundColor = 'var(--bg-card)';
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
                        <MapPin size={13} strokeWidth={1.8} style={{ color: 'var(--text-muted)' }} />
                        <span>
                          {isNearbyExpanded
                            ? `Hide closest available properties (${listToShow.length})`
                            : `See closest available properties (${listToShow.length})`}
                        </span>
                      </span>
                      {isNearbyExpanded ? (
                        <ChevronDown size={14} style={{ color: 'var(--text-muted)' }} />
                      ) : (
                        <ChevronRight size={14} style={{ color: 'var(--text-muted)' }} />
                      )}
                    </button>
                  </div>
                )}

                {/* Full-Width Uniform Equal-Size Property Cards Strip */}
                {isTextDone && listToShow.length > 0 && (!isNearbyOnly || isNearbyExpanded) && (
                  <div className="animate-pop" style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                      <span style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text-secondary)' }}>
                        {!turn.properties || turn.properties.length === 0
                          ? `Closest available properties (${listToShow.length})`
                          : `${listToShow.length} matching ${listToShow.length === 1 ? 'property' : 'properties'}`}
                      </span>
                      {isLatestTurn && (
                        <button
                          type="button"
                          onClick={onSwitchToSiteMode}
                          style={{
                            border: 'none',
                            background: 'none',
                            padding: 0,
                            color: 'var(--text-secondary)',
                            fontSize: '13px',
                            fontWeight: 500,
                            cursor: 'pointer',
                          }}
                        >
                          Browse grid
                        </button>
                      )}
                    </div>

                    <div
                      className="no-scrollbar"
                      style={{
                        display: 'flex',
                        alignItems: 'stretch',
                        gap: '12px',
                        overflowX: 'auto',
                        width: 'calc(100% + 40px)',
                        marginLeft: '-20px',
                        paddingLeft: '20px',
                        paddingRight: '20px',
                        paddingBottom: '4px',
                        boxSizing: 'border-box',
                        scrollPaddingLeft: '20px',
                        scrollSnapType: 'x proximity',
                      }}
                    >
                      {listToShow.map((prop) => (
                        <div key={prop.id} style={{ display: 'flex', flexShrink: 0, scrollSnapAlign: 'start' }}>
                          <PropertyCard
                            property={prop}
                            compact
                            isSaved={savedIds.has(prop.id)}
                            onToggleSave={onToggleSave}
                            onSelect={onSelectProperty}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {/* ChatGPT Researching + Lazy-Load Skeleton State */}
          {isSearching && (
            <div
              className="animate-fade"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
                width: '100%',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '12px',
                  width: '100%',
                }}
              >
                <div
                  aria-hidden="true"
                  style={{
                    width: '26px',
                    height: '26px',
                    borderRadius: '999px',
                    border: '1px solid var(--hairline-strong)',
                    backgroundColor: 'var(--bg-card)',
                    color: 'var(--text-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    marginTop: '2px',
                  }}
                >
                  <Sparkles size={13} strokeWidth={1.8} />
                </div>

                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minHeight: '24px' }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      <span className="typing-dot" />
                      <span className="typing-dot" />
                      <span className="typing-dot" />
                    </div>
                    <span style={{ fontSize: '14px', fontWeight: 500, color: 'var(--text-secondary)' }}>
                      {SEARCH_PHASES[phaseIdx]}
                    </span>
                  </div>

                  {/* Skeleton text lines */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', maxWidth: '520px' }}>
                    <div className="skeleton-shimmer" style={{ width: '82%', height: '13px', borderRadius: '5px' }} />
                    <div className="skeleton-shimmer" style={{ width: '58%', height: '13px', borderRadius: '5px' }} />
                  </div>
                </div>
              </div>

              {/* Skeleton property cards row (Full Width) */}
              <div
                className="no-scrollbar"
                style={{
                  display: 'flex',
                  alignItems: 'stretch',
                  gap: '12px',
                  overflowX: 'auto',
                  width: 'calc(100% + 40px)',
                  marginLeft: '-20px',
                  paddingLeft: '20px',
                  paddingRight: '20px',
                  paddingBottom: '4px',
                  boxSizing: 'border-box',
                }}
              >
                <div style={{ display: 'flex', flexShrink: 0 }}><PropertyCardSkeleton compact /></div>
                <div style={{ display: 'flex', flexShrink: 0 }}><PropertyCardSkeleton compact /></div>
                <div style={{ display: 'flex', flexShrink: 0 }}><PropertyCardSkeleton compact /></div>
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      )}

      {/* Floating Bottom ChatGPT Composer with Smooth Backdrop Fade */}
      {!isEmpty && (
        <div
          style={{
            position: 'fixed',
            bottom: 0,
            left: 0,
            right: 0,
            padding: '20px 16px 14px',
            background: 'linear-gradient(to top, var(--bg-canvas) 68%, transparent)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '6px',
            zIndex: 50,
            pointerEvents: 'none',
          }}
        >
          <div style={{ width: '100%', maxWidth: '720px', pointerEvents: 'auto' }}>
            {renderComposer('Message BoltHaven AI to refine search...')}
          </div>
          <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
            Press Enter to search · Shift + Enter for new line
          </span>
        </div>
      )}
    </div>
  );
};
