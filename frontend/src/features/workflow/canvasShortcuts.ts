export type CanvasShortcutActionId =
  | 'run_workflow'
  | 'run_manual_workflow'
  | 'clear_data'
  | 'reset_layout'
  | 'add_extension_autofill'
  | 'add_folder_images'
  | 'open_keyboard_shortcuts'
  | 'open_image_order'
  | 'close_all_panels'
  | 'toggle_extra_settings'
  | 'back_to_workflows'
  | 'export_workflow'
  | 'import_workflow'
  | 'toggle_lock_canvas'
  | 'toggle_lock_boxes'
  | 'toggle_double_click_open'
  | 'toggle_wire_hover_delete'
  | 'toggle_canvas_list';

export interface CanvasShortcutItem {
  id: CanvasShortcutActionId;
  label: string;
  description: string;
  key: string;
  keys?: string[];
  defaultKey: string;
  category: string;
}

export const CANVAS_SHORTCUTS_STORAGE_KEY = 'ea_canvas_shortcuts_v1';
export const CANVAS_SHORTCUTS_UPDATED_EVENT = 'ea_canvas_shortcuts_updated';

export const DEFAULT_CANVAS_SHORTCUTS: CanvasShortcutItem[] = [
  {
    id: 'run_workflow',
    label: 'Run Workflow',
    description: 'Open Run Workflow (Link Extraction) on the canvas',
    key: 'r',
    defaultKey: 'r',
    category: 'Workflow',
  },
  {
    id: 'run_manual_workflow',
    label: 'Run Manual Workflow',
    description: 'Open Run Workflow (Manual Input) on the canvas',
    key: 'alt+r',
    defaultKey: 'alt+r',
    category: 'Workflow',
  },
  {
    id: 'clear_data',
    label: 'Clear Data',
    description: 'Open Clear Data confirmation on the canvas',
    key: 'mod+d',
    defaultKey: 'mod+d',
    category: 'Workflow',
  },
  {
    id: 'reset_layout',
    label: 'Reset Layout',
    description: 'Reset canvas zoom and node layout',
    key: 'mod+l',
    defaultKey: 'mod+l',
    category: 'Workflow',
  },
  {
    id: 'add_extension_autofill',
    label: 'Add Extension Autofill',
    description: 'Add a new Extension Autofill box on the canvas',
    key: 'mod+e',
    defaultKey: 'mod+e',
    category: 'Add Box',
  },
  {
    id: 'add_folder_images',
    label: 'Add Folder Images',
    description: 'Add a new Folder Images box on the canvas',
    key: 'mod+f',
    defaultKey: 'mod+f',
    category: 'Add Box',
  },
  {
    id: 'open_keyboard_shortcuts',
    label: 'Keyboard Customization',
    description: 'Open or close Keyboard Customization window',
    key: 'alt+k',
    defaultKey: 'alt+k',
    category: 'Canvas',
  },
  {
    id: 'open_image_order',
    label: 'Adjust Images Order',
    description: 'Open or close the Adjust Images Order modal when multiple images are available',
    key: 'j',
    defaultKey: 'j',
    category: 'Canvas',
  },
  {
    id: 'close_all_panels',
    label: 'Close Open Box / Panel',
    description: 'Close open sideboxes, modals, or floating windows',
    key: 'mod+shift+x',
    defaultKey: 'mod+shift+x',
    category: 'Canvas',
  },
  {
    id: 'toggle_extra_settings',
    label: 'Toggle Extra Settings',
    description: 'Open or close the extra settings sidebox when a node inspector is open',
    key: 'mod+t',
    defaultKey: 'mod+t',
    category: 'Canvas',
  },
  {
    id: 'back_to_workflows',
    label: 'Back to Workflows',
    description: 'Return from the workflow canvas to the workflows list',
    key: 'mod+shift+b',
    defaultKey: 'mod+shift+b',
    category: 'Canvas',
  },
  {
    id: 'export_workflow',
    label: 'Export Workflow',
    description: 'Open Export Workflow bundle modal',
    key: 'mod+shift+e',
    defaultKey: 'mod+shift+e',
    category: 'Workflow',
  },
  {
    id: 'import_workflow',
    label: 'Import Workflow',
    description: 'Open Import Workflow bundle modal',
    key: 'mod+shift+i',
    defaultKey: 'mod+shift+i',
    category: 'Workflow',
  },
  {
    id: 'toggle_lock_canvas',
    label: 'Lock Canvas',
    description: 'Toggle canvas pan & zoom lock',
    key: 'alt+l',
    defaultKey: 'alt+l',
    category: 'Canvas',
  },
  {
    id: 'toggle_lock_boxes',
    label: 'Lock Move Box',
    description: 'Toggle locking node positions on the canvas',
    key: 'alt+m',
    defaultKey: 'alt+m',
    category: 'Canvas',
  },
  {
    id: 'toggle_double_click_open',
    label: 'Double-Click Open',
    description: 'Toggle requiring double-click to open node inspector',
    key: 'alt+o',
    defaultKey: 'alt+o',
    category: 'Canvas',
  },
  {
    id: 'toggle_wire_hover_delete',
    label: 'Line Hover Delete',
    description: 'Toggle showing red dashed delete button when hovering connection wires',
    key: 'alt+x',
    defaultKey: 'alt+x',
    category: 'Canvas',
  },
  {
    id: 'toggle_canvas_list',
    label: 'Canvas List',
    description: 'Open or close the left Canvases drawer',
    key: 'l',
    defaultKey: 'l',
    category: 'Canvas',
  },
];

