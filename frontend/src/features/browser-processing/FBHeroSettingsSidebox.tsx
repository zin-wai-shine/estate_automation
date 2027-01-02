import React, { useState, useEffect, useRef } from 'react';
import {
  FiSettings,
  FiX,
  FiFolder,
  FiImage,
  FiFileText,
  FiCopy,
  FiCheck,
  FiUploadCloud,
  FiRefreshCw,
  FiSliders,
  FiZap,
  FiLayers,
  FiSearch,
  FiTrash2,
  FiInfo,
  FiCheckCircle,
  FiAlertTriangle,
  FiCornerDownRight,
} from 'react-icons/fi';
import { Select } from '../../components/ui/Select';
import { Button } from '../../components/ui/Button';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { loadAvailablePromptTemplates } from '../facebook-import/FacebookWorkflowCanvas';
import { extractCleanCondoNameFromAiText } from './browserPromptUtils';
export { extractCleanCondoNameFromAiText };
import { isEnhanceCategory, isGenerateCategory } from './browserPromptUtils';
import {
  getPersistedReferenceImage,
  loadPersistedReferenceImageAsync,
  savePersistedReferenceImage,
  clearPersistedReferenceImage,
  isReferenceImageExplicitlyDeleted,
} from './referenceImageStorage';
import { fetchMemorizedTabs, clearMemorizedTabs, focusBrowserTabGroup, fetchEnhancedDownloadedImages, type MemorizedTabItem } from './browserAutomationService';
import { AttachmentGroupsManager, type AttachmentStep, type WorkflowImageSource } from './AttachmentGroupsManager';
import { matchesFormatEvent } from '../workflow/canvasIsolationStorage';

interface FBHeroSettingsSideboxProps {
  isOpen: boolean;
  onClose: () => void;
  isDark: boolean;
  boxConfig: any;
  onUpdateBoxConfig: (updated: any) => void;
  formatId?: string;
  propertyContext?: {
    id?: string;
    listingCode?: string;
    title?: string;
    aboveBoxTitle?: string;
    upstreamPrompts?: Array<{ id: string; title: string; text?: string; generatedOutput?: string; templateId?: string }>;
    upstreamTabGroups?: Array<{ id: string; title: string; browserGroupName?: string }>;
    images?: Array<{ url: string; index: number; filename?: string }>;
    enhancedImages?: Array<{ url: string; index?: number; filename?: string }>;
    rawPostContent?: string;
  };
  availablePrompts?: Array<{ id: string | number; name: string; category?: string; instructions?: string; templateText?: string }>;
  workflowImageSources?: WorkflowImageSource[];
  embedded?: boolean;
  onToggleEnabled?: () => void;
  executionEngine?: 'external' | 'insite';
  onOpenInsiteTabs?: (opts: {
    profileKey: string;
    profileName: string;
    groupName?: string;
    tabUrls: string[];
    workerCount?: number;
  }) => void;
}

