import React, { useState, useRef, useEffect } from 'react';
import { FiChevronDown, FiCheck } from 'react-icons/fi';

export interface DropdownOption {
  value: string;
  label: string;
  badge?: string;
  icon?: React.ReactNode;
}

interface CustomDropdownProps {
  options: DropdownOption[];
  value: string;
  onChange: (val: string) => void;
  label?: string;
}

export const CustomDropdown: React.FC<CustomDropdownProps> = ({
  options,
  value,
  onChange,
  label,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const selectedOption = options.find((o) => o.value === value) || options[0];

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem', position: 'relative' }} ref={dropdownRef}>
      {label && (
        <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
          {label}
        </label>
      )}

      {/* Trigger Button */}
      <button
        type="button"
        className="ea-custom-dropdown-trigger"
        onClick={() => setIsOpen(!isOpen)}
        style={{
          width: '100%',
          height: '36px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.5rem',
          padding: '0 0.75rem 0 0.9rem',
          borderRadius: '9999px',
          backgroundColor: 'rgba(118, 118, 128, 0.14)',
          border: '0.5px solid var(--border-color)',
          color: 'var(--text-primary)',
          fontSize: '0.8125rem',
          fontWeight: 500,
          cursor: 'pointer',
          outline: 'none',
          boxShadow: 'none',
          transition: 'background-color 0.15s ease, border-color 0.15s ease',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', overflow: 'hidden', minWidth: 0 }}>
          {selectedOption.icon && <span style={{ fontSize: '0.95rem' }}>{selectedOption.icon}</span>}
          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {selectedOption.label}
          </span>
          {selectedOption.badge && (
            <span
              style={{
                fontSize: '0.6875rem',
                fontWeight: 600,
                padding: '0.125rem 0.375rem',
                borderRadius: '9999px',
                backgroundColor: 'var(--accent-primary-alpha)',
                color: 'var(--accent-primary)',
                flexShrink: 0,
              }}
            >
              {selectedOption.badge}
            </span>
          )}
        </div>

        <FiChevronDown
          style={{
            fontSize: '0.95rem',
            color: isOpen ? 'var(--accent-primary)' : 'var(--text-muted)',
            transition: 'transform 0.18s ease, color 0.15s ease',
            transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
            flexShrink: 0,
          }}
        />
      </button>

      {/* Dropdown Options Popover Menu (matches Apple Select design) */}
      {isOpen && (
        <div
          className="ea-custom-dropdown-menu"
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            left: 0,
            right: 0,
            minWidth: '180px',
            zIndex: 999,
            backgroundColor: 'var(--glass-bg)',
            border: '0.5px solid var(--border-color)',
            borderRadius: '14px',
            padding: '6px',
            boxShadow: 'var(--glass-shadow)',
            backdropFilter: 'blur(22px) saturate(180%)',
            WebkitBackdropFilter: 'blur(22px) saturate(180%)',
            display: 'flex',
            flexDirection: 'column',
            gap: '2px',
            animation: 'fadeIn 0.14s ease-out',
          }}
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                className={`ea-custom-dropdown-option${isSelected ? ' is-selected' : ''}`}
                onClick={() => {
                  onChange(opt.value);
                  setIsOpen(false);
                }}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.75rem',
                  padding: '8px 11px',
                  borderRadius: '9px',
                  border: 'none',
                  backgroundColor: isSelected ? 'rgba(var(--accent-rgb), 0.18)' : 'transparent',
                  color: 'var(--text-primary)',
                  fontSize: '0.84375rem',
                  fontWeight: isSelected ? 600 : 400,
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'background-color 0.12s ease, color 0.12s ease',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}>
                  {opt.icon && <span>{opt.icon}</span>}
                  <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {opt.label}
                  </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0 }}>
                  {opt.badge && (
                    <span
                      style={{
                        fontSize: '0.6875rem',
                        padding: '0.1rem 0.4rem',
                        borderRadius: '9999px',
                        backgroundColor: 'rgba(120, 120, 128, 0.18)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      {opt.badge}
                    </span>
                  )}
                  {isSelected && <FiCheck style={{ fontSize: '0.95rem', color: 'var(--accent-primary)', strokeWidth: 2.5 }} />}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
