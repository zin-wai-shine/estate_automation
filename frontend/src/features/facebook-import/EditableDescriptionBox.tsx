import React, { useEffect, useRef, useState } from 'react';
import { FiCheck, FiCopy, FiEdit2, FiRotateCcw } from 'react-icons/fi';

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
  const [copiedDesc, setCopiedDesc] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const handleCopyAllDescription = () => {
    const textToCopy = String(effectiveDescription || '');
    if (!textToCopy) return;
    try {
      navigator.clipboard?.writeText?.(textToCopy).catch(() => {});
    } catch {}
    try {
      const ta = document.createElement('textarea');
      ta.value = textToCopy;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    } catch {}
    setCopiedDesc(true);
    setTimeout(() => setCopiedDesc(false), 1800);
  };

  useEffect(() => {
    setIsEditing(false);
  }, [boxId]);

  useEffect(() => {
    if (isEditing && textareaRef.current) {
      textareaRef.current.focus();
    }
  }, [isEditing]);

  const borderCol = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(60, 60, 67, 0.1)';
  const pillBorderCol = isDark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(60, 60, 67, 0.12)';
  const pillBg = isDark ? 'rgba(120, 120, 128, 0.2)' : 'rgba(120, 120, 128, 0.1)';
  const textPrimary = isDark ? '#F5F5F7' : '#1C1C1E';
  const textMuted = isDark ? 'rgba(235, 235, 245, 0.6)' : 'rgba(60, 60, 67, 0.68)';
  const boxBg = isDark ? '#252528' : '#FFFFFF';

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
                fontWeight: 600,
                padding: '2px 8px',
                borderRadius: '9999px',
                backgroundColor: isDark ? 'rgba(10, 132, 255, 0.18)' : 'rgba(0, 122, 255, 0.12)',
                color: isDark ? '#5AC8FA' : '#007AFF',
              }}
            >
              Edited
            </span>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <span style={{ color: overLimit ? (isDark ? '#FFD60A' : '#B25000') : textMuted }}>{charCounterText}</span>
          {effectiveDescription && (
            <button
              type="button"
              onClick={handleCopyAllDescription}
              title="Copy description"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
                height: '26px',
                padding: '0 10px',
                borderRadius: '9999px',
                border: copiedDesc
                  ? '0.5px solid rgba(48, 209, 88, 0.35)'
                  : `0.5px solid ${pillBorderCol}`,
                backgroundColor: copiedDesc
                  ? (isDark ? 'rgba(48, 209, 88, 0.16)' : 'rgba(52, 199, 89, 0.14)')
                  : pillBg,
                color: copiedDesc ? (isDark ? '#30D158' : '#1F9D45') : textPrimary,
                fontSize: '0.72rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {copiedDesc ? <FiCheck size={10} /> : <FiCopy size={10} />}
              <span>{copiedDesc ? 'Copied' : 'Copy'}</span>
            </button>
          )}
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
                gap: '4px',
                height: '26px',
                padding: '0 10px',
                borderRadius: '9999px',
                border: `0.5px solid ${pillBorderCol}`,
                backgroundColor: pillBg,
                color: textMuted,
                fontSize: '0.72rem',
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
              height: '26px',
              padding: '0 10px',
              borderRadius: '9999px',
              border: isEditing
                ? '0.5px solid rgba(48, 209, 88, 0.35)'
                : `0.5px solid ${pillBorderCol}`,
              backgroundColor: isEditing
                ? (isDark ? 'rgba(48, 209, 88, 0.16)' : 'rgba(52, 199, 89, 0.14)')
                : pillBg,
              color: isEditing ? (isDark ? '#30D158' : '#1F9D45') : textPrimary,
              fontSize: '0.72rem',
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
            padding: '12px 14px',
            borderRadius: '14px',
            border: isDark ? '1px solid rgba(10, 132, 255, 0.7)' : '1px solid #007AFF',
            backgroundColor: boxBg,
            color: textPrimary,
            fontSize: '0.78125rem',
            fontFamily: 'inherit',
            lineHeight: 1.55,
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
            padding: '12px 14px',
            borderRadius: '14px',
            border: `1px solid ${borderCol}`,
            backgroundColor: boxBg,
            color: effectiveDescription ? textPrimary : textMuted,
            fontSize: '0.78125rem',
            minHeight: `${minHeight}px`,
            maxHeight: `${maxHeight}px`,
            overflowY: 'auto',
            whiteSpace: 'pre-wrap',
            userSelect: 'text',
            WebkitUserSelect: 'text',
            cursor: 'text',
            lineHeight: 1.55,
          }}
        >
          {effectiveDescription || emptyPlaceholder}
        </div>
      )}
    </div>
  );
};