export const FBHeroSettingsSidebox: React.FC<FBHeroSettingsSideboxProps> = ({
  isOpen,
  onClose,
  isDark,
  boxConfig,
  onUpdateBoxConfig,
  formatId,
  propertyContext,
  availablePrompts = [],
  workflowImageSources = [],
  embedded = false,
  onToggleEnabled,
  executionEngine = 'external',
  onOpenInsiteTabs,
}) => {
  // ── 1. Execution Mode (Direct to Tab 2 vs Two-Stage Browser) ───────────────
  const [stagingMode, setStagingMode] = useState<'direct_tab2' | 'two_stage_tabs'>(() => {
    if (boxConfig.stagingMode) return boxConfig.stagingMode;
    // Default to direct if upstream prompt has text, else two_stage
    const hasUpstream = (propertyContext?.upstreamPrompts && propertyContext.upstreamPrompts.length > 0);
    return hasUpstream ? 'direct_tab2' : 'two_stage_tabs';
  });


  const latestBoxConfigRef = useRef(boxConfig);
  latestBoxConfigRef.current = boxConfig;

  const [referenceImageData, setReferenceImageData] = useState<string>(() => {
    return boxConfig.referenceImage || getPersistedReferenceImage(boxConfig.id) || '';
  });

  // ── 3. Prompt Configuration & Preview State ───────────────────────────────
  const nodeTitle = (boxConfig.title || boxConfig.browserGroupName || '').toLowerCase();
  const initialMode: 'generate' | 'enhance' =
    boxConfig.tabGroupMode === 'generate'
      ? 'generate'
      : boxConfig.tabGroupMode === 'enhance'
        ? 'enhance'
        : nodeTitle.includes('enhance')
          ? 'enhance'
          : 'generate';

  const [promptSourceMode, setPromptSourceMode] = useState<'upstream_ai' | 'preset' | 'custom'>(() => {
    if (boxConfig.promptSourceMode) return boxConfig.promptSourceMode;
    if (initialMode === 'generate' && propertyContext?.upstreamPrompts && propertyContext.upstreamPrompts.length > 0) return 'upstream_ai';
    return 'preset';
  });

  const [selectedUpstreamAiId, setSelectedUpstreamAiId] = useState<string>(() => {
    if (boxConfig.selectedUpstreamAiId !== undefined) return boxConfig.selectedUpstreamAiId;
    return initialMode === 'generate' ? (propertyContext?.upstreamPrompts?.[0]?.id || '') : '';
  });

  const [selectedPresetId, setSelectedPresetId] = useState<string>(() => {
    if (boxConfig.browserPromptTemplateKey !== undefined) return boxConfig.browserPromptTemplateKey;
    return initialMode === 'generate' ? 'fb_hero_master' : 'photo_retouch';
  });

  const [customPrompt, setCustomPrompt] = useState<string>(() => {
    return boxConfig.browserCustomPrompt || boxConfig.customPrompt || '';
  });

  const [copiedPrompt, setCopiedPrompt] = useState(false);

  // ── 4. Dynamic Action Mode & Classification ──────────────────────────
  const [tabGroupMode, setTabGroupMode] = useState<'generate' | 'enhance'>(initialMode);
  const isEnhance = tabGroupMode === 'enhance';
  const isHero = !isEnhance;

  // ── 4. Inspector Modules Toggles ───────────────────────────────────────────
  const [showCondoProjectCard, setShowCondoProjectCard] = useState<boolean>(() => {
    return boxConfig.showCondoProjectCard !== false;
  });

  const [useReferenceImage, setUseReferenceImage] = useState<boolean>(() => {
    if (boxConfig.useReferenceImage !== undefined) return boxConfig.useReferenceImage !== false;
    return isHero;
  });

  const [useCondoImages, setUseCondoImages] = useState<boolean>(() => {
    if (boxConfig.useCondoImages !== undefined) return boxConfig.useCondoImages !== false;
    return isHero;
  });

  const [condoImagesCount, setCondoImagesCount] = useState<number>(() => {
    return boxConfig.condoImagesCount !== undefined ? boxConfig.condoImagesCount : 3;
  });

  const [attachmentSteps, setAttachmentSteps] = useState<AttachmentStep[]>(() => {
    if (Array.isArray(boxConfig.imageAttachmentSteps) && boxConfig.imageAttachmentSteps.length > 0) {
      return boxConfig.imageAttachmentSteps;
    }
    return [
      {
        id: 'group-1',
        title: 'Group 1',
        count: 1,
        sourceType: 'folder',
        folderName: '',
        enabled: true,
      },
    ];
  });

  useEffect(() => {
    if (Array.isArray(boxConfig.imageAttachmentSteps) && boxConfig.imageAttachmentSteps.length > 0) {
      setAttachmentSteps((prev) => {
        return boxConfig.imageAttachmentSteps.map((incoming: AttachmentStep) => {
          const existing = prev.find((p) => p.id === incoming.id);
          const sameFolderSource =
            existing &&
            existing.sourceType === incoming.sourceType &&
            (existing.folderSourceType || 'local') === (incoming.folderSourceType || 'local') &&
            (existing.folderBasePath || '') === (incoming.folderBasePath || '') &&
            (existing.folderDriveUrl || '') === (incoming.folderDriveUrl || '') &&
            (existing.folderName || '') === (incoming.folderName || '');
          return {
            ...incoming,
            folderImages: sameFolderSource ? (existing?.folderImages || incoming.folderImages) : incoming.folderImages,
          };
        });
      });
    }
  }, [boxConfig.imageAttachmentSteps]);

  const handleAttachmentStepsChange = (newSteps: AttachmentStep[]) => {
    setAttachmentSteps(newSteps);
    const total = newSteps.filter((s) => s.enabled).reduce((acc, s) => acc + s.count, 0);
    // Sanitize steps so massive base64 folderImages is never persisted to backend workflow_config.json
    const sanitizedSteps = newSteps.map((s) => {
      const { folderImages: _omitted, ...rest } = s;
      return rest;
    });
    updateSettings({
      imageAttachmentSteps: sanitizedSteps,
      condoImagesCount: total,
    });
  };

  const [downloadedEnhanced, setDownloadedEnhanced] = useState<Array<{ url: string; index?: number; filename?: string }>>([]);

  useEffect(() => {
    let cancelled = false;
    const loadEnhanced = async () => {
      try {
        const list = await fetchEnhancedDownloadedImages(propertyContext?.id, propertyContext?.listingCode);
        if (list && list.length > 0 && !cancelled) {
          setDownloadedEnhanced(
            list.map((img, i) => ({
              url: img.url,
              index: img.position || i + 1,
              filename: img.filename || `Enhanced Photo #${img.position || i + 1}`,
            }))
          );
        }
      } catch (_) { }
    };
    loadEnhanced();
    return () => {
      cancelled = true;
    };
  }, [propertyContext?.id, propertyContext?.listingCode]);

  const availableEnhancedPhotos = React.useMemo(() => {
    if (downloadedEnhanced.length > 0) return downloadedEnhanced;
    if (propertyContext?.enhancedImages && propertyContext.enhancedImages.length > 0) {
      return propertyContext.enhancedImages;
    }
    return [];
  }, [downloadedEnhanced, propertyContext?.enhancedImages]);

  const effectiveWorkflowImageSources = React.useMemo<WorkflowImageSource[]>(() => {
    return (workflowImageSources || []).map((src) => {
      const isEnhance = src.nodeType === 'enhance' || src.title?.toLowerCase().includes('enhance') || src.id?.includes('enhance');
      if (isEnhance) {
        const enh = availableEnhancedPhotos.length > 0 ? availableEnhancedPhotos : (src.images && src.images.length > 0 && src.images !== propertyContext?.images ? src.images : []);
        return {
          ...src,
          images: enh,
          count: enh.length,
          description: enh.length > 0 ? `${enh.length} enhanced photos` : '0 enhanced photos (awaiting results)',
        };
      }
      return src;
    });
  }, [workflowImageSources, availableEnhancedPhotos, propertyContext?.images]);

  const [useEnhancedImages, setUseEnhancedImages] = useState<boolean>(() => {
    return boxConfig.useEnhancedImages === true;
  });

  const [enhancedImagesSource, setEnhancedImagesSource] = useState<'enhanced' | 'get_images'>(() => {
    return boxConfig.enhancedImagesSource || 'enhanced';
  });

  const [enhancedImagesCount, setEnhancedImagesCount] = useState<number>(() => {
    return boxConfig.enhancedImagesCount !== undefined ? boxConfig.enhancedImagesCount : 5;
  });

  const [showImagesToEnhance, setShowImagesToEnhance] = useState<boolean>(() => {
    if (boxConfig.showImagesToEnhance !== undefined) return boxConfig.showImagesToEnhance !== false;
    return !isHero;
  });

  const [usePromptConfig, setUsePromptConfig] = useState<boolean>(() => {
    return boxConfig.usePromptConfig !== false && boxConfig.showEnhancementPrompt !== false;
  });

  const [showEnhancementPrompt, setShowEnhancementPrompt] = useState<boolean>(() => {
    return boxConfig.usePromptConfig !== false && boxConfig.showEnhancementPrompt !== false;
  });

  const [showTabGroupsPipelines, setShowTabGroupsPipelines] = useState<boolean>(() => {
    if (boxConfig.showTabGroupsPipelines !== undefined) return boxConfig.showTabGroupsPipelines !== false;
    return !isHero;
  });

  const [workerTabMode, setWorkerTabMode] = useState<'existing_tabs' | 'new_tabs'>(() => {
    return boxConfig.workerTabMode || 'existing_tabs';
  });

  const [workerTabCount, setWorkerTabCount] = useState<number>(() => {
    if (isHero) {
      const mode =
        boxConfig.stagingMode ||
        (propertyContext?.upstreamPrompts && propertyContext.upstreamPrompts.length > 0 ? 'direct_tab2' : 'two_stage_tabs');
      return mode === 'direct_tab2' ? 1 : 2;
    }
    return boxConfig.workerTabCount || 4;
  });

  const [reuseSessionTabs, setReuseSessionTabs] = useState<boolean>(() => {
    if ((boxConfig as any).autoNewChatAndDelete) return false;
    return boxConfig.reuseSessionTabs !== false;
  });

  const [autoNewChatAndDelete, setAutoNewChatAndDelete] = useState<boolean>(() => {
    return Boolean((boxConfig as any).autoNewChatAndDelete);
  });

  // ── 5. Condo Building Images (1, 2, 3) & Folder Target State ──────────────
  const defaultBaseDir = '/Users/zinwaishine/Desktop/Condo Building';
  const [targetFolder, setTargetFolder] = useState<string>(() => {
    return (
      boxConfig.targetFolder ||
      (boxConfig.id ? localStorage.getItem(`bolthaven_condo_target_folder_${boxConfig.id}`) : null) ||
      defaultBaseDir
    );
  });

  const defaultCondoAiBoxId = React.useMemo(() => {
    const list = propertyContext?.upstreamPrompts || [];
    const match = list.find(
      (p) => p.title.toLowerCase().includes('condo') || p.title.toLowerCase().includes('name') || p.title.toLowerCase().includes('project')
    );
    return match?.id || list[0]?.id || '';
  }, [propertyContext?.upstreamPrompts]);

  const [condoNameAiBoxId, setCondoNameAiBoxId] = useState<string>(() => {
    return boxConfig.condoNameAiBoxId || defaultCondoAiBoxId;
  });

  const [condoSearchQuery, setCondoSearchQuery] = useState<string>(() => {
    return boxConfig.browserCondoName || (propertyContext?.title && propertyContext.title !== 'Featured Property Listing' && propertyContext.title !== 'Facebook Property Post' ? propertyContext.title : '') || '';
  });

  const [isScanningFolder, setIsScanningFolder] = useState(false);
  const [isChoosingFolder, setIsChoosingFolder] = useState(false);
  const [matchedCondoInfo, setMatchedCondoInfo] = useState<any>(null);
  const [totalIndexedCondos, setTotalIndexedCondos] = useState<number | null>(null);
  const [indexedCondoFolders, setIndexedCondoFolders] = useState<string[]>([]);
  const lastScannedSettingsKeyRef = useRef<string>('');
  const isScanningSettingsRef = useRef<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // ── Memorized Tabs State ──────────────────────────────────────────────────
  const [memorizedTabs, setMemorizedTabs] = useState<MemorizedTabItem[]>([]);
  const [isLoadingMemorizedTabs, setIsLoadingMemorizedTabs] = useState(false);
  const [isOpeningFreshTabs, setIsOpeningFreshTabs] = useState(false);
  const [copiedTabUrlIndex, setCopiedTabUrlIndex] = useState<number | null>(null);

  const resolvedGroupName = boxConfig.browserGroupName || boxConfig.title || (isHero ? 'FB Hero' : 'Enhance IMG');

  const loadLiveMemorizedTabs = async () => {
    setIsLoadingMemorizedTabs(true);
    try {
      const list = await fetchMemorizedTabs(resolvedGroupName, boxConfig.browserProfileKey);
      setMemorizedTabs(list);
    } catch (e) {
    } finally {
      setIsLoadingMemorizedTabs(false);
    }
  };

  const handleOpenFreshTabs = async () => {
    setIsOpeningFreshTabs(true);
    try {
      const resolvedGroup = boxConfig.browserGroupName || boxConfig.title || 'Enhance IMG';
      const profKey = boxConfig.browserProfileKey || 'default';
      const profName = boxConfig.browserProfileName || profKey;
      const effectiveCount = isHero && stagingMode === 'direct_tab2' ? 1 : workerTabCount;

      if (executionEngine === 'insite') {
        await clearMemorizedTabs(resolvedGroup, profKey).catch(() => {});
        setMemorizedTabs([]);
        const freshUrls = Array(effectiveCount).fill('https://chatgpt.com/');
        if (onOpenInsiteTabs) {
          onOpenInsiteTabs({
            profileKey: profKey,
            profileName: profName,
            groupName: resolvedGroup,
            tabUrls: freshUrls,
            workerCount: effectiveCount,
          });
        } else if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('bave_open_insite_tabs', {
              detail: {
                profileKey: profKey,
                profileName: profName,
                groupName: resolvedGroup,
                tabUrls: freshUrls,
                workerCount: effectiveCount,
              },
            })
          );
        }
        updateSettings({
          workerTabMode: 'new_tabs',
          subtitle: `${effectiveCount} ${effectiveCount === 1 ? 'Tab' : 'Tabs'}`,
          browserGroupTabUrls: freshUrls,
          browserWorkerCount: effectiveCount,
          workerTabCount: effectiveCount,
        });
        return;
      }

      // 1. Open dedicated fresh clean ChatGPT tabs in Chrome and memorize them
      await focusBrowserTabGroup({
        groupName: resolvedGroup,
        profileKey: profKey,
        tabMode: 'new_tabs',
        workerCount: effectiveCount,
        reuseSessionTabs: false,
        force: true,
      });

      // 2. Fetch the newly opened and memorized tabs
      await new Promise((r) => setTimeout(r, 1500));
      const freshTabs = await fetchMemorizedTabs(resolvedGroup, profKey);
      if (freshTabs && freshTabs.length > 0) {
        setMemorizedTabs(freshTabs);
        updateSettings({
          workerTabMode: 'existing_tabs',
          subtitle: `${freshTabs.length} ${freshTabs.length === 1 ? 'Tab' : 'Tabs'}`,
          browserGroupTabUrls: freshTabs.map((t) => t.url).filter(Boolean),
          browserWorkerCount: freshTabs.length,
          workerTabCount: freshTabs.length,
        });
      }
    } catch (err) {
      console.warn('Failed to open fresh tabs:', err);
    } finally {
      setIsOpeningFreshTabs(false);
      // 3. Automatically switch button back to "Existing Group Tabs"!
      setWorkerTabMode('existing_tabs');
      updateSettings({ workerTabMode: 'existing_tabs' });
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadLiveMemorizedTabs();
    }
  }, [isOpen, resolvedGroupName]);

  // Synchronize internal state whenever the target node/box changes
  useEffect(() => {
    setStagingMode(
      boxConfig.stagingMode ||
      (propertyContext?.upstreamPrompts && propertyContext.upstreamPrompts.length > 0 ? 'direct_tab2' : 'two_stage_tabs')
    );
    const resolvedRef = boxConfig.useReferenceImage !== undefined ? boxConfig.useReferenceImage !== false : isHero;
    const resolvedCondo = boxConfig.useCondoImages !== undefined ? boxConfig.useCondoImages !== false : isHero;
    const resolvedEnhanceImgs = boxConfig.showImagesToEnhance !== undefined ? boxConfig.showImagesToEnhance !== false : !isHero;
    const resolvedTabGroups = boxConfig.showTabGroupsPipelines !== undefined ? boxConfig.showTabGroupsPipelines !== false : !isHero;
    const resolvedPrompt = boxConfig.usePromptConfig !== false && boxConfig.showEnhancementPrompt !== false;

    let cancelled = false;
    setUseReferenceImage(resolvedRef);
    const isExplicitlyNoRef = boxConfig.referenceImage === '' || isReferenceImageExplicitlyDeleted(boxConfig.id);
    const initialRefImg = isExplicitlyNoRef ? '' : (boxConfig.referenceImage || getPersistedReferenceImage(boxConfig.id) || '');
    setReferenceImageData(initialRefImg);
    if (!initialRefImg && isHero && !isExplicitlyNoRef) {
      loadPersistedReferenceImageAsync(boxConfig.id).then((persisted) => {
        if (!cancelled && persisted) {
          setReferenceImageData(persisted);
          updateSettings({ referenceImage: persisted, useReferenceImage: true, referenceImageMode: 'custom_upload' });
        }
      });
    }
    setPromptSourceMode(
      boxConfig.promptSourceMode ||
      (isHero && propertyContext?.upstreamPrompts && propertyContext.upstreamPrompts.length > 0 ? 'upstream_ai' : 'preset')
    );
    setSelectedUpstreamAiId(
      boxConfig.selectedUpstreamAiId !== undefined
        ? boxConfig.selectedUpstreamAiId
        : (isHero ? (propertyContext?.upstreamPrompts?.[0]?.id || '') : '')
    );
    setSelectedPresetId(
      boxConfig.browserPromptTemplateKey !== undefined
        ? boxConfig.browserPromptTemplateKey
        : (isHero ? 'fb_hero_master' : 'photo_retouch')
    );
    setCustomPrompt(boxConfig.browserCustomPrompt || boxConfig.customPrompt || '');
    setUsePromptConfig(resolvedPrompt);
    setShowEnhancementPrompt(resolvedPrompt);
    setUseCondoImages(resolvedCondo);
    setShowCondoProjectCard(boxConfig.showCondoProjectCard !== false);
    setShowImagesToEnhance(resolvedEnhanceImgs);
    setShowTabGroupsPipelines(resolvedTabGroups);
    const resolvedStagingMode =
      boxConfig.stagingMode ||
      (propertyContext?.upstreamPrompts && propertyContext.upstreamPrompts.length > 0 ? 'direct_tab2' : 'two_stage_tabs');
    setWorkerTabMode(boxConfig.workerTabMode || 'existing_tabs');
    setWorkerTabCount(
      isHero
        ? (resolvedStagingMode === 'direct_tab2' ? 1 : 2)
        : (boxConfig.workerTabCount || 4)
    );
    setReuseSessionTabs(boxConfig.reuseSessionTabs !== false);
    setTargetFolder(
      boxConfig.targetFolder ||
      (boxConfig.id ? localStorage.getItem(`bolthaven_condo_target_folder_${boxConfig.id}`) : null) ||
      defaultBaseDir
    );
    setCondoNameAiBoxId(boxConfig.condoNameAiBoxId || defaultCondoAiBoxId);
    setCondoSearchQuery(boxConfig.browserCondoName || (propertyContext?.title && propertyContext.title !== 'Featured Property Listing' && propertyContext.title !== 'Facebook Property Post' ? propertyContext.title : '') || '');
    return () => {
      cancelled = true;
    };
  }, [boxConfig.id, isHero, isOpen]);

  // ── Sync Helper ───────────────────────────────────────────────────────────
  const updateSettings = (updates: Record<string, any>) => {
    const current = latestBoxConfigRef.current || boxConfig;
    const preservedRefImg =
      'referenceImage' in updates
        ? updates.referenceImage
        : (current.referenceImage !== undefined
            ? current.referenceImage
            : (getPersistedReferenceImage(current.id) || undefined));
    const nextConfig = {
      ...current,
      ...(preservedRefImg !== undefined ? { referenceImage: preservedRefImg } : {}),
      ...updates,
    };
    if (!('enabled' in updates) && typeof boxConfig.enabled === 'boolean') {
      nextConfig.enabled = boxConfig.enabled;
    }
    latestBoxConfigRef.current = nextConfig;
    const payload = { ...nextConfig };
    if (!('enabled' in updates)) {
      delete (payload as any).enabled;
    }
    onUpdateBoxConfig(payload);
  };

  // ── Available Prompts Fallback ──────────────────────────────────────────
  const promptList = React.useMemo(() => {
    return availablePrompts && availablePrompts.length > 0 ? availablePrompts : loadAvailablePromptTemplates();
  }, [availablePrompts]);

  // ── Filtered Preset Options by Category (Generate Image vs Enhance Image) ──
  const filteredPresetOptions = React.useMemo(() => {
    if (isHero) {
      // Generate Image node (e.g. FB Hero)
      const libraryMatches = promptList
        .filter((p) => isGenerateCategory(p.category, p.name) && !['fb_hero_master', 'facebook_hero', 'marketplace_hero', 'tiktok_hero'].includes(String(p.id)))
        .map((p) => ({
          label: p.name,
          value: String(p.id),
        }));

      return [
        { label: '✨ FB Hero Prompt Template', value: 'fb_hero_master' },
        { label: '📸 Facebook Hero Master (HDR 4:5)', value: 'facebook_hero' },
        { label: '🛍️ Marketplace Hero (High Clarity)', value: 'marketplace_hero' },
        { label: '📱 TikTok Vertical Hero (9:16 / 4:5)', value: 'tiktok_hero' },
        ...libraryMatches,
      ];
    } else {
      // Enhance Image node (e.g. Enhance IMG / worker tab group)
      const libraryMatches = promptList
        .filter((p) => isEnhanceCategory(p.category, p.name) && !['photo_retouch', 'architectural_lighting', 'sky_sunlight_hdr', 'perspective_correction'].includes(String(p.id)))
        .map((p) => ({
          label: p.name,
          value: String(p.id),
        }));

      return [
        { label: '✨ Enhance Image (Default)', value: 'photo_retouch' },
        { label: '💎 Luxury Architectural Lighting', value: 'architectural_lighting' },
        { label: '🌤️ Natural Sky & Sunlight HDR', value: 'sky_sunlight_hdr' },
        { label: '📐 Perspective & Geometry Alignment', value: 'perspective_correction' },
        ...libraryMatches,
      ];
    }
  }, [isHero, promptList]);

  // ── Effective Preset ID within Current Category ──────────────────────────
  const effectivePresetId = React.useMemo(() => {
    if (selectedPresetId === '') return '';
    if (filteredPresetOptions.some((o) => o.value === selectedPresetId)) {
      return selectedPresetId;
    }
    return filteredPresetOptions[0]?.value || (isHero ? 'fb_hero_master' : 'photo_retouch');
  }, [filteredPresetOptions, selectedPresetId, isHero]);

  // ── Effective Upstream AI Prompts (e.g. FB Hero Prompt) ────────────────────
  const effectiveUpstreamPrompts = React.useMemo(() => {
    const list = propertyContext?.upstreamPrompts || [];
    if (list.length > 0) return list;
    return [
      {
        id: 'fb_hero_prompt_ai',
        title: 'FB Hero Prompt',
        text: 'Generate a hero real estate listing image based on condo unit context and reference styling. Maintain realistic architectural aesthetics, high dynamic range, and authentic materials.',
      },
    ];
  }, [propertyContext?.upstreamPrompts]);

  // ── Resolve Active Prompt ─────────────────────────────────────────────────
  const activePromptText = React.useMemo(() => {
    if (promptSourceMode === 'upstream_ai') {
      const match = effectiveUpstreamPrompts.find((p) => p.id === selectedUpstreamAiId) || effectiveUpstreamPrompts[0];
      if (match?.text) return match.text;
      return (
        boxConfig.resolvedPrompt ||
        boxConfig.browserPromptText ||
        'Upstream AI Node prompt will be injected dynamically upon run.'
      );
    }
    if (promptSourceMode === 'custom') {
      return customPrompt || 'Enter custom image generation instructions...';
    }
    const preset = promptList.find(
      (p) => String(p.id) === effectivePresetId || p.name.toLowerCase() === effectivePresetId.toLowerCase()
    );
    return (preset as any)?.instructions || preset?.templateText || boxConfig.resolvedPrompt || 'Professional architectural condo enhancement prompt';
  }, [promptSourceMode, selectedUpstreamAiId, effectivePresetId, customPrompt, effectiveUpstreamPrompts, boxConfig, promptList]);

  // ── Resolve Active Condo Name from Selected AI Box (e.g. "Condo Name") ───
  const effectiveCondoAiBoxId = React.useMemo(() => {
    if (condoNameAiBoxId && effectiveUpstreamPrompts.some((p) => p.id === condoNameAiBoxId)) {
      return condoNameAiBoxId;
    }
    const byName = effectiveUpstreamPrompts.find(
      (p) => p.title.toLowerCase().includes('condo') || p.title.toLowerCase().includes('name') || p.title.toLowerCase().includes('project')
    );
    return byName?.id || effectiveUpstreamPrompts[0]?.id || '';
  }, [condoNameAiBoxId, effectiveUpstreamPrompts]);

  const selectedCondoAiBox = React.useMemo(() => {
    return effectiveUpstreamPrompts.find((p) => p.id === effectiveCondoAiBoxId) || null;
  }, [effectiveUpstreamPrompts, effectiveCondoAiBoxId]);

  const aiExtractedCondoName = React.useMemo(() => {
    if (!selectedCondoAiBox) return '';
    return (
      extractCleanCondoNameFromAiText(selectedCondoAiBox.generatedOutput) ||
      extractCleanCondoNameFromAiText(selectedCondoAiBox.text)
    );
  }, [selectedCondoAiBox]);

  const resolvedCondoName = React.useMemo(() => {
    if (aiExtractedCondoName) return aiExtractedCondoName;
    if (boxConfig.browserCondoName && boxConfig.browserCondoName !== 'Featured Property Listing') {
      return boxConfig.browserCondoName;
    }
    if (propertyContext?.title && propertyContext.title !== 'Featured Property Listing') {
      return propertyContext.title;
    }
    return matchedCondoInfo?.matched_folder || 'Featured Property Listing';
  }, [aiExtractedCondoName, boxConfig.browserCondoName, propertyContext?.title, matchedCondoInfo?.matched_folder]);

  // ── Scan Condo Directory from Target Folder ───────────────────────────────
  const scanCondoDirectory = async (q?: string, folder?: string) => {
    const query = (q !== undefined ? q : (aiExtractedCondoName || condoSearchQuery)).trim();
    let baseDir = folder !== undefined ? folder : targetFolder;
    if (baseDir && baseDir.includes('/Condo Building/') && !baseDir.endsWith('/Condo Building')) {
      baseDir = baseDir.substring(0, baseDir.indexOf('/Condo Building') + '/Condo Building'.length);
    }
    if (baseDir.endsWith('/Desktop')) {
      baseDir = '/Users/zinwaishine/Desktop/Condo Building';
    }
    if (!query || query === 'Featured Property Listing' || isScanningSettingsRef.current) {
      if (!query || query === 'Featured Property Listing') setMatchedCondoInfo(null);
      return;
    }

    const scanKey = `${query}::${baseDir}`;
    if (lastScannedSettingsKeyRef.current === scanKey && matchedCondoInfo) {
      return;
    }
    lastScannedSettingsKeyRef.current = scanKey;

    isScanningSettingsRef.current = true;
    setIsScanningFolder(true);
    try {
      const resp = await fetch(
        `http://127.0.0.1:9224/condo-images?condo_name=${encodeURIComponent(query)}&base_dir=${encodeURIComponent(baseDir)}`
      );
      const data = await resp.json();
      if (data && data.status === 'success') {
        setMatchedCondoInfo(data);
        if (
          boxConfig.browserMatchedFolder !== data.matched_folder ||
          boxConfig.browserCondoImagesCount !== data.images_found ||
          boxConfig.browserCondoName !== query
        ) {
          updateSettings({
            condoNameAiBoxId: effectiveCondoAiBoxId,
            browserCondoName: query,
            browserMatchedFolder: data.matched_folder,
            browserCondoImagesCount: data.images_found,
            condoImages: data.images || [],
          });
        }
      } else {
        setMatchedCondoInfo(null);
      }
    } catch (e) {
      console.warn('Error querying condo images from companion:', e);
      setMatchedCondoInfo(null);
    } finally {
      isScanningSettingsRef.current = false;
      setIsScanningFolder(false);
    }
  };

  // ── Scan Total Folders in Target Directory ────────────────────────────────
  const scanTotalFolders = async (dir: string) => {
    try {
      const resp = await fetch(`http://127.0.0.1:9224/condo-folders?base_dir=${encodeURIComponent(dir)}`);
      const data = await resp.json();
      if (data && data.status === 'success') {
        setTotalIndexedCondos(data.total || data.total_condos || 0);
        if (Array.isArray(data.folders)) {
          setIndexedCondoFolders(data.folders);
        }
      }
    } catch (e) { }
  };

  // Listen for global workflow cleared event (Clear Canvas Data & Results)
  useEffect(() => {
    const handleWorkflowCleared = (e: Event) => {
      if (!matchesFormatEvent(e, formatId)) return;
      setMatchedCondoInfo(null);
      setCondoSearchQuery('');
      lastScannedSettingsKeyRef.current = '';
      updateSettings({
        browserCondoName: '',
        browserMatchedFolder: '',
        browserCondoImagesCount: 0,
        condoImages: [],
      });
    };
    window.addEventListener('ea_workflow_cleared', handleWorkflowCleared);
    return () => {
      window.removeEventListener('ea_workflow_cleared', handleWorkflowCleared);
    };
  }, [boxConfig?.id, formatId]);

  // Automatically scan when Target Folder or AI-extracted Condo Name changes
  useEffect(() => {
    if (targetFolder) {
      scanTotalFolders(targetFolder);
    }
    const q = aiExtractedCondoName || boxConfig.browserCondoName || propertyContext?.title || '';
    if (q && q !== 'Featured Property Listing' && q !== 'Facebook Property Post') {
      setCondoSearchQuery(q);
      scanCondoDirectory(q, targetFolder);
    } else {
      setCondoSearchQuery('');
      setMatchedCondoInfo(null);
      lastScannedSettingsKeyRef.current = '';
    }
  }, [aiExtractedCondoName, propertyContext?.title, targetFolder, boxConfig.browserCondoName]);

  // ── Native macOS Folder Chooser ───────────────────────────────────────────
  const handleChooseFolder = async () => {
    setIsChoosingFolder(true);
    try {
      const resp = await fetch('http://127.0.0.1:9224/choose-folder', { method: 'POST' });
      const data = await resp.json();
      if (data && data.status === 'success' && data.selected_path) {
        setTargetFolder(data.selected_path);
        if (boxConfig.id) {
          localStorage.setItem(`bolthaven_condo_target_folder_${boxConfig.id}`, data.selected_path);
        }
        updateSettings({ targetFolder: data.selected_path });
        scanTotalFolders(data.selected_path);
        if (condoSearchQuery) {
          scanCondoDirectory(condoSearchQuery, data.selected_path);
        }
      }
    } catch (e) {
      console.warn('Failed to choose folder via companion:', e);
    } finally {
      setIsChoosingFolder(false);
    }
  };

  // ── File Handlers for Reference Image ──────────────────────────────────────
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
      const rawDataUrl = event.target?.result as string;
      if (!rawDataUrl) return;
      const savedDataUrl = await savePersistedReferenceImage(rawDataUrl, boxConfig.id);
      setReferenceImageData(savedDataUrl);
      updateSettings({ referenceImage: savedDataUrl, useReferenceImage: true, referenceImageMode: 'custom_upload' });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleCopyPrompt = () => {
    if (!activePromptText) return;
    navigator.clipboard.writeText(activePromptText);
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 2000);
  };

  // Clean Matte Segmented Control Styles
  const appleTrackStyle: React.CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    padding: '3px',
    borderRadius: '8px',
    backgroundColor: isDark ? 'rgba(0, 0, 0, 0.28)' : 'rgba(118, 118, 128, 0.1)',
    border: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid rgba(0, 0, 0, 0.07)',
    boxShadow: 'none',
    gap: '3px',
  };

  const getAppleSegmentStyle = (isActive: boolean): React.CSSProperties => ({
    padding: '5px 11px',
    borderRadius: '6px',
    border: 'none',
    fontSize: '0.6875rem',
    fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Segoe UI", Roboto, sans-serif',
    fontWeight: isActive ? 600 : 500,
    letterSpacing: '-0.01em',
    cursor: 'pointer',
    background: isActive
      ? (isDark ? '#326EE6' : '#0F172A')
      : 'transparent',
    color: isActive
      ? '#FFFFFF'
      : (isDark ? '#8B949E' : 'rgba(0, 0, 0, 0.65)'),
    boxShadow: 'none',
    textShadow: 'none',
    transition: 'all 0.15s ease',
    whiteSpace: 'nowrap',
    outline: 'none',
    userSelect: 'none',
  });

  const sectionCardStyle: React.CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
    padding: '12px 14px',
    borderRadius: '10px',
    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.025)' : '#FFFFFF',
    border: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #E2E8F0',
  };

  if (!isOpen) return null;

  return (
    <div
      className={embedded ? 'ea-fb-hero-settings' : 'workflow-sidebar ea-fb-hero-settings'}
      style={embedded ? {
        width: '100%',
        height: '100%',
        backgroundColor: isDark ? '#25282B' : '#FFFFFF',
        display: 'flex',
        flexDirection: 'column',
        position: 'relative',
        overflow: 'hidden',
        boxSizing: 'border-box',
      } : {
        position: 'fixed',
        top: 0,
        bottom: 0,
        right: '380px', // sits smoothly right alongside the 380px main sidebar inspector
        width: '320px',
        maxWidth: 'calc(100vw - 420px)',
        backgroundColor: isDark ? '#25282B' : '#FFFFFF',
        borderLeft: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid var(--border-color)',
        borderRight: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid var(--border-color)',
        boxShadow: isDark ? '-12px 0 35px rgba(0, 0, 0, 0.65)' : '-6px 0 24px rgba(0, 0, 0, 0.08)',
        zIndex: 169,
        display: 'flex',
        flexDirection: 'column',
        animation: 'sidebarSlideIn 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
      }}
    >
      {/* ── Top Header ────────────────────────────────────────────────────────── */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 1.125rem',
          height: '62px',
          minHeight: '62px',
          maxHeight: '62px',
          boxSizing: 'border-box',
          flexShrink: 0,
          borderBottom: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid var(--border-color)',
          backgroundColor: isDark ? '#25282B' : '#FFFFFF',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', minWidth: 0, flex: 1 }}>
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
            <div style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {boxConfig.title || boxConfig.browserGroupName || 'Node'} Settings
            </div>
            <div className="ea-mobile-hide-hint" style={{ fontSize: '0.6875rem', color: 'var(--text-muted)', marginTop: '2px' }}>
              Configure visible inspector modules for this node
            </div>
          </div>
        </div>
      </div>

      {/* ── Scrollable Body ───────────────────────────────────────────────────── */}
      <div
        className="ea-fbs-scroll-body"
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '1rem 1rem 3rem 1rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.75rem',
        }}
      >
        {/* Node Status & Mode Card */}
        <div className="ea-fbs-card" style={sectionCardStyle}>
        <div
          className="ea-fbs-node-status-row"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingBottom: '10px',
            borderBottom: isDark ? '1px solid rgba(255, 255, 255, 0.07)' : '1px solid var(--border-color)',
          }}
        >
          <div>
            <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              Node Status
            </div>
            <div className="ea-mobile-hide-hint" style={{ fontSize: '0.6875rem', color: 'var(--text-muted)', marginTop: '2px' }}>
              {boxConfig.enabled !== false
                ? 'Executing during workflow run'
                : 'Node is bypassed (will skip during workflow run)'}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
            <span
              style={{
                fontSize: '0.75rem',
                fontWeight: 600,
                color: boxConfig.enabled !== false ? '#10B981' : 'var(--text-muted)',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <span
                style={{
                  width: '6px',
                  height: '6px',
                  borderRadius: '50%',
                  backgroundColor: boxConfig.enabled !== false ? '#10B981' : '#6B7280',
                }}
              />
              <span>{boxConfig.enabled !== false ? 'Active' : 'Disabled'}</span>
            </span>
            <ToggleSwitch
              checked={boxConfig.enabled !== false}
              onChange={() => {
                if (onToggleEnabled) onToggleEnabled();
                else onUpdateBoxConfig({ enabled: !(boxConfig.enabled !== false) });
              }}
              activeColor="#10B981"
              size="md"
            />
          </div>
        </div>
        {/* ── ACTION MODE SWITCHER ── */}
        <div
          className="ea-fbs-seg-track ea-fbs-mode-track"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            padding: '3px',
            borderRadius: '8px',
            backgroundColor: isDark ? 'rgba(0, 0, 0, 0.28)' : 'rgba(0, 0, 0, 0.05)',
            border: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid var(--border-color)',
          }}
        >
          <button
            type="button"
            className={`ea-fbs-seg-btn${tabGroupMode === 'generate' ? ' is-active' : ''}`}
            onClick={() => {
              setTabGroupMode('generate');
              const curTitle = String(boxConfig.title || '');
              const renameToHero = !curTitle || curTitle.toLowerCase().includes('enhance') || curTitle === 'Tab Group' || curTitle === 'Insite Tab Group';
              const nextStagingMode: 'direct_tab2' | 'two_stage_tabs' =
                boxConfig.stagingMode ||
                ((propertyContext?.upstreamPrompts && propertyContext.upstreamPrompts.length > 0) || promptSourceMode === 'upstream_ai' || promptSourceMode === 'preset'
                  ? 'direct_tab2'
                  : 'two_stage_tabs');
              const isDirectNext = nextStagingMode === 'direct_tab2';
              setStagingMode(nextStagingMode);
              setWorkerTabCount(isDirectNext ? 1 : 2);
              updateSettings({
                tabGroupMode: 'generate',
                processKind: 'generate_image',
                stagingMode: nextStagingMode,
                skipTab1: isDirectNext,
                workerTabCount: isDirectNext ? 1 : 2,
                subtitle: isDirectNext ? '1 Tabs' : '2 Tabs',
                ...(renameToHero ? { title: 'FB Hero', browserGroupName: 'FB Hero' } : {}),
              });
            }}
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              padding: '7px 10px',
              borderRadius: '6px',
              fontSize: '0.75rem',
              fontWeight: 600,
              backgroundColor: tabGroupMode === 'generate'
                ? (isDark ? '#326EE6' : '#0F172A')
                : 'transparent',
              color: tabGroupMode === 'generate'
                ? '#FFFFFF'
                : (isDark ? '#8B949E' : 'var(--text-muted)'),
              border: 'none',
              boxShadow: 'none',
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
          >
            <FiZap size={13} style={{ flexShrink: 0 }} />
            <span style={{ whiteSpace: 'nowrap' }}>Generate Image</span>
          </button>

          <button
            type="button"
            className={`ea-fbs-seg-btn${tabGroupMode === 'enhance' ? ' is-active' : ''}`}
            onClick={() => {
              setTabGroupMode('enhance');
              const curTitle = String(boxConfig.title || '');
              const renameToEnhance = !curTitle || curTitle.toLowerCase().includes('hero') || curTitle === 'Tab Group' || curTitle === 'Insite Tab Group';
              updateSettings({
                tabGroupMode: 'enhance',
                processKind: 'enhance_images',
                ...(renameToEnhance ? { title: 'Enhance IMG', browserGroupName: 'Enhance IMG' } : {}),
              });
            }}
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              padding: '7px 10px',
              borderRadius: '6px',
              fontSize: '0.75rem',
              fontWeight: 600,
              backgroundColor: tabGroupMode === 'enhance'
                ? (isDark ? '#326EE6' : '#0F172A')
                : 'transparent',
              color: tabGroupMode === 'enhance'
                ? '#FFFFFF'
                : (isDark ? '#8B949E' : 'var(--text-muted)'),
              border: 'none',
              boxShadow: 'none',
              cursor: 'pointer',
              transition: 'all 0.15s ease',
              whiteSpace: 'nowrap',
            }}
          >
            <FiSliders size={13} style={{ flexShrink: 0 }} />
            <span style={{ whiteSpace: 'nowrap' }}>Enhance Images</span>
          </button>
        </div>
        </div>

        {/* ── HERO MODE MODULES (New Flow) ── */}
        {isHero && (
          <>
            {/* Section: Prompt */}
            <div className="ea-fbs-card" style={sectionCardStyle}>
              <div className="ea-fbs-prompt-hdr" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <FiFileText size={15} style={{ color: '#60A5FA', flexShrink: 0 }} />
                  <div>
                    <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: isDark ? '#F0F6FC' : '#0F172A' }}>
                      Connected Prompt
                    </div>
                  </div>
                </div>

                {/* Canvas AI vs Custom pill switchers */}
                <div className="ea-fbs-seg-track ea-fbs-compact-seg-track" style={appleTrackStyle}>
                  <button
                    type="button"
                    className={`ea-fbs-seg-btn${promptSourceMode === 'upstream_ai' ? ' is-active' : ''}`}
                    onClick={() => {
                      setPromptSourceMode('upstream_ai');
                      updateSettings({ promptSourceMode: 'upstream_ai' });
                    }}
                    style={getAppleSegmentStyle(promptSourceMode === 'upstream_ai')}
                  >
                    Canvas AI
                  </button>
                  <button
                    type="button"
                    className={`ea-fbs-seg-btn${promptSourceMode === 'custom' ? ' is-active' : ''}`}
                    onClick={() => {
                      setPromptSourceMode('custom');
                      updateSettings({ promptSourceMode: 'custom' });
                    }}
                    style={getAppleSegmentStyle(promptSourceMode === 'custom')}
                  >
                    Custom
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {promptSourceMode === 'upstream_ai' ? (
                  <Select
                    value={selectedUpstreamAiId || effectiveUpstreamPrompts[0]?.id || ''}
                    onChange={(val) => {
                      setSelectedUpstreamAiId(val);
                      updateSettings({ selectedUpstreamAiId: val });
                    }}
                    options={
                      effectiveUpstreamPrompts.length > 0
                        ? effectiveUpstreamPrompts.map((p) => ({
                          label: `${p.title} (AI Model)`,
                          value: p.id,
                        }))
                        : [{ label: 'BoltHaven-FB Hero Prompt (AI Model)', value: 'default' }]
                    }
                    height="34px"
                  />
                ) : (
                  <textarea
                    rows={3}
                    value={customPrompt}
                    onChange={(e) => {
                      setCustomPrompt(e.target.value);
                      updateSettings({ browserCustomPrompt: e.target.value, customPrompt: e.target.value });
                    }}
                    placeholder="Enter custom image generation instructions..."
                    style={{
                      width: '100%',
                      padding: '6px 8px',
                      fontSize: '0.6875rem',
                      borderRadius: '6px',
                      border: isDark ? '1px solid var(--border-color)' : '1px solid #CBD5E1',
                      backgroundColor: isDark ? 'var(--bg-secondary)' : '#FFFFFF',
                      color: isDark ? '#F0F6FC' : '#0F172A',
                      resize: 'vertical',
                      boxSizing: 'border-box',
                      outline: 'none',
                    }}
                  />
                )}

                {/* Staging mode (Direct 1 Tab vs 2-Stage) */}
                <div className="ea-fbs-prompt-type-row" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: '4px' }}>
                  <span className="ea-fbs-sublabel" style={{ fontSize: '0.625rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                    <span className="ea-desktop-only">Staging Flow:</span>
                    <span className="ea-mobile-only">Staging Flow</span>
                  </span>
                  <div className="ea-fbs-seg-track ea-fbs-staging-track" style={appleTrackStyle}>
                    <button
                      type="button"
                      className={`ea-fbs-seg-btn${stagingMode === 'direct_tab2' ? ' is-active' : ''}`}
                      onClick={() => {
                        setStagingMode('direct_tab2');
                        setWorkerTabCount(1);
                        updateSettings({
                          stagingMode: 'direct_tab2',
                          skipTab1: true,
                          workerTabCount: 1,
                          browserWorkerCount: 1,
                          subtitle: '1 Tab',
                        });
                      }}
                      style={getAppleSegmentStyle(stagingMode === 'direct_tab2')}
                    >
                      Direct (1 Tab)
                    </button>
                    <button
                      type="button"
                      className={`ea-fbs-seg-btn${stagingMode !== 'direct_tab2' ? ' is-active' : ''}`}
                      onClick={() => {
                        setStagingMode('two_stage_tabs');
                        setWorkerTabCount(2);
                        updateSettings({
                          stagingMode: 'two_stage_tabs',
                          skipTab1: false,
                          workerTabCount: 2,
                          browserWorkerCount: 2,
                          subtitle: '2 Tabs',
                        });
                      }}
                      style={getAppleSegmentStyle(stagingMode !== 'direct_tab2')}
                    >
                      2-Stage (2 Tabs)
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Section: Attached Images */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '2px' }}>
              <div className="ea-fbs-attached-hdr" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 2px' }}>
                <span className="ea-fbs-sublabel" style={{ fontSize: '0.6875rem', fontWeight: 600, letterSpacing: '0.02em', color: isDark ? '#9BA1A8' : '#64748B' }}>
                  Attached Images
                </span>
                <span
                  className="ea-fbs-total-badge"
                  style={{
                    fontSize: '0.6875rem',
                    fontWeight: 700,
                    padding: '2px 9px',
                    borderRadius: '999px',
                    backgroundColor: '#326EE6',
                    color: '#FFFFFF',
                  }}
                >
                  {(useReferenceImage && referenceImageData ? 1 : 0) + (useCondoImages ? attachmentSteps.filter((s) => s.enabled).reduce((a, b) => a + b.count, 0) : 0)} total photos
                </span>
              </div>

              {/* Reference Layout Card */}
              <div className="ea-fbs-card" style={sectionCardStyle}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <FiImage size={15} style={{ color: '#60A5FA', flexShrink: 0 }} />
                    <div>
                      <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: isDark ? '#F0F6FC' : '#0F172A' }}>
                        Reference Layout
                      </div>
                      <div className="ea-mobile-hide-hint" style={{ fontSize: '0.6875rem', color: isDark ? '#8B949E' : '#64748B' }}>
                        Example design attached first to guide composition
                      </div>
                    </div>
                  </div>
                  <ToggleSwitch
                    checked={useReferenceImage}
                    onChange={(val) => {
                      setUseReferenceImage(val);
                      updateSettings({ useReferenceImage: val });
                    }}
                    size="sm"
                    activeColor="#2563EB"
                  />
                </div>

                {useReferenceImage && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {referenceImageData ? (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '4px 0',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                          <img
                            src={referenceImageData}
                            alt="Ref preview"
                            style={{ width: '32px', height: '32px', borderRadius: '5px', objectFit: 'cover' }}
                          />
                          <div style={{ fontSize: '0.6875rem', fontWeight: 500, color: isDark ? '#9BA1A8' : '#475569' }}>
                            Reference attached
                          </div>
                        </div>
                        <div className="ea-fbs-ref-actions" style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <label
                            className="ea-fbs-ref-change-btn"
                            style={{
                              fontSize: '0.625rem',
                              fontWeight: 600,
                              color: 'var(--text-secondary)',
                              cursor: 'pointer',
                              padding: '2px 8px',
                              borderRadius: '4px',
                              backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : '#E2E8F0',
                            }}
                          >
                            Change
                            <input type="file" accept="image/*" onChange={handleFileChange} style={{ display: 'none' }} />
                          </label>
                          <button
                            type="button"
                            className="ea-fbs-ref-remove-btn"
                            onClick={async () => {
                              await clearPersistedReferenceImage(boxConfig.id);
                              setReferenceImageData('');
                              updateSettings({ referenceImage: '', referenceImageMode: 'photo_1' });
                            }}
                            style={{
                              fontSize: '0.625rem',
                              fontWeight: 600,
                              color: '#EF4444',
                              background: 'none',
                              border: 'none',
                              cursor: 'pointer',
                            }}
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <input
                          type="text"
                          placeholder="Paste image URL or choose..."
                          value={referenceImageData}
                          onChange={(e) => {
                            const val = e.target.value;
                            setReferenceImageData(val);
                            updateSettings({ referenceImage: val });
                            if (val) savePersistedReferenceImage(val, boxConfig.id);
                          }}
                          style={{
                            flex: 1,
                            height: '32px',
                            fontSize: '0.6875rem',
                            padding: '0 10px',
                            borderRadius: '4px',
                            border: isDark ? '1px solid var(--border-color)' : '1px solid #CBD5E1',
                            backgroundColor: isDark ? 'var(--bg-secondary)' : '#FFFFFF',
                            color: isDark ? '#F0F6FC' : '#0F172A',
                            outline: 'none',
                            boxSizing: 'border-box',
                          }}
                        />
                        <button
                          type="button"
                          onClick={handleChooseFolder}
                          style={{
                            height: '32px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '0 12px',
                            borderRadius: '8px',
                            border: isDark ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid rgba(0, 0, 0, 0.08)',
                            backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#F1F5F9',
                            color: 'var(--text-primary)',
                            fontSize: '0.75rem',
                            fontWeight: 500,
                            cursor: 'pointer',
                            transition: 'all 0.15s ease',
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.backgroundColor = isDark ? 'rgba(255, 255, 255, 0.12)' : '#E2E8F0';
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.backgroundColor = isDark ? 'rgba(255, 255, 255, 0.06)' : '#F1F5F9';
                          }}
                        >
                          <FiFolder size={12} />
                          <span>Folder</span>
                        </button>
                        <label
                          style={{
                            height: '32px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '0 12px',
                            borderRadius: '8px',
                            border: isDark ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid rgba(0, 0, 0, 0.08)',
                            backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#F1F5F9',
                            color: 'var(--text-primary)',
                            fontSize: '0.75rem',
                            fontWeight: 500,
                            cursor: 'pointer',
                            transition: 'all 0.15s ease',
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.backgroundColor = isDark ? 'rgba(255, 255, 255, 0.12)' : '#E2E8F0';
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.backgroundColor = isDark ? 'rgba(255, 255, 255, 0.06)' : '#F1F5F9';
                          }}
                        >
                          <FiUploadCloud size={12} />
                          <span>Upload</span>
                          <input type="file" accept="image/*" onChange={handleFileChange} style={{ display: 'none' }} />
                        </label>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Condo Photos Multi-Group Manager (Boxless) */}
              <AttachmentGroupsManager
                boxless={true}
                formatId={formatId}
                storageScopeId={formatId ? `${formatId}__${boxConfig.id}` : boxConfig.id}
                steps={attachmentSteps}
                onChange={handleAttachmentStepsChange}
                isDark={isDark}
                useCondoImages={useCondoImages}
                onToggleUseCondoImages={(val) => {
                  setUseCondoImages(val);
                  updateSettings({ useCondoImages: val });
                }}
                workflowImageSources={effectiveWorkflowImageSources}
                workflowTextSources={[
                  ...(propertyContext?.rawPostContent !== undefined
                    ? [{ id: 'get-content', title: 'Get Content', subtitle: 'Raw Post', text: propertyContext.rawPostContent }]
                    : []),
                  ...(propertyContext?.upstreamPrompts || [])
                    .filter((p) => p?.id && p.id !== 'ai-box-fb-hero-prompt-default')
                    .map((p) => ({
                      id: p.id,
                      title: p.title,
                      subtitle: p.generatedOutput ? 'Output Ready' : 'Workflow Node',
                      text: p.generatedOutput || p.text || '',
                    })),
                ]}
                propertyImages={propertyContext?.images}
                enhancedImages={availableEnhancedPhotos}
                condoName={resolvedCondoName}
                storageScopeId={boxConfig.id || ''}
              />
            </div>
          </>
        )}
        {/* ── ENHANCE MODE MODULES (When in Enhance mode) ── */}
        {!isHero && (
          <>
            {/* Image(s) to Enhance */}
            <div
              className="ea-fbs-card"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
                padding: '0.875rem 1rem',
                borderRadius: '12px',
                backgroundColor: isDark ? 'rgba(255, 255, 255, 0.03)' : '#FFFFFF',
                border: '1px solid var(--border-color)',
                boxShadow: isDark ? '0 1px 3px rgba(0,0,0,0.2)' : '0 1px 3px rgba(0,0,0,0.05)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
                  <div
                    className="ea-fbs-icon"
                    style={{
                      width: '28px',
                      height: '28px',
                      borderRadius: '7px',
                      backgroundColor: 'rgba(59, 130, 246, 0.12)',
                      color: '#3B82F6',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <FiImage size={14} />
                  </div>
                  <div>
                    <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                      <span className="ea-desktop-only">1. Image(s) to Enhance</span>
                      <span className="ea-mobile-only">1. Images</span>
                    </div>
                    <div className="ea-mobile-hide-hint" style={{ fontSize: '0.625rem', color: 'var(--text-muted)' }}>
                      Target: Tab Group worker photos
                    </div>
                  </div>
                </div>

                <ToggleSwitch
                  checked={showImagesToEnhance}
                  onChange={(val) => {
                    setShowImagesToEnhance(val);
                    updateSettings({ showImagesToEnhance: val });
                  }}
                  size="sm"
                  activeColor="#3B82F6"
                />
              </div>

              <div className="ea-mobile-hide-hint" style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)', lineHeight: 1.35 }}>
                Display photo selection from &ldquo;Get Images&rdquo; or upstream canvas connections.
              </div>
            </div>

            {/* Enhancement Prompt */}
            <div
              className="ea-fbs-card"
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
                padding: '0.875rem 1rem',
                borderRadius: '12px',
                backgroundColor: isDark ? 'rgba(255, 255, 255, 0.03)' : '#FFFFFF',
                border: '1px solid var(--border-color)',
                boxShadow: isDark ? '0 1px 3px rgba(0,0,0,0.2)' : '0 1px 3px rgba(0,0,0,0.05)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
                  <div
                    className="ea-fbs-icon"
                    style={{
                      width: '28px',
                      height: '28px',
                      borderRadius: '7px',
                      backgroundColor: 'rgba(59, 130, 246, 0.12)',
                      color: '#3B82F6',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <FiFileText size={14} />
                  </div>
                  <div>
                    <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                      <span className="ea-desktop-only">2. Enhancement Prompt</span>
                      <span className="ea-mobile-only">2. Prompt</span>
                    </div>
                    <div className="ea-mobile-hide-hint" style={{ fontSize: '0.625rem', color: 'var(--text-muted)' }}>
                      Template preset & instructions
                    </div>
                  </div>
                </div>

                <ToggleSwitch
                  checked={usePromptConfig}
                  onChange={(val) => {
                    setUsePromptConfig(val);
                    setShowEnhancementPrompt(val);
                    updateSettings({ usePromptConfig: val, showEnhancementPrompt: val });
                  }}
                  size="sm"
                  activeColor="#3B82F6"
                />
              </div>

              <div className="ea-mobile-hide-hint" style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)', lineHeight: 1.35 }}>
                Configure enhancement prompt template or custom prompt applied across worker tabs.
              </div>

              {usePromptConfig && (
                <div
                  className="ea-fbs-prompt-inner"
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                    marginTop: '4px',
                    paddingTop: '8px',
                    borderTop: '1px solid var(--border-color)',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div className="ea-fbs-prompt-type-row" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span className="ea-fbs-sublabel" style={{ fontSize: '0.6875rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                        <span className="ea-desktop-only">Prompt Type:</span>
                        <span className="ea-mobile-only">Prompt Type</span>
                      </span>
                      <div className="ea-fbs-seg-track ea-fbs-prompt-seg-track" style={appleTrackStyle}>
                        <button
                          type="button"
                          className={`ea-fbs-seg-btn${promptSourceMode === 'preset' ? ' is-active' : ''}`}
                          onClick={() => {
                            setPromptSourceMode('preset');
                            updateSettings({ promptSourceMode: 'preset' });
                          }}
                          style={getAppleSegmentStyle(promptSourceMode === 'preset')}
                        >
                          <span className="ea-desktop-only">Prompt Template</span>
                          <span className="ea-mobile-only">Template</span>
                        </button>
                        <button
                          type="button"
                          className={`ea-fbs-seg-btn${promptSourceMode === 'upstream_ai' ? ' is-active' : ''}`}
                          onClick={() => {
                            setPromptSourceMode('upstream_ai');
                            updateSettings({
                              promptSourceMode: 'upstream_ai',
                              selectedUpstreamAiId: selectedUpstreamAiId || effectiveUpstreamPrompts[0]?.id,
                            });
                          }}
                          style={getAppleSegmentStyle(promptSourceMode === 'upstream_ai')}
                        >
                          AI Generate
                        </button>
                        <button
                          type="button"
                          className={`ea-fbs-seg-btn${promptSourceMode === 'custom' ? ' is-active' : ''}`}
                          onClick={() => {
                            setPromptSourceMode('custom');
                            updateSettings({ promptSourceMode: 'custom' });
                          }}
                          style={getAppleSegmentStyle(promptSourceMode === 'custom')}
                        >
                          Custom
                        </button>
                      </div>
                    </div>

                    {promptSourceMode === 'preset' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '2px' }}>
                        <span className="ea-fbs-sublabel" style={{ fontSize: '0.625rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                          <span className="ea-desktop-only">Select Prompt Template:</span>
                          <span className="ea-mobile-only">Template</span>
                        </span>
                        <Select
                          isSearchable
                          value={effectivePresetId}
                          placeholder="Select Prompt Template..."
                          onChange={(val) => {
                            setSelectedPresetId(val);
                            const chosen = promptList.find((p) => String(p.id) === val || p.name === val);
                            updateSettings({
                              browserPromptTemplateKey: val,
                              browserPromptTemplateId: chosen?.id,
                              browserPromptText: (chosen as any)?.instructions || chosen?.templateText,
                            });
                          }}
                          options={filteredPresetOptions}
                        />
                      </div>
                    )}

                    {promptSourceMode === 'upstream_ai' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '2px' }}>
                        <span style={{ fontSize: '0.625rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                          Select AI Generator Node (Canvas):
                        </span>
                        <Select
                          value={selectedUpstreamAiId || effectiveUpstreamPrompts[0]?.id}
                          onChange={(val) => {
                            setSelectedUpstreamAiId(val);
                            updateSettings({ selectedUpstreamAiId: val });
                          }}
                          options={effectiveUpstreamPrompts.map((p) => ({
                            label: `🤖 ${p.title} (AI Model)`,
                            value: p.id,
                          }))}
                        />
                      </div>
                    )}

                    {promptSourceMode === 'custom' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '2px' }}>
                        <span style={{ fontSize: '0.625rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                          Custom Instructions:
                        </span>
                        <textarea
                          rows={3}
                          value={customPrompt}
                          onChange={(e) => {
                            setCustomPrompt(e.target.value);
                            updateSettings({ browserCustomPrompt: e.target.value, customPrompt: e.target.value });
                          }}
                          placeholder="Enter custom image enhancement instructions..."
                          style={{
                            width: '100%',
                            padding: '6px 8px',
                            fontSize: '0.6875rem',
                            borderRadius: '6px',
                            border: '1px solid var(--border-color)',
                            backgroundColor: isDark ? 'rgba(0,0,0,0.25)' : '#FFFFFF',
                            color: 'var(--text-primary)',
                            resize: 'vertical',
                          }}
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {/* ── 6. Tab Groups & Pipelines ── */}
        <div className="ea-fbs-card" style={sectionCardStyle}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
              <div className="ea-fbs-icon" style={{ width: '28px', height: '28px', borderRadius: '7px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <FiLayers size={15} style={{ color: '#60A5FA', flexShrink: 0 }} />
              </div>
              <div>
                <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: isDark ? '#ECEEF0' : 'var(--text-primary)' }}>
                  <span className="ea-desktop-only">Tab Groups &amp; Pipelines</span>
                  <span className="ea-mobile-only">Tab Groups</span>
                </div>
                <div className="ea-mobile-hide-hint" style={{ fontSize: '0.6875rem', color: isDark ? '#8B949E' : 'var(--text-muted)' }}>
                  Multi-tab browser group orchestration
                </div>
              </div>
            </div>

            <ToggleSwitch
              checked={showTabGroupsPipelines}
              onChange={(val) => {
                setShowTabGroupsPipelines(val);
                updateSettings({ showTabGroupsPipelines: val });
              }}
              size="sm"
              activeColor="#3B82F6"
            />
          </div>

          <div className="ea-mobile-hide-hint" style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)', lineHeight: 1.35 }}>
            Display multi-pipeline Chrome tab workers and live group execution controls.
          </div>

          {showTabGroupsPipelines && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.625rem', marginTop: '4px' }}>
              {/* Target Group Row */}
              <div
                className="ea-fbs-kv-row"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '4px 0',
                }}
              >
                <span style={{ fontSize: '0.6875rem', color: isDark ? '#7D828A' : 'var(--text-muted)' }}>Target Group</span>
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: isDark ? '#ECEEF0' : 'var(--text-primary)' }}>
                  {boxConfig.browserGroupName || boxConfig.title || 'Enhance IMG'}
                </span>
              </div>

              {/* Worker Tab Mode (Existing Group Tabs vs Fresh New Tabs) */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                <div className="ea-fbs-sublabel" style={{ fontSize: '0.625rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                  <span className="ea-desktop-only">Worker Tabs Source:</span>
                  <span className="ea-mobile-only">Worker Tabs Source</span>
                </div>
                <div className="ea-fbs-seg-track" style={{ ...appleTrackStyle, display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
                  <button
                    type="button"
                    className={`ea-fbs-seg-btn${workerTabMode === 'existing_tabs' && !isOpeningFreshTabs ? ' is-active' : ''}`}
                    onClick={() => {
                      setWorkerTabMode('existing_tabs');
                      updateSettings({ workerTabMode: 'existing_tabs' });
                    }}
                    style={{ ...getAppleSegmentStyle(workerTabMode === 'existing_tabs' && !isOpeningFreshTabs), textAlign: 'center', justifyContent: 'center' }}
                  >
                    <span className="ea-desktop-only">Existing Group Tabs</span>
                    <span className="ea-mobile-only">Saved Tabs</span>
                  </button>

                  <button
                    type="button"
                    className={`ea-fbs-seg-btn${workerTabMode === 'new_tabs' || isOpeningFreshTabs ? ' is-active' : ''}`}
                    disabled={isOpeningFreshTabs}
                    onClick={handleOpenFreshTabs}
                    style={{
                      ...getAppleSegmentStyle(workerTabMode === 'new_tabs' || isOpeningFreshTabs),
                      textAlign: 'center',
                      justifyContent: 'center',
                      opacity: isOpeningFreshTabs ? 0.75 : 1,
                    }}
                  >
                    {isOpeningFreshTabs ? 'Opening...' : (
                      <>
                        <span className="ea-desktop-only">Open Fresh Tabs</span>
                        <span className="ea-mobile-only">Fresh Tabs</span>
                      </>
                    )}
                  </button>
                </div>
                <div className="ea-mobile-hide-hint" style={{ fontSize: '0.5625rem', color: 'var(--text-muted)', paddingLeft: '2px' }}>
                  {workerTabMode === 'existing_tabs'
                    ? 'Uses pre-configured conversation worker URLs.'
                    : 'Opens clean ChatGPT tabs without past chat history, memorizes them, and switches to existing tabs.'}
                </div>
              </div>

              {/* Worker Tab Count Selector (1, 2, 3, 4) */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span className="ea-fbs-sublabel" style={{ fontSize: '0.625rem', fontWeight: 600, color: 'var(--text-muted)' }}>
                    <span className="ea-desktop-only">Parallel Workers:</span>
                    <span className="ea-mobile-only">Parallel Workers</span>
                  </span>
                  <span style={{ fontSize: '0.6875rem', fontWeight: 600, color: isDark ? '#9BA1A8' : '#475569' }}>
                    {isHero && stagingMode === 'direct_tab2'
                      ? '1 Tab Worker (Direct Mode)'
                      : `${workerTabCount} ${workerTabCount === 1 ? 'Tab Worker' : 'Tabs Concurrent'}`}
                  </span>
                </div>

                <div className="ea-fbs-seg-track ea-fbs-workers-track" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '5px' }}>
                  {[1, 2, 3, 4].map((count) => {
                    const effectiveCount = isHero && stagingMode === 'direct_tab2' ? 1 : workerTabCount;
                    const isSelected = effectiveCount === count;
                    const isDisabledForDirect = isHero && stagingMode === 'direct_tab2' && count > 1;
                    return (
                      <button
                        key={count}
                        type="button"
                        className={`ea-fbs-seg-btn${isSelected ? ' is-active' : ''}`}
                        disabled={isDisabledForDirect}
                        onClick={() => {
                          if (isDisabledForDirect) return;
                          setWorkerTabCount(count);
                          if (isHero) {
                            const nextMode = count === 1 ? 'direct_tab2' : 'two_stage_tabs';
                            setStagingMode(nextMode);
                            updateSettings({
                              workerTabCount: count,
                              browserWorkerCount: count,
                              stagingMode: nextMode,
                              skipTab1: count === 1,
                              subtitle: `${count} ${count === 1 ? 'Tab' : 'Tabs'}`,
                            });
                          } else {
                            updateSettings({
                              workerTabCount: count,
                              browserWorkerCount: count,
                              subtitle: `${count} ${count === 1 ? 'Tab' : 'Tabs'}`,
                            });
                          }
                        }}
                        style={{
                          padding: '6px 0',
                          fontSize: '0.72rem',
                          fontWeight: isSelected ? 600 : 500,
                          borderRadius: '6px',
                          cursor: isDisabledForDirect ? 'not-allowed' : 'pointer',
                          opacity: isDisabledForDirect ? 0.4 : 1,
                          transition: 'all 0.15s ease',
                          border: isSelected
                            ? 'none'
                            : (isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid var(--border-color)'),
                          backgroundColor: isSelected
                            ? (isDark ? '#326EE6' : '#0F172A')
                            : (isDark ? 'rgba(0, 0, 0, 0.25)' : '#FFFFFF'),
                          color: isSelected
                            ? '#FFFFFF'
                            : (isDark ? '#8B949E' : 'var(--text-primary)'),
                        }}
                      >
                        {count} {count === 1 ? 'tab' : 'tabs'}
                      </button>
                    );
                  })}
                </div>
                <div className="ea-mobile-hide-hint" style={{ fontSize: '0.625rem', color: isDark ? '#7D828A' : 'var(--text-muted)', paddingLeft: '2px' }}>
                  {isHero && stagingMode === 'direct_tab2'
                    ? 'Direct Mode works in 1 tab: attaches Reference Image (1st) + 3 Condo Photos + Prompt -> Generates & Downloads Image.'
                    : workerTabCount === 1
                      ? '1 photo processed sequentially (safest from rate limits).'
                      : `${workerTabCount} photos processed simultaneously in parallel (${workerTabCount}x speed).`}
                </div>
              </div>

              {/* Session Re-use Toggle */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 0',
                  borderTop: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #F1F5F9',
                }}
              >
                <div>
                  <div style={{ fontSize: '0.75rem', fontWeight: 600, color: isDark ? '#ECEEF0' : 'var(--text-primary)' }}>
                    <span className="ea-desktop-only">Reuse Tabs on Next Run</span>
                    <span className="ea-mobile-only">Reuse Tabs</span>
                  </div>
                  <div className="ea-mobile-hide-hint" style={{ fontSize: '0.625rem', color: isDark ? '#7D828A' : 'var(--text-muted)' }}>
                    Re-running targets previously opened tabs without opening new ones
                  </div>
                </div>

                <ToggleSwitch
                  checked={reuseSessionTabs}
                  onChange={(val) => {
                    setReuseSessionTabs(val);
                    if (val && autoNewChatAndDelete) {
                      setAutoNewChatAndDelete(false);
                      updateSettings({ reuseSessionTabs: true, autoNewChatAndDelete: false });
                    } else {
                      updateSettings({ reuseSessionTabs: val });
                    }
                  }}
                  size="sm"
                  activeColor="#326EE6"
                />
              </div>

              {/* Auto New Chat & Delete After Download Toggle */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  padding: '10px 0',
                  borderTop: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #F1F5F9',
                }}
              >
                <div>
                  <div style={{ fontSize: '0.75rem', fontWeight: 600, color: isDark ? '#ECEEF0' : 'var(--text-primary)' }}>
                    <span className="ea-desktop-only">Auto New Chat &amp; Delete</span>
                    <span className="ea-mobile-only">Auto Reset Chat</span>
                  </div>
                  <div className="ea-mobile-hide-hint" style={{ fontSize: '0.625rem', color: isDark ? '#7D828A' : 'var(--text-muted)' }}>
                    Run in a fresh chat, delete the chat &amp; its files after download completes, then reset to New Chat
                  </div>
                </div>

                <ToggleSwitch
                  checked={autoNewChatAndDelete}
                  onChange={(val) => {
                    setAutoNewChatAndDelete(val);
                    if (val) {
                      setReuseSessionTabs(false);
                      updateSettings({ autoNewChatAndDelete: true, reuseSessionTabs: false });
                    } else {
                      updateSettings({ autoNewChatAndDelete: false });
                    }
                  }}
                  size="sm"
                  activeColor="#EF4444"
                />
              </div>

              {/* ── Memorized Worker Tabs Pipeline Display ── */}
              {reuseSessionTabs && !autoNewChatAndDelete && (
                <div
                  className="ea-fbs-mem-section"
                  style={{
                    paddingTop: '10px',
                    borderTop: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #F1F5F9',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '8px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <FiLayers size={13} style={{ color: isDark ? '#9BA1A8' : '#64748B' }} />
                      <span style={{ fontSize: '0.75rem', fontWeight: 600, color: isDark ? '#ECEEF0' : 'var(--text-primary)' }}>
                        Memorized Worker Tabs
                      </span>
                    </div>
                    <span
                      style={{
                        fontSize: '0.625rem',
                        fontWeight: 600,
                        color: isDark ? '#9BA1A8' : 'var(--text-muted)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                      }}
                    >
                      <span
                        style={{
                          width: '6px',
                          height: '6px',
                          borderRadius: '50%',
                          backgroundColor: memorizedTabs.length > 0 ? '#10B981' : '#7D828A',
                        }}
                      />
                      {memorizedTabs.length > 0 ? `${memorizedTabs.length} Tabs Bound` : 'Awaiting First Run'}
                    </span>
                  </div>

                  <div className="ea-mobile-hide-hint" style={{ fontSize: '0.625rem', color: isDark ? '#7D828A' : 'var(--text-muted)', lineHeight: 1.4 }}>
                    Workflow targets and executes exclusively inside these remembered tab links. When browser reopens, these exact URLs are restored automatically.
                  </div>

                  {/* Tab Link Rows — iOS Inset Grouped Card */}
                  <div
                    className="ea-fbs-mem-list"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      borderRadius: '14px',
                      overflow: 'hidden',
                      backgroundColor: isDark ? 'rgba(118, 118, 128, 0.14)' : 'rgba(118, 118, 128, 0.08)',
                      border: 'none',
                      marginTop: '2px',
                    }}
                  >
                    {Array.from({ length: workerTabCount }).map((_, idx) => {
                      const mem = memorizedTabs[idx];
                      const tabNum = idx + 1;
                      const displayUrl = mem?.url ? mem.url.replace('https://', '') : 'https://chatgpt.com/ (Will memorize upon processing)';
                      const isBound = Boolean(mem?.url);
                      const isLast = idx === workerTabCount - 1;

                      return (
                        <div
                          key={tabNum}
                          className="ea-fbs-mem-row"
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '8px',
                            padding: '9px 12px',
                            backgroundColor: 'transparent',
                            border: 'none',
                            borderBottom: isLast
                              ? 'none'
                              : isDark
                                ? '0.5px solid rgba(255, 255, 255, 0.08)'
                                : '0.5px solid rgba(60, 60, 67, 0.1)',
                            fontSize: '0.72rem',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                            <span
                              className="ea-fbs-mem-idx"
                              style={{
                                fontSize: '0.625rem',
                                fontWeight: 700,
                                fontVariantNumeric: 'tabular-nums',
                                minWidth: '24px',
                                height: '20px',
                                padding: '0 6px',
                                borderRadius: '9999px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                backgroundColor: isBound
                                  ? (isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.07)')
                                  : (isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.04)'),
                                color: isBound ? 'var(--text-primary)' : 'var(--text-muted)',
                                flexShrink: 0,
                              }}
                            >
                              #{tabNum}
                            </span>
                            <span
                              style={{
                                color: isBound ? 'var(--text-primary)' : 'var(--text-muted)',
                                fontWeight: isBound ? 500 : 400,
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                              title={typeof window !== 'undefined' && window.innerWidth <= 768 ? undefined : (mem?.url || 'Awaiting run to memorize tab link')}
                            >
                              <span className="ea-desktop-only">{displayUrl}</span>
                              <span className="ea-mobile-only">{mem?.url ? displayUrl : 'Awaiting next run'}</span>
                            </span>
                          </div>

                          {isBound && (
                            <button
                              type="button"
                              onClick={() => {
                                if (mem?.url) {
                                  navigator.clipboard.writeText(mem.url);
                                  setCopiedTabUrlIndex(tabNum);
                                  setTimeout(() => setCopiedTabUrlIndex(null), 1500);
                                }
                              }}
                              title="Copy chat link"
                              style={{
                                width: '24px',
                                height: '24px',
                                borderRadius: '9999px',
                                background: copiedTabUrlIndex === tabNum
                                  ? 'rgba(48, 209, 88, 0.16)'
                                  : 'transparent',
                                border: 'none',
                                padding: 0,
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                color: copiedTabUrlIndex === tabNum ? '#30D158' : 'var(--text-muted)',
                                flexShrink: 0,
                              }}
                            >
                              {copiedTabUrlIndex === tabNum ? <FiCheck size={12} /> : <FiCopy size={12} />}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Actions: Balanced Apple Pill Row */}
                  <div className="ea-fbs-mem-actions" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginTop: '4px' }}>
                    <button
                      type="button"
                      className="ea-fbs-sync-tabs-btn"
                      disabled={isLoadingMemorizedTabs}
                      onClick={loadLiveMemorizedTabs}
                      style={{
                        height: '28px',
                        padding: '0 12px',
                        borderRadius: '9999px',
                        backgroundColor: isDark ? 'rgba(118, 118, 128, 0.18)' : 'rgba(118, 118, 128, 0.1)',
                        border: 'none',
                        color: 'var(--accent-primary)',
                        fontSize: '0.6875rem',
                        fontWeight: 600,
                        cursor: isLoadingMemorizedTabs ? 'wait' : 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                      }}
                    >
                      <FiRefreshCw size={11} className={isLoadingMemorizedTabs ? 'animate-spin' : ''} />
                      <span>{isLoadingMemorizedTabs ? 'Syncing...' : 'Sync Live Tabs'}</span>
                    </button>

                    {memorizedTabs.length > 0 && (
                      <button
                        type="button"
                        className="ea-fbs-reset-tabs-btn"
                        onClick={async () => {
                          await clearMemorizedTabs(resolvedGroupName, boxConfig.browserProfileKey);
                          setMemorizedTabs([]);
                        }}
                        style={{
                          height: '28px',
                          padding: '0 12px',
                          borderRadius: '9999px',
                          backgroundColor: isDark ? 'rgba(255, 69, 58, 0.14)' : 'rgba(255, 69, 58, 0.1)',
                          border: 'none',
                          color: '#FF453A',
                          fontSize: '0.6875rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                        }}
                      >
                        <FiTrash2 size={11} />
                        <span>Reset Memory</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
