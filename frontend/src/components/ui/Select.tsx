import React from 'react';
import ReactSelect, {
  components,
  type DropdownIndicatorProps,
  type MenuProps,
  type OptionProps,
  type SingleValueProps,
  type GroupBase,
  type StylesConfig,
} from 'react-select';
import { FiCheck, FiChevronDown } from 'react-icons/fi';

export interface SelectOption {
  value: string;
  label: string;
  subLabel?: string;
  badge?: string;
  badgeTone?: 'green' | 'blue' | 'gray';
}

export interface SelectGroup {
  label: string;
  options: SelectOption[];
}

export interface SelectProps {
  options: (SelectOption | SelectGroup)[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  width?: string;
  height?: string;
  isSearchable?: boolean;
  isDisabled?: boolean;
  preserveSelection?: boolean;
  className?: string;
  id?: string;
}

const CustomDropdownIndicator: React.FC<DropdownIndicatorProps<SelectOption, false, GroupBase<SelectOption>>> = (props) => {
  return (
    <components.DropdownIndicator {...props}>
      <FiChevronDown
        size={13}
        strokeWidth={1.75}
        style={{
          color: props.isFocused ? 'var(--accent-primary)' : 'var(--text-muted, #94A3B8)',
          transition: 'transform 0.2s cubic-bezier(0.4, 0, 0.2, 1), color 0.15s ease',
          transform: props.selectProps.menuIsOpen ? 'rotate(180deg)' : 'rotate(0deg)',
          flexShrink: 0,
        }}
      />
    </components.DropdownIndicator>
  );
};

const CustomSingleValue: React.FC<SingleValueProps<SelectOption, false, GroupBase<SelectOption>>> = ({ children, ...props }) => {
  return (
    <components.SingleValue {...props}>
      <span
        style={{
          display: 'block',
          width: '100%',
          maxWidth: '100%',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {children}
      </span>
    </components.SingleValue>
  );
};

const CustomRichOption: React.FC<OptionProps<SelectOption, false, GroupBase<SelectOption>>> = (props) => {
  const { data, isSelected } = props;
  const hasRichLayout = Boolean(data.subLabel || data.badge);
  const badgeColors =
    data.badgeTone === 'green'
      ? { bg: 'rgba(48, 209, 88, 0.16)', fg: '#30D158' }
      : data.badgeTone === 'blue'
        ? { bg: 'var(--accent-primary-alpha)', fg: 'var(--accent-primary)' }
        : { bg: 'rgba(142, 142, 147, 0.2)', fg: '#AEAEB2' };

  return (
    <components.Option {...props}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
          width: '100%',
          minWidth: 0,
        }}
      >
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: hasRichLayout ? '2px' : 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
            <span
              style={{
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                fontWeight: isSelected ? 600 : 500,
              }}
            >
              {data.label}
            </span>
            {data.badge && (
              <span
                style={{
                  flexShrink: 0,
                  fontSize: '0.625rem',
                  fontWeight: 600,
                  padding: '2px 7px',
                  borderRadius: '9999px',
                  backgroundColor: badgeColors.bg,
                  color: badgeColors.fg,
                  lineHeight: 1.2,
                }}
              >
                {data.badge}
              </span>
            )}
          </div>
          {data.subLabel && (
            <span
              style={{
                fontSize: '0.72rem',
                fontWeight: 400,
                opacity: 0.65,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {data.subLabel}
            </span>
          )}
        </div>
        {isSelected && (
          <FiCheck
            size={15}
            style={{
              flexShrink: 0,
              color: 'var(--accent-primary)',
            }}
          />
        )}
      </div>
    </components.Option>
  );
};

export const Select: React.FC<SelectProps> = ({
  options,
  value,
  onChange,
  placeholder = 'Select option',
  width = '100%',
  height = '40px',
  isSearchable = false,
  isDisabled = false,
  preserveSelection = false,
  className,
  id,
}) => {
  const [preserveOpen, setPreserveOpen] = React.useState(false);
  const preserveWrapRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!preserveSelection || !preserveOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (preserveWrapRef.current?.contains(target) ||
          target.closest('[data-preserve-menu="true"], .ea-select__menu'))
      ) {
        return;
      }
      setPreserveOpen(false);
    };
    document.addEventListener('mousedown', handleOutside, true);
    return () => document.removeEventListener('mousedown', handleOutside, true);
  }, [preserveSelection, preserveOpen]);
  const selectedOption = React.useMemo(() => {
    for (const opt of options) {
      if ('options' in opt && Array.isArray((opt as SelectGroup).options)) {
        const found = (opt as SelectGroup).options.find((sub) => String(sub.value) === String(value));
        if (found) return found;
      } else if ('value' in opt && String((opt as SelectOption).value) === String(value)) {
        return opt as SelectOption;
      }
    }
    return null;
  }, [options, value]);

  const isMobileViewport =
    typeof window !== 'undefined' && window.innerWidth <= 768;
  const isLightMode =
    typeof document !== 'undefined' &&
    document.documentElement.getAttribute('data-theme') === 'light';

  const customStyles: StylesConfig<SelectOption, false, GroupBase<SelectOption>> = {
    container: (provided) => ({
      ...provided,
      width,
    }),
    control: (provided, state) => ({
      ...provided,
      minHeight: height,
      height,
      backgroundColor: state.isDisabled
        ? (isLightMode ? '#F1F5F9' : 'rgba(29, 31, 34, 0.55)')
        : (isLightMode ? '#FFFFFF' : '#1D1F22'),
      borderColor: state.isFocused
        ? (isLightMode ? 'var(--accent-primary)' : 'rgba(255, 255, 255, 0.24)')
        : (isLightMode ? '#CBD5E1' : 'rgba(255, 255, 255, 0.1)'),
      borderRadius: '8px',
      boxShadow: 'none',
      fontSize: '0.84375rem',
      color: isLightMode ? '#0F172A' : '#ECEEF0',
      opacity: state.isDisabled ? 0.62 : 1,
      cursor: state.isDisabled ? 'not-allowed' : 'pointer',
      boxSizing: 'border-box',
      display: 'flex',
      alignItems: 'center',
      overflow: 'hidden',
      '&:hover': {
        borderColor: state.isFocused
          ? (isLightMode ? 'var(--accent-primary)' : 'rgba(255, 255, 255, 0.24)')
          : (isLightMode ? '#94A3B8' : 'rgba(255, 255, 255, 0.18)'),
      },
    }),
    valueContainer: (provided) => ({
      ...provided,
      height: '100%',
      padding: '0 0.125rem 0 0.55rem',
      display: isSearchable ? 'grid' : 'flex',
      alignItems: 'center',
      overflow: 'hidden',
      flexWrap: 'nowrap',
      minWidth: 0,
      flex: 1,
    }),
    singleValue: (provided) => ({
      ...provided,
      color: 'var(--text-primary)',
      fontSize: '0.8125rem',
      fontWeight: 500,
      margin: 0,
      display: 'block',
      width: '100%',
      maxWidth: '100%',
      minWidth: 0,
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
      lineHeight: 'normal',
    }),
    placeholder: (provided) => ({
      ...provided,
      color: 'var(--text-muted)',
      fontSize: '0.8125rem',
      margin: 0,
      display: 'block',
      width: '100%',
      maxWidth: '100%',
      minWidth: 0,
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
      lineHeight: 'normal',
    }),
    input: (provided) => ({
      ...provided,
      color: 'var(--text-primary)',
      fontSize: '0.8125rem',
      margin: 0,
      padding: 0,
      lineHeight: 'normal',
    }),
    indicatorsContainer: (provided) => ({
      ...provided,
      height: '100%',
      display: 'flex',
      alignItems: 'center',
      paddingRight: '0.15rem',
      flexShrink: 0,
    }),
    indicatorSeparator: () => ({
      display: 'none',
    }),
    dropdownIndicator: (provided) => ({
      ...provided,
      padding: '0 0.3rem 0 0.125rem',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      cursor: 'pointer',
      flexShrink: 0,
    }),
    menu: (provided) => ({
      ...provided,
      width: isMobileViewport ? '100%' : 'max-content',
      minWidth: '100%',
      maxWidth: isMobileViewport ? 'calc(100vw - 32px)' : '340px',
      backgroundColor: isLightMode ? 'rgba(255, 255, 255, 0.94)' : 'rgba(38, 38, 41, 0.94)',
      border: isLightMode ? '1px solid #E2E8F0' : '0.5px solid rgba(255, 255, 255, 0.14)',
      borderRadius: isMobileViewport ? '16px' : '12px',
      boxShadow: isLightMode ? '0 10px 28px rgba(0, 0, 0, 0.12)' : '0 18px 42px rgba(0, 0, 0, 0.58)',
      backdropFilter: 'blur(22px) saturate(180%)',
      WebkitBackdropFilter: 'blur(22px) saturate(180%)',
      overflow: 'hidden',
      zIndex: 99999,
      marginTop: '6px',
      marginBottom: '6px',
    }),
    menuPortal: (provided) => ({
      ...provided,
      zIndex: 99999,
    }),
    menuList: (provided) => ({
      ...provided,
      padding: isMobileViewport ? '6px' : '4px',
      maxHeight: '300px',
    }),
    option: (provided, state) => ({
      ...provided,
      backgroundColor: state.isSelected
        ? 'var(--accent-primary-alpha)'
        : state.isFocused
        ? (isLightMode ? '#F1F5F9' : 'rgba(255, 255, 255, 0.08)')
        : 'transparent',
      color: state.isSelected
        ? (isLightMode ? 'var(--accent-primary)' : '#FFFFFF')
        : (isLightMode ? '#0F172A' : '#ECEEF0'),
      fontSize: '0.8125rem',
      fontWeight: state.isSelected ? 600 : 400,
      padding: isMobileViewport ? '9px 12px' : '0.5rem 0.75rem',
      borderRadius: isMobileViewport ? '10px' : '6px',
      cursor: 'pointer',
      margin: '2px 0',
      transition: 'background-color 0.15s ease',
      '&:active': {
        backgroundColor: isLightMode ? 'rgba(var(--accent-rgb), 0.18)' : 'rgba(var(--accent-rgb), 0.26)',
      },
    }),
    groupHeading: (provided) => ({
      ...provided,
      color: 'var(--text-muted, #71717A)',
      fontSize: '0.6875rem',
      fontWeight: 700,
      textTransform: 'uppercase',
      letterSpacing: '0.05em',
      padding: '0.45rem 0.75rem 0.2rem',
      margin: 0,
    }),
    group: (provided) => ({
      ...provided,
      padding: '0.125rem 0',
    }),
  };

  const PreserveMenu = React.useCallback(
    (menuProps: MenuProps<SelectOption, false, GroupBase<SelectOption>>) => (
      <components.Menu
        {...menuProps}
        innerProps={{
          ...menuProps.innerProps,
          ['data-preserve-menu' as string]: 'true',
          onMouseDown: (e: React.MouseEvent<HTMLDivElement>) => {
            // Prevent menu clicks from focusing Select's hidden input (preserving editor text selection)
            e.preventDefault();
          },
        }}
      />
    ),
    []
  );

  const selectEl = (
    <ReactSelect<SelectOption, false, GroupBase<SelectOption>>
      id={id}
      className={className}
      classNamePrefix="ea-select"
      value={selectedOption}
      menuIsOpen={preserveSelection ? preserveOpen : undefined}
      onChange={(opt) => {
        if (opt) onChange(opt.value);
        if (preserveSelection) setPreserveOpen(false);
      }}
      options={options as (SelectOption | GroupBase<SelectOption>)[]}
      styles={customStyles}
      components={{
        DropdownIndicator: CustomDropdownIndicator,
        SingleValue: CustomSingleValue,
        Option: CustomRichOption,
        ...(preserveSelection ? { Menu: PreserveMenu } : {}),
      }}
      placeholder={placeholder}
      isSearchable={preserveSelection ? false : isSearchable}
      isDisabled={isDisabled}
      menuPlacement="auto"
      menuPosition="fixed"
      menuPortalTarget={typeof document !== 'undefined' ? document.body : undefined}
    />
  );

  if (preserveSelection) {
    return (
      <div
        ref={preserveWrapRef}
        onMouseDownCapture={(e) => {
          const target = e.target as HTMLElement | null;
          e.preventDefault();
          if (target?.closest('[data-preserve-menu="true"], .ea-select__menu')) {
            return;
          }
          e.stopPropagation();
          if (!isDisabled) setPreserveOpen((o) => !o);
        }}
      >
        {selectEl}
      </div>
    );
  }

  return selectEl;
};
