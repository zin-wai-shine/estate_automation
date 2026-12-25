import React, { useEffect, useRef, useState } from 'react';
import { FiCheck, FiEdit2, FiRotateCcw } from 'react-icons/fi';

export function resolveEndDescriptionOverride(
  box: any,
  baseDescription: string
): {
  effectiveDescription: string;
  baseDescription: string;
  isEdited: boolean;
} {
  const base = String(baseDescription || '');
  const hasOverride =
    typeof box?.manualDescriptionOverride === 'string' &&
    String(box?.manualDescriptionBaseText ?? '') === base;
  const override = hasOverride ? String(box.manualDescriptionOverride) : base;
  return {
    effectiveDescription: override,
    baseDescription: base,
    isEdited: hasOverride && override !== base,
  };
}

interface EditableDescriptionBoxProps {
  boxId?: string;
  baseDescription: string;
  effectiveDescription: string;
  isEdited?: boolean;
  isDark: boolean;
  label?: string;
  emptyPlaceholder?: string;
  minHeight?: number;
  maxHeight?: number;
  maxLengthLimit?: number;
  onUpdateBox: (patch: Record<string, any>) => void;
}

export const EditableDescriptionBox: React.FC<EditableDescriptionBoxProps> = ({
  boxId,
  baseDescription,
  effectiveDescription,
  isEdited = false,
  isDark,
  label = 'Description',
  emptyPlaceholder = 'No text collected yet — run workflow or connect a Content/Format node.',
  minHeight = 140,
  maxHeight = 200,
  maxLengthLimit,
  onUpdateBox,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setIsEditing(false);
  }, [boxId]);

  useEffect(() => {
    if (isEditing && textareaRef.current) {
      textareaRef.current.focus();
    }
  }, [isEditing]);

  const borderCol = isDark ? 'rgba(255,255,255,0.1)' : '#CBD5E1';
  const textPrimary = isDark ? '#F0F6FC' : '#0F172A';
  const textMuted = isDark ? '#8B949E' : '#64748B';
  const boxBg = isDark ? '#181B20' : '#F8FAFC';

  const charCounterText = maxLengthLimit
    ? `${effectiveDescription.length} / ${maxLengthLimit} chars`
    : `${effectiveDescription.length} chars`;
  const overLimit = Boolean(maxLengthLimit && effectiveDescription.length > maxLengthLimit);

  return (
    <div className="ea-editable-desc-wrap" style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
      <div
        className="ea-editable-desc-header"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.5rem',
          fontSize: '0.75rem',
          color: textMuted,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <span style={{ fontWeight: 600 }}>{label}</span>
          {isEdited && (
            <span
              style={{
                fontSize: '0.625rem',
                fontWeight: 700,
                padding: '1px 5px',
                borderRadius: '4px',
                backgroundColor: 'rgba(59, 130, 246, 0.14)',
                color: '#3B82F6',
              }}
            >
              Edited
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <span style={{ color: overLimit ? '#F59E0B' : textMuted }}>{charCounterText}</span>
          {isEdited && (
            <button
              type="button"
              onClick={() => {
                onUpdateBox({
                  manualDescriptionOverride: undefined,
                  manualDescriptionBaseText: undefined,
                });
                setIsEditing(false);
              }}
              title="Reset to upstream generated text"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '3px',
                height: '22px',
                padding: '0 6px',
                borderRadius: '5px',
                border: `1px solid ${borderCol}`,
                backgroundColor: isDark ? '#25282B' : '#FFFFFF',
                color: textMuted,
                fontSize: '0.6875rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <FiRotateCcw size={10} />
              <span>Reset</span>
            </button>
          )}
          <button
            type="button"
            className="ea-editable-desc-edit-btn"
            onClick={() => setIsEditing((prev) => !prev)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              height: '22px',
              padding: '0 7px',
              borderRadius: '5px',
              border: isEditing
                ? '1px solid rgba(16, 185, 129, 0.4)'
                : `1px solid ${borderCol}`,
              backgroundColor: isEditing
                ? 'rgba(16, 185, 129, 0.14)'
                : isDark
                ? '#25282B'
                : '#FFFFFF',
              color: isEditing ? '#10B981' : textPrimary,
              fontSize: '0.6875rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {isEditing ? (
              <>
                <FiCheck size={11} />
                <span>Done</span>
              </>
            ) : (
              <>
                <FiEdit2 size={10} />
                <span>Edit</span>
              </>
            )}
          </button>
        </div>
      </div>

      {isEditing ? (
        <textarea
          ref={textareaRef}
          value={effectiveDescription}
          placeholder={emptyPlaceholder}
          onChange={(e) => {
            onUpdateBox({
              manualDescriptionOverride: e.target.value,
              manualDescriptionBaseText: baseDescription,
            });
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setIsEditing(false);
            }
          }}
          style={{
            width: '100%',
            minHeight: `${Math.max(minHeight, 150)}px`,
            maxHeight: '280px',
            padding: '0.65rem',
            borderRadius: '8px',
            border: '1px solid var(--accent-primary, #3B82F6)',
            backgroundColor: boxBg,
            color: textPrimary,
            fontSize: '0.75rem',
            fontFamily: 'inherit',
            lineHeight: 1.5,
            resize: 'vertical',
            outline: 'none',
            boxSizing: 'border-box',
          }}
        />
      ) : (
        <div
          className="ea-editable-desc-box"
          onDoubleClick={() => setIsEditing(true)}
          title={typeof window !== 'undefined' && window.innerWidth <= 768 ? undefined : 'Click Edit (or double-click) to edit description'}
          style={{
            padding: '0.65rem',
            borderRadius: '8px',
            border: `1px solid ${borderCol}`,
            backgroundColor: boxBg,
            color: effectiveDescription ? textPrimary : textMuted,
            fontSize: '0.75rem',
            minHeight: `${minHeight}px`,
            maxHeight: `${maxHeight}px`,
            overflowY: 'auto',
            whiteSpace: 'pre-wrap',
            lineHeight: 1.5,
          }}
        >
          {effectiveDescription || emptyPlaceholder}
        </div>
      )}
    </div>
  );
};
