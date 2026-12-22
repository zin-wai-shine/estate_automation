import React from 'react';
import { FiSliders } from 'react-icons/fi';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import {
  AttachmentGroupsManager,
  type AttachmentStep,
  type WorkflowImageSource,
} from '../browser-processing/AttachmentGroupsManager';

export interface CollectImagesSideboxProps {
  isDark: boolean;
  boxConfig: any;
  onUpdateBoxConfig: (updated: Record<string, any>) => void;
  onToggleEnabled: () => void;
  availablePrompts?: Array<{ id: string; name: string; templateText?: string }>;
  upstreamPrompts?: Array<{ id: string; title: string; text?: string }>;
  workflowImageSources?: WorkflowImageSource[];
  propertyImages?: Array<{ url: string; index?: number; filename?: string }>;
  enhancedImages?: Array<{ url: string; index?: number; filename?: string }>;
  condoName?: string;
}

/**
 * Extra Settings left sidebox for Collect Images nodes.
 * Focused on Node Status and smart reorderable photo groups (Folder, Upload, Workflow, Reference Image).
 */
export const CollectImagesSidebox: React.FC<CollectImagesSideboxProps> = ({
  isDark,
  boxConfig,
  onUpdateBoxConfig,
  onToggleEnabled,
  workflowImageSources = [],
  propertyImages = [],
  enhancedImages = [],
  condoName = '',
}) => {
  const useCondoImages: boolean = boxConfig.useCondoImages ?? true;
  const attachmentSteps: AttachmentStep[] =
    Array.isArray(boxConfig.attachmentSteps) && boxConfig.attachmentSteps.length > 0
      ? boxConfig.attachmentSteps
      : [
          {
            id: 'group-1',
            title: 'Group 1',
            sourceType: 'upload',
            count: 1,
            folderName: '',
            enabled: true,
          },
        ];

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: isDark ? 'var(--bg-secondary)' : '#FFFFFF',
        position: 'relative',
        overflow: 'hidden',
        boxSizing: 'border-box',
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.625rem',
          padding: '0 1.125rem',
          height: '62px',
          minHeight: '62px',
          maxHeight: '62px',
          boxSizing: 'border-box',
          backgroundColor: isDark ? 'var(--bg-secondary)' : '#FFFFFF',
          borderBottom: '1px solid var(--border-color)',
          flexShrink: 0,
        }}
      >
        <div
          style={{
            width: '30px',
            height: '30px',
            borderRadius: '8px',
            backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.05)',
            color: 'var(--text-primary)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <FiSliders size={15} />
        </div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.2 }}>
            Collect Images Settings
          </div>
          <div style={{ fontSize: '0.6875rem', color: 'var(--text-muted)', marginTop: '2px' }}>
            Configure photo groups, order &amp; persistent reference images
          </div>
        </div>
      </div>

      {/* Scrollable Body */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '1rem 1.125rem 2.5rem 1.125rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {/* Node Status */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '0 0 12px 0',
            borderBottom: '1px solid var(--border-color)',
          }}
        >
          <div>
            <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-primary)' }}>Node Status</div>
            <div className="ea-mobile-hide-hint" style={{ fontSize: '0.6875rem', color: 'var(--text-muted)', marginTop: '2px' }}>
              {boxConfig.enabled !== false ? 'Executing during workflow run' : 'Node is bypassed'}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 600, color: boxConfig.enabled !== false ? '#10B981' : 'var(--text-muted)' }}>
              {boxConfig.enabled !== false ? 'Active' : 'Disabled'}
            </span>
            <ToggleSwitch checked={boxConfig.enabled !== false} onChange={onToggleEnabled} activeColor="#10B981" size="md" />
          </div>
        </div>

        {/* Photo Groups (Folder, Upload, Workflow, Reference Image + Reorder) */}
        <AttachmentGroupsManager
          key={boxConfig?.id || 'collect-groups'}
          boxless={true}
          flat={true}
          hideToggle={true}
          steps={attachmentSteps}
          onChange={(nextSteps) => onUpdateBoxConfig({ attachmentSteps: nextSteps })}
          isDark={isDark}
          useCondoImages={useCondoImages}
          onToggleUseCondoImages={(enabled) => onUpdateBoxConfig({ useCondoImages: enabled })}
          workflowImageSources={workflowImageSources}
          propertyImages={propertyImages}
          enhancedImages={enhancedImages}
          condoName={condoName}
          allowReference={true}
          allowReorder={true}
          strictWorkflowSources={true}
          storageScopeId={boxConfig?.id || ''}
        />
      </div>
    </div>
  );
};
