import React from 'react';
import { useTheme } from '../../context/ThemeContext';

export interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  tooltip?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  activeColor?: string;
}

export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  checked,
  onChange,
  label,
  tooltip,
  disabled = false,
  size = 'sm',
  activeColor = '#2563EB',
}) => {
  const { actualTheme } = useTheme();
  const isDark = actualTheme === 'dark';

  const isSmall = size === 'sm';
  const trackWidth = isSmall ? 50 : 54;
  const trackHeight = isSmall ? 22 : 24;
  const knobWidth = isSmall ? 30 : 32;
  const knobHeight = isSmall ? 18 : 20;
  const knobOffset = 2;
  const travelDistance = trackWidth - knobWidth - knobOffset * 2;

  const trackBg = checked
    ? activeColor
    : isDark
    ? 'rgba(120, 120, 128, 0.36)'
    : 'rgba(120, 120, 128, 0.18)';

  return (
    <div
      data-tooltip={tooltip}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.45rem',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.5 : 1,
        userSelect: 'none',
      }}
      onClick={(e) => {
        if (!disabled) {
          e.stopPropagation();
          onChange(!checked);
        }
      }}
    >
      <div
        className="ea-apple-switch-track"
        data-checked={checked ? 'true' : 'false'}
        role="switch"
        aria-checked={checked}
        tabIndex={disabled ? -1 : 0}
        onKeyDown={(e) => {
          if (!disabled && (e.key === ' ' || e.key === 'Enter')) {
            e.preventDefault();
            onChange(!checked);
          }
        }}
        style={{
          position: 'relative',
          width: `${trackWidth}px`,
          height: `${trackHeight}px`,
          borderRadius: '9999px',
          backgroundColor: trackBg,
          transition: 'background-color 0.26s cubic-bezier(0.32, 0.72, 0, 1)',
          flexShrink: 0,
          outline: 'none',
        }}
      >
        <div
          className="ea-apple-switch-knob"
          style={{
            position: 'absolute',
            top: `${knobOffset}px`,
            left: `${knobOffset}px`,
            width: `${knobWidth}px`,
            height: `${knobHeight}px`,
            borderRadius: '9999px',
            backgroundColor: '#FFFFFF',
            boxShadow: '0 2px 5px rgba(0, 0, 0, 0.15), 0 0.5px 1.5px rgba(0, 0, 0, 0.1)',
            transform: checked ? `translateX(${travelDistance}px)` : 'translateX(0)',
            transition: 'transform 0.28s cubic-bezier(0.32, 0.72, 0, 1)',
          }}
        />
      </div>

      {label && (
        <span
          style={{
            fontSize: isSmall ? '0.75rem' : '0.8125rem',
            fontWeight: 500,
            color: checked ? (isDark ? '#FFFFFF' : 'var(--text-primary)') : 'var(--text-secondary)',
            whiteSpace: 'nowrap',
            transition: 'color 0.15s ease',
          }}
        >
          {label}
        </span>
      )}
    </div>
  );
};
