import React, { useEffect, useMemo, useState } from 'react';
import { FaKeyboard } from 'react-icons/fa';
import { FiAlertTriangle, FiCheck, FiPlus, FiRotateCcw, FiSearch, FiX } from 'react-icons/fi';
import {
  CANVAS_SHORTCUTS_UPDATED_EVENT,
  type CanvasShortcutActionId,
  type CanvasShortcutItem,
  formatShortcutKey,
  getShortcutBaseKey,
  getShortcutKeys,
  isEditableEventTarget,
  loadCanvasShortcuts,
  resetCanvasShortcuts,
  saveCanvasShortcuts,
} from './canvasShortcuts';

interface CanvasShortcutsManagerProps {
  isDark?: boolean;
  compact?: boolean;
}

interface KeyDef {
  id: string;
  label: string;
  flex?: number;
}

const KEYBOARD_ROWS: KeyDef[][] = [
  [
    { id: 'escape', label: 'esc', flex: 1.1 },
    { id: 'f1', label: 'F1' },
    { id: 'f2', label: 'F2' },
    { id: 'f3', label: 'F3' },
    { id: 'f4', label: 'F4' },
    { id: 'f5', label: 'F5' },
    { id: 'f6', label: 'F6' },
    { id: 'f7', label: 'F7' },
    { id: 'f8', label: 'F8' },
    { id: 'f9', label: 'F9' },
    { id: 'f10', label: 'F10' },
    { id: 'f11', label: 'F11' },
    { id: 'f12', label: 'F12' },
  ],
  [
    { id: '`', label: '`' },
    { id: '1', label: '1' },
    { id: '2', label: '2' },
    { id: '3', label: '3' },
    { id: '4', label: '4' },
    { id: '5', label: '5' },
    { id: '6', label: '6' },
    { id: '7', label: '7' },
    { id: '8', label: '8' },
    { id: '9', label: '9' },
    { id: '0', label: '0' },
    { id: '-', label: '-' },
    { id: '=', label: '=' },
    { id: 'backspace', label: 'delete', flex: 1.7 },
  ],
  [
    { id: 'tab', label: 'tab', flex: 1.5 },
    { id: 'q', label: 'Q' },
    { id: 'w', label: 'W' },
    { id: 'e', label: 'E' },
    { id: 'r', label: 'R' },
    { id: 't', label: 'T' },
    { id: 'y', label: 'Y' },
    { id: 'u', label: 'U' },
    { id: 'i', label: 'I' },
    { id: 'o', label: 'O' },
    { id: 'p', label: 'P' },
    { id: '[', label: '[' },
    { id: ']', label: ']' },
    { id: '\\', label: '\\', flex: 1.2 },
  ],
  [
    { id: 'capslock', label: 'caps', flex: 1.8 },
    { id: 'a', label: 'A' },
    { id: 's', label: 'S' },
    { id: 'd', label: 'D' },
    { id: 'f', label: 'F' },
    { id: 'g', label: 'G' },
    { id: 'h', label: 'H' },
    { id: 'j', label: 'J' },
    { id: 'k', label: 'K' },
    { id: 'l', label: 'L' },
    { id: ';', label: ';' },
    { id: "'", label: "'" },
    { id: 'enter', label: 'return', flex: 1.9 },
  ],
  [
    { id: 'shift_l', label: 'shift', flex: 2.3 },
    { id: 'z', label: 'Z' },
    { id: 'x', label: 'X' },
    { id: 'c', label: 'C' },
    { id: 'v', label: 'V' },
    { id: 'b', label: 'B' },
    { id: 'n', label: 'N' },
    { id: 'm', label: 'M' },
    { id: ',', label: ',' },
    { id: '.', label: '.' },
    { id: '/', label: '/' },
    { id: 'shift_r', label: 'shift', flex: 2.3 },
  ],
  [
    { id: 'ctrl_l', label: 'control', flex: 1.3 },
    { id: 'opt_l', label: 'option', flex: 1.2 },
    { id: 'cmd_l', label: 'command', flex: 1.5 },
    { id: ' ', label: 'space', flex: 5.2 },
    { id: 'cmd_r', label: 'command', flex: 1.5 },
    { id: 'opt_r', label: 'option', flex: 1.2 },
    { id: 'ctrl_r', label: 'control', flex: 1.3 },
  ],
];