export function getShortcutKeys(item?: Pick<CanvasShortcutItem, 'key' | 'keys'> | null): string[] {
  if (!item) return [];
  if (Array.isArray(item.keys)) {
    return item.keys.map((k) => String(k || '').trim().toLowerCase()).filter(Boolean);
  }
  const single = (item.key || '').trim().toLowerCase();
  return single ? [single] : [];
}

export function loadCanvasShortcuts(): CanvasShortcutItem[] {
  try {
    const raw = localStorage.getItem(CANVAS_SHORTCUTS_STORAGE_KEY);
    if (!raw) return DEFAULT_CANVAS_SHORTCUTS.map((s) => ({ ...s, keys: [s.defaultKey] }));
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_CANVAS_SHORTCUTS.map((s) => ({ ...s, keys: [s.defaultKey] }));
    const byId = new Map<string, string[]>();
    for (const item of parsed) {
      if (item && typeof item.id === 'string') {
        if (Array.isArray(item.keys)) {
          byId.set(
            item.id,
            item.keys.map((k: unknown) => (typeof k === 'string' ? k.trim().toLowerCase() : '')).filter(Boolean)
          );
        } else if (typeof item.key === 'string') {
          const k = item.key.trim().toLowerCase();
          byId.set(item.id, k ? [k] : []);
        }
      }
    }
    return DEFAULT_CANVAS_SHORTCUTS.map((def) => {
      const stored = byId.get(def.id);
      if (stored !== undefined) {
        const migrated =
          def.id === 'clear_data'
            ? stored.map((k) => (k === 'mod+c' ? def.defaultKey : k))
            : stored;
        return {
          ...def,
          key: migrated[0] || '',
          keys: migrated,
        };
      }
      return {
        ...def,
        keys: [def.defaultKey],
      };
    });
  } catch {
    return DEFAULT_CANVAS_SHORTCUTS.map((s) => ({ ...s, keys: [s.defaultKey] }));
  }
}

