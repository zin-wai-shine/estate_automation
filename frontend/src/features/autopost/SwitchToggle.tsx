import React from 'react';

export interface SwitchToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  activeColor?: string;
  label?: string;
  disabled?: boolean;
  isDark?: boolean;
}

export const SwitchToggle: React.FC<SwitchToggleProps> = ({
  checked,
  onChange,
  activeColor = 'var(--accent-primary)',
  label,
  disabled = false,
  isDark = false,
}) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onChange(!checked);
      }}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '8px',
        background: 'none',
        border: 'none',
        padding: '2px',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.6 : 1,
        userSelect: 'none',
      }}
    >
      {label && (
        <span
          style={{
            fontSize: '0.75rem',
            fontWeight: 600,
            color: checked ? activeColor : 'var(--text-muted)',
            transition: 'color 0.2s ease',
          }}
        >
          {label}
        </span>
      )}
      <div
        className="ea-apple-switch-track"
        data-checked={checked ? 'true' : 'false'}
        style={{
          width: '54px',
          height: '24px',
          borderRadius: '9999px',
          backgroundColor: checked ? activeColor : (isDark ? 'rgba(120, 120, 128, 0.36)' : 'rgba(120, 120, 128, 0.18)'),
          position: 'relative',
          transition: 'background-color 0.26s cubic-bezier(0.32, 0.72, 0, 1)',
          boxShadow: 'inset 0 0 0 0.5px rgba(0, 0, 0, 0.06)',
        }}
      >
        <div
          className="ea-apple-switch-knob"
          style={{
            width: '32px',
            height: '20px',
            borderRadius: '9999px',
            backgroundColor: '#FFFFFF',
            position: 'absolute',
            top: '2px',
            left: '2px',
            boxShadow: '0 2px 5px rgba(0, 0, 0, 0.15), 0 0.5px 1.5px rgba(0, 0, 0, 0.1)',
            transform: checked ? 'translateX(18px)' : 'translateX(0px)',
            transition: 'transform 0.28s cubic-bezier(0.32, 0.72, 0, 1)',
          }}
        />
      </div>
    </button>
  );
};
