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
  label = 'Yes, I understand and want to confirm this action',
  accentColor = '#DC2626',
}) => {
  const { actualTheme } = useTheme();
  const isDark = actualTheme === 'dark';

  return (
    <label
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '0.625rem',
        padding: '0.625rem 0.75rem',
        borderRadius: '8px',
        cursor: 'pointer',
        userSelect: 'none',
        backgroundColor: checked
          ? (isDark ? 'rgba(220, 38, 38, 0.12)' : 'rgba(220, 38, 38, 0.06)')
          : (isDark ? 'rgba(255, 255, 255, 0.03)' : '#F8FAFC'),
        border: checked
          ? `1px solid ${accentColor}`
          : (isDark ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid #CBD5E1'),
        transition: 'background-color 0.15s ease, border-color 0.15s ease',
      }}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        style={{ position: 'absolute', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }}
      />
      <span
        style={{
          width: '16px',
          height: '16px',
          borderRadius: '4px',
          flexShrink: 0,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: checked ? accentColor : 'transparent',
          border: checked
            ? `1px solid ${accentColor}`
            : (isDark ? '1.5px solid rgba(255, 255, 255, 0.32)' : '1.5px solid #94A3B8'),
          color: '#FFFFFF',
          transition: 'background-color 0.15s ease, border-color 0.15s ease',
        }}
      >
        {checked && <FiCheck size={11} strokeWidth={3} />}
      </span>
      <span
        style={{
          fontSize: '0.775rem',
          fontWeight: 500,
          color: checked
            ? (isDark ? '#F8FAFC' : '#0F172A')
            : (isDark ? '#CBD5E1' : '#334155'),
          lineHeight: 1.4,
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
 * Shared confirmation modal that gates destructive actions behind ConfirmSafetyCheckbox.
 */
export const ConfirmActionModal: React.FC<ConfirmActionModalProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  subtitle = 'This action cannot be undone',
  message,
  confirmLabel = 'Confirm Delete',
  checkboxLabel,
  accentColor = '#DC2626',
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
      maxWidth="440px"
      accentColor={accentColor}
      title={(
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
          <div
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              backgroundColor: 'rgba(220, 38, 38, 0.12)',
              border: '1px solid rgba(220, 38, 38, 0.25)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#F87171',
              flexShrink: 0,
            }}
          >
            {icon || <FiTrash2 size={15} />}
          </div>
          <div>
            <div style={{ fontSize: '0.95rem', fontWeight: 700, color: isDark ? '#F8FAFC' : '#0F172A' }}>
              {title}
            </div>
            {subtitle && (
              <div style={{ fontSize: '0.75rem', fontWeight: 400, color: isDark ? '#94A3B8' : '#64748B' }}>
                {subtitle}
              </div>
            )}
          </div>
        </div>
      )}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div style={{ fontSize: '0.85rem', color: isDark ? '#CBD5E1' : '#334155', lineHeight: 1.55 }}>
          {message}
        </div>

        <ConfirmSafetyCheckbox
          checked={checked}
          onChange={setChecked}
          label={checkboxLabel}
          accentColor={accentColor}
        />

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.625rem', marginTop: '0.25rem' }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '0.5rem 1rem',
              borderRadius: '8px',
              fontSize: '0.8rem',
              fontWeight: 600,
              cursor: 'pointer',
              backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#F1F5F9',
              color: isDark ? '#CBD5E1' : '#475569',
              border: isDark ? '1px solid rgba(255, 255, 255, 0.12)' : '1px solid #CBD5E1',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!checked}
            onClick={handleConfirm}
            style={{
              padding: '0.5rem 1.125rem',
              borderRadius: '8px',
              fontSize: '0.8rem',
              fontWeight: 600,
              cursor: checked ? 'pointer' : 'not-allowed',
              backgroundColor: accentColor,
              color: '#FFFFFF',
              border: 'none',
              opacity: checked ? 1 : 0.45,
              transition: 'opacity 0.15s ease',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.375rem',
            }}
          >
            {icon || <FiTrash2 size={14} />}
            <span>{confirmLabel}</span>
          </button>
        </div>
      </div>
    </Modal>
  );
};