export function saveCanvasShortcuts(items: CanvasShortcutItem[]): CanvasShortcutItem[] {
  const normalized = DEFAULT_CANVAS_SHORTCUTS.map((def) => {
    const found = items.find((i) => i.id === def.id);
    const nextKeys = found ? Array.from(new Set(getShortcutKeys(found))) : [def.defaultKey];
    return {
      ...def,
      key: nextKeys[0] || '',
      keys: nextKeys,
    };
  });
  try {
    localStorage.setItem(CANVAS_SHORTCUTS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {}
  try {
    window.dispatchEvent(new CustomEvent(CANVAS_SHORTCUTS_UPDATED_EVENT, { detail: normalized }));
  } catch {}
  return normalized;
}

export function resetCanvasShortcuts(): CanvasShortcutItem[] {
  return saveCanvasShortcuts(DEFAULT_CANVAS_SHORTCUTS.map((s) => ({ ...s, keys: [s.defaultKey] })));
}

export function getShortcutBaseKey(key: string): string {
  const k = (key || '').trim().toLowerCase();
  if (k.startsWith('mod+shift+')) return k.slice(10);
  if (k.startsWith('mod+')) return k.slice(4);
  if (k.startsWith('alt+')) return k.slice(4);
  return k;
}

export function formatShortcutKey(key: string): string {
  const k = (key || '').trim().toLowerCase();
  if (!k) return '—';
  const hasModShift = k.startsWith('mod+shift+');
  const hasMod = !hasModShift && k.startsWith('mod+');
  const hasAlt = k.startsWith('alt+');
  const base = hasModShift ? k.slice(10) : (hasMod || hasAlt ? k.slice(4) : k);
  const formattedBase =
    base === ' '
      ? 'Space'
      : base.length === 1
        ? base.toUpperCase()
        : base.charAt(0).toUpperCase() + base.slice(1);
  if (hasModShift) return `⌘⇧${formattedBase}`;
  if (hasMod) return `⌘${formattedBase}`;
  if (hasAlt) return `⌥${formattedBase}`;
  return formattedBase;
}

function matchesSingleShortcutEvent(e: KeyboardEvent, assignedKey: string): boolean {
  const k = (assignedKey || '').trim().toLowerCase();
  if (!k) return false;
  if (k.startsWith('mod+shift+')) {
    const base = k.slice(10);
    const codeMatches = base.length === 1 && e.code === `Key${base.toUpperCase()}`;
    return (e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && (e.key.toLowerCase() === base || codeMatches);
  }
  if (k.startsWith('mod+')) {
    const base = k.slice(4);
    const codeMatches = base.length === 1 && e.code === `Key${base.toUpperCase()}`;
    return (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && (e.key.toLowerCase() === base || codeMatches);
  }
  if (k.startsWith('alt+')) {
    const base = k.slice(4);
    // On macOS, Option+Key produces special chars in e.key (e.g. Option+K -> '˚'), so also match e.code
    const codeMatches = base.length === 1 && e.code === `Key${base.toUpperCase()}`;
    return e.altKey && !e.metaKey && !e.ctrlKey && (e.key.toLowerCase() === base || codeMatches);
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return false;
  return e.key.toLowerCase() === k;
}

const EDITABLE_SELECTOR =
  'input, textarea, select, [contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"], [role="textbox"]';

function isElementEditable(node: unknown): boolean {
  if (!node || !(node instanceof Element)) return false;
  const tag = node.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (node instanceof HTMLElement && node.isContentEditable) return true;
  if (node.getAttribute('role') === 'textbox') return true;
  return Boolean(typeof (node as HTMLElement).closest === 'function' && (node as HTMLElement).closest(EDITABLE_SELECTOR));
}

/**
 * Returns true when a keyboard event occurs while IME composition is active or focus/target is inside an input/editable control.
 * Used to prevent global canvas/navigation shortcuts from hijacking typed characters.
 */
export function isEditableEventTarget(e?: Event | KeyboardEvent | null): boolean {
  if (!e) return false;
  const ke = e as KeyboardEvent;
  if (ke.isComposing || ke.keyCode === 229) return true;
  if (isElementEditable(e.target)) return true;
  if (typeof ke.composedPath === 'function') {
    const path = ke.composedPath();
    if (Array.isArray(path) && path.length > 0 && isElementEditable(path[0])) {
      return true;
    }
  }
  if (typeof document !== 'undefined' && isElementEditable(document.activeElement)) {
    return true;
  }
  return false;
}

export function matchesShortcutEvent(
  e: KeyboardEvent,
  assigned: string | string[] | Pick<CanvasShortcutItem, 'key' | 'keys'> | null | undefined
): boolean {
  if (!assigned || isEditableEventTarget(e)) return false;
  if (typeof assigned === 'string') {
    return matchesSingleShortcutEvent(e, assigned);
  }
  const keys = Array.isArray(assigned) ? assigned : getShortcutKeys(assigned);
  return keys.some((k) => matchesSingleShortcutEvent(e, k));
}
