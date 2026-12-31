import React from 'react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  children: React.ReactNode;
  variant?: 'primary' | 'secondary' | 'outline' | 'danger' | 'danger-outline' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  style?: React.CSSProperties;
}

export const Button: React.FC<ButtonProps> = ({
  children,
  variant = 'primary',
  size = 'sm',
  isLoading = false,
  leftIcon,
  rightIcon,
  className = '',
  disabled,
  style,
  ...props
}) => {
  const getVariantStyles = () => {
    switch (variant) {
      case 'primary':
        return {
          bg: 'var(--accent-primary)',
          color: '#FFFFFF',
          border: '1px solid var(--accent-primary)',
          hoverBg: 'var(--accent-hover)',
        };
      case 'secondary':
        return {
          bg: 'var(--bg-surface-hover)',
          color: 'var(--text-primary)',
          border: '1px solid var(--border-color)',
          hoverBg: 'var(--border-color)',
        };
      case 'outline':
        return {
          bg: 'transparent',
          color: 'var(--text-primary)',
          border: '1px solid var(--border-color)',
          hoverBg: 'var(--bg-surface-hover)',
        };
      case 'danger':
        return {
          bg: 'var(--status-danger)',
          color: '#FFFFFF',
          border: '1px solid var(--status-danger)',
          hoverBg: '#DC2626',
        };
      case 'danger-outline':
        return {
          bg: 'var(--status-danger-bg)',
          color: 'var(--status-danger)',
          border: '1px solid rgba(239, 68, 68, 0.25)',
          hoverBg: 'rgba(239, 68, 68, 0.2)',
        };
      case 'ghost':
        return {
          bg: 'transparent',
          color: 'var(--text-secondary)',
          border: '1px solid transparent',
          hoverBg: 'var(--bg-surface-hover)',
        };
      default:
        return {
          bg: 'var(--accent-primary)',
          color: '#FFFFFF',
          border: '1px solid var(--accent-primary)',
          hoverBg: 'var(--accent-hover)',
        };
    }
  };

  const vStyle = getVariantStyles();

  const padding = size === 'sm' ? '0.4rem 0.875rem' : size === 'lg' ? '0.625rem 1.375rem' : '0.5rem 1.125rem';
  const fontSize = size === 'sm' ? '0.78125rem' : size === 'lg' ? '0.9375rem' : '0.8125rem';

  return (
    <button
      className={`ea-ui-btn ${className}`.trim()}
      disabled={disabled || isLoading}
      style={{
        WebkitAppearance: 'none',
        MozAppearance: 'none',
        appearance: 'none',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '0.45rem',
        fontWeight: 600,
        letterSpacing: '-0.01em',
        borderRadius: 'var(--radius-pill, 9999px)',
        padding,
        fontSize,
        backgroundColor: vStyle.bg,
        color: vStyle.color,
        border: vStyle.border,
        cursor: disabled || isLoading ? 'not-allowed' : 'pointer',
        opacity: disabled || isLoading ? 0.55 : 1,
        transition: 'background-color 0.16s var(--ease-apple), border-color 0.16s var(--ease-apple), transform 0.12s var(--ease-apple), opacity 0.15s ease',
        lineHeight: 1.2,
        outline: 'none',
        boxSizing: 'border-box',
        whiteSpace: 'nowrap',
        ...style,
      }}
      {...props}
    >
      {isLoading ? (
        <span className="ea-ui-spinner" aria-hidden="true" />
      ) : leftIcon ? (
        <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontSize: '0.875rem' }}>{leftIcon}</span>
      ) : null}
      {children}
      {rightIcon && <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontSize: '0.875rem' }}>{rightIcon}</span>}
    </button>
  );
};