const NON_BINDABLE_KEYS = new Set([
  'shift_l', 'shift_r', 'ctrl_l', 'ctrl_r', 'opt_l', 'opt_r', 'cmd_l', 'cmd_r', 'capslock', 'escape',
]);

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Tab', 'Escape']);

export const CanvasShortcutsManager: React.FC<CanvasShortcutsManagerProps> = ({
  isDark = true,
  compact = false,
}) => {
  const [shortcuts, setShortcuts] = useState<CanvasShortcutItem[]>(() => loadCanvasShortcuts());
  const [selectedKey, setSelectedKey] = useState<string>(() => loadCanvasShortcuts()[0]?.key || 'r');
  const [selectedCommandId, setSelectedCommandId] = useState<CanvasShortcutActionId | null>(() => loadCanvasShortcuts()[0]?.id || null);
  const [capturingTarget, setCapturingTarget] = useState<{
    cmdId: CanvasShortcutActionId;
    mode: 'add' | 'replace';
    index?: number;
  } | null>(null);
  const [savedId, setSavedId] = useState<CanvasShortcutActionId | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeModifiers, setActiveModifiers] = useState<Set<'shift' | 'ctrl' | 'alt' | 'mod'>>(new Set());

  const toggleModifier = (mod: 'shift' | 'ctrl' | 'alt' | 'mod') => {
    setActiveModifiers((prev) => {
      const next = new Set(prev);
      if (next.has(mod)) next.delete(mod);
      else next.add(mod);
      return next;
    });
  };

  const matchesActiveModifiers = (shortcutKey: string) => {
    if (activeModifiers.size === 0) return true;
    const k = (shortcutKey || '').toLowerCase();
    const hasShift = k.includes('shift+');
    const hasAlt = k.startsWith('alt+');
    const hasMod = k.startsWith('mod+');
    const hasCtrl = k.startsWith('ctrl+');
    if (activeModifiers.has('shift') !== hasShift) return false;
    if (activeModifiers.has('alt') !== hasAlt) return false;
    if (activeModifiers.has('mod') !== hasMod) return false;
    if (activeModifiers.has('ctrl') !== (hasCtrl || (activeModifiers.has('ctrl') && hasMod))) {
      // Allow Control pill to match ctrl+ or mod+ if only ctrl is toggled
      if (!(activeModifiers.has('ctrl') && hasMod && !activeModifiers.has('mod'))) return false;
    }
    return true;
  };

  useEffect(() => {
    const handleSync = (e: Event) => {
      const detail = (e as CustomEvent<CanvasShortcutItem[]>).detail;
      if (Array.isArray(detail)) {
        setShortcuts(detail);
      } else {
        setShortcuts(loadCanvasShortcuts());
      }
    };
    window.addEventListener(CANVAS_SHORTCUTS_UPDATED_EVENT, handleSync);
    return () => window.removeEventListener(CANVAS_SHORTCUTS_UPDATED_EVENT, handleSync);
  }, []);

  const assignKeyToCommand = (
    target: { cmdId: CanvasShortcutActionId; mode: 'add' | 'replace'; index?: number },
    rawKey: string
  ) => {
    const newKey = rawKey.toLowerCase().trim();
    if (!newKey) return;
    const updated = shortcuts.map((item) => {
      if (item.id !== target.cmdId) return item;
      const existing = getShortcutKeys(item);
      let nextKeys: string[];
      if (target.mode === 'replace' && typeof target.index === 'number' && target.index < existing.length) {
        nextKeys = existing.map((k, idx) => (idx === target.index ? newKey : k));
      } else {
        nextKeys = [...existing, newKey];
      }
      nextKeys = Array.from(new Set(nextKeys));
      return { ...item, key: nextKeys[0] || '', keys: nextKeys };
    });
    const saved = saveCanvasShortcuts(updated);
    setShortcuts(saved);
    setSelectedKey(getShortcutBaseKey(newKey));
    setCapturingTarget(null);
    setSavedId(target.cmdId);
    setTimeout(() => setSavedId((cur) => (cur === target.cmdId ? null : cur)), 1800);
  };

  const removeKeyFromCommand = (cmdId: CanvasShortcutActionId, keyToRemove: string) => {
    const updated = shortcuts.map((item) => {
      if (item.id !== cmdId) return item;
      const nextKeys = getShortcutKeys(item).filter((k) => k !== keyToRemove);
      return { ...item, key: nextKeys[0] || '', keys: nextKeys };
    });
    const saved = saveCanvasShortcuts(updated);
    setShortcuts(saved);
    if (capturingTarget?.cmdId === cmdId) setCapturingTarget(null);
  };

  useEffect(() => {
    if (!capturingTarget) return;
    const handleKeyCapture = (e: KeyboardEvent) => {
      if (isEditableEventTarget(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setCapturingTarget(null);
        return;
      }
      if (MODIFIER_KEYS.has(e.key)) return;
      const baseFromCode = e.code && e.code.startsWith('Key') ? e.code.slice(3).toLowerCase() : e.key.toLowerCase();
      const captured = (e.metaKey || e.ctrlKey)
        ? (e.shiftKey ? `mod+shift+${baseFromCode}` : `mod+${baseFromCode}`)
        : e.altKey
          ? `alt+${baseFromCode}`
          : e.key.toLowerCase();
      assignKeyToCommand(capturingTarget, captured);
    };
    window.addEventListener('keydown', handleKeyCapture, true);
    return () => window.removeEventListener('keydown', handleKeyCapture, true);
  }, [capturingTarget, shortcuts]);

  const bindingsByKey = useMemo(() => {
    const map = new Map<string, CanvasShortcutItem[]>();
    for (const s of shortcuts) {
      for (const assignedKey of getShortcutKeys(s)) {
        if (!matchesActiveModifiers(assignedKey)) continue;
        const k = getShortcutBaseKey(assignedKey);
        if (!k) continue;
        const list = map.get(k) || [];
        if (!list.some((x) => x.id === s.id)) {
          list.push(s);
        }
        map.set(k, list);
      }
    }
    return map;
  }, [shortcuts, activeModifiers]);

  const keyConflictsByCombo = useMemo(() => {
    const map = new Map<string, CanvasShortcutItem[]>();
    for (const s of shortcuts) {
      for (const k of getShortcutKeys(s)) {
        const list = map.get(k) || [];
        if (!list.some((x) => x.id === s.id)) {
          list.push(s);
        }
        map.set(k, list);
      }
    }
    return map;
  }, [shortcuts]);

  const activeKeyBindings = bindingsByKey.get(getShortcutBaseKey(selectedKey)) || [];

  const filteredCommands = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return shortcuts;
    return shortcuts.filter((s) => {
      const keys = getShortcutKeys(s);
      return (
        s.label.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        keys.some((k) => k.toLowerCase().includes(q) || formatShortcutKey(k).toLowerCase().includes(q))
      );
    });
  }, [shortcuts, searchQuery]);

  const handleReset = () => {
    setCapturingTarget(null);
    const reset = resetCanvasShortcuts();
    setShortcuts(reset);
    if (reset[0]?.key) setSelectedKey(reset[0].key);
  };

  const keyBaseBg = isDark ? '#2C2C2E' : '#F2F2F7';
  const keyBorder = isDark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(60, 60, 67, 0.15)';
  const hairline = isDark ? 'rgba(84, 84, 88, 0.45)' : 'rgba(60, 60, 67, 0.14)';

  return (
    <div className="ea-shortcuts-root">
      {/* Visual Keyboard Section (Desktop) */}
      <div className="ea-shortcuts-keyboard-wrap">
        {/* Left Modifier Pills */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '7px', width: '92px', flexShrink: 0 }}>
          {([
            { id: 'shift', label: '⇧ Shift' },
            { id: 'ctrl', label: '^ Control' },
            { id: 'alt', label: '⌥ Opt' },
            { id: 'mod', label: '⌘ Cmd' },
          ] as const).map((mod) => {
            const isModActive = activeModifiers.has(mod.id);
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => toggleModifier(mod.id)}
                title={`Filter / toggle ${mod.label} shortcuts`}
                style={{
                  height: '32px',
                  borderRadius: '9999px',
                  border: 'none',
                  backgroundColor: isModActive ? (isDark ? '#0A84FF' : '#007AFF') : keyBaseBg,
                  color: isModActive ? '#FFFFFF' : 'var(--text-secondary)',
                  fontSize: '0.72rem',
                  fontWeight: isModActive ? 600 : 500,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  userSelect: 'none',
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                {mod.label}
              </button>
            );
          })}
        </div>

        {/* Main QWERTY Keyboard */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '5px', minWidth: 0 }}>
          {KEYBOARD_ROWS.map((row, rIdx) => (
            <div key={rIdx} style={{ display: 'flex', gap: '5px', width: '100%' }}>
              {row.map((k) => {
                const normalizedId = k.id.toLowerCase();
                const boundList = NON_BINDABLE_KEYS.has(normalizedId) ? [] : (bindingsByKey.get(normalizedId) || []);
                const hasBinding = boundList.length > 0;
                const isSelected = selectedKey.toLowerCase() === normalizedId;
                const isBindable = !NON_BINDABLE_KEYS.has(normalizedId);

                return (
                  <button
                    key={k.id}
                    type="button"
                    onClick={() => {
                      if (!isBindable) return;
                      if (capturingTarget) {
                        let nextKey = normalizedId;
                        if (activeModifiers.has('mod') && activeModifiers.has('shift')) {
                          nextKey = `mod+shift+${normalizedId}`;
                        } else if (activeModifiers.has('mod')) {
                          nextKey = `mod+${normalizedId}`;
                        } else if (activeModifiers.has('alt')) {
                          nextKey = `alt+${normalizedId}`;
                        }
                        assignKeyToCommand(capturingTarget, nextKey);
                      } else {
                        setSelectedCommandId(null);
                        setSelectedKey(normalizedId);
                      }
                    }}
                    title={
                      hasBinding
                        ? `${k.label}: ${boundList.map((b) => b.label).join(', ')}`
                        : capturingTarget && isBindable
                          ? `Click to assign "${k.label}"`
                          : k.label
                    }
                    style={{
                      position: 'relative',
                      flex: k.flex ?? 1,
                      height: rIdx === 0 ? '26px' : '37px',
                      minWidth: 0,
                      padding: '0 5px',
                      borderRadius: '8px',
                      border: isSelected
                        ? `1.5px solid ${isDark ? '#0A84FF' : '#007AFF'}`
                        : hasBinding
                          ? `1px solid ${isDark ? 'rgba(10, 132, 255, 0.45)' : 'rgba(0, 122, 255, 0.35)'}`
                          : `1px solid ${keyBorder}`,
                      background: isSelected
                        ? (isDark ? 'rgba(10, 132, 255, 0.28)' : 'rgba(0, 122, 255, 0.16)')
                        : hasBinding
                          ? (isDark ? 'rgba(10, 132, 255, 0.14)' : 'rgba(0, 122, 255, 0.08)')
                          : keyBaseBg,
                      color: isSelected ? (isDark ? '#FFFFFF' : '#007AFF') : (isDark ? '#E5E5EA' : '#111827'),
                      fontSize: k.label.length > 2 ? '0.625rem' : '0.75rem',
                      fontWeight: hasBinding || isSelected ? 600 : 500,
                      cursor: isBindable ? 'pointer' : 'default',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      overflow: 'hidden',
                      transition: 'all 0.12s ease',
                    }}
                  >
                    <span style={{ position: 'relative', zIndex: 1 }}>{k.label}</span>
                    {hasBinding && (
                      <span
                        style={{
                          position: 'absolute',
                          bottom: '2px',
                          right: '4px',
                          fontSize: '0.55rem',
                          fontWeight: 700,
                          color: isDark ? '#60A5FA' : '#007AFF',
                          lineHeight: 1,
                          zIndex: 1,
                        }}
                      >
                        {boundList.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {/* Bottom Split Panels: Active Key (Left) | Commands (Right) */}
      <div className="ea-shortcuts-grid">
        {/* Left Panel: Active Key */}
        <div
          className="ea-set-card ea-shortcuts-panel"
          style={{
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
            height: '100%',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '10px 14px',
              borderBottom: `0.5px solid ${hairline}`,
              flexShrink: 0,
            }}
          >
            <span style={{ fontSize: '0.78125rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              Active Key
            </span>
            <span
              style={{
                minWidth: '28px',
                height: '24px',
                padding: '0 8px',
                borderRadius: '6px',
                backgroundColor: keyBaseBg,
                color: 'var(--text-primary)',
                fontSize: '0.71875rem',
                fontWeight: 600,
                fontFamily: 'monospace',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {formatShortcutKey(selectedKey)}
            </span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '90px 1fr',
              padding: '6px 14px',
              fontSize: '0.6875rem',
              fontWeight: 600,
              color: 'var(--text-muted)',
              borderBottom: `0.5px solid ${hairline}`,
              flexShrink: 0,
            }}
          >
            <span>Group</span>
            <span>Command</span>
          </div>

          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
            {activeKeyBindings.length > 0 ? (
              activeKeyBindings.map((b, idx) => (
                <div
                  key={b.id}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '90px 1fr',
                    padding: '9px 14px',
                    fontSize: '0.78125rem',
                    borderTop: idx > 0 ? `0.5px solid ${hairline}` : 'none',
                  }}
                >
                  <span style={{ color: 'var(--text-muted)' }}>{b.category}</span>
                  <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>{b.label}</span>
                </div>
              ))
            ) : (
              <div style={{ padding: '16px 14px', fontSize: '0.78125rem', color: 'var(--text-muted)' }}>
                No command assigned to "{formatShortcutKey(selectedKey)}".
              </div>
            )}
          </div>
        </div>

        {/* Right Panel: Commands */}
        <div
          className="ea-set-card ea-shortcuts-panel"
          style={{
            display: 'flex',
            flexDirection: 'column',
            minHeight: 0,
            height: '100%',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '8px',
              padding: '10px 14px',
              borderBottom: `0.5px solid ${hairline}`,
              flexWrap: 'wrap',
              flexShrink: 0,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
              <FaKeyboard size={13} style={{ color: 'var(--text-muted)' }} />
              <span style={{ fontSize: '0.78125rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                Commands
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  height: '28px',
                  padding: '0 10px',
                  borderRadius: '9999px',
                  backgroundColor: keyBaseBg,
                }}
              >
                <FiSearch size={12} color="var(--text-muted)" />
                <input
                  type="text"
                  value={searchQuery}
                  onFocus={() => setCapturingTarget(null)}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search..."
                  style={{
                    width: '130px',
                    border: 'none',
                    outline: 'none',
                    background: 'transparent',
                    color: 'var(--text-primary)',
                    fontSize: '0.75rem',
                  }}
                />
              </div>

              <button
                type="button"
                onClick={handleReset}
                title="Reset shortcuts to default"
                className="ea-set-pill-btn"
                style={{ height: '28px', padding: '0 10px', fontSize: '0.71875rem' }}
              >
                <FiRotateCcw size={11} />
                <span>Reset</span>
              </button>
            </div>
          </div>

          <div style={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
            {filteredCommands.map((item, cIdx) => {
              const keys = getShortcutKeys(item);
              const isCapturingForCmd = capturingTarget?.cmdId === item.id;
              const isAdding = isCapturingForCmd && capturingTarget?.mode === 'add';
              const isSaved = savedId === item.id;
              const isSelectedRow = selectedCommandId
                ? selectedCommandId === item.id
                : keys.some((k) => {
                    if (getShortcutBaseKey(k) !== getShortcutBaseKey(selectedKey)) return false;
                    if (activeModifiers.size === 0) return !k.includes('+');
                    return matchesActiveModifiers(k);
                  });
              const conflicts = keys
                .map((k) => ({
                  key: k,
                  others: (keyConflictsByCombo.get(k) || []).filter((other) => other.id !== item.id),
                }))
                .filter((entry) => entry.others.length > 0);
              const warningTooltip = conflicts
                .map((c) => `${formatShortcutKey(c.key)} is also used by ${c.others.map((o) => `"${o.label}"`).join(', ')}`)
                .join('\n');

              return (
                <div
                  key={item.id}
                  onClick={() => {
                    setSelectedCommandId(item.id);
                    if (keys[0]) setSelectedKey(getShortcutBaseKey(keys[0]));
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    padding: '9px 14px',
                    fontSize: '0.8125rem',
                    cursor: 'pointer',
                    backgroundColor: isSelectedRow
                      ? (isDark ? 'rgba(10, 132, 255, 0.12)' : 'rgba(0, 122, 255, 0.08)')
                      : 'transparent',
                    borderTop: cIdx > 0 ? `0.5px solid ${hairline}` : 'none',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1 }}>
                    <span style={{ color: 'var(--text-primary)', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {item.label}
                    </span>
                    {isSaved && (
                      <span className="ea-set-tag is-ok" style={{ display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                        <FiCheck size={10} /> Saved
                      </span>
                    )}
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'flex-end',
                      gap: '5px',
                      flexWrap: 'wrap',
                      flexShrink: 0,
                    }}
                  >
                    {keys.map((k, idx) => {
                      const isReplacingThis =
                        isCapturingForCmd && capturingTarget?.mode === 'replace' && capturingTarget?.index === idx;
                      return isReplacingThis ? (
                        <button
                          key={`${k}-${idx}`}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCapturingTarget(null);
                          }}
                          title="Press any key (Esc to cancel)"
                          style={{
                            height: '26px',
                            padding: '0 10px',
                            borderRadius: '7px',
                            border: `1px solid ${isDark ? '#0A84FF' : '#007AFF'}`,
                            backgroundColor: isDark ? 'rgba(10, 132, 255, 0.14)' : 'rgba(0, 122, 255, 0.08)',
                            color: isDark ? '#60A5FA' : '#007AFF',
                            fontSize: '0.6875rem',
                            fontWeight: 600,
                            fontFamily: 'monospace',
                            whiteSpace: 'nowrap',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          Press key...
                        </button>
                      ) : (
                        <div
                          key={`${k}-${idx}`}
                          style={{
                            height: '26px',
                            padding: '0 6px 0 9px',
                            borderRadius: '7px',
                            backgroundColor: keyBaseBg,
                            color: 'var(--text-primary)',
                            fontSize: '0.71875rem',
                            fontWeight: 600,
                            fontFamily: 'monospace',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setCapturingTarget({ cmdId: item.id, mode: 'replace', index: idx });
                            }}
                            title="Click to change shortcut"
                            style={{
                              border: 'none',
                              background: 'transparent',
                              padding: 0,
                              color: 'inherit',
                              font: 'inherit',
                              cursor: 'pointer',
                              lineHeight: 1,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {formatShortcutKey(k)}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeKeyFromCommand(item.id, k);
                            }}
                            title={`Remove ${formatShortcutKey(k)}`}
                            style={{
                              border: 'none',
                              background: 'transparent',
                              padding: 0,
                              color: 'var(--text-muted)',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              lineHeight: 1,
                            }}
                          >
                            <FiX size={11} />
                          </button>
                        </div>
                      );
                    })}

                    {isAdding ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setCapturingTarget(null);
                        }}
                        title="Press any key to add (Esc to cancel)"
                        style={{
                          height: '26px',
                          padding: '0 10px',
                          borderRadius: '7px',
                          border: `1px solid ${isDark ? '#0A84FF' : '#007AFF'}`,
                          backgroundColor: isDark ? 'rgba(10, 132, 255, 0.14)' : 'rgba(0, 122, 255, 0.08)',
                          color: isDark ? '#60A5FA' : '#007AFF',
                          fontSize: '0.6875rem',
                          fontWeight: 600,
                          fontFamily: 'monospace',
                          whiteSpace: 'nowrap',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        Press key...
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setCapturingTarget({ cmdId: item.id, mode: 'add' });
                        }}
                        title="Add shortcut"
                        style={{
                          width: '24px',
                          height: '24px',
                          borderRadius: '6px',
                          border: 'none',
                          backgroundColor: 'transparent',
                          color: 'var(--text-muted)',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          padding: 0,
                        }}
                      >
                        <FiPlus size={12} />
                      </button>
                    )}

                    {conflicts.length > 0 && (
                      <span
                        title={warningTooltip}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: '#FF9F0A',
                          cursor: 'help',
                          flexShrink: 0,
                        }}
                      >
                        <FiAlertTriangle size={13} />
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
