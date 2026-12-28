import React, { useEffect, useState } from 'react';
import { FiCheck, FiTrash2 } from 'react-icons/fi';
import { useTheme } from '../../context/ThemeContext';
import { Modal } from './Modal';

interface ConfirmSafetyCheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  accentColor?: string;
}

export const ConfirmSafetyCheckbox: React.FC<ConfirmSafetyCheckboxProps> = ({
  checked,
  onChange,
  label = 'Yes, I understand and want to confirm',
  accentColor = '#FF453A',
}) => {
  const { actualTheme } = useTheme();
  const isDark = actualTheme === 'dark';

  return (
    <label
      className="ea-safety-checkbox"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '0.65rem',
        padding: '0.65rem 0.85rem',
        borderRadius: '12px',
        backgroundColor: isDark ? 'rgba(118, 118, 128, 0.16)' : 'rgba(118, 118, 128, 0.08)',
        cursor: 'pointer',
        userSelect: 'none',
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        style={{ position: 'absolute', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }}
      />
      <span
        className="ea-safety-checkbox-box"
        style={{
          width: '20px',
          height: '20px',
          borderRadius: '9999px',
          flexShrink: 0,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: checked ? accentColor : 'transparent',
          border: checked
            ? `1.5px solid ${accentColor}`
            : (isDark ? '1.5px solid rgba(255, 255, 255, 0.28)' : '1.5px solid rgba(60, 60, 67, 0.28)'),
          color: '#FFFFFF',
          transition: 'background-color 0.15s ease, border-color 0.15s ease',
        }}
      >
        {checked && <FiCheck size={12} strokeWidth={3} />}
      </span>
      <span
        className="ea-safety-checkbox-label"
        style={{
          fontSize: '0.8125rem',
          fontWeight: 500,
          color: checked
            ? 'var(--text-primary)'
            : 'var(--text-secondary)',
          lineHeight: 1.38,
        }}
      >
        {label}
      </span>
    </label>
  );
};

interface ConfirmActionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  subtitle?: string;
  message: React.ReactNode;
  confirmLabel?: string;
  checkboxLabel?: string;
  accentColor?: string;
  icon?: React.ReactNode;
}

/**
 * Apple HIG confirmation sheet / alert dialog that gates destructive actions behind ConfirmSafetyCheckbox.
 */
export const ConfirmActionModal: React.FC<ConfirmActionModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  subtitle,
  message,
  confirmLabel = 'Confirm',
  checkboxLabel,
  accentColor = '#FF453A',
  icon,
}) => {
  const { actualTheme } = useTheme();
  const isDark = actualTheme === 'dark';
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setChecked(false);
    }
  }, [isOpen]);

  const handleConfirm = () => {
    if (!checked) return;
    setChecked(false);
    onConfirm();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      onConfirm={checked ? handleConfirm : undefined}
      maxWidth="360px"
      hideHeader={true}
      bodyPadding="0"
    >
      <div className="ea-apple-confirm-box" style={{ padding: '1.35rem 1.25rem 1.15rem', display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
        {/* Centered Apple Alert Header */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: '0.55rem' }}>
          <div
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '9999px',
              backgroundColor: 'rgba(255, 69, 58, 0.14)',
              color: '#FF453A',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '1.15rem',
              flexShrink: 0,
            }}
          >
            {icon || <FiTrash2 size={18} />}
          </div>
          <div>
            <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0, letterSpacing: '-0.02em' }}>
              {title}
            </h3>
            {subtitle && (
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                {subtitle}
              </div>
            )}
          </div>
          <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', lineHeight: 1.45, marginTop: '2px' }}>
            {message}
          </div>
        </div>

        <ConfirmSafetyCheckbox
          checked={checked}
          onChange={setChecked}
          label={checkboxLabel}
          accentColor={accentColor}
        />

        {/* Equal-width Apple Capsule Actions */}
        <div className="ea-confirm-modal-actions" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '0.625rem', marginTop: '0.15rem' }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              height: '40px',
              padding: '0 1rem',
              borderRadius: '9999px',
              fontSize: '0.84375rem',
              fontWeight: 600,
              cursor: 'pointer',
              backgroundColor: isDark ? 'rgba(118, 118, 128, 0.24)' : '#E5E5EA',
              color: 'var(--text-primary)',
              border: 'none',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!checked}
            onClick={handleConfirm}
            style={{
              height: '40px',
              padding: '0 1rem',
              borderRadius: '9999px',
              fontSize: '0.84375rem',
              fontWeight: 600,
              cursor: checked ? 'pointer' : 'not-allowed',
              backgroundColor: accentColor,
              color: '#FFFFFF',
              border: 'none',
              opacity: checked ? 1 : 0.42,
              transition: 'opacity 0.15s ease',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.35rem',
            }}
          >
            <span>{confirmLabel}</span>
          </button>
        </div>
      </div>
    </Modal>
  );
};
