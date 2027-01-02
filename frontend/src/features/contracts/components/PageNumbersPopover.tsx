import React, { useEffect, useRef } from 'react';
import { FiHash } from 'react-icons/fi';
import { Select } from '../../../components/ui/Select';
import { ToggleSwitch } from '../../../components/ui/ToggleSwitch';
import type { ContractPageNumberPosition, ContractStyle } from '../types';

interface PageNumbersPopoverProps {
  open: boolean;
  style: ContractStyle;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onUpdateStyle: (patch: Partial<ContractStyle>) => void;
}

export const PageNumbersPopover: React.FC<PageNumbersPopoverProps> = ({
  open,
  style,
  triggerRef,
  onClose,
  onUpdateStyle,
}) => {
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (popoverRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      if ((e.target as HTMLElement | null)?.closest('.ea-select__menu')) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose, triggerRef]);

  if (!open) return null;

  const isEnabled = Boolean(style.showPageNumbers);
  const currentFormat = style.pageNumberFormat || 'current_total';
  const currentPosition = style.pageNumberPosition || 'bottom-right';

  return (
    <div
      ref={popoverRef}
      className="contract-header-dropdown-card contract-page-num-dropdown"
      role="dialog"
      aria-label="Page Numbers"
    >
      <div className="contract-page-num-head">
        <span className="contract-dropdown-title">
          <FiHash /> Page Numbers
        </span>
        <ToggleSwitch
          checked={isEnabled}
          onChange={(checked) =>
            onUpdateStyle({
              showPageNumbers: checked,
              pageNumberPosition: currentPosition,
              pageNumberFormat: currentFormat,
            })
          }
          size="sm"
          activeColor="var(--accent-primary)"
        />
      </div>

      {isEnabled ? (
        <>
          <div className="contract-select-stack">
            <span>Format</span>
            <div className="contract-seg-mini full" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
              <button
                type="button"
                className={currentFormat === 'current_total' ? 'is-active' : ''}
                onClick={() => onUpdateStyle({ pageNumberFormat: 'current_total' })}
              >
                1/20
              </button>
              <button
                type="button"
                className={currentFormat === 'number_only' ? 'is-active' : ''}
                onClick={() => onUpdateStyle({ pageNumberFormat: 'number_only' })}
              >
                1
              </button>
            </div>
          </div>

          <div className="contract-select-stack">
            <span>Corner</span>
            <Select
              options={[
                { value: 'bottom-right', label: 'Bottom Right' },
                { value: 'bottom-left', label: 'Bottom Left' },
                { value: 'top-right', label: 'Top Right' },
                { value: 'top-left', label: 'Top Left' },
              ]}
              value={currentPosition}
              height="32px"
              onChange={(val) =>
                onUpdateStyle({ pageNumberPosition: val as ContractPageNumberPosition })
              }
            />
          </div>
        </>
      ) : (
        <p className="contract-dropdown-muted-hint">
          Turn on to display automatic page numbers in a corner of each visible page.
        </p>
      )}
    </div>
  );
};
