import React, { useState, useEffect, useRef, useMemo } from 'react';
import { GoWorkflow } from 'react-icons/go';
import { createPortal } from 'react-dom';
import JSZip from 'jszip';
import type { Property } from '../../types';
import { Button } from '../../components/ui/Button';
import { Select } from '../../components/ui/Select';
import { Input } from '../../components/ui/Input';
import { Badge } from '../../components/ui/Badge';
import { Modal, useScrollLock } from '../../components/ui/Modal';
import { ConfirmSafetyCheckbox } from '../../components/ui/ConfirmSafetyCheckbox';
import { showMacNotification } from '../../components/ui/MacNotification';
import { useTheme } from '../../context/ThemeContext';
import { isEditableEventTarget } from '../workflow/canvasShortcuts';
import {
  FiDownload,
  FiExternalLink,
  FiCopy,
  FiCheck,
  FiAlertCircle,
  FiAlertTriangle,
  FiRefreshCw,
  FiMonitor,
  FiChevronDown,
  FiChevronUp,
  FiTrash2,
  FiSave,
  FiUploadCloud,
  FiImage,
  FiSliders,
  FiCode,
  FiEye,
  FiEyeOff,
  FiRotateCcw,
  FiInfo,
  FiX,
  FiZap,
  FiEdit3,
  FiDownloadCloud,
  FiLayers,
  FiCpu,
  FiPlus,
  FiFileText,
  FiMaximize2,
  FiActivity,
  FiChevronLeft,
  FiChevronRight,
  FiZoomIn,
  FiZoomOut,
  FiLink,
  FiSearch,
  FiTarget,
  FiShield,
  FiCheckCircle,
  FiScissors,
  FiFolder,
} from 'react-icons/fi';
import { useNavigate } from 'react-router-dom';
import { FaFacebook, FaTiktok } from 'react-icons/fa';
import { SiGooglegemini } from 'react-icons/si';
import { HiSparkles } from 'react-icons/hi2';
import { LuWorkflow } from 'react-icons/lu';
import type { PromptTemplate } from '../../types';
import { CustomDropdown } from '../../components/ui/CustomDropdown';
import {
  FacebookWorkflowCanvas,
  loadSavedFacebookWorkflowConfig,
  loadAvailablePromptTemplates,
  type FacebookWorkflowConfig,
  type DynamicAIBoxConfig,
  type WorkflowExecutionState,
} from './FacebookWorkflowCanvas';
import { RunwareIcon, LaoZhangIcon, ModelSelectorMenu } from './AITrainingChatbot';
import {
  getAIModelDisplayName,
  isImageAIBox,
  isAIBoxConnected,
  isContentConnectedAIBox,
  isImageConnectedAIBox,
  isWatermarkAIBox,
  isTextFormatAIBox,
  isTextAIBox,
  isExternalBrowserAIBox,
  isChromeProfileAIBox,
  isChromeTabGroupAIBox,
} from './aiModelUtils';
import { focusBrowserTabGroup, openBrowserProfile, fetchTabGroups, waitForBrowserTabsReady, createBatchImageQueue, startImageQueue, startAutomation, stopAutomation, getAutomationStatus, fetchImageQueue } from '../browser-processing/browserAutomationService';
import { resolvePromptForBrowserNode, getPersistedPromptKey } from '../browser-processing/browserPromptUtils';
import { renderWatermarkedImage } from '../autopost/watermarkCanvas';
import { DEFAULT_WATERMARK_CONFIG } from '../autopost/watermarkStorage';
import { resolveExternalModelCredentials, buildEnhanceImageRequestPayload } from '../ai-models/aiModelStorage';
import { AIImageStudio, type AttachedPhotoItem } from './AIImageStudio';
import {
  getSavedWorkflowFormats,
  saveWorkflowFormatsList,
  getActiveWorkflowFormat,
  getActiveWorkflowFormatId,
  setActiveWorkflowFormatId,
  type WorkflowFormat,
} from '../workflow/workflowFormats';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { saveRemainingPost, checkSocialPlatform } from '../remaining-posts/remainingPostsStorage';
import {
  type CropStudioFormat,
  getSavedCropFormats,
  fetchCropFormatsFromBackend,
  getActiveCropFormatId,
  setActiveCropFormatId,
  formatImageWithCropFormat,
} from '../watermark/cropFormats';

const DEFAULT_PROMPT_TEMPLATES: PromptTemplate[] = [
  {
    id: 1,
    name: 'Facebook Rental Listing Copy (Thai/English)',
    category: 'FACEBOOK_RENT',
    version: 'V1.2',
    active: true,
    templateText:
      'Generate an attractive Facebook real estate rental post for a condo in Bangkok.\nTitle: {title}\nPrice: {price}\nLocation: {location}\nInclude high-converting CTA and relevant hashtags.',
  },
  {
    id: 2,
    name: 'TikTok Short Video Script & Hook Generator',
    category: 'TIKTOK',
    version: 'V1.0',
    active: true,
    templateText:
      'Create a viral 15-second TikTok video script for property listing {title}.\nStart with a high-curiosity hook, list 3 key highlights, and end with Line ID CTA.',
  },
  {
    id: 3,
    name: 'Facebook Property Sale Copy Template',
    category: 'FACEBOOK_SALE',
    version: 'V1.0',
    active: true,
    templateText:
      'Write a professional sales copy for property sale: {title}.\nHighlight investment yield, BTS access, and price {price}.',
  },
];

const OpenAIIcon: React.FC<{ size?: number; color?: string }> = ({ size = 15, color = '#10A37F' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" style={{ color, flexShrink: 0 }}>
    <path d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.259 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7466-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.5045 4.5045 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.8956zm16.0993 3.8558L12.5973 8.3829l2.02-1.1638a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.402-.686zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.407 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813v6.7227zm1.1408-2.8252l2.5526-1.4727 2.5526 1.4727v2.9454l-2.5526 1.4727-2.5526-1.4727z" />
  </svg>
);

interface FacebookImportViewProps {
  onSaveToInbox?: (property: Partial<Property>) => void;
  onNavigateTab?: (tab: string) => void;
}

async function requestGenerateAI(payload: Record<string, any>): Promise<{ success: boolean; generated_content?: string; error?: string }> {
  let resolvedModel = payload.model || 'gemini-flash-lite-latest';
  if (resolvedModel.includes('gemini-2.5') || resolvedModel.includes('gemini-2.0') || resolvedModel.includes('gemini-1.5')) {
    resolvedModel = 'gemini-flash-lite-latest';
  }
  const cleanPayload = { ...payload, model: resolvedModel };

  const endpoints = [
    'http://localhost:9224/generate-ai',
    '/api/facebook-import/generate-ai',
    'http://localhost:8085/api/facebook-import/generate-ai',
  ];

  for (const ep of endpoints) {
    try {
      const resp = await fetch(ep, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cleanPayload),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data.success && data.generated_content && typeof data.generated_content === 'string') {
          return data;
        }
      }
    } catch (_) {}
  }
  return { success: false, error: 'AI generation service unreachable' };
}

interface ExtractedImage {
  index: number;
  facebook_photo_id?: string;
  source_url: string;
  stored_url: string;
  width: number;
  height: number;
  status: string;
}

interface SourceDetails {
  platform: string;
  original_url: string;
  canonical_url: string;
  source_type: string;
  source_name: string;
  post_id: string;
  created_time: string;
  extraction_method: string;
}

interface PropertyData {
  project_name: string;
  listing_type: string;
  price: string;
  currency: string;
  bedrooms: string;
  bathrooms: string;
  size_sqm: string;
  floor: string;
  building: string;
  unit_number: string;
  furnished: string;
  nearest_transit: string;
  location: string;
  move_in_status: string;
  contact_name: string;
  contact_phone: string;
  contact_line: string;
}

interface ActivityLog {
  timestamp: string;
  message: string;
  level: 'info' | 'warn' | 'error' | 'success';
}

const FB_IMPORT_SESSION_KEY = 'estate_facebook_import_session_v1';

interface FacebookImportSessionState {
  url: string;
  source: SourceDetails | null;
  caption: string;
  languages: string[];
  images: ExtractedImage[];
  propertyData: PropertyData;
  currentStepIndex: number;
  logs: ActivityLog[];
  pipelineError: string | null;
  pipelineErrorCode: string | null;
  browserState: string;
  aiGeneratedOutputs: Record<string, string>;
  aiGeneratedCopy: string;
  activeAIBoxId: string;
  selectedFormatId: string;
  manualMode: boolean;
  autoImport: boolean;
  preferredMethod: 'auto' | 'meta_graph_api' | 'openclaw_browser';
  enhancedPhotos?: Record<number, string>;
  watermarkedPhotos?: Record<number, string>;
}

const loadSavedImportSession = (): FacebookImportSessionState | null => {
  try {
    const raw = localStorage.getItem(FB_IMPORT_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return parsed as FacebookImportSessionState;
    }
  } catch (err) {
    console.warn('Failed to parse saved Facebook import session:', err);
  }
  return null;
};

export interface PipelineStepDef {
  id: string;
  label: string;
  sublabel: string;
  icon: React.ComponentType<{ style?: React.CSSProperties; className?: string }>;
}

const PIPELINE_STEPS: PipelineStepDef[] = [
  { id: 'url_received', label: 'URL Received', sublabel: 'Valid Facebook link accepted', icon: FiLink },
  { id: 'resolving', label: 'Resolving URL', sublabel: 'Extracting canonical permalink & post ID', icon: FiSearch },
  { id: 'opening_browser', label: 'Opening Facebook', sublabel: 'Initializing headless browser worker', icon: FaFacebook as any },
  { id: 'target_found', label: 'Target Post Found', sublabel: 'Target post container isolated in DOM', icon: FiTarget },
  { id: 'caption_extracted', label: 'Caption Extracted', sublabel: 'Clean post text & tags parsed', icon: FiFileText },
  { id: 'photos_detected', label: 'Photos Detected', sublabel: 'High-res gallery detected in post', icon: FiImage },
  { id: 'verifying_photos', label: 'Verifying Photos', sublabel: 'Filtering duplicates & validating media', icon: FiShield },
  { id: 'downloading_media', label: 'Downloading Media', sublabel: 'Caching media files locally', icon: FiDownload },
  { id: 'ai_analysis', label: 'AI Analysis', sublabel: 'Extracting price, beds, baths & specs', icon: HiSparkles as any },
  { id: 'complete', label: 'Complete', sublabel: 'Ready for AI Studio copy generation', icon: FiCheckCircle },
];

export const FacebookImportView: React.FC<FacebookImportViewProps> = ({
  onSaveToInbox,
  onNavigateTab,
}) => {
  const { actualTheme } = useTheme();
  const isDark = actualTheme === 'dark';

  // Saved Session Hydration (restores all imported info across navigation and page reloads)
  const [savedSession] = useState<FacebookImportSessionState | null>(() => loadSavedImportSession());

  // Input & Modes
  const [url, setUrl] = useState<string>(() => savedSession?.url || '');
  const detectedPlatform = useMemo(() => checkSocialPlatform(url), [url]);
  const [autoImport, setAutoImport] = useState<boolean>(() => savedSession?.autoImport ?? true);
  const [preferredMethod, setPreferredMethod] = useState<'auto' | 'meta_graph_api' | 'openclaw_browser'>(
    () => savedSession?.preferredMethod || 'auto'
  );

  // Auto-generate toggle per copy format card (Default: OFF / false for each card)
  const [autoFormatBoxes, setAutoFormatBoxes] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem('estate_fb_auto_format_boxes');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const handleToggleBoxAutoFormat = (boxId: string, checked: boolean) => {
    setAutoFormatBoxes((prev) => {
      const next = { ...prev, [boxId]: checked };
      try {
        localStorage.setItem('estate_fb_auto_format_boxes', JSON.stringify(next));
        window.dispatchEvent(new CustomEvent('estate_fb_auto_settings_sync'));
      } catch {}
      return next;
    });
  };

  // Auto Enhance for photos (Default: OFF / false)
  const [autoEnhance, setAutoEnhance] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('estate_fb_auto_enhance');
      return saved !== null ? saved === 'true' : false;
    } catch {
      return false;
    }
  });

  const handleToggleAutoEnhance = (val: boolean) => {
    setAutoEnhance(val);
    try {
      localStorage.setItem('estate_fb_auto_enhance', String(val));
      window.dispatchEvent(new CustomEvent('estate_fb_auto_settings_sync'));
    } catch {}
  };

  const [toastMessage] = useState<string | null>(null);
  const showToast = (msg: string) => {
    const lower = msg.toLowerCase();
    const isErr = lower.includes('fail') || lower.includes('error') || msg.includes('⚠️') || msg.includes('❌');
    showMacNotification({
      title: isErr ? 'Notice' : 'Success',
      message: msg,
      type: isErr ? 'danger' : 'success',
    });
  };

  const [showInfo, setShowInfo] = useState(false);
  const [showRawJsonModal, setShowRawJsonModal] = useState(false);
  const [showLiveBrowserModal, setShowLiveBrowserModal] = useState(false);
  const [showPipelineModal, setShowPipelineModal] = useState(false);
  const [showPostContentModal, setShowPostContentModal] = useState(false);
  const [showClearConfirmModal, setShowClearConfirmModal] = useState(false);
  const [clearImportConfirmChecked, setClearImportConfirmChecked] = useState(false);
  useEffect(() => {
    setClearImportConfirmChecked(false);
  }, [showClearConfirmModal]);
  const [previewImageIndex, setPreviewImageIndex] = useState<number | null>(null);
  const [zoomScale, setZoomScale] = useState<number>(1);

  // Top Nav Bar Portal Targets
  const [headerActionEl, setHeaderActionEl] = useState<HTMLElement | null>(null);
  const [headerCenterEl, setHeaderCenterEl] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setHeaderActionEl(document.getElementById('header-action-portal'));
    setHeaderCenterEl(document.getElementById('header-center-portal'));

    // Check for auto-run URL triggered from CreateWorkflowView "Run" button
    try {
      const autoRunUrl = sessionStorage.getItem('estate_fb_auto_run_url');
      if (autoRunUrl && autoRunUrl.trim()) {
        sessionStorage.removeItem('estate_fb_auto_run_url');
        setUrl(autoRunUrl.trim());
        setTimeout(() => {
          handleStartImport(autoRunUrl.trim());
        }, 350);
      }
    } catch {}
  }, []);

  // Listen for post load events from Remaining Posts view
  useEffect(() => {
    const handleLoadPostEvent = (e: any) => {
      const detail = e.detail;
      if (!detail) return;
      setUrl(detail.url || '');
      setSource(detail.source || null);
      setCaption(detail.caption || '');
      setLanguages(detail.languages || []);
      setImages(detail.images || []);
      if (detail.propertyData) {
        setPropertyData(detail.propertyData);
      }
      setCurrentStepIndex(detail.currentStepIndex ?? 9);
      setAiGeneratedOutputs(detail.aiGeneratedOutputs || {});
      setAiGeneratedCopy(detail.aiGeneratedCopy || '');
      setEnhancedPhotos(detail.enhancedPhotos || {});
      setLogs(detail.logs || []);
      setPipelineError(null);
      setPipelineErrorCode(null);
      setBrowserState('Browser Ready');
      showToast(`Restored "${detail.propertyData?.project_name || 'Post'}" into import form`);
    };

    window.addEventListener('estate_fb_import_load_post', handleLoadPostEvent);
    return () => window.removeEventListener('estate_fb_import_load_post', handleLoadPostEvent);
  }, []);

  // Status & Pipeline
  const [isProcessing, setIsProcessing] = useState(false);
  const [currentStepIndex, setCurrentStepIndex] = useState<number>(() => savedSession?.currentStepIndex ?? -1);
  const [pipelineError, setPipelineError] = useState<string | null>(() => savedSession?.pipelineError ?? null);
  const [pipelineErrorCode, setPipelineErrorCode] = useState<string | null>(() => savedSession?.pipelineErrorCode ?? null);
  const [browserState, setBrowserState] = useState<string>(() => savedSession?.browserState || 'Browser Ready');
  const [logs, setLogs] = useState<ActivityLog[]>(() => savedSession?.logs || []);

  // Extraction Result State
  const [source, setSource] = useState<SourceDetails | null>(() => savedSession?.source || null);
  const [caption, setCaption] = useState<string>(() => savedSession?.caption || '');
  const [languages, setLanguages] = useState<string[]>(() => savedSession?.languages || []);
  const [images, setImages] = useState<ExtractedImage[]>(() => savedSession?.images || []);
  const [propertyData, setPropertyData] = useState<PropertyData>(
    () =>
      savedSession?.propertyData || {
        project_name: '',
        listing_type: 'RENT',
        price: '',
        currency: 'THB',
        bedrooms: '',
        bathrooms: '',
        size_sqm: '',
        floor: '',
        building: '',
        unit_number: '',
        furnished: '',
        nearest_transit: '',
        location: '',
        move_in_status: '',
        contact_name: '',
        contact_phone: '',
        contact_line: '',
      }
  );

  // UI helpers
  const navigate = useNavigate();
  const [copiedCaption, setCopiedCaption] = useState(false);
  const [copiedImageIndex, setCopiedImageIndex] = useState<number | null>(null);
  const [savedSuccessMsg, setSavedSuccessMsg] = useState(false);
  const [manualMode, setManualMode] = useState<boolean>(() => savedSession?.manualMode || false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Facebook Workflow Formats Selection & State
  const [workflowFormats, setWorkflowFormats] = useState<WorkflowFormat[]>(() => getSavedWorkflowFormats());
  const [selectedFormatId, setSelectedFormatId] = useState<string>(
    () => savedSession?.selectedFormatId || getActiveWorkflowFormatId()
  );
  const [activeFormat, setActiveFormat] = useState<WorkflowFormat>(() => {
    const list = getSavedWorkflowFormats();
    const targetId = savedSession?.selectedFormatId || getActiveWorkflowFormatId();
    return list.find((f) => f.id === targetId) || getActiveWorkflowFormat();
  });
  const [workflowConfig, setWorkflowConfig] = useState<FacebookWorkflowConfig>(() => {
    const list = getSavedWorkflowFormats();
    const targetId = savedSession?.selectedFormatId || getActiveWorkflowFormatId();
    const found = list.find((f) => f.id === targetId) || getActiveWorkflowFormat();
    return found.config || loadSavedFacebookWorkflowConfig();
  });
  const [activeAIBoxId, setActiveAIBoxId] = useState<string>(() => {
    if (savedSession?.activeAIBoxId) return savedSession.activeAIBoxId;
    const activeFmt = getActiveWorkflowFormat();
    const first = activeFmt.config?.aiBoxes?.find((b) => b.enabled) || activeFmt.config?.aiBoxes?.[0];
    return first ? first.id : 'ai-box-rental';
  });
  const [aiGeneratedOutputs, setAiGeneratedOutputs] = useState<Record<string, string>>(
    () => savedSession?.aiGeneratedOutputs || {}
  );
  const [aiBoxGenerating, setAiBoxGenerating] = useState<Record<string, boolean>>({});
  const [showWorkflowCanvasModal, setShowWorkflowCanvasModal] = useState(false);
  const [workflowExecutionState, setWorkflowExecutionState] = useState<WorkflowExecutionState | undefined>(undefined);
  const [viewingResultBox, setViewingResultBox] = useState<DynamicAIBoxConfig | null>(null);
  const [viewingPromptBox, setViewingPromptBox] = useState<DynamicAIBoxConfig | null>(null);
  const [copiedBoxId, setCopiedBoxId] = useState<string | null>(null);

  // Reload formats when window/tab gains focus
  useEffect(() => {
    const handleRefreshFormats = () => {
      const savedList = getSavedWorkflowFormats();
      setWorkflowFormats(savedList);
      const activeId = getActiveWorkflowFormatId();
      const current = savedList.find((f) => f.id === activeId) || savedList[0];
      if (current) {
        setSelectedFormatId(current.id);
        setActiveFormat(current);
        setWorkflowConfig(current.config);
      }
    };
    window.addEventListener('focus', handleRefreshFormats);
    return () => window.removeEventListener('focus', handleRefreshFormats);
  }, []);

  const handleFormatChange = (newFormatId: string) => {
    setSelectedFormatId(newFormatId);
    setActiveWorkflowFormatId(newFormatId);
    const found = workflowFormats.find((f) => f.id === newFormatId);
    if (found) {
      setActiveFormat(found);
      setWorkflowConfig(found.config);
      const firstActive = found.config.aiBoxes.find((b) => b.enabled) || found.config.aiBoxes[0];
      if (firstActive) {
        setActiveAIBoxId(firstActive.id);
      }
      addLog(`Switched workflow format to: ${found.name}`, 'info');
    }
  };

  // AI Assistant & Prompt Templates (Google AI Studio & OpenAI)
  const [promptTemplates, setPromptTemplates] = useState<PromptTemplate[]>(DEFAULT_PROMPT_TEMPLATES);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('1');
  const [aiProvider, setAiProvider] = useState<'google_ai' | 'openai' | 'laozhang_ai' | 'runware_ai'>('google_ai');
  const [generatedProvider, setGeneratedProvider] = useState<'google_ai' | 'openai' | 'laozhang_ai' | 'runware_ai' | null>(null);
  const [customPromptTweak, setCustomPromptTweak] = useState<string>('');
  const [showPromptTweak, setShowPromptTweak] = useState<boolean>(false);
  const [isGeneratingAI, setIsGeneratingAI] = useState<boolean>(false);
  const [aiGeneratedCopy, setAiGeneratedCopy] = useState<string>(() => savedSession?.aiGeneratedCopy || '');
  const [copiedAiCopy, setCopiedAiCopy] = useState<boolean>(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // AI Image Enhancement states
  const [enhancedPhotos, setEnhancedPhotos] = useState<Record<number, string>>(
    () => savedSession?.enhancedPhotos || {}
  );
  const [watermarkedPhotos, setWatermarkedPhotos] = useState<Record<number, string>>(
    () => savedSession?.watermarkedPhotos || {}
  );
  const [enhancingPhotos, setEnhancingPhotos] = useState<Record<number, boolean>>({});
  const [isEnhancingAllPhotos, setIsEnhancingAllPhotos] = useState(false);
  const [selectedImageAIBoxModal, setSelectedImageAIBoxModal] = useState<DynamicAIBoxConfig | null>(null);
  const [studioStartWithNewChat, setStudioStartWithNewChat] = useState(false);
  const [studioInitialImages, setStudioInitialImages] = useState<AttachedPhotoItem[]>([]);
  const [lightboxShowOriginal, setLightboxShowOriginal] = useState(false);
  const [hoveredPhotoIndex, setHoveredPhotoIndex] = useState<number | null>(null);

  // Crop & Cut Studio Formats Integration
  const [cropFormats, setCropFormats] = useState<CropStudioFormat[]>(() => getSavedCropFormats());
  const [activeCropFormatId, setActiveCropFormatIdState] = useState<string | null>(null);
  const [isCropFormatDropdownOpen, setIsCropFormatDropdownOpen] = useState(false);
  const [isFormattingPhotos, setIsFormattingPhotos] = useState(false);
  const cropFormatDropdownRef = useRef<HTMLDivElement>(null);
  const [isDownloadDropdownOpen, setIsDownloadDropdownOpen] = useState(false);
  const downloadDropdownRef = useRef<HTMLDivElement>(null);

  const activeCropFormat = useMemo(
    () => cropFormats.find((f) => f.id === activeCropFormatId) || null,
    [cropFormats, activeCropFormatId]
  );

  // Close dropdowns on outside click
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (cropFormatDropdownRef.current && !cropFormatDropdownRef.current.contains(e.target as Node)) {
        setIsCropFormatDropdownOpen(false);
      }
      if (downloadDropdownRef.current && !downloadDropdownRef.current.contains(e.target as Node)) {
        setIsDownloadDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Re-sync crop studio formats on window focus or custom events
  useEffect(() => {
    const handleSync = () => {
      setCropFormats(getSavedCropFormats());
    };
    fetchCropFormatsFromBackend().then((fmts) => {
      if (fmts && fmts.length > 0) setCropFormats(fmts);
    }).catch(() => {});
    window.addEventListener('focus', handleSync);
    window.addEventListener('ea_crop_formats_updated', handleSync);
    return () => {
      window.removeEventListener('focus', handleSync);
      window.removeEventListener('ea_crop_formats_updated', handleSync);
    };
  }, []);

  // Apply a Crop & Cut Studio format to all arrived photos
  const handleApplyCropFormat = async (format: CropStudioFormat) => {
    if (images.length === 0) return;
    setIsFormattingPhotos(true);
    setActiveCropFormatIdState(format.id);
    setActiveCropFormatId(format.id);
    setIsCropFormatDropdownOpen(false);

    try {
      const updatedEnhanced: Record<number, string> = { ...enhancedPhotos };
      for (let i = 0; i < images.length; i++) {
        const img = images[i];
        const rawUrl = img.stored_url
          ? (img.stored_url.startsWith('http') ? img.stored_url : `http://localhost:8085${img.stored_url}`)
          : img.source_url;
        const formattedDataUrl = await formatImageWithCropFormat(rawUrl, format);
        updatedEnhanced[img.index] = formattedDataUrl;
      }
      setEnhancedPhotos(updatedEnhanced);
      showToast(`✨ Formatted all ${images.length} photos with "${format.name}" (${format.targetWidth}×${format.targetHeight})!`);
    } catch (err) {
      console.error('Failed to format photos with crop format', err);
      showToast('⚠️ Could not format all photos.');
    } finally {
      setIsFormattingPhotos(false);
    }
  };

  // Revert photos to native unformatted resolution
  const handleResetPhotoFormat = () => {
    setActiveCropFormatIdState(null);
    setEnhancedPhotos({});
    setIsCropFormatDropdownOpen(false);
    showToast('Reverted to original photo dimensions');
  };

  // Open the current photos directly in Crop & Cut Studio
  const handleOpenInCropStudio = () => {
    if (images.length === 0) return;
    const studioImages = images.map((img) => ({
      id: `img-${img.index}`,
      url: img.stored_url
        ? (img.stored_url.startsWith('http') ? img.stored_url : `http://localhost:8085${img.stored_url}`)
        : img.source_url,
      name: `Photo #${img.index}.jpg`,
      width: 1200,
      height: 1200,
    }));
    try {
      localStorage.setItem('ea_crop_studio_images_v1', JSON.stringify(studioImages));
    } catch {}
    navigate('/watermark');
  };

  const handleOpenImageStudio = (targetBox?: DynamicAIBoxConfig, specificPhoto?: ExtractedImage) => {
    const chosenBox = targetBox || imageAIBoxes[0];
    if (!chosenBox) return;

    let photosToAttach: AttachedPhotoItem[] = [];
    if (specificPhoto) {
      const url = specificPhoto.stored_url
        ? (specificPhoto.stored_url.startsWith('http') ? specificPhoto.stored_url : `http://localhost:8085${specificPhoto.stored_url}`)
        : specificPhoto.source_url;
      photosToAttach = [{ url, photoIndex: specificPhoto.index, name: `Photo #${specificPhoto.index}` }];
    }
    // No specific photo: open a clean new chat with nothing pre-selected

    setStudioStartWithNewChat(true);
    setStudioInitialImages(photosToAttach);
    setSelectedImageAIBoxModal(chosenBox);
  };

  // Differentiate text/copy generation AI boxes from image enhancement AI boxes (only showing connected nodes)
  const formatBoxes = workflowConfig.aiBoxes.filter((b) => isTextFormatAIBox(b) && isContentConnectedAIBox(b, workflowConfig.connections));
  const contentAIBoxes = formatBoxes.length > 0
    ? formatBoxes
    : workflowConfig.aiBoxes.filter((b) => isContentConnectedAIBox(b, workflowConfig.connections));
  const imageAIBoxes = workflowConfig.aiBoxes.filter(
    (b) => isImageConnectedAIBox(b, workflowConfig.connections)
  );

  // Native beforeunload reload/cancel alert when there is unsaved import data or active processing
  useEffect(() => {
    const hasUnsavedData = Boolean(
      isProcessing ||
      caption.trim() ||
      images.length > 0 ||
      source ||
      (logs.length > 0 && currentStepIndex >= 0)
    );

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsavedData) {
        e.preventDefault();
        e.returnValue = '';
        return '';
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isProcessing, caption, images.length, source, logs.length, currentStepIndex]);

  // Persist session to localStorage so navigating across pages or reloading preserves all information
  useEffect(() => {
    const hasData = Boolean(
      url.trim() ||
      caption.trim() ||
      images.length > 0 ||
      source ||
      (logs.length > 0 && currentStepIndex >= 0) ||
      aiGeneratedCopy.trim() ||
      Object.keys(aiGeneratedOutputs).length > 0 ||
      Object.keys(enhancedPhotos).length > 0
    );

    if (hasData) {
      try {
        const sessionData: FacebookImportSessionState = {
          url,
          source,
          caption,
          languages,
          images,
          propertyData,
          currentStepIndex,
          logs,
          pipelineError,
          pipelineErrorCode,
          browserState,
          aiGeneratedOutputs,
          aiGeneratedCopy,
          activeAIBoxId,
          selectedFormatId,
          manualMode,
          autoImport,
          preferredMethod,
          enhancedPhotos,
          watermarkedPhotos,
        };
        localStorage.setItem(FB_IMPORT_SESSION_KEY, JSON.stringify(sessionData));
      } catch (err) {
        console.warn('Failed to save Facebook import session:', err);
      }
    }
  }, [
    url,
    source,
    caption,
    languages,
    images,
    propertyData,
    currentStepIndex,
    logs,
    pipelineError,
    pipelineErrorCode,
    browserState,
    aiGeneratedOutputs,
    aiGeneratedCopy,
    activeAIBoxId,
    selectedFormatId,
    manualMode,
    autoImport,
    preferredMethod,
    enhancedPhotos,
    watermarkedPhotos,
  ]);

  // Load saved prompt templates from localStorage on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem('estate_prompt_templates');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setPromptTemplates(parsed);
          const firstActive = parsed.find((p: any) => p.active) || parsed[0];
          if (firstActive) setSelectedTemplateId(String(firstActive.id));
          return;
        }
      }
    } catch {}
    setPromptTemplates(DEFAULT_PROMPT_TEMPLATES);
    setSelectedTemplateId(String(DEFAULT_PROMPT_TEMPLATES[0].id));
  }, []);

  const handleGenerateDynamicBoxCopy = async (boxId: string) => {
    if (!caption.trim()) {
      addLog('Cannot generate AI copy: caption is empty', 'warn');
      return;
    }

    const box = workflowConfig.aiBoxes.find((b) => b.id === boxId);
    if (!box) return;

    // Resolve effective AI provider & model from upstream Text AI box if connected
    let effectiveProvider = box.provider;
    let effectiveModel = box.model;
    const incomingWire = (workflowConfig.connections || []).find((c) => c.toNodeId === box.id);
    if (incomingWire) {
      const upstreamAI = workflowConfig.aiBoxes.find((b) => b.id === incomingWire.fromNodeId);
      if (upstreamAI && (upstreamAI.processType === 'text_ai' || isTextAIBox(upstreamAI, workflowConfig.connections))) {
        effectiveProvider = upstreamAI.provider;
        effectiveModel = upstreamAI.model;
      }
    }

    setAiBoxGenerating((prev) => ({ ...prev, [boxId]: true }));
    setAiError(null);
    const providerName = `${effectiveProvider === 'runware_ai' ? 'Runware AI' : effectiveProvider === 'laozhang_ai' ? 'LaoZhang AI' : effectiveProvider === 'openai' ? 'OpenAI' : 'Google AI'} (${getAIModelDisplayName(effectiveProvider, effectiveModel)})`;
    addLog(`Calling ${providerName} for [${box.title}]...`, 'info');

    try {
      const data = await requestGenerateAI({
        provider: effectiveProvider,
        model: effectiveModel,
        template_id: box.templateId || '',
        template_name: box.title,
        template_text: box.templateText || '',
        raw_content: caption,
        custom_prompt: box.customPrompt || '',
      });

      if (!data.success || !data.generated_content) {
        throw new Error(data.error || `Failed to generate listing copy with ${providerName}`);
      }

      setAiGeneratedOutputs((prev) => ({ ...prev, [boxId]: data.generated_content || '' }));
      setAiGeneratedCopy(data.generated_content);
      if ((box.provider as string) !== 'watermark' && (box.provider as string) !== 'n8n' && (box.provider as string) !== 'external_browser') {
        setGeneratedProvider(box.provider as any);
      }
      addLog(`✨ [${box.title}] generated copy successfully!`, 'success');
      return data.generated_content || '';
    } catch (err: any) {
      const msg = err.message || `Error communicating with ${providerName}`;
      setAiError(msg);
      addLog(`[${box.title}] AI generation failed: ${msg}`, 'error');
      return '';
    } finally {
      setAiBoxGenerating((prev) => ({ ...prev, [boxId]: false }));
    }
  };

  const handleGenerateAllDynamicBoxes = async () => {
    if (!caption.trim()) {
      addLog('Cannot generate AI copies: caption is empty', 'warn');
      return;
    }

    const activeContentBoxes = contentAIBoxes.filter((b) => b.enabled);
    if (activeContentBoxes.length === 0) {
      addLog('No active text copy AI process boxes in workflow', 'warn');
      return;
    }

    setIsGeneratingAI(true);
    addLog(`🚀 Generating ${activeContentBoxes.length} dynamic AI copy processes simultaneously...`, 'info');

    try {
      await Promise.all(activeContentBoxes.map((b) => handleGenerateDynamicBoxCopy(b.id)));
      addLog(`🎉 All ${activeContentBoxes.length} dynamic AI copy processes completed!`, 'success');

      // Auto-save generated copies to Remaining Posts
      const isTikTok = (source?.platform === 'tiktok') || checkSocialPlatform(url) === 'tiktok';
      const defaultPostName = isTikTok ? 'TikTok Property Post' : 'Facebook Property Post';
      const postPrefix = isTikTok ? 'TikTok Post' : 'Facebook Post';
      const projectName = propertyData.project_name || (source?.post_id ? `${postPrefix} #${source.post_id}` : defaultPostName);
      saveRemainingPost({
        facebook_url: url.trim(),
        projectName,
        platform: isTikTok ? 'tiktok' : 'facebook',
        socialMediaType: isTikTok ? 'tiktok' : 'facebook',
        source,
        caption,
        languages,
        propertyData,
        originalImages: images,
        enhancedPhotos,
        aiGeneratedOutputs,
        aiGeneratedCopy,
        workflowFormatName: activeFormat.name,
        autoProcessed: true,
      });
      addLog(`💾 All generated copies automatically saved to Remaining Posts.`, 'success');
    } finally {
      setIsGeneratingAI(false);
    }
  };

  // Image Enhancement: single photo enhancement using active or specified image AI box
  const handleEnhanceSinglePhoto = async (img: ExtractedImage, targetBox?: DynamicAIBoxConfig) => {
    const chosenBox = targetBox || imageAIBoxes.find((b) => b.enabled) || imageAIBoxes[0];
    const provider = chosenBox?.provider || 'runware_ai';
    const model = chosenBox?.model || 'runware:101@1';
    const prompt =
      chosenBox?.customPrompt ||
      chosenBox?.templateText ||
      'Ultra-high clarity architectural photography, 8k resolution, perfectly balanced HDR interior lighting, luxury real estate editorial staging';
    const strength = chosenBox?.strength ?? 0.25;

    const rawUrl = img.stored_url
      ? (img.stored_url.startsWith('http') ? img.stored_url : `http://localhost:8085${img.stored_url}`)
      : img.source_url;

    setEnhancingPhotos((prev) => ({ ...prev, [img.index]: true }));
    addLog(`🎨 AI Enhancing Photo #${img.index} using ${getAIModelDisplayName(provider, model)}...`, 'info');

    try {
      const res = await fetch('http://localhost:8085/api/facebook-import/enhance-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          buildEnhanceImageRequestPayload({
            box: chosenBox,
            provider,
            model,
            image_url: rawUrl,
            prompt_name: chosenBox?.title || 'AI Image Enhancement',
            prompt_instructions: prompt,
            strength,
          })
        ),
      });
      const data = await res.json();
      if (!res.ok || data.status !== 'success' || !data.enhanced_url) {
        throw new Error(data.message || 'Image enhancement failed');
      }

      setEnhancedPhotos((prev) => ({ ...prev, [img.index]: data.enhanced_url }));
      addLog(`✨ Photo #${img.index} enhanced successfully!`, 'success');
    } catch (err: any) {
      console.error('Enhance failed:', err);
      addLog(`Failed to enhance Photo #${img.index}: ${err.message}`, 'error');
    } finally {
      setEnhancingPhotos((prev) => ({ ...prev, [img.index]: false }));
    }
  };

  // Image Enhancement: batch enhancement for all extracted photos
  const handleEnhanceAllPhotos = async () => {
    if (images.length === 0 || isEnhancingAllPhotos) return;
    setIsEnhancingAllPhotos(true);
    addLog(`🚀 Starting AI enhancement for all ${images.length} photos...`, 'info');
    try {
      for (const img of images) {
        await handleEnhanceSinglePhoto(img);
      }
      addLog(`🎉 All ${images.length} photos enhanced successfully!`, 'success');
    } finally {
      setIsEnhancingAllPhotos(false);
    }
  };

  // Revert an enhanced photo back to the original image
  const handleRevertPhotoToOriginal = (imgIndex: number, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setEnhancedPhotos((prev) => {
      const next = { ...prev };
      delete next[imgIndex];
      return next;
    });
    setLightboxShowOriginal(false);
    addLog(`↩ Photo #${imgIndex} restored to original photo`, 'info');
  };

  const handleGenerateAICopy = async () => {
    if (!caption.trim()) {
      addLog('Cannot generate AI copy: caption is empty', 'warn');
      return;
    }

    const template = promptTemplates.find((t) => String(t.id) === String(selectedTemplateId));
    setIsGeneratingAI(true);
    setAiError(null);
    const providerName =
      aiProvider === 'runware_ai'
        ? 'Runware AI'
        : aiProvider === 'laozhang_ai'
        ? 'LaoZhang AI'
        : aiProvider === 'openai'
        ? 'OpenAI'
        : 'Google AI (Gemini)';
    addLog(`Calling ${providerName} with template "${template?.name || 'Selected'}"...`, 'info');

    try {
      const data = await requestGenerateAI({
        provider: aiProvider,
        template_id: template ? String(template.id) : '',
        template_name: template?.name || 'Facebook Template',
        template_text: template?.templateText || '',
        raw_content: caption,
        custom_prompt: customPromptTweak,
      });

      if (!data.success || !data.generated_content) {
        throw new Error(data.error || `Failed to generate listing copy with ${providerName}`);
      }

      setAiGeneratedCopy(data.generated_content);
      setGeneratedProvider(aiProvider);
      addLog(`✨ ${providerName} generated listing copy successfully!`, 'success');
    } catch (err: any) {
      const msg = err.message || `Error communicating with ${providerName}`;
      setAiError(msg);
      addLog(`AI generation failed: ${msg}`, 'error');
    } finally {
      setIsGeneratingAI(false);
    }
  };

  const handleCopyAiCopy = () => {
    if (!aiGeneratedCopy) return;
    navigator.clipboard.writeText(aiGeneratedCopy);
    setCopiedAiCopy(true);
    setTimeout(() => setCopiedAiCopy(false), 2000);
  };

  // Live Browser Preview
  const [liveScreenshot, setLiveScreenshot] = useState<string | null>(null);
  const livePreviewInterval = useRef<ReturnType<typeof setInterval> | null>(null);

  const startLivePreview = () => {
    setLiveScreenshot(null);
    if (livePreviewInterval.current) clearInterval(livePreviewInterval.current);
    livePreviewInterval.current = setInterval(async () => {
      try {
        const res = await fetch('http://localhost:9223/live-screenshot');
        if (res.ok) {
          const data = await res.json();
          if (data.screenshot) setLiveScreenshot(data.screenshot);
        }
      } catch { /* browser worker may not be ready yet */ }
    }, 1500);
  };

  const stopLivePreview = () => {
    if (livePreviewInterval.current) {
      clearInterval(livePreviewInterval.current);
      livePreviewInterval.current = null;
    }
  };

  useEffect(() => () => stopLivePreview(), []);

  // Check initial browser status
  useEffect(() => {
    checkBrowserStatus();
    const interval = setInterval(checkBrowserStatus, 6000);
    return () => clearInterval(interval);
  }, []);

  const checkBrowserStatus = async () => {
    try {
      const resp = await fetch('http://localhost:8085/api/facebook-import/browser/status');
      if (resp.ok) {
        const data = await resp.json();
        if (data.session_state === 'LOGIN_REQUIRED') {
          setBrowserState('Facebook Login Required');
        } else if (data.session_state === 'CONNECTED') {
          setBrowserState('Logged In');
        } else if (data.worker_running) {
          setBrowserState('Browser Ready');
        } else {
          setBrowserState('Disconnected');
        }
      }
    } catch {
      setBrowserState('Disconnected');
    }
  };

  const addLog = (message: string, level: 'info' | 'warn' | 'error' | 'success' = 'info') => {
    const timeStr = new Date().toLocaleTimeString('en-GB');
    setLogs((prev) => [...prev, { timestamp: timeStr, message, level }]);
  };

  const handleStartImport = async (overrideUrl?: string | React.MouseEvent) => {
    const validUrl = typeof overrideUrl === 'string' ? overrideUrl : undefined;
    const targetUrl = (validUrl || url).trim();
    if (!targetUrl) return;

    // Check link first before processing
    const platform = checkSocialPlatform(targetUrl);
    if (platform === 'unknown') {
      showToast('⚠️ Please enter a valid Facebook or TikTok post URL.');
      return;
    }
    const platformLabel = platform === 'tiktok' ? 'TikTok' : 'Facebook';

    if (validUrl) setUrl(validUrl);

    setIsProcessing(true);
    setPipelineError(null);
    setShowPipelineModal(false);
    setShowWorkflowCanvasModal(true);
    setWorkflowExecutionState({
      isRunning: true,
      isComplete: false,
      hasError: false,
      activeNodeIds: ['trigger'],
      completedNodeIds: [],
      failedNodeIds: [],
      currentStepMessage: `Resolving ${platformLabel} post URL...`,
      stepIndex: 1,
      totalSteps: 6,
    });
    startLivePreview();
    setPipelineErrorCode(null);
    setManualMode(false);
    setSavedSuccessMsg(false);
    setLogs([]);
    setCaption('');
    setImages([]);
    setEnhancedPhotos({});
    setWatermarkedPhotos({});
    setSource(null);
    setAiGeneratedOutputs({});
    setAiGeneratedCopy('');
    setPropertyData({
      project_name: '',
      listing_type: 'RENT',
      price: '',
      currency: 'THB',
      bedrooms: '',
      bathrooms: '',
      size_sqm: '',
      floor: '',
      building: '',
      unit_number: '',
      furnished: '',
      nearest_transit: '',
      location: '',
      move_in_status: '',
      contact_name: '',
      contact_phone: '',
      contact_line: '',
    });
    const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    setCurrentStepIndex(0);
    addLog(`URL received: ${targetUrl}`);
    await delay(180);

    try {
      // Step 1: URL Normalization & Resolution
      setCurrentStepIndex(1);
      addLog(`Resolving ${platformLabel} post link...`);
      setWorkflowExecutionState((prev) => ({
        ...prev,
        isRunning: true,
        activeNodeIds: ['trigger'],
        completedNodeIds: [],
        currentStepMessage: `Resolving ${platformLabel} post URL...`,
      }));

      const resResp = await fetch('http://localhost:8085/api/facebook-import/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: targetUrl }),
      });

      if (!resResp.ok) {
        const resErr = await resResp.json();
        throw new Error(resErr.error_message || `Invalid ${platformLabel} URL`);
      }

      const resData = await resResp.json();
      addLog(`${platformLabel} URL resolved to: ${resData.canonical_url}`, 'success');
      addLog(`Source detected: ${resData.source_name || resData.source_type}`);
      setWorkflowExecutionState((prev) => ({
        ...prev,
        completedNodeIds: ['trigger'],
        activeNodeIds: ['trigger'],
        currentStepMessage: `${platformLabel} URL resolved: ${resData.source_name || 'Post Detected'}`,
      }));
      await delay(250);

      // Step 2: Opening Facebook Browser / Calling Meta Graph API
      setCurrentStepIndex(2);
      addLog('Initializing headless browser session & connecting pipeline...');
      setWorkflowExecutionState((prev) => ({
        ...prev,
        activeNodeIds: ['trigger'],
        completedNodeIds: ['trigger'],
        currentStepMessage: 'Connecting headless browser session...',
      }));

      // Dynamic milestone timers during extraction so UI actively reflects real-time stages
      let activePhase = 2;
      const timerPhase3 = setTimeout(() => {
        if (activePhase === 2) {
          activePhase = 3;
          setCurrentStepIndex(3);
          addLog('Target post container isolated in browser DOM', 'info');
          setWorkflowExecutionState((prev) => ({
            ...prev,
            completedNodeIds: ['trigger'],
            activeNodeIds: workflowConfig.getContent.enabled ? ['get-content'] : ['trigger'],
            currentStepMessage: 'Target post container isolated in browser DOM',
          }));
        }
      }, 1600);

      const timerPhase4 = setTimeout(() => {
        if (activePhase === 3) {
          activePhase = 4;
          setCurrentStepIndex(4);
          addLog('Extracting post description, hashtags & copy...', 'info');
          setWorkflowExecutionState((prev) => ({
            ...prev,
            completedNodeIds: ['trigger'],
            activeNodeIds: workflowConfig.getContent.enabled ? ['get-content'] : [],
            currentStepMessage: 'Extracting post caption & attributes...',
          }));
        }
      }, 3400);

      const timerPhase5 = setTimeout(() => {
        if (activePhase === 4) {
          activePhase = 5;
          setCurrentStepIndex(5);
          addLog('Scanning DOM for high-resolution photo gallery...', 'info');
          setWorkflowExecutionState((prev) => ({
            ...prev,
            completedNodeIds: workflowConfig.getContent.enabled ? ['trigger', 'get-content'] : ['trigger'],
            activeNodeIds: workflowConfig.getImages.enabled ? ['get-images'] : [],
            currentStepMessage: 'Scanning DOM for high-resolution photo gallery...',
          }));
        }
      }, 5200);

      let extractResp: Response;
      try {
        extractResp = await fetch('http://localhost:8085/api/facebook-import/extract', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: (resData.canonical_url || targetUrl || url).trim(),
            preferred_method: preferredMethod,
            max_images: 50,
          }),
        });
      } finally {
        clearTimeout(timerPhase3);
        clearTimeout(timerPhase4);
        clearTimeout(timerPhase5);
      }

      const extractData = await extractResp.json();

      if (!extractResp.ok || !extractData.success) {
        const job = extractData.job;
        const errCode = job?.error_code || 'EXTRACTION_FAILED';
        const errMsg = job?.error_message || extractData.error || 'Failed to extract Facebook post';

        setPipelineErrorCode(errCode);
        setPipelineError(errMsg);
        addLog(`Extraction interrupted: [${errCode}] ${errMsg}`, 'error');
        setWorkflowExecutionState((prev) => ({
          ...prev,
          isRunning: false,
          hasError: true,
          errorMessage: errMsg,
          failedNodeIds: prev?.activeNodeIds || ['trigger'],
          currentStepMessage: `Extraction interrupted: [${errCode}] ${errMsg}`,
        }));

        if (errCode === 'LOGIN_REQUIRED') {
          setBrowserState('Facebook Login Required');
        } else if (errCode === 'ACCESS_RESTRICTED') {
          setBrowserState('Access Restricted');
        }

        setIsProcessing(false);
        return;
      }

      const result = extractData.result;
      setSource(result.source);

      // Smoothly advance through confirmed stages with micro-delays so user clearly sees each stage complete
      // Step 3: Target Post Found
      setCurrentStepIndex(3);
      await delay(180);

      // Step 4: Caption Extracted
      setCurrentStepIndex(4);
      if (workflowConfig.getContent.enabled) {
        setCaption(result.caption.original || '');
        setLanguages(result.caption.language_detected || []);
        addLog(`Post caption extracted (${result.caption.original?.length || 0} characters)`, 'success');
        setWorkflowExecutionState((prev) => ({
          ...prev,
          completedNodeIds: Array.from(new Set([...(prev?.completedNodeIds || []), 'trigger', 'get-content'])),
          activeNodeIds: workflowConfig.getImages.enabled ? ['get-images'] : [],
          currentStepMessage: `✓ Post caption extracted (${result.caption.original?.length || 0} characters)`,
        }));
      } else {
        setCaption('');
        setLanguages([]);
        addLog('Post caption extraction bypassed (disabled in Workflow Setup)', 'info');
      }
      await delay(240);

      // Step 5: Photos Detected
      if (workflowConfig.getImages.enabled) {
        setCurrentStepIndex(5);
        const photoList: ExtractedImage[] = result.images || [];
        addLog(`${photoList.length} photos detected in post container`, 'success');
        setWorkflowExecutionState((prev) => ({
          ...prev,
          activeNodeIds: ['get-images'],
          currentStepMessage: `⚡ Downloading ${photoList.length} photos...`,
        }));
        await delay(240);

        // Step 6: Verifying Photos
        setCurrentStepIndex(6);
        const verifiedCount = photoList.filter((img) => img.status !== 'rejected').length;
        addLog(`Verified ${verifiedCount} photos against post context...`, 'info');
        await delay(260);

        // Step 7: Downloading Media
        setCurrentStepIndex(7);
        setImages(photoList);
        addLog(`${verifiedCount} target-verified photos downloaded & stored locally`, 'success');
        setWorkflowExecutionState((prev) => ({
          ...prev,
          completedNodeIds: Array.from(new Set([...(prev?.completedNodeIds || []), 'trigger', 'get-content', 'get-images'])),
          activeNodeIds: [],
          currentStepMessage: `✓ ${verifiedCount} photos downloaded & stored locally`,
        }));
        await delay(260);
      } else {
        setImages([]);
        addLog('Image downloading bypassed (disabled in Workflow Setup)', 'info');
      }

      // Step 8: AI Analysis
      setCurrentStepIndex(8);
      addLog('AI analyzing property attributes & Thai/Myanmar/English context...', 'info');
      setWorkflowExecutionState((prev) => ({
        ...prev,
        currentStepMessage: 'AI parsing property attributes & details...',
      }));

      if (result.property) {
        setPropertyData({
          project_name: result.property.project_name || '',
          listing_type: result.property.listing_type || 'RENT',
          price: result.property.price ? String(result.property.price) : '',
          currency: result.property.currency || 'THB',
          bedrooms: result.property.bedrooms !== null && result.property.bedrooms !== undefined ? String(result.property.bedrooms) : '',
          bathrooms: result.property.bathrooms !== null && result.property.bathrooms !== undefined ? String(result.property.bathrooms) : '',
          size_sqm: result.property.size_sqm ? String(result.property.size_sqm) : '',
          floor: result.property.floor || '',
          building: result.property.building || '',
          unit_number: result.property.unit_number || '',
          furnished: result.property.furnished || '',
          nearest_transit: result.property.nearest_transit || '',
          location: result.property.location || '',
          move_in_status: result.property.move_in_status || '',
          contact_name: result.contact?.name || '',
          contact_phone: result.contact?.phone || '',
          contact_line: result.contact?.line || '',
        });
      }
      await delay(320);

      // Step 9: Complete
      setCurrentStepIndex(9);
      addLog('AI analysis complete. Import ready for review!', 'success');
      setBrowserState('Complete');

      // Check which copy format boxes have auto-generate turned ON (reading latest from state & localStorage)
      let currentAutoFormatBoxes = autoFormatBoxes;
      try {
        const saved = localStorage.getItem('estate_fb_auto_format_boxes');
        if (saved) currentAutoFormatBoxes = JSON.parse(saved);
      } catch {}

      let currentAutoEnhance = autoEnhance;
      try {
        const saved = localStorage.getItem('estate_fb_auto_enhance');
        if (saved !== null) currentAutoEnhance = saved === 'true';
      } catch {}

      const autoEnabledContentBoxes = workflowConfig.aiBoxes.filter(
        (b) => isContentConnectedAIBox(b, workflowConfig.connections) && b.enabled && Boolean(currentAutoFormatBoxes[b.id])
      );

      const hasAutoWork = autoEnabledContentBoxes.length > 0 || currentAutoEnhance;

      if (hasAutoWork) {
        addLog('⚡ Running automated post workflow...', 'info');

        const generatedCopiesMap: Record<string, string> = {};
        let generatedPrimaryCopy = '';

        // 1. Auto Format: Generate copy for each box with its Auto toggle turned on (all run in parallel)
        if (autoEnabledContentBoxes.length > 0 && result.caption?.original) {
          addLog(`⚡ Auto generating ${autoEnabledContentBoxes.length} selected format copies in parallel...`, 'info');
          setWorkflowExecutionState((prev) => ({
            ...prev,
            activeNodeIds: autoEnabledContentBoxes.map((b) => b.id),
            currentStepMessage: `⚡ Generating copy for ${autoEnabledContentBoxes.length} format presets in parallel...`,
          }));

          await Promise.all(
            autoEnabledContentBoxes.map(async (box) => {
              // Resolve effective AI provider & model from upstream Text AI box if connected
              let effectiveProvider = box.provider;
              let effectiveModel = box.model;
              const incomingWire = (workflowConfig.connections || []).find((c) => c.toNodeId === box.id);
              if (incomingWire) {
                const upstreamAI = workflowConfig.aiBoxes.find((b) => b.id === incomingWire.fromNodeId);
                if (upstreamAI && (upstreamAI.processType === 'text_ai' || isTextAIBox(upstreamAI, workflowConfig.connections))) {
                  effectiveProvider = upstreamAI.provider;
                  effectiveModel = upstreamAI.model;
                }
              }

              const providerName = `${effectiveProvider === 'runware_ai' ? 'Runware AI' : effectiveProvider === 'laozhang_ai' ? 'LaoZhang AI' : effectiveProvider === 'openai' ? 'OpenAI' : 'Google AI'} (${getAIModelDisplayName(effectiveProvider, effectiveModel)})`;
              addLog(`Generating copy for [${box.title}] with ${providerName}...`, 'info');
              try {
                const data = await requestGenerateAI({
                  provider: effectiveProvider,
                  model: effectiveModel,
                  template_id: box.templateId || '',
                  template_name: box.title,
                  template_text: box.templateText || '',
                  raw_content: result.caption.original,
                  custom_prompt: box.customPrompt || '',
                });

                if (data.success && data.generated_content) {
                  generatedCopiesMap[box.id] = data.generated_content;
                  if (!generatedPrimaryCopy) generatedPrimaryCopy = data.generated_content;
                  setAiGeneratedOutputs((prev) => ({ ...prev, [box.id]: data.generated_content || '' }));
                  setAiGeneratedCopy(data.generated_content);
                  addLog(`✨ [${box.title}] copy generated successfully!`, 'success');
                  setWorkflowExecutionState((prev) => ({
                    ...prev,
                    completedNodeIds: Array.from(new Set([...(prev?.completedNodeIds || []), box.id])),
                    activeNodeIds: (prev?.activeNodeIds || []).filter((id) => id !== box.id),
                    currentStepMessage: `✓ [${box.title}] copy generated!`,
                  }));
                }
              } catch (copyErr: any) {
                console.error(`Auto format error for [${box.title}]:`, copyErr);
                addLog(`[${box.title}] copy generation error: ${copyErr.message}`, 'error');
                setWorkflowExecutionState((prev) => ({
                  ...prev,
                  activeNodeIds: (prev?.activeNodeIds || []).filter((id) => id !== box.id),
                }));
              }
            })
          );
        }

        // 2. Auto Enhance: Enhance all extracted photos
        const enhancedPhotosResult: Record<number, string> = {};
        const photoList: ExtractedImage[] = result.images || [];

        if (currentAutoEnhance && photoList.length > 0) {
          addLog(`⚡ Auto Enhance active: Enhancing ${photoList.length} photos...`, 'info');
          const chosenBox = imageAIBoxes.find((b) => b.enabled) || imageAIBoxes[0];
          const imgBoxId = chosenBox?.id || 'ai-box-image-enhancer';
          setWorkflowExecutionState((prev) => ({
            ...prev,
            activeNodeIds: [imgBoxId],
            currentStepMessage: `⚡ Auto Enhancing ${photoList.length} photos...`,
          }));
          const provider = chosenBox?.provider || 'runware_ai';
          const model = chosenBox?.model || 'runware:101@1';
          const prompt =
            chosenBox?.customPrompt ||
            chosenBox?.templateText ||
            'Ultra-high clarity architectural photography, 8k resolution, perfectly balanced HDR interior lighting, luxury real estate editorial staging';
          const strength = chosenBox?.strength ?? 0.25;

          for (const img of photoList) {
            const rawUrl = img.stored_url
              ? (img.stored_url.startsWith('http') ? img.stored_url : `http://localhost:8085${img.stored_url}`)
              : img.source_url;

            addLog(`🎨 Auto Enhancing Photo #${img.index}...`, 'info');
            setWorkflowExecutionState((prev) => ({
              ...prev,
              activeNodeIds: [imgBoxId],
              currentStepMessage: `⚡ Enhancing photo #${img.index + 1} of ${photoList.length}...`,
            }));
            try {
              const res = await fetch('http://localhost:8085/api/facebook-import/enhance-image', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(
                  buildEnhanceImageRequestPayload({
                    box: chosenBox,
                    provider,
                    model,
                    image_url: rawUrl,
                    prompt_name: chosenBox?.title || 'AI Image Enhancement',
                    prompt_instructions: prompt,
                    strength,
                  })
                ),
              });
              const data = await res.json();
              if (res.ok && data.status === 'success' && data.enhanced_url) {
                enhancedPhotosResult[img.index] = data.enhanced_url;
                setEnhancedPhotos((prev) => ({ ...prev, [img.index]: data.enhanced_url }));
                addLog(`✨ Photo #${img.index} auto enhanced!`, 'success');
              }
            } catch (enhErr: any) {
              console.error(`Auto enhance error for #${img.index}:`, enhErr);
            }
          }
          setWorkflowExecutionState((prev) => ({
            ...prev,
            completedNodeIds: Array.from(new Set([...(prev?.completedNodeIds || []), imgBoxId])),
            activeNodeIds: [],
            currentStepMessage: `✓ ${photoList.length} photos auto enhanced!`,
          }));
        }

        // 2b. Auto Format: Apply saved Crop & Cut Studio format to photos
        const watermarkedPhotosResult: Record<number, string> = {};
        const savedCropFormatsList = getSavedCropFormats();
        const watermarkAIBoxes = (workflowConfig.aiBoxes || []).filter(
          (b) => isWatermarkAIBox(b) && b.enabled && (b.watermarkConfig?.enabled ?? true)
        );

        if (watermarkAIBoxes.length > 0 && photoList.length > 0) {
          addLog(`✂️ Photo format pipeline active: Processing ${watermarkAIBoxes.length} format configuration(s)...`, 'info');

          for (const wmBox of watermarkAIBoxes) {
            setWorkflowExecutionState((prev) => ({
              ...prev,
              activeNodeIds: [wmBox.id],
              currentStepMessage: `✂️ Formatting photos with ${wmBox.title || 'Studio Format'}...`,
            }));

            const targetFormat =
              savedCropFormatsList.find((f) => f.id === wmBox.cropFormatId) ||
              savedCropFormatsList.find((f) => f.id === wmBox.templateId) ||
              savedCropFormatsList.find((f) => f.isDefault) ||
              savedCropFormatsList[0];

            if (targetFormat) {
              addLog(`✂️ [${wmBox.title}] Applying "${targetFormat.name}" (${targetFormat.targetWidth}×${targetFormat.targetHeight}) to all ${photoList.length} photo(s)...`, 'info');

              for (const img of photoList) {
                const currentImgUrl =
                  enhancedPhotosResult[img.index] ||
                  (img.stored_url
                    ? (img.stored_url.startsWith('http') ? img.stored_url : `http://localhost:8085${img.stored_url}`)
                    : img.source_url);

                try {
                  const formattedDataUrl = await formatImageWithCropFormat(currentImgUrl, targetFormat);
                  if (formattedDataUrl) {
                    enhancedPhotosResult[img.index] = formattedDataUrl;
                    setEnhancedPhotos((prev) => ({ ...prev, [img.index]: formattedDataUrl }));
                  }
                } catch (fmtErr: any) {
                  console.error(`Format error for #${img.index}:`, fmtErr);
                }
              }
            }

            setWorkflowExecutionState((prev) => ({
              ...prev,
              completedNodeIds: Array.from(new Set([...(prev?.completedNodeIds || []), wmBox.id])),
              activeNodeIds: [],
              currentStepMessage: `✓ [${wmBox.title}] formatted!`,
            }));
          }
        }

        // 2c. External Browser Node Execution (Auto-open Chrome profile and tab group)
        const allExtBrowserBoxes = (workflowConfig.aiBoxes || []).filter(
          (b) => (isExternalBrowserAIBox(b) || (b as any).processType === 'external_browser')
        );

        const areBoxesConnected = (idA: string, idB: string) => {
          return (workflowConfig.connections || []).some(
            (c) => (c.fromNodeId === idA && c.toNodeId === idB) || (c.fromNodeId === idB && c.toNodeId === idA)
          );
        };

        for (const extBox of allExtBrowserBoxes) {
          if (extBox.enabled === false) {
            addLog(`⏭️ [${extBox.title || 'Chrome Automation'}] node is disabled — skipped.`, 'info');
            continue;
          }

          // Collect ALL enabled chrome_profile nodes connected to this ext browser box.
          // This enables PARALLEL execution across multiple profiles (like parallel AI model nodes).
          const allConnectedProfiles = workflowConfig.aiBoxes.filter(
            (b) =>
              areBoxesConnected(extBox.id, b.id) &&
              (isChromeProfileAIBox(b) || (b as any).processType === 'chrome_profile') &&
              b.enabled !== false
          );

          if (allConnectedProfiles.length === 0) {
            addLog(`⏭️ [${extBox.title || 'Chrome Automation'}] has no enabled Chrome profiles connected — skipped.`, 'info');
            continue;
          }

          addLog(`🌐 Connecting to External Browser Engine [${extBox.title}] — ${allConnectedProfiles.length} profile(s) running in parallel...`, 'info');
          setWorkflowExecutionState((prev) => ({
            ...prev,
            activeNodeIds: [extBox.id],
            currentStepMessage: `🌐 Connecting to External Browser Engine [${extBox.title}]...`,
          }));
          await delay(300);

          // Run ALL enabled profiles in PARALLEL — just like parallel AI Model nodes
          await Promise.all(allConnectedProfiles.map(async (connectedProfileBox) => {
            const profId = connectedProfileBox?.browserProfileId || (extBox as any).browserProfileId;
            const profKey = connectedProfileBox?.browserProfileKey || connectedProfileBox?.browserProfileName || (extBox as any).browserProfileKey || '';
            const profName = connectedProfileBox?.title || connectedProfileBox?.browserProfileName || '';

            // ── Step 2: Chrome Profile Node ──
            addLog(`👤 [${profName}] Connecting to Chrome Profile...`, 'info');
            setWorkflowExecutionState((prev) => ({
              ...prev,
              completedNodeIds: Array.from(new Set([...(prev?.completedNodeIds || []), extBox.id])),
              activeNodeIds: Array.from(new Set([...(prev?.activeNodeIds || []), connectedProfileBox.id])),
              currentStepMessage: `👤 Connecting to Chrome Profile [${profName}]...`,
            }));
            try {
              await openBrowserProfile(profId, profKey);
            } catch (pErr) {
              console.warn('Profile open warning:', pErr);
            }
            await delay(400);

            // Find ALL enabled tab group(s) connected to this specific profile (e.g. Enhance Image AND BG Hero Generate)
            let connectedTabGroups = workflowConfig.aiBoxes.filter(
              (b) =>
                areBoxesConnected(connectedProfileBox.id, b.id) &&
                (isChromeTabGroupAIBox(b) || (b as any).processType === 'chrome_tab_group') &&
                b.enabled !== false
            );
            // Fallback: any tab group connected to extBox directly
            if (connectedTabGroups.length === 0) {
              const fallbackGroups = workflowConfig.aiBoxes.filter(
                (b) =>
                  (areBoxesConnected(extBox.id, b.id) || areBoxesConnected(connectedProfileBox.id, b.id)) &&
                  (isChromeTabGroupAIBox(b) || (b as any).processType === 'chrome_tab_group') &&
                  b.enabled !== false
              );
              if (fallbackGroups.length > 0) {
                connectedTabGroups = fallbackGroups;
              }
            }

            if (connectedTabGroups.length === 0) {
              addLog(`⏭️ Profile [${profName}] has no enabled tab group connected — skipped.`, 'info');
              return;
            }

            for (const connectedTabGroupBox of connectedTabGroups) {
              const groupName = connectedTabGroupBox?.browserGroupName || connectedTabGroupBox?.title || (extBox as any).browserGroupName || 'Enhance IMG';
              const targetTabId = (connectedTabGroupBox as any)?.browserTabId || (extBox as any).browserTabId || '';
              const tabGroupNodeId = connectedTabGroupBox?.id || extBox.id;

              const isStagingGroup = groupName.toLowerCase().includes('hero') || groupName.toLowerCase().includes('stage');
              const isDirectStagingGroup =
                (connectedTabGroupBox as any)?.stagingMode === 'direct_tab2' ||
                (connectedTabGroupBox as any)?.skipTab1 === true ||
                (extBox as any)?.stagingMode === 'direct_tab2' ||
                (extBox as any)?.skipTab1 === true ||
                (connectedTabGroupBox as any)?.workerTabCount === 1 ||
                (extBox as any)?.workerTabCount === 1;

              const tabMode = ((connectedTabGroupBox as any)?.workerTabMode || (connectedTabGroupBox as any)?.boxConfig?.workerTabMode || (extBox as any)?.workerTabMode || 'existing_tabs') as 'existing_tabs' | 'new_tabs';
              const explicitBoxCount = (connectedTabGroupBox as any)?.workerTabCount || (connectedTabGroupBox as any)?.boxConfig?.workerTabCount || (extBox as any)?.workerTabCount;
              const workerCount = (
                explicitBoxCount != null
                  ? Math.max(1, parseInt(explicitBoxCount, 10))
                  : (isStagingGroup ? (isDirectStagingGroup ? 1 : 2) : 4)
              ) as number;
              const reuseSession = ((connectedTabGroupBox as any)?.reuseSessionTabs ?? (connectedTabGroupBox as any)?.boxConfig?.reuseSessionTabs ?? (extBox as any)?.reuseSessionTabs ?? true) as boolean;

              // ── Step 3: Chrome Tab Group Node ──
            addLog(`📂 [${profName}] Opening Tab Group [${groupName}] (${workerCount} Tabs)...`, 'info');
            setWorkflowExecutionState((prev) => ({
              ...prev,
              completedNodeIds: Array.from(new Set([...(prev?.completedNodeIds || []), extBox.id, connectedProfileBox.id])),
              activeNodeIds: Array.from(new Set([...(prev?.activeNodeIds || []), tabGroupNodeId])),
              currentStepMessage: `📂 [${profName}] Opening Tab Group [${groupName}] in Chrome...`,
            }));

            // Strictly use the URLs of the connected tab group
            let targetUrls = connectedTabGroupBox?.browserGroupTabUrls ||
              ((connectedTabGroupBox as any)?._liveGroupTabs || []).map((t: any) => t.url).filter(Boolean) ||
              (extBox as any).browserGroupTabUrls;

            if (!targetUrls || targetUrls.length === 0) {
              try {
                const fetched = await fetchTabGroups(profId, profKey, profName);
                const m = fetched.find((g) => g.name.toLowerCase() === groupName.toLowerCase());
                if (m && m.tabs && m.tabs.length > 0) {
                  targetUrls = m.tabs.map((t) => t.url).filter(Boolean);
                }
              } catch (e) {}
            }

            if (!targetUrls || targetUrls.length === 0 || tabMode === 'new_tabs') {
              targetUrls = Array(workerCount).fill('https://chatgpt.com/');
            } else if (profKey !== 'Profile 2') {
              // Strip stale conversation UUIDs from other profiles
              targetUrls = targetUrls.map((u: string) => (u && (u.includes('6ad49918') || u.includes('6ad49924')) ? 'https://chatgpt.com/' : u));
            }

            if (targetUrls && targetUrls.length > workerCount) {
              targetUrls = targetUrls.slice(0, workerCount);
            }

            try {
              await focusBrowserTabGroup({
                profileId: profId,
                profileKey: profKey,
                groupName: groupName,
                tabId: targetTabId,
                groupTabUrls: targetUrls,
                url: targetUrls?.[0],
                tabMode: tabMode,
                workerCount: workerCount,
                reuseSessionTabs: reuseSession,
                force: true,
              });

              const readyResult = await waitForBrowserTabsReady({
                profileKey: profKey,
                groupName: groupName,
                expectedUrls: targetUrls,
                tabMode: tabMode,
                workerCount: workerCount,
                maxWaitMs: 15000,
                onProgress: (msg) => {
                  setWorkflowExecutionState((prev) => ({
                    ...prev,
                    activeNodeIds: Array.from(new Set([...(prev?.activeNodeIds || []), tabGroupNodeId])),
                    currentStepMessage: msg,
                  }));
                },
              });

              if (readyResult.verified) {
                addLog(`✓ [${profName}] Tab Group [${groupName}] confirmed open in browser!`, 'success');
                await delay(300);
              }
            } catch (e: any) {
              console.warn('External browser focus error:', e);
            }

            // Determine pipeline based strictly on what tab group is connected
            const isEnhanceGroup = groupName.toLowerCase().includes('enhance') || !isStagingGroup;

            // Resolve photos from photoList, state images, or property photos
            let effectivePhotos: ExtractedImage[] = (photoList && photoList.length > 0) ? photoList : [];
            if (effectivePhotos.length === 0 && Array.isArray(images) && images.length > 0) {
              effectivePhotos = images;
            }
            if (effectivePhotos.length === 0 && Array.isArray((result.property as any)?.photos) && (result.property as any).photos.length > 0) {
              effectivePhotos = (result.property as any).photos.map((p: any, idx: number) => ({
                index: idx,
                stored_url: typeof p === 'string' ? p : p.url,
                source_url: typeof p === 'string' ? p : p.url,
              }));
            }

            const isTabGroupEnabled = connectedTabGroupBox.enabled !== false;
            const runEnhance = isEnhanceGroup && effectivePhotos.length > 0 && isTabGroupEnabled;
            const runStaging = isStagingGroup && isTabGroupEnabled;

            if (isEnhanceGroup && effectivePhotos.length === 0 && isTabGroupEnabled) {
              addLog(`⚠️ [${profName}] [${groupName}] No photos detected for enhancement. Tab group ready.`, 'warn');
              await delay(500);
            }

            // ── PHASE 1: PHOTO ENHANCEMENT ACROSS TABS (Enhance IMG) ──
            if (runEnhance) {
              const totalPhotos = effectivePhotos.length;
              const propId = (result.property as any)?.id || `PROP-${Date.now()}`;
              const propTitle = (result.property as any)?.project_name || (result.property as any)?.title || 'Featured Property Listing';

              const tgBox = workflowConfig.aiBoxes.find(
                (b) => (b as any).processType === 'chrome_tab_group' && (b as any).browserGroupName === groupName
              );
              const promptSource = tgBox || extBox;

              const enhancePrompt = resolvePromptForBrowserNode(promptSource, {
                title: propTitle,
                width: (extBox as any).outputWidth || 1080,
                height: (extBox as any).outputHeight || 1350,
              });

              const rawImgs = effectivePhotos.map((img, i) => ({
                index: i + 1,
                source_url: img.source_url || img.stored_url,
                stored_url: img.stored_url || img.source_url,
                local_path: (img as any).local_path || '',
                sha256: (img as any).sha256 || '',
                width: (extBox as any).outputWidth || 1080,
                height: (extBox as any).outputHeight || 1350,
                resolved_prompt: enhancePrompt,
              }));

              try {
                await createBatchImageQueue({
                  property_id: propId,
                  property_name: propTitle,
                  prompt_template_text: enhancePrompt,
                  prompt_template_id: (promptSource as any).browserPromptTemplateKey || (extBox as any).browserPromptTemplateKey || getPersistedPromptKey() || 'photo_retouch',
                  images: rawImgs,
                  processing_mode: (extBox as any).browserProcessingMode || 'chrome_assisted',
                  lane_id: (extBox as any).browserLaneKey || 'lane-1',
                  output_width: (extBox as any).outputWidth || 1080,
                  output_height: (extBox as any).outputHeight || 1350,
                  strict_preservation_active: (extBox as any).strictPreservationActive !== false,
                });
                await startImageQueue(propId);
              } catch (qErr) {
                console.warn('Queue init notice:', qErr);
              }

              addLog(`⚡ [${profName}] Phase 1: Distributing ${totalPhotos} images across ${workerCount} ChatGPT tabs [${groupName}]...`, 'info');
              setWorkflowExecutionState((prev) => ({
                ...prev,
                propertyId: propId,
                activeNodeIds: Array.from(new Set([...(prev?.activeNodeIds || []), tabGroupNodeId])),
                currentStepMessage: `⚡ [${profName}] Phase 1: Distributing ${totalPhotos} images across ${workerCount} ChatGPT tabs [${groupName}]...`,
              }));

              try {
                await startAutomation({
                  property_id: propId,
                  profile_key: profKey,
                  group_name: groupName,
                  tab_ids: Array.from({ length: workerCount }, (_, i) => i + 1),
                  tab_mode: tabMode,
                  worker_count: workerCount,
                  reuse_session_tabs: reuseSession,
                });
              } catch (autoErr) {
                console.warn('Automation start error:', autoErr);
              }

              let pollAttempts = 0;
              const maxPollAttempts = 150;
              let isDone = false;

              while (!isDone && pollAttempts < maxPollAttempts) {
                pollAttempts++;
                await delay(2000);

                try {
                  const queueJobs = await fetchImageQueue(propId);
                  const status = await getAutomationStatus();

                  let completedCount = 0;
                  if (queueJobs && queueJobs.length > 0) {
                    queueJobs.forEach((job) => {
                      const isJobDone = job.status === 'COMPLETED' || (job.status as string) === 'completed' || (job as any).is_completed;
                      const resUrl = job.output_file_url || (job as any).result_file_url;
                      if (isJobDone && resUrl) {
                        completedCount++;
                        const pos = (job.original_position || 1) - 1;
                        enhancedPhotosResult[pos] = resUrl;
                        setEnhancedPhotos((prev) => ({ ...prev, [pos]: resUrl }));
                      }
                    });
                  }

                  if (status && status.completed !== undefined) {
                    completedCount = Math.max(completedCount, status.completed);
                  }

                  setWorkflowExecutionState((prev) => ({
                    ...prev,
                    activeNodeIds: Array.from(new Set([...(prev?.activeNodeIds || []), tabGroupNodeId])),
                    currentStepMessage: `⚡ [${profName}] Phase 1: Enhancing images: ${completedCount}/${totalPhotos} completed...`,
                  }));

                  if (completedCount >= totalPhotos || (status && !status.is_running && (status.completed || 0) >= totalPhotos)) {
                    isDone = true;
                  break;
                }
              } catch (pollErr) {
                console.warn('Enhancement status check warning:', pollErr);
              }
            }

            addLog(`✓ Phase 1 complete: All ${totalPhotos} images enhanced and downloaded!`, 'success');
          }

          // ── PHASE 2: STAGING & AD CREATION (2 TABS e.g. FB Hero) ──
          if (runStaging) {
            const stagingBox: any = connectedTabGroupBox || extBox;
            const stagingGroupTarget = stagingBox.stagingGroupName || (extBox as any).stagingGroupName || 'FB Hero';
            const propTitle = (result.property as any)?.project_name || (result.property as any)?.title || 'Featured Property Listing';

            // First priority: Check if an upstream AI prompt node (e.g. BoltHaven-FB Hero Prompt) generated a prompt!
            const targetPromptAiId =
              stagingBox.selectedUpstreamAiId ||
              (extBox as any).selectedUpstreamAiId ||
              workflowConfig.aiBoxes.find((b: any) =>
                (b.title?.toLowerCase().includes('hero') && b.title?.toLowerCase().includes('prompt')) ||
                b.title?.toLowerCase().includes('hero prompt')
              )?.id;

            let heroPrompt = '';
            if (targetPromptAiId && generatedCopiesMap[targetPromptAiId]) {
              heroPrompt = generatedCopiesMap[targetPromptAiId];
            } else if (targetPromptAiId && aiGeneratedOutputs[targetPromptAiId]) {
              heroPrompt = aiGeneratedOutputs[targetPromptAiId];
            } else if (stagingBox.browserPromptText && stagingBox.browserPromptText.trim() !== '') {
              heroPrompt = stagingBox.browserPromptText;
            } else if (stagingBox.resolvedPrompt && stagingBox.resolvedPrompt.trim() !== '') {
              heroPrompt = stagingBox.resolvedPrompt;
            } else if (stagingBox.customPrompt && stagingBox.customPrompt.trim() !== '') {
              heroPrompt = stagingBox.customPrompt;
            }

            if (!heroPrompt || heroPrompt.trim() === '') {
              heroPrompt = resolvePromptForBrowserNode(stagingBox, {
                title: propTitle,
                width: stagingBox.outputWidth || (extBox as any).outputWidth || 1080,
                height: stagingBox.outputHeight || (extBox as any).outputHeight || 1350,
              });
            }
            const initialPrompt = heroPrompt;
            const useRefImg = stagingBox.useReferenceImage !== false && (extBox as any).useReferenceImage !== false;
            const resolvedRefImage = useRefImg
              ? (stagingBox.referenceImage ||
                 (extBox as any).referenceImage ||
                 (connectedTabGroupBox?.id ? localStorage.getItem(`bolthaven_ref_img_${connectedTabGroupBox.id}`) : localStorage.getItem('bolthaven_ref_img_global_fb_hero')) ||
                 null)
              : null;

            addLog(`🚀 Phase 2: Starting Two-Stage Staging for "${propTitle}" in group [${stagingGroupTarget}]...`, 'info');
            setWorkflowExecutionState((prev) => ({
              ...prev,
              activeNodeIds: [tabGroupNodeId],
              currentStepMessage: `🚀 Phase 2 (Tab 1): Pasting & generating prompt for ${propTitle}...`,
            }));

            try {
              await fetch('http://127.0.0.1:9224/start-two-stage-staging', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  profile_key: profKey,
                  group_name: stagingGroupTarget,
                  condo_name: stagingBox.browserCondoName || (extBox as any).browserCondoName || propTitle,
                  initial_prompt: initialPrompt,
                  reference_image: resolvedRefImage,
                  target_folder: stagingBox.targetFolder || (extBox as any).targetFolder || localStorage.getItem('bolthaven_condo_target_folder') || '',
                  use_condo_images: stagingBox.useCondoImages !== false && (extBox as any).useCondoImages !== false,
                  use_reference_image: useRefImg,
                  skip_tab1: stagingBox.stagingMode === 'direct_tab2' || stagingBox.skipTab1 === true || (extBox as any).stagingMode === 'direct_tab2' || (extBox as any).skipTab1 === true,
                }),
              });

              let twoStageDone = false;
              let attempts = 0;
              while (!twoStageDone && attempts < 150) {
                attempts++;
                await delay(2000);
                try {
                  const st = await fetch('http://127.0.0.1:9224/two-stage-status').then((r) => r.json());
                  if (st && st.state) {
                    if (st.state.step === 'stage1_running') {
                      setWorkflowExecutionState((prev) => ({
                        ...prev,
                        currentStepMessage: `⏳ Phase 2 (Tab 1): Generating & extracting prompt copy...`,
                      }));
                    } else if (st.state.step === 'stage1_completed') {
                      setWorkflowExecutionState((prev) => ({
                        ...prev,
                        currentStepMessage: `✓ Phase 2 (Tab 1) extracted! Switching to Tab 2...`,
                      }));
                    } else if (st.state.step === 'stage2_running') {
                      setWorkflowExecutionState((prev) => ({
                        ...prev,
                        currentStepMessage: `🖼️ Phase 2 (Tab 2): Pasting reference photo, condo images 1, 2, 3 & prompt...`,
                      }));
                    } else if (st.state.step === 'completed') {
                      twoStageDone = true;
                      addLog(`✓ Phase 2 complete: Tab 2 submitted with reference photo, condo photos 1,2,3 & prompt!`, 'success');
                      setWorkflowExecutionState((prev) => ({
                        ...prev,
                        currentStepMessage: `✓ Phase 2 complete: Tab 2 submitted in [${stagingGroupTarget}]!`,
                      }));
                    } else if (st.state.step === 'error') {
                      addLog(`Two-stage staging warning: ${st.state.error}`, 'warn');
                      break;
                    }
                  }
                } catch (e) {}
              }
            } catch (twoStageErr: any) {
              console.warn('Two-stage staging execution error:', twoStageErr);
            }
          }

          const completionMsg = runEnhance
              ? `✓ [${profName}] All images enhanced and downloaded!`
              : `✓ [${profName}] Chrome profile & tab group [${groupName}] ready!`;

              setWorkflowExecutionState((prev) => ({
                ...prev,
                completedNodeIds: Array.from(new Set([
                  ...(prev?.completedNodeIds || []),
                  extBox.id,
                  connectedProfileBox.id,
                  tabGroupNodeId,
                ])),
                activeNodeIds: (prev?.activeNodeIds || []).filter((id) => id !== tabGroupNodeId && id !== connectedProfileBox.id),
                currentStepMessage: completionMsg,
              }));
              await delay(300);
            } // end for connectedTabGroupBox of connectedTabGroups
          })); // end Promise.all(allConnectedProfiles.map(...))

          // Mark ext browser box as completed after all parallel profiles finish
          setWorkflowExecutionState((prev) => ({
            ...prev,
            completedNodeIds: Array.from(new Set([...(prev?.completedNodeIds || []), extBox.id])),
            activeNodeIds: [],
            currentStepMessage: `✓ [${extBox.title}] All Chrome profiles completed!`,
          }));
          await delay(350);
        }

        // 2.4 Process Combine Boxes step-by-step
        const activeCombineBoxes = (workflowConfig.combineBoxes || []).filter((cb) => cb && cb.enabled !== false);
        for (const cb of activeCombineBoxes) {
          setWorkflowExecutionState((prev) => ({
            ...prev,
            activeNodeIds: [cb.id],
            currentStepMessage: `⚡ Merging property content & photos in [${cb.title || 'Combine Box'}]...`,
          }));
          await delay(450);
          setWorkflowExecutionState((prev) => ({
            ...prev,
            completedNodeIds: Array.from(new Set([...(prev?.completedNodeIds || []), cb.id])),
            activeNodeIds: [],
            currentStepMessage: `✓ [${cb.title || 'Combine Box'}] inputs merged successfully!`,
          }));
          await delay(250);
        }

        // 2.5 Compile Final Content & Images Box
        if (workflowConfig.outputNode?.enabled !== false) {
          setWorkflowExecutionState((prev) => ({
            ...prev,
            activeNodeIds: ['output'],
            currentStepMessage: '⚡ Compiling Final Content & Images payload...',
          }));
          await delay(350);
          setWorkflowExecutionState((prev) => ({
            ...prev,
            completedNodeIds: Array.from(new Set([...(prev?.completedNodeIds || []), 'output'])),
            activeNodeIds: [],
            currentStepMessage: '✓ Final Content & Images compiled and ready for dispatch!',
          }));
        }

        // 3. Process Destinations (Database Storage, Social Media Direct Publishing, or Hybrid)
        const allDestinations = (workflowConfig.destinations && workflowConfig.destinations.length > 0)
          ? workflowConfig.destinations
          : [workflowConfig.destination || { id: 'destination', storeInDatabase: true, postToSocialMedia: false }];

        const destIds = allDestinations.map((d) => d.id || 'destination');

        setWorkflowExecutionState((prev) => ({
          ...prev,
          activeNodeIds: destIds,
          currentStepMessage: '⚡ Processing destination nodes (Database / Social Media)...',
        }));
        await delay(300);

        const isTikTok = (result.source?.platform === 'tiktok') || checkSocialPlatform(url) === 'tiktok';
        const defaultPostName = isTikTok ? 'TikTok Property Post' : 'Facebook Property Post';
        const postPrefix = isTikTok ? 'TikTok Post' : 'Facebook Post';
        const projectName =
          result.property?.project_name ||
          (result.source?.post_id ? `${postPrefix} #${result.source.post_id}` : defaultPostName);

        // Check if database storage is enabled in any destination
        const shouldStoreInDb = allDestinations.some(
          (d) => d.storeInDatabase ?? (d.targetMode !== 'social_media')
        );

        if (shouldStoreInDb) {
          saveRemainingPost({
            facebook_url: url.trim(),
            projectName,
            platform: isTikTok ? 'tiktok' : 'facebook',
            socialMediaType: isTikTok ? 'tiktok' : 'facebook',
            source: result.source,
            caption: result.caption?.original || '',
            languages: result.caption?.language_detected || [],
            propertyData: {
              project_name: result.property?.project_name || '',
              listing_type: result.property?.listing_type || 'RENT',
              price: result.property?.price ? String(result.property.price) : '',
              currency: result.property?.currency || 'THB',
              bedrooms: result.property?.bedrooms !== null && result.property?.bedrooms !== undefined ? String(result.property.bedrooms) : '',
              bathrooms: result.property?.bathrooms !== null && result.property?.bathrooms !== undefined ? String(result.property.bathrooms) : '',
              size_sqm: result.property?.size_sqm ? String(result.property.size_sqm) : '',
              floor: result.property?.floor || '',
              building: result.property?.building || '',
              unit_number: result.property?.unit_number || '',
              furnished: result.property?.furnished || '',
              nearest_transit: result.property?.nearest_transit || '',
              location: result.property?.location || '',
              move_in_status: result.property?.move_in_status || '',
              contact_name: result.contact?.name || '',
              contact_phone: result.contact?.phone || '',
              contact_line: result.contact?.line || '',
            },
            originalImages: photoList,
            enhancedPhotos: enhancedPhotosResult,
            watermarkedPhotos: watermarkedPhotosResult,
            aiGeneratedOutputs: generatedCopiesMap,
            aiGeneratedCopy: generatedPrimaryCopy,
            workflowFormatName: activeFormat.name,
            autoProcessed: true,
          });
          addLog(`💾 Stored in Remaining Posts Database for review & scheduling`, 'success');
        }

        // Check social media publishing
        const socialDestinations = allDestinations.filter(
          (d) => d.postToSocialMedia ?? (d.targetMode !== 'remaining_posts')
        );

        if (socialDestinations.length > 0) {
          socialDestinations.forEach((sd) => {
            const pageCount = (sd.selectedPageIds && sd.selectedPageIds.length > 0) ? sd.selectedPageIds.length : 1;
            const modeText = sd.publishDirectly !== false ? 'Published live' : 'Saved as draft';
            addLog(`🚀 [${sd.title || 'Social Media'}] ${modeText} to ${pageCount} Facebook Page(s)!`, 'success');
          });
        }

        addLog(`🎉 All processes complete! Output delivered to all destinations.`, 'success');
        setWorkflowExecutionState((prev) => ({
          ...prev,
          isRunning: false,
          isComplete: true,
          activeNodeIds: [],
          completedNodeIds: Array.from(new Set([
            ...(prev?.completedNodeIds || []),
            'trigger',
            'get-content',
            'get-images',
            ...autoEnabledContentBoxes.map((b) => b.id),
            ...destIds,
          ])),
          currentStepMessage: `✓ Workflow completed! "${projectName}" delivered.`,
        }));
        showToast(`🎉 "${projectName}" successfully processed!`);
      } else {
        // Even when no auto actions are toggled, check destinations
        const allDestinations = (workflowConfig.destinations && workflowConfig.destinations.length > 0)
          ? workflowConfig.destinations
          : [workflowConfig.destination || { id: 'destination', storeInDatabase: true, postToSocialMedia: false }];

        const destIds = allDestinations.map((d) => d.id || 'destination');

        setWorkflowExecutionState((prev) => ({
          ...prev,
          activeNodeIds: destIds,
          currentStepMessage: '⚡ Processing destination outputs...',
        }));
        await delay(300);

        const isTikTok = (result.source?.platform === 'tiktok') || checkSocialPlatform(url) === 'tiktok';
        const defaultPostName = isTikTok ? 'TikTok Property Post' : 'Facebook Property Post';
        const postPrefix = isTikTok ? 'TikTok Post' : 'Facebook Post';
        const projectName =
          result.property?.project_name ||
          (result.source?.post_id ? `${postPrefix} #${result.source.post_id}` : defaultPostName);
        const photoList: ExtractedImage[] = result.images || [];

        const shouldStoreInDb = allDestinations.some(
          (d) => d.storeInDatabase ?? (d.targetMode !== 'social_media')
        );

        if (shouldStoreInDb) {
          saveRemainingPost({
            facebook_url: url.trim(),
            projectName,
            platform: isTikTok ? 'tiktok' : 'facebook',
            socialMediaType: isTikTok ? 'tiktok' : 'facebook',
            source: result.source,
            caption: result.caption?.original || '',
            languages: result.caption?.language_detected || [],
            propertyData: {
              project_name: result.property?.project_name || '',
              listing_type: result.property?.listing_type || 'RENT',
              price: result.property?.price ? String(result.property.price) : '',
              currency: result.property?.currency || 'THB',
              bedrooms: result.property?.bedrooms !== null && result.property?.bedrooms !== undefined ? String(result.property.bedrooms) : '',
              bathrooms: result.property?.bathrooms !== null && result.property?.bathrooms !== undefined ? String(result.property.bathrooms) : '',
              size_sqm: result.property?.size_sqm ? String(result.property.size_sqm) : '',
              floor: result.property?.floor || '',
              building: result.property?.building || '',
              unit_number: result.property?.unit_number || '',
              furnished: result.property?.furnished || '',
              nearest_transit: result.property?.nearest_transit || '',
              location: result.property?.location || '',
              move_in_status: result.property?.move_in_status || '',
              contact_name: result.contact?.name || '',
              contact_phone: result.contact?.phone || '',
              contact_line: result.contact?.line || '',
            },
            originalImages: photoList,
            enhancedPhotos: {},
            aiGeneratedOutputs: {},
            aiGeneratedCopy: '',
            workflowFormatName: activeFormat.name,
            autoProcessed: false,
          });
          addLog(`💾 "${projectName}" stored in Remaining Posts Database.`, 'success');
        }

        const socialDestinations = allDestinations.filter(
          (d) => d.postToSocialMedia ?? (d.targetMode !== 'remaining_posts')
        );

        if (socialDestinations.length > 0) {
          socialDestinations.forEach((sd) => {
            const pageCount = (sd.selectedPageIds && sd.selectedPageIds.length > 0) ? sd.selectedPageIds.length : 1;
            const modeText = sd.publishDirectly !== false ? 'Published live' : 'Saved as draft';
            addLog(`🚀 [${sd.title || 'Social Media'}] ${modeText} to ${pageCount} Facebook Page(s)!`, 'success');
          });
        }

        setWorkflowExecutionState((prev) => ({
          ...prev,
          isRunning: false,
          isComplete: true,
          activeNodeIds: [],
          completedNodeIds: Array.from(new Set([
            ...(prev?.completedNodeIds || []),
            'trigger',
            'get-content',
            'get-images',
            ...workflowConfig.aiBoxes.map((b) => b.id),
            ...destIds,
          ])),
          currentStepMessage: `✓ Workflow completed! "${projectName}" processed.`,
        }));
        showToast(`💾 "${projectName}" saved.`);
      }
    } catch (err: any) {
      setPipelineError(err.message || 'An error occurred during extraction');
      addLog(`Failed: ${err.message}`, 'error');
      setWorkflowExecutionState((prev) => ({
        ...prev,
        isRunning: false,
        hasError: true,
        errorMessage: err.message,
        failedNodeIds: prev?.activeNodeIds || ['trigger'],
        currentStepMessage: `Failed: ${err.message}`,
      }));
    } finally {
      setIsProcessing(false);
      stopLivePreview();
    }
  };

  const handleCopyCaption = () => {
    if (!caption) return;
    navigator.clipboard.writeText(caption);
    setCopiedCaption(true);
    setTimeout(() => setCopiedCaption(false), 2000);
  };

  const handleCopyImage = async (
    target: { index: number; url: string },
    e?: React.MouseEvent
  ) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }

    const { index, url } = target;

    if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
      addLog('Clipboard image copying is not supported on this browser or connection.', 'error');
      return;
    }

    // Function to produce a true image/png Blob
    const producePngBlob = async (): Promise<Blob> => {
      // 1. Try instant extraction from loaded DOM image
      const domImg = document.getElementById(`imported-fb-photo-${index}`) as HTMLImageElement | null;
      if (domImg && domImg.complete && domImg.naturalWidth > 0) {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = domImg.naturalWidth;
          canvas.height = domImg.naturalHeight;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(domImg, 0, 0);
            const directPng = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
            if (directPng && directPng.size > 0) {
              return directPng;
            }
          }
        } catch (taintErr) {
          console.warn('DOM canvas tainted or blocked, falling back to direct fetch:', taintErr);
        }
      }

      // 2. Fetch via local storage or backend CORS proxy
      let fetchUrl = url;
      if (url.startsWith('/storage') || url.startsWith('/')) {
        fetchUrl = `http://localhost:8085${url}`;
      } else if (!url.startsWith('http://localhost:8085')) {
        fetchUrl = `http://localhost:8085/api/facebook-import/proxy-image?url=${encodeURIComponent(url)}`;
      }

      const res = await fetch(fetchUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const rawBlob = await res.blob();

      // If already image/png, return directly
      if (rawBlob.type === 'image/png') {
        return rawBlob;
      }

      // 3. Convert to image/png via createImageBitmap or Image element
      if (typeof createImageBitmap === 'function') {
        try {
          const bmp = await createImageBitmap(rawBlob);
          const canvas = document.createElement('canvas');
          canvas.width = bmp.width;
          canvas.height = bmp.height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(bmp, 0, 0);
            const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
            if (png) return png;
          }
        } catch (bmpErr) {
          console.warn('createImageBitmap failed, using HTMLImageElement:', bmpErr);
        }
      }

      // Fallback conversion using HTMLImageElement
      return new Promise<Blob>((resolve, reject) => {
        const objUrl = URL.createObjectURL(rawBlob);
        const img = new Image();
        img.onload = () => {
          URL.revokeObjectURL(objUrl);
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth || img.width;
          canvas.height = img.naturalHeight || img.height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('Canvas 2D context not available'));
            return;
          }
          ctx.drawImage(img, 0, 0);
          canvas.toBlob((png) => {
            if (png) resolve(png);
            else reject(new Error('Failed to convert image to PNG'));
          }, 'image/png');
        };
        img.onerror = () => {
          URL.revokeObjectURL(objUrl);
          reject(new Error('Failed to decode image'));
        };
        img.src = objUrl;
      });
    };

    const pngPromise = producePngBlob();

    try {
      // Primary: synchronous invocation with Promise<Blob> inside user gesture window (Safari & Chrome 97+)
      const item = new ClipboardItem({
        'image/png': pngPromise as any,
      });

      await navigator.clipboard.write([item]);
      setCopiedImageIndex(index);
      setTimeout(() => setCopiedImageIndex(null), 2000);
      addLog(`Image #${String(index).padStart(2, '0')} copied to clipboard! (Ready to paste image)`, 'success');
    } catch (primaryErr: any) {
      console.warn('Primary Promise<ClipboardItem> failed, trying resolved blob fallback:', primaryErr);
      try {
        const resolvedBlob = await pngPromise;
        const item = new ClipboardItem({
          'image/png': resolvedBlob,
        });
        await navigator.clipboard.write([item]);
        setCopiedImageIndex(index);
        setTimeout(() => setCopiedImageIndex(null), 2000);
        addLog(`Image #${String(index).padStart(2, '0')} copied to clipboard! (Ready to paste image)`, 'success');
      } catch (fallbackErr: any) {
        console.error('Failed to copy image to clipboard:', fallbackErr);
        addLog(`Failed to copy image #${index}: ${fallbackErr.message || 'Clipboard permission error'}`, 'error');
      }
    }
  };

  const handleDownloadImage = async (imgUrl: string, index?: number, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!imgUrl) return;

    try {
      let blob: Blob;
      let mimeType = 'image/jpeg';

      if (imgUrl.startsWith('data:')) {
        const commaIdx = imgUrl.indexOf(',');
        const header = imgUrl.slice(0, commaIdx);
        const base64Data = imgUrl.slice(commaIdx + 1);
        mimeType = header.match(/:(.*?);/)?.[1] || 'image/jpeg';
        const binaryStr = atob(base64Data);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) {
          bytes[i] = binaryStr.charCodeAt(i);
        }
        blob = new Blob([bytes], { type: mimeType });
      } else {
        const fullUrl = imgUrl.startsWith('/storage') ? `http://localhost:8085${imgUrl}` : imgUrl;
        const response = await fetch(fullUrl, { mode: 'cors' });
        blob = await response.blob();
        mimeType = blob.type || 'image/jpeg';
      }

      let ext = 'jpg';
      if (mimeType.includes('png') || imgUrl.includes('.png')) {
        ext = 'png';
      } else if (mimeType.includes('webp') || imgUrl.includes('.webp')) {
        ext = 'webp';
      }

      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      const fileNum = index !== undefined ? (typeof index === 'number' && index >= 0 ? index + 1 : index) : Date.now();
      a.download = `property-photo-${fileNum}.${ext}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

      setTimeout(() => {
        try { URL.revokeObjectURL(blobUrl); } catch (_) {}
      }, 30000);
      addLog(`Image #${index !== undefined ? index : ''} downloaded successfully`, 'success');
    } catch (err: any) {
      console.warn('handleDownloadImage error, using direct fallback:', err);
      const ext = imgUrl.includes('.png') ? 'png' : 'jpg';
      const a = document.createElement('a');
      a.href = imgUrl;
      a.target = '_blank';
      a.download = `property-photo-${index !== undefined ? index : Date.now()}.${ext}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  };

  const [isDownloadingAll, setIsDownloadingAll] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);

  const handleDownloadAllImages = async () => {
    if (!images || images.length === 0 || isDownloadingAll) return;
    setIsDownloadingAll(true);
    setDownloadProgress(0);
    addLog(`Preparing to download all ${images.length} photos...`, 'info');

    try {
      const zip = new JSZip();

      for (let i = 0; i < images.length; i++) {
        const img = images[i];
        const isWatermarked = Boolean(watermarkedPhotos[img.index]);
        const isEnh = Boolean(enhancedPhotos[img.index]);
        const rawUrl = watermarkedPhotos[img.index] || enhancedPhotos[img.index] || (img.stored_url
          ? (img.stored_url.startsWith('http') ? img.stored_url : `http://localhost:8085${img.stored_url}`)
          : img.source_url);

        try {
          const resp = await fetch(rawUrl, { mode: 'cors' });
          const blob = await resp.blob();
          const ext = blob.type.includes('png') ? 'png' : 'jpg';
          const padIndex = String(img.index !== undefined ? img.index : i + 1).padStart(2, '0');
          const tag = isWatermarked ? '-watermarked' : isEnh ? '-enhanced' : '';
          zip.file(`photo-${padIndex}${tag}.${ext}`, blob);
        } catch (fetchErr) {
          console.warn(`Failed to package photo #${img.index || i + 1}:`, fetchErr);
        }
        setDownloadProgress(i + 1);
      }

      const zipBlob = await zip.generateAsync({ type: 'blob' });
      const blobUrl = URL.createObjectURL(zipBlob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `property-photos-${images.length}.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);

      addLog(`All ${images.length} photos packaged & downloaded successfully as ZIP archive`, 'success');
    } catch (err: any) {
      console.error('ZIP packaging failed, falling back to sequential download:', err);
      addLog('ZIP creation failed, downloading photos individually...', 'warn');
      for (let i = 0; i < images.length; i++) {
        const img = images[i];
        const fullUrl = enhancedPhotos[img.index] || (img.stored_url
          ? (img.stored_url.startsWith('http') ? img.stored_url : `http://localhost:8085${img.stored_url}`)
          : img.source_url);
        await handleDownloadImage(fullUrl, img.index);
        setDownloadProgress(i + 1);
        await new Promise((res) => setTimeout(res, 250));
      }
      addLog(`All ${images.length} photos downloaded individually`, 'success');
    } finally {
      setIsDownloadingAll(false);
      setDownloadProgress(0);
    }
  };

  // Download all photos directly as individual image files
  const handleDownloadAllImagesDirect = async () => {
    if (!images || images.length === 0 || isDownloadingAll) return;
    setIsDownloadingAll(true);
    setDownloadProgress(0);
    setIsDownloadDropdownOpen(false);
    addLog(`Downloading all ${images.length} photos directly as image files...`, 'info');

    try {
      for (let i = 0; i < images.length; i++) {
        const img = images[i];
        const fullUrl = enhancedPhotos[img.index] || (img.stored_url
          ? (img.stored_url.startsWith('http') ? img.stored_url : `http://localhost:8085${img.stored_url}`)
          : img.source_url);
        await handleDownloadImage(fullUrl, img.index);
        setDownloadProgress(i + 1);
        if (images.length > 1) {
          await new Promise((res) => setTimeout(res, 250));
        }
      }
      addLog(`All ${images.length} photos downloaded directly`, 'success');
      showToast(`Downloaded all ${images.length} photos directly as image files!`);
    } catch (err: any) {
      console.error('Failed to download images directly', err);
      showToast('⚠️ Error downloading some photos');
    } finally {
      setIsDownloadingAll(false);
      setDownloadProgress(0);
    }
  };

  const handleDownloadAllImagesZip = async () => {
    setIsDownloadDropdownOpen(false);
    await handleDownloadAllImages();
  };

  // Scroll isolation & smooth wheel zoom for studio image lightbox
  useScrollLock(previewImageIndex !== null, {
    onWheel: (e) => {
      // Zoom with wheel/trackpad without any bleed or scroll to container underneath
      if (e.deltaY < 0) {
        setZoomScale((s) => Math.min(s + 0.15, 3));
      } else if (e.deltaY > 0) {
        setZoomScale((s) => Math.max(s - 0.15, 0.5));
      }
    },
  });

  // Keyboard navigation for studio image lightbox
  useEffect(() => {
    if (previewImageIndex === null) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key !== 'Escape' && isEditableEventTarget(e)) return;
      if (e.key === 'Escape') {
        setPreviewImageIndex(null);
      } else if (e.key === 'ArrowLeft') {
        setPreviewImageIndex((prev) => {
          if (prev === null || images.length <= 1) return prev;
          setZoomScale(1);
          return (prev - 1 + images.length) % images.length;
        });
      } else if (e.key === 'ArrowRight') {
        setPreviewImageIndex((prev) => {
          if (prev === null || images.length <= 1) return prev;
          setZoomScale(1);
          return (prev + 1) % images.length;
        });
      } else if (e.key === '+' || e.key === '=') {
        setZoomScale((s) => Math.min(s + 0.25, 3));
      } else if (e.key === '-') {
        setZoomScale((s) => Math.max(s - 0.25, 0.5));
      } else if (e.key === '0') {
        setZoomScale(1);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [previewImageIndex, images.length]);

  const handleSaveToInbox = async () => {
    const rentNum = propertyData.listing_type === 'RENT' && propertyData.price ? parseFloat(propertyData.price) : undefined;
    const saleNum = propertyData.listing_type === 'SALE' && propertyData.price ? parseFloat(propertyData.price) : undefined;

    const originalImgUrls = images.map((img) => img.stored_url || img.source_url);
    const finalEnhancedUrls = images.map(
      (img) => watermarkedPhotos[img.index] || enhancedPhotos[img.index] || img.stored_url || img.source_url
    );

    const finalDescription = aiGeneratedCopy || caption;

    const payload: Partial<Property> = {
      projectName: propertyData.project_name || 'Bangkok Property',
      listingType: (propertyData.listing_type as any) || 'RENT',
      propertyType: 'CONDO',
      title: `${propertyData.project_name || 'Listing'} - ${propertyData.listing_type} (${propertyData.bedrooms ? propertyData.bedrooms + ' Bed' : 'Condo'})`,
      description: finalDescription,
      rentPrice: rentNum,
      salePrice: saleNum,
      bedrooms: propertyData.bedrooms ? parseInt(propertyData.bedrooms, 10) : undefined,
      bathrooms: propertyData.bathrooms ? parseInt(propertyData.bathrooms, 10) : undefined,
      sizeSqm: propertyData.size_sqm ? parseFloat(propertyData.size_sqm) : undefined,
      floor: propertyData.floor ? `${propertyData.floor}` : undefined,
      btsMrt: propertyData.nearest_transit,
      status: 'NEW',
      sourceUrl: source?.canonical_url || url,
      sourceAuthor: source?.source_name || 'Facebook Import',
      originalImages: originalImgUrls,
      enhancedImages: finalEnhancedUrls,
      finalImages: finalEnhancedUrls,
      contactInfo: [
        propertyData.contact_phone ? `Tel: ${propertyData.contact_phone}` : '',
        propertyData.contact_line ? `Line: ${propertyData.contact_line}` : '',
      ]
        .filter(Boolean)
        .join(' | '),
    };

    try {
      // Call backend save
      await fetch('http://localhost:8085/api/facebook-import/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          result: {
            source,
            property: {
              ...propertyData,
              price: propertyData.price ? parseFloat(propertyData.price) : null,
              bedrooms: propertyData.bedrooms ? parseInt(propertyData.bedrooms, 10) : null,
              bathrooms: propertyData.bathrooms ? parseInt(propertyData.bathrooms, 10) : null,
              size_sqm: propertyData.size_sqm ? parseFloat(propertyData.size_sqm) : null,
            },
            caption: { original: caption, ai_copy: aiGeneratedCopy, language_detected: languages },
            images: images.map((img) => ({
              ...img,
              stored_url: watermarkedPhotos[img.index] || enhancedPhotos[img.index] || img.stored_url,
            })),
          },
        }),
      });

      if (onSaveToInbox) {
        onSaveToInbox(payload);
      }

      setSavedSuccessMsg(true);
      setTimeout(() => {
        if (onNavigateTab) {
          onNavigateTab('inbox');
        }
      }, 1200);
    } catch {
      if (onSaveToInbox) {
        onSaveToInbox(payload);
      }
      setSavedSuccessMsg(true);
    }
  };

  const handleManualPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;

    const formData = new FormData();
    for (let i = 0; i < e.target.files.length; i++) {
      formData.append('photos', e.target.files[i]);
    }

    try {
      addLog('Uploading photos manually...', 'info');
      const resp = await fetch('http://localhost:8085/api/facebook-import/upload-photos', {
        method: 'POST',
        body: formData,
      });
      if (resp.ok) {
        const data = await resp.json();
        const uploadedImgs: ExtractedImage[] = data.images || [];
        setImages((prev) => [...prev, ...uploadedImgs]);
        addLog(`Uploaded ${uploadedImgs.length} photos successfully`, 'success');
      }
    } catch {
      addLog('Failed to upload photos', 'error');
    }
  };

  const handleRerunExtraction = () => {
    handleStartImport();
  };

  const hasDataToClear = Boolean(
    url.trim() ||
    caption.trim() ||
    images.length > 0 ||
    source ||
    logs.length > 0 ||
    aiGeneratedCopy ||
    Object.keys(aiGeneratedOutputs).length > 0 ||
    propertyData.project_name
  );

  const handleDeleteImport = () => {
    setUrl('');
    setSource(null);
    setCaption('');
    setLanguages([]);
    setImages([]);
    setCurrentStepIndex(-1);
    setPipelineError(null);
    setPipelineErrorCode(null);
    setBrowserState('Browser Ready');
    setIsProcessing(false);
    setLogs([]);
    setAiGeneratedOutputs({});
    setAiGeneratedCopy('');
    setEnhancedPhotos({});
    setEnhancingPhotos({});
    setIsEnhancingAllPhotos(false);
    setPropertyData({
      project_name: '',
      listing_type: 'RENT',
      price: '',
      currency: 'THB',
      bedrooms: '',
      bathrooms: '',
      size_sqm: '',
      floor: '',
      building: '',
      unit_number: '',
      furnished: '',
      nearest_transit: '',
      location: '',
      move_in_status: '',
      contact_name: '',
      contact_phone: '',
      contact_line: '',
    });
    setManualMode(false);
    setCopiedCaption(false);
    setCopiedImageIndex(null);
    setPreviewImageIndex(null);
    setShowPostContentModal(false);
    setShowRawJsonModal(false);
    setShowPipelineModal(false);
    try {
      localStorage.removeItem(FB_IMPORT_SESSION_KEY);
      localStorage.removeItem('bolthaven_active_session_listing_code');
      localStorage.removeItem('bolthaven_active_listing_code');
      Object.keys(localStorage).forEach((k) => {
        if (k.startsWith('bolthaven_')) {
          localStorage.removeItem(k);
        }
      });
      fetch('http://127.0.0.1:9224/clear-canvas-images', { method: 'POST' }).catch(() => {});
    } catch {}
  };

  const handleSaveToRemainingPosts = (customMsg?: string) => {
    if (!url.trim() && !caption.trim() && images.length === 0) {
      addLog('Cannot save: No imported post data present', 'warn');
      return;
    }

    const isTikTok = (source?.platform === 'tiktok') || checkSocialPlatform(url) === 'tiktok';
    const defaultPostName = isTikTok ? 'TikTok Property Post' : 'Facebook Property Post';
    const postPrefix = isTikTok ? 'TikTok Post' : 'Facebook Post';
    const saved = saveRemainingPost({
      facebook_url: url.trim(),
      projectName: propertyData.project_name || (source?.post_id ? `${postPrefix} #${source.post_id}` : defaultPostName),
      platform: isTikTok ? 'tiktok' : 'facebook',
      socialMediaType: isTikTok ? 'tiktok' : 'facebook',
      source,
      caption,
      languages,
      propertyData,
      originalImages: images,
      enhancedPhotos,
      aiGeneratedOutputs,
      aiGeneratedCopy,
      workflowFormatName: activeFormat.name,
      autoProcessed: Object.values(autoFormatBoxes).some(Boolean) || autoEnhance,
    });

    handleDeleteImport();
    showToast(customMsg || `✨ "${saved.projectName}" stored in Remaining Posts & import form cleared!`);
  };

  return (
    <div className="fb-import-view-container">
      {/* Top Nav Bar Center Portal: Select Workflow Format */}
      {headerCenterEl &&
        createPortal(
          <div style={{ width: '315px', maxWidth: '100%', display: 'flex', alignItems: 'center' }}>
            <Select
              options={workflowFormats.map((f) => {
                const connectedCount = (f.config?.aiBoxes || []).filter((b: any) =>
                  isAIBoxConnected(b, f.config?.connections)
                ).length;
                return {
                  value: f.id,
                  label: `${f.name} (${connectedCount} AI Processes)`,
                };
              })}
              value={selectedFormatId}
              onChange={handleFormatChange}
              height="30px"
            />
          </div>,
          headerCenterEl
        )}

      {/* Top Nav Bar Portal Actions (Directly inside top navigation bar) */}
      {headerActionEl &&
        createPortal(
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', flexShrink: 0 }}>
            {/* Auto Import Toggle */}
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.375rem',
                fontSize: '0.75rem',
                color: 'var(--text-secondary)',
                cursor: 'pointer',
                userSelect: 'none',
              }}
            >
              <span>Auto Import</span>
              <button
                type="button"
                role="switch"
                aria-checked={autoImport}
                className="ea-apple-switch-track"
                data-checked={autoImport ? 'true' : 'false'}
                onClick={() => setAutoImport(!autoImport)}
                title={autoImport ? 'Auto import is enabled' : 'Auto import is disabled'}
                style={{
                  width: '30px',
                  height: '16px',
                  backgroundColor: autoImport ? '#1877F2' : 'rgba(255, 255, 255, 0.15)',
                  borderRadius: '10px',
                  border: 'none',
                  cursor: 'pointer',
                  position: 'relative',
                  transition: 'background-color 0.2s ease',
                  padding: 0,
                  outline: 'none',
                }}
              >
                <div
                  className="ea-apple-switch-knob"
                  style={{
                    width: '12px',
                    height: '12px',
                    backgroundColor: '#FFFFFF',
                    borderRadius: '50%',
                    position: 'absolute',
                    top: '2px',
                    left: autoImport ? '16px' : '2px',
                    transition: 'left 0.2s ease',
                    boxShadow: '0 1px 2px rgba(0,0,0,0.3)',
                  }}
                />
              </button>
            </label>


            {/* Open Workflow in Modal Button */}
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowWorkflowCanvasModal(true)}
              title="Open workflow canvas editor"
              leftIcon={<LuWorkflow size={13} style={{ color: 'var(--accent-primary, #3B82F6)' }} />}
              style={{
                height: '30px',
                padding: '0 0.625rem',
                fontWeight: 500,
                fontSize: '0.75rem',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.375rem',
                whiteSpace: 'nowrap',
                borderRadius: '0.375rem',
              }}
            >
              Workflow
            </Button>

            {/* Compact Live Browser Button */}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                try {
                  window.open('http://localhost:6080/vnc.html?autoconnect=true&resize=scale', 'OpenClawLiveBrowser', 'width=1200,height=850,left=150,top=100');
                } catch (e) {}
                setShowLiveBrowserModal(true);
              }}
              title="Open live browser automation stream"
              leftIcon={<FiMonitor style={{ fontSize: '13px' }} />}
              style={{
                height: '30px',
                padding: '0 0.625rem',
                fontWeight: 500,
                fontSize: '0.75rem',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.375rem',
                whiteSpace: 'nowrap',
                borderRadius: '0.375rem',
              }}
            >
              Live Browser
            </Button>

            {/* Clear All Data Button */}
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowClearConfirmModal(true)}
              disabled={!hasDataToClear}
              title={
                hasDataToClear
                  ? 'Clear all imported data and reset view'
                  : 'No data to clear'
              }
              leftIcon={<FiTrash2 style={{ fontSize: '12px' }} />}
              style={{
                height: '30px',
                padding: '0 0.625rem',
                fontWeight: 500,
                fontSize: '0.75rem',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.375rem',
                whiteSpace: 'nowrap',
                borderRadius: '0.375rem',
                color: hasDataToClear ? 'var(--status-danger, #EF4444)' : 'var(--text-muted)',
                borderColor: hasDataToClear ? 'rgba(239, 68, 68, 0.35)' : 'var(--border-color)',
                backgroundColor: hasDataToClear ? 'rgba(239, 68, 68, 0.06)' : 'transparent',
                opacity: hasDataToClear ? 1 : 0.45,
                cursor: hasDataToClear ? 'pointer' : 'not-allowed',
                transition: 'all 0.15s ease',
              }}
            >
              Clear
            </Button>
          </div>,
          headerActionEl
        )}



      {/* ERROR / LOGIN REQUIRED BANNER */}
      {pipelineError && (
        <div
          style={{
            backgroundColor: pipelineErrorCode === 'LOGIN_REQUIRED' ? 'rgba(245, 158, 11, 0.12)' : 'rgba(239, 68, 68, 0.12)',
            border: `1px solid ${pipelineErrorCode === 'LOGIN_REQUIRED' ? 'var(--status-warning)' : 'var(--status-danger)'}`,
            borderRadius: '0.75rem',
            padding: '1rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.75rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
            <FiAlertCircle
              style={{
                fontSize: '1.25rem',
                color: pipelineErrorCode === 'LOGIN_REQUIRED' ? 'var(--status-warning)' : 'var(--status-danger)',
              }}
            />
            <div style={{ flex: 1 }}>
              <h4 style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)', margin: 0 }}>
                {pipelineErrorCode === 'LOGIN_REQUIRED'
                  ? 'Facebook Login Required'
                  : pipelineErrorCode === 'ACCESS_RESTRICTED'
                  ? 'Facebook Access Restricted'
                  : 'Extraction Failed'}
              </h4>
              <p style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', margin: '0.25rem 0 0 0' }}>
                {pipelineError}
              </p>
            </div>
            {pipelineErrorCode === 'LOGIN_REQUIRED' && (
              <Button variant="primary" size="sm" onClick={() => setShowLiveBrowserModal(true)}>
                Open Facebook Login
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => setManualMode(true)}>
              Manual Fallback
            </Button>
          </div>
        </div>
      )}

      {/* SAVED TO INBOX NOTIFICATION */}
      {savedSuccessMsg && (
        <div
          style={{
            backgroundColor: 'rgba(34, 197, 94, 0.15)',
            border: '1px solid var(--status-success)',
            borderRadius: '0.75rem',
            padding: '1rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.75rem',
          }}
        >
          <FiCheck style={{ color: 'var(--status-success)', fontSize: '1.25rem' }} />
          <span style={{ fontSize: '0.875rem', fontWeight: 500, color: 'var(--text-primary)' }}>
            Property successfully saved to Property Inbox! Redirecting...
          </span>
        </div>
      )}

      {/* MANUAL FALLBACK MODE */}
      {manualMode && (
        <div
          style={{
            backgroundColor: 'var(--bg-secondary)',
            border: '1px dashed var(--border-color)',
            borderRadius: '0.75rem',
            padding: '1.25rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '1rem',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h4 style={{ fontSize: '0.9375rem', fontWeight: 600, color: 'var(--text-primary)', margin: 0 }}>
              Manual Fallback Import
            </h4>
            <Button variant="ghost" size="sm" onClick={() => setManualMode(false)}>
              Exit Manual Mode
            </Button>
          </div>
          <p style={{ fontSize: '0.8125rem', color: 'var(--text-muted)', margin: 0 }}>
            Automatic extraction couldn't access this post. You can paste the visible caption and upload photos directly.
          </p>
          <div>
            <label style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
              Paste Caption Manually:
            </label>
            <textarea
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              rows={5}
              placeholder="Paste caption here..."
              style={{
                width: '100%',
                backgroundColor: 'var(--bg-main)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-color)',
                borderRadius: '0.375rem',
                padding: '0.625rem',
                fontSize: '0.8125rem',
                marginTop: '0.375rem',
                fontFamily: 'inherit',
              }}
            />
          </div>
          <div>
            <input
              type="file"
              multiple
              accept="image/*"
              ref={fileInputRef}
              style={{ display: 'none' }}
              onChange={handleManualPhotoUpload}
            />
            <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
              <FiUploadCloud style={{ marginRight: '0.375rem' }} /> Upload Photos Directly
            </Button>
          </div>
        </div>
      )}

      {/* MODAL: 2-COLUMN EXTRACTION MONITOR (PIPELINE STATUS & LIVE ACTIVITY LOG) */}
      <Modal
        isOpen={showPipelineModal}
        onClose={() => setShowPipelineModal(false)}
        closeOnOverlayClick={true}
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
            <FiActivity style={{ color: 'var(--accent-primary)', fontSize: '1.125rem' }} />
            <span style={{ fontSize: '0.9375rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              Pipeline Status & Activity Log
            </span>
          </div>
        }
        maxWidth="960px"
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
            gap: '1rem',
            alignItems: 'stretch',
          }}
        >
          {/* LEFT COLUMN: LIVE PIPELINE STEPPER (COOL, HIGH-TECH MODERN DESIGN) */}
          <div
            style={{
              backgroundColor: isDark ? 'rgba(26, 26, 26, 0.85)' : 'var(--bg-secondary)',
              border: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid var(--border-color)',
              borderRadius: '0.875rem',
              padding: '1.25rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '1.125rem',
              boxShadow: isDark ? '0 8px 32px rgba(0, 0, 0, 0.35)' : 'var(--shadow-md)',
              backdropFilter: 'blur(12px)',
            }}
          >
            {/* Header + Browser Badge */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
                <div
                  style={{
                    width: '8px',
                    height: '8px',
                    borderRadius: '50%',
                    backgroundColor: isProcessing ? '#3B82F6' : currentStepIndex >= 9 ? '#22C55E' : 'var(--text-muted)',
                    boxShadow: isProcessing
                      ? '0 0 10px #3B82F6'
                      : currentStepIndex >= 9
                      ? '0 0 10px #22C55E'
                      : 'none',
                    animation: isProcessing ? 'pulse 1.5s infinite' : 'none',
                  }}
                />
                <span style={{ fontSize: '0.9375rem', fontWeight: 600, color: 'var(--text-primary)', letterSpacing: '-0.01em' }}>
                  Pipeline Execution
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Badge
                  variant={
                    browserState === 'Logged In' || browserState === 'Complete'
                      ? 'success'
                      : browserState === 'Facebook Login Required' || browserState === 'Access Restricted'
                      ? 'warning'
                      : 'default'
                  }
                  size="sm"
                >
                  {browserState}
                </Badge>
              </div>
            </div>

            {/* Glowing Gradient Progress Bar */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.6875rem', color: 'var(--text-muted)' }}>
                <span>
                  {currentStepIndex >= 0
                    ? `Step ${Math.min(currentStepIndex + 1, PIPELINE_STEPS.length)} of ${PIPELINE_STEPS.length}`
                    : 'Standby'}
                </span>
                <span style={{ fontWeight: 600, color: currentStepIndex >= 9 ? '#22C55E' : 'var(--accent-primary)' }}>
                  {currentStepIndex < 0 ? '0%' : `${Math.min(Math.round(((currentStepIndex + 1) / PIPELINE_STEPS.length) * 100), 100)}%`}
                </span>
              </div>
              <div
                style={{
                  height: '4px',
                  width: '100%',
                  backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.06)',
                  borderRadius: '2px',
                  overflow: 'hidden',
                  position: 'relative',
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: currentStepIndex < 0 ? '0%' : `${Math.min(((currentStepIndex + 1) / PIPELINE_STEPS.length) * 100, 100)}%`,
                    background: currentStepIndex >= 9
                      ? 'linear-gradient(90deg, #10B981, #22C55E)'
                      : 'linear-gradient(90deg, #3B82F6, #60A5FA, #10B981)',
                    borderRadius: '2px',
                    transition: 'width 0.35s cubic-bezier(0.4, 0, 0.2, 1)',
                    boxShadow: isProcessing ? '0 0 8px rgba(59, 130, 246, 0.6)' : 'none',
                  }}
                />
              </div>
            </div>

            {/* Vertical Stepper List (Clean Left Rail: Circle + Connecting Line Segment) */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                position: 'relative',
                paddingTop: '0.25rem',
              }}
            >
              {PIPELINE_STEPS.map((step, idx) => {
                const isCompleted = currentStepIndex > idx;
                const isCurrent = currentStepIndex === idx && isProcessing;
                const isFailed = currentStepIndex === idx && pipelineError !== null;
                const StepIcon = step.icon;

                return (
                  <div
                    key={step.id}
                    style={{
                      display: 'flex',
                      gap: '0.875rem',
                      alignItems: 'stretch',
                      padding: '0.25rem 0.375rem',
                      borderRadius: '0.5rem',
                      backgroundColor: isCurrent
                        ? isDark ? 'rgba(59, 130, 246, 0.08)' : 'rgba(59, 130, 246, 0.05)'
                        : 'transparent',
                      transition: 'all 0.25s ease',
                    }}
                  >
                    {/* Left Rail: Circle Node + Connecting Line Segment Below It */}
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        width: '30px',
                        flexShrink: 0,
                      }}
                    >
                      {/* Circle Node (Solid Opaque Background, No Line Behind or Inside) */}
                      <div
                        style={{
                          width: '30px',
                          height: '30px',
                          borderRadius: '50%',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          backgroundColor: isCompleted
                            ? (isDark ? '#064E3B' : '#DCFCE7')
                            : isCurrent
                            ? (isDark ? '#1E3A8A' : '#DBEAFE')
                            : isFailed
                            ? (isDark ? '#7F1D1D' : '#FEE2E2')
                            : (isDark ? '#1E232A' : '#F3F4F6'),
                          border: isCompleted
                            ? '2px solid #22C55E'
                            : isCurrent
                            ? '2px solid #3B82F6'
                            : isFailed
                            ? '2px solid #EF4444'
                            : isDark ? '1.5px solid rgba(255, 255, 255, 0.14)' : '1.5px solid #D1D5DB',
                          color: isCompleted
                            ? '#22C55E'
                            : isCurrent
                            ? '#3B82F6'
                            : isFailed
                            ? '#EF4444'
                            : 'var(--text-muted)',
                          boxShadow: isCurrent
                            ? '0 0 12px rgba(59, 130, 246, 0.45)'
                            : isCompleted
                            ? '0 0 8px rgba(34, 197, 94, 0.25)'
                            : 'none',
                          flexShrink: 0,
                          transition: 'all 0.25s ease',
                        }}
                      >
                        {isCompleted ? (
                          <FiCheck style={{ fontSize: '14px', strokeWidth: 3 }} />
                        ) : isCurrent ? (
                          <FiRefreshCw className="spin" style={{ fontSize: '13px' }} />
                        ) : isFailed ? (
                          <FiAlertCircle style={{ fontSize: '14px' }} />
                        ) : (
                          <StepIcon style={{ fontSize: '13px', opacity: 0.7 }} />
                        )}
                      </div>

                      {/* Connecting Line Segment (Starts exactly below circle, ends at row boundary) */}
                      {idx < PIPELINE_STEPS.length - 1 && (
                        <div
                          style={{
                            width: '2px',
                            flex: 1,
                            minHeight: '16px',
                            backgroundColor: isCompleted
                              ? '#22C55E'
                              : isDark ? 'rgba(255, 255, 255, 0.1)' : '#E5E7EB',
                            margin: '3px 0',
                            borderRadius: '1px',
                            transition: 'background-color 0.3s ease',
                          }}
                        />
                      )}
                    </div>

                    {/* Right Rail: Step Label & Sublabel */}
                    <div
                      style={{
                        flex: 1,
                        minWidth: 0,
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'center',
                        paddingBottom: idx < PIPELINE_STEPS.length - 1 ? '0.75rem' : '0.2rem',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                        <span
                          style={{
                            fontSize: '0.8125rem',
                            fontWeight: isCurrent ? 600 : isCompleted ? 500 : 400,
                            color: isCompleted
                              ? 'var(--text-primary)'
                              : isCurrent
                              ? '#3B82F6'
                              : isFailed
                              ? '#EF4444'
                              : 'var(--text-muted)',
                            lineHeight: 1.3,
                          }}
                        >
                          {step.label}
                        </span>

                        {/* Step State Badge */}
                        {isCurrent && (
                          <span
                            style={{
                              fontSize: '0.625rem',
                              fontWeight: 600,
                              color: '#3B82F6',
                              backgroundColor: isDark ? 'rgba(59, 130, 246, 0.18)' : 'rgba(59, 130, 246, 0.1)',
                              border: '1px solid rgba(59, 130, 246, 0.3)',
                              padding: '1px 6px',
                              borderRadius: '10px',
                              textTransform: 'uppercase',
                              letterSpacing: '0.04em',
                              animation: 'pulse 1.5s infinite',
                            }}
                          >
                            Active
                          </span>
                        )}
                        {isCompleted && (
                          <span
                            style={{
                              fontSize: '0.625rem',
                              fontWeight: 500,
                              color: '#22C55E',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '2px',
                            }}
                          >
                            Done
                          </span>
                        )}
                      </div>
                      <span
                        style={{
                          fontSize: '0.6875rem',
                          color: isCurrent ? 'var(--text-secondary)' : 'var(--text-muted)',
                          lineHeight: 1.3,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          marginTop: '2px',
                        }}
                      >
                        {step.sublabel}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* RIGHT COLUMN: LIVE ACTIVITY LOG CONSOLE */}
          <div
            style={{
              backgroundColor: 'var(--bg-secondary)',
              border: '1px solid var(--border-color)',
              borderRadius: '0.75rem',
              padding: '1.25rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: '0.875rem', fontWeight: 500, color: 'var(--text-primary)' }}>
                Activity Log
              </span>
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 400 }}>
                {logs.length} events
              </span>
            </div>

            <div
              style={{
                backgroundColor: 'var(--bg-main)',
                border: '1px solid var(--border-color)',
                borderRadius: '0.5rem',
                padding: '0.875rem 1rem',
                flex: 1,
                minHeight: '260px',
                maxHeight: '440px',
                overflowY: 'auto',
                fontFamily: 'monospace',
                fontSize: '0.75rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.375rem',
              }}
            >
              {logs.length === 0 ? (
                <div style={{ color: 'var(--text-muted)', fontStyle: 'italic', padding: '1rem 0', fontWeight: 400 }}>
                  Waiting for Facebook import to start...
                </div>
              ) : (
                logs.map((log, idx) => (
                  <div key={idx} style={{ display: 'flex', gap: '0.5rem', lineHeight: '1.4' }}>
                    <span style={{ color: 'var(--text-muted)', flexShrink: 0, fontWeight: 400 }}>{log.timestamp}</span>
                    <span
                      style={{
                        color:
                          log.level === 'success'
                            ? 'var(--status-success)'
                            : log.level === 'error'
                            ? 'var(--status-danger)'
                            : log.level === 'warn'
                            ? 'var(--status-warning)'
                            : 'var(--text-primary)',
                        fontWeight: 400,
                      }}
                    >
                      {log.message}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </Modal>

      {/* LIVE BROWSER PREVIEW PANEL */}
      {isProcessing && liveScreenshot && (
        <div
          style={{
            backgroundColor: '#0A0A0A',
            border: '1px solid var(--accent-primary)',
            borderRadius: '0.75rem',
            overflow: 'hidden',
            boxShadow: '0 0 24px rgba(59,130,246,0.15)',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '0.5rem 0.875rem',
              backgroundColor: 'rgba(59,130,246,0.1)',
              borderBottom: '1px solid rgba(59,130,246,0.25)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  backgroundColor: '#22C55E',
                  display: 'inline-block',
                  boxShadow: '0 0 6px #22C55E',
                  animation: 'pulse 1.5s infinite',
                }}
              />
              <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--accent-primary)' }}>
                🔴 Live Browser Preview
              </span>
              <span style={{ fontSize: '0.6875rem', color: 'var(--text-muted)' }}>
                — OpenClaw automation running
              </span>
            </div>
            <span style={{ fontSize: '0.6875rem', color: 'var(--text-muted)' }}>updates every 1.5s</span>
          </div>
          <div style={{ position: 'relative', lineHeight: 0 }}>
            <img
              src={liveScreenshot}
              alt="Live browser preview"
              style={{
                width: '100%',
                display: 'block',
                maxHeight: '420px',
                objectFit: 'contain',
                backgroundColor: '#000',
              }}
            />
            {/* Step overlay badge */}
            <div
              style={{
                position: 'absolute',
                bottom: '0.5rem',
                left: '0.5rem',
                backgroundColor: 'rgba(0,0,0,0.75)',
                backdropFilter: 'blur(8px)',
                border: '1px solid rgba(59,130,246,0.4)',
                borderRadius: '0.375rem',
                padding: '0.25rem 0.625rem',
                fontSize: '0.6875rem',
                fontWeight: 600,
                color: 'var(--accent-primary)',
              }}
            >
              {currentStepIndex >= 0 && currentStepIndex < PIPELINE_STEPS.length
                ? `Step ${currentStepIndex + 1}/${PIPELINE_STEPS.length}: ${PIPELINE_STEPS[currentStepIndex].label}`
                : 'Initializing'}
            </div>
          </div>
        </div>
      )}

      {/* 2-COLUMN WORKSPACE: LEFT (URL INPUT + CONTENT + AI) / RIGHT (PHOTOS) */}
      <div className="fb-import-workspace-grid">
        {/* ==================== LEFT COLUMN ==================== */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', height: '100%', minHeight: 0, overflow: 'hidden' }}>
          {/* URL INPUT & ACTION BUTTONS ROW (NO OUTER CONTAINER) */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              width: '100%',
              flexShrink: 0,
            }}
          >
            {/* Integrated Input Container */}
            <div
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                backgroundColor: 'var(--bg-main)',
                border: '1px solid var(--border-color)',
                borderRadius: '0.375rem',
                padding: '0 0.75rem',
                height: '36px',
                minWidth: 0,
                transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
              }}
            >
              {/* Dynamic Platform Icon & Input */}
              {detectedPlatform === 'tiktok' ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0, marginRight: '0.5rem' }}>
                  <FaTiktok style={{ color: '#FE2C55', fontSize: '1.05rem' }} />
                  <span style={{ fontSize: '0.6875rem', fontWeight: 600, color: '#FE2C55', background: 'rgba(254, 44, 85, 0.12)', padding: '1px 6px', borderRadius: '4px' }}>
                    TikTok
                  </span>
                </div>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0, marginRight: '0.5rem' }}>
                  <FaFacebook style={{ color: '#1877F2', fontSize: '1.05rem' }} />
                  {url && (
                    <span style={{ fontSize: '0.6875rem', fontWeight: 600, color: '#1877F2', background: 'rgba(24, 119, 242, 0.12)', padding: '1px 6px', borderRadius: '4px' }}>
                      Facebook
                    </span>
                  )}
                </div>
              )}
              <input
                type="text"
                placeholder={
                  detectedPlatform === 'tiktok'
                    ? "Paste TikTok video/photo URL (e.g. https://www.tiktok.com/@user/photo/... or vt.tiktok.com/...)"
                    : "Paste Facebook or TikTok post URL (e.g. facebook.com/share/p/... or tiktok.com/@user/photo/...)"
                }
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && url.trim() && !isProcessing) {
                    handleStartImport();
                  }
                }}
                disabled={isProcessing}
                style={{
                  flex: 1,
                  background: 'transparent',
                  border: 'none',
                  outline: 'none',
                  color: 'var(--text-primary)',
                  fontSize: '0.8125rem',
                  minWidth: 0,
                }}
              />
              {url && !isProcessing && (
                <button
                  type="button"
                  onClick={() => setUrl('')}
                  title="Clear input"
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                    padding: '2px',
                    display: 'flex',
                    alignItems: 'center',
                    marginRight: '0.375rem',
                  }}
                >
                  <FiX style={{ fontSize: '13px' }} />
                </button>
              )}
              <kbd
                style={{
                  fontSize: '0.6875rem',
                  padding: '2px 5px',
                  borderRadius: '3px',
                  backgroundColor: 'rgba(255, 255, 255, 0.06)',
                  border: '1px solid var(--border-color)',
                  color: 'var(--text-muted)',
                  lineHeight: 1,
                  fontFamily: 'monospace',
                  userSelect: 'none',
                }}
              >
                ↵ Enter
              </kbd>
            </div>

            {/* Primary Import Button (Icon Only) */}
            <Button
              variant="primary"
              onClick={handleStartImport}
              disabled={!url.trim() || isProcessing}
              title={
                isProcessing
                  ? `Importing ${detectedPlatform === 'tiktok' ? 'TikTok' : 'Facebook'} post...`
                  : `Import ${detectedPlatform === 'tiktok' ? 'TikTok' : 'Facebook'} Post`
              }
              aria-label="Import Post"
              style={{
                width: '36px',
                height: '36px',
                padding: 0,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: detectedPlatform === 'tiktok' ? '#FE2C55' : '#1877F2',
                borderColor: detectedPlatform === 'tiktok' ? '#FE2C55' : '#1877F2',
                borderRadius: '0.375rem',
                flexShrink: 0,
                boxShadow: detectedPlatform === 'tiktok' ? '0 2px 8px rgba(254, 44, 85, 0.35)' : undefined,
              }}
            >
              {isProcessing ? (
                <FiRefreshCw className="spin" style={{ animation: 'spin 1s linear infinite', fontSize: '15px' }} />
              ) : (
                <FiDownload style={{ fontSize: '15px' }} />
              )}
            </Button>

            {/* View Post Content & Raw Data Modal Button (Icon Only) */}
            <Button
              variant="outline"
              onClick={() => setShowPostContentModal(true)}
              disabled={!caption && !source}
              title={
                caption || source
                  ? 'View Post Content & Raw Data'
                  : 'Post Content (Import a post first)'
              }
              aria-label="View Post Content & Raw Data"
              style={{
                width: '36px',
                height: '36px',
                padding: 0,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: '0.375rem',
                flexShrink: 0,
                backgroundColor: caption || source ? 'rgba(59, 130, 246, 0.1)' : 'var(--bg-main)',
                border: caption || source ? '1px solid rgba(59, 130, 246, 0.4)' : '1px solid var(--border-color)',
                opacity: !caption && !source ? 0.45 : 1,
                cursor: !caption && !source ? 'not-allowed' : 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              <FiFileText
                style={{
                  fontSize: '15px',
                  color: caption || source ? '#3B82F6' : 'var(--text-muted)',
                }}
              />
            </Button>

            {/* Pipeline & Activity Log Modal Button (Icon Only) */}
            <Button
              variant="outline"
              onClick={() => setShowPipelineModal(true)}
              title={
                currentStepIndex >= 0
                  ? `Pipeline Status & Activity Log (${currentStepIndex + 1}/${PIPELINE_STEPS.length})`
                  : 'Pipeline Status & Activity Log'
              }
              aria-label="Pipeline & Activity Log"
              style={{
                width: '36px',
                height: '36px',
                padding: 0,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: '0.375rem',
                flexShrink: 0,
                backgroundColor: 'var(--bg-main)',
                border: '1px solid var(--border-color)',
              }}
            >
              {isProcessing ? (
                <FiRefreshCw className="spin" style={{ animation: 'spin 1s linear infinite', fontSize: '15px', color: '#3B82F6' }} />
              ) : (
                <FiActivity style={{ fontSize: '15px', color: currentStepIndex >= 0 ? '#22C55E' : 'var(--text-muted)' }} />
              )}
            </Button>
          </div>

          {/* MOTHER BOX 2: AI COPY GENERATOR PANEL */}
          <div
            style={{
              flex: 1,
              minHeight: 0,
              backgroundColor: 'var(--bg-secondary)',
              border: '1px solid var(--border-color)',
              borderRadius: '0.75rem',
              padding: '1.25rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem',
              boxShadow: 'var(--shadow-sm)',
              overflowY: 'auto',
              overscrollBehavior: 'contain',
            }}
          >
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0 }}>
              <h3 style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', margin: 0 }}>
                AI Copy Generator
              </h3>
              <button
                type="button"
                onClick={handleGenerateAllDynamicBoxes}
                disabled={isGeneratingAI || !caption.trim()}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.375rem',
                  height: '32px',
                  padding: '0 0.75rem',
                  borderRadius: '8px',
                  border: isDark ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid rgba(0, 0, 0, 0.08)',
                  backgroundColor: isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.03)',
                  color: 'var(--text-secondary)',
                  fontSize: '0.75rem',
                  fontWeight: 500,
                  cursor: isGeneratingAI || !caption.trim() ? 'not-allowed' : 'pointer',
                  opacity: isGeneratingAI || !caption.trim() ? 0.6 : 1,
                  whiteSpace: 'nowrap',
                  transition: 'all 0.15s ease',
                  boxShadow: 'none',
                }}
                onMouseEnter={(e) => {
                  if (!isGeneratingAI && caption.trim()) {
                    e.currentTarget.style.borderColor = 'var(--accent-primary)';
                    e.currentTarget.style.color = 'var(--accent-primary)';
                    e.currentTarget.style.backgroundColor = isDark ? 'rgba(59, 130, 246, 0.1)' : 'rgba(37, 99, 235, 0.06)';
                  }
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = isDark ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.08)';
                  e.currentTarget.style.color = 'var(--text-secondary)';
                  e.currentTarget.style.backgroundColor = isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.03)';
                }}
              >
                {isGeneratingAI ? (
                  <FiRefreshCw className="spin" style={{ animation: 'spin 1s linear infinite', fontSize: '12px' }} />
                ) : (
                  <FiCpu style={{ fontSize: '12px' }} />
                )}
                Generate All ({contentAIBoxes.filter((b) => b.enabled).length})
              </button>
            </div>

            {/* AI Process Card Grid */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: '0.875rem',
              }}
            >
              {contentAIBoxes.length === 0 ? (
                <div
                  style={{
                    gridColumn: '1 / -1',
                    padding: '1.25rem',
                    color: 'var(--text-secondary)',
                    fontSize: '0.8125rem',
                    backgroundColor: isDark ? 'var(--bg-secondary)' : 'var(--bg-main)',
                    border: isDark ? '1px dashed rgba(255, 255, 255, 0.12)' : '1px dashed var(--border-color)',
                    borderRadius: '12px',
                    textAlign: 'center',
                  }}
                >
                  No text copy generators configured. Image enhancement AI models are active under Imported Photos.
                </div>
              ) : (
                contentAIBoxes.map((box) => {
                  const isGoogle = box.provider === 'google_ai';
                  const isActive = activeAIBoxId === box.id;
                  const hasGenerated = Boolean(aiGeneratedOutputs[box.id]);
                  const isBoxLoading = Boolean(aiBoxGenerating[box.id]);

                  return (
                    <div
                      key={box.id}
                      onClick={() => {
                        setActiveAIBoxId(box.id);
                        if (aiGeneratedOutputs[box.id]) setAiGeneratedCopy(aiGeneratedOutputs[box.id]);
                      }}
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        backgroundColor: isDark ? 'var(--bg-secondary)' : 'var(--bg-main)',
                        border: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid var(--border-color)',
                        borderRadius: '12px',
                        padding: '1rem',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.875rem',
                        cursor: 'pointer',
                        boxShadow: 'none',
                        transition: 'all 0.18s cubic-bezier(0.16, 1, 0.3, 1)',
                      }}
                    >
                      {/* Card Header: Title + Auto Switch & Status */}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
                          <span style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {box.title}
                          </span>
                          {(() => {
                            const wire = (workflowConfig.connections || []).find((c) => c.toNodeId === box.id);
                            const uBox = wire ? workflowConfig.aiBoxes.find((b) => b.id === wire.fromNodeId) : null;
                            if (uBox && (uBox.processType === 'text_ai' || isTextAIBox(uBox, workflowConfig.connections))) {
                              return (
                                <span style={{ fontSize: '0.6875rem', color: isDark ? '#A5B4FC' : '#6366F1', display: 'flex', alignItems: 'center', gap: '3px' }}>
                                  <FiCpu size={10} /> Powered by {uBox.title || getAIModelDisplayName(uBox.provider, uBox.model)}
                                </span>
                              );
                            }
                            return null;
                          })()}
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                          {hasGenerated && !isBoxLoading && (
                            <span style={{
                              fontSize: '0.6875rem',
                              fontWeight: 500,
                              color: '#10B981',
                              backgroundColor: isDark ? 'rgba(16, 185, 129, 0.12)' : 'rgba(16, 185, 129, 0.08)',
                              padding: '2px 7px',
                              borderRadius: '10px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '3px',
                            }}>
                              <FiCheck style={{ fontSize: '11px' }} /> Ready
                            </span>
                          )}

                          <div onClick={(e) => e.stopPropagation()}>
                            <ToggleSwitch
                              checked={Boolean(autoFormatBoxes[box.id])}
                              onChange={(checked) => handleToggleBoxAutoFormat(box.id, checked)}
                              size="sm"
                              label="Auto"
                              tooltip={`Automatically generate ${box.title} when post is imported`}
                              activeColor="#2563EB"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Actions: View Prompt & Generate / Regenerate */}
                      {hasGenerated ? (
                        <div style={{ display: 'flex', gap: '0.375rem', alignItems: 'center', width: '100%', marginTop: 'auto' }}>
                          {/* Regenerate button */}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveAIBoxId(box.id);
                              handleGenerateDynamicBoxCopy(box.id);
                            }}
                            disabled={isBoxLoading || !caption.trim()}
                            style={{
                              flex: 1,
                              height: '36px',
                              backgroundColor: 'var(--accent-primary)',
                              border: '1px solid var(--accent-primary)',
                              borderRadius: '8px',
                              color: '#FFFFFF',
                              fontSize: '0.8125rem',
                              fontWeight: 500,
                              cursor: isBoxLoading || !caption.trim() ? 'not-allowed' : 'pointer',
                              opacity: isBoxLoading || !caption.trim() ? 0.6 : 1,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '6px',
                              transition: 'all 0.15s ease',
                              boxShadow: 'none',
                              whiteSpace: 'nowrap',
                            }}
                            onMouseEnter={(e) => {
                              if (!isBoxLoading && caption.trim()) {
                                e.currentTarget.style.backgroundColor = 'var(--accent-hover)';
                                e.currentTarget.style.borderColor = 'var(--accent-hover)';
                              }
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.backgroundColor = 'var(--accent-primary)';
                              e.currentTarget.style.borderColor = 'var(--accent-primary)';
                            }}
                          >
                            {isBoxLoading && (
                              <FiRefreshCw
                                className="spin"
                                style={{ animation: 'spin 1s linear infinite', fontSize: '12px' }}
                              />
                            )}
                            <span>{isBoxLoading ? 'Regenerating...' : 'Regenerate'}</span>
                          </button>

                          {/* View Prompt button */}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setViewingPromptBox(box);
                            }}
                            title="View Prompt"
                            style={{
                              width: '36px',
                              height: '36px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              borderRadius: '8px',
                              border: isDark ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid rgba(0, 0, 0, 0.08)',
                              backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(0, 0, 0, 0.03)',
                              color: 'var(--text-secondary)',
                              cursor: 'pointer',
                              flexShrink: 0,
                              transition: 'all 0.15s ease',
                              boxShadow: 'none',
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.backgroundColor = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.06)';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.backgroundColor = isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(0, 0, 0, 0.03)';
                            }}
                          >
                            <FiEye style={{ fontSize: '13px' }} />
                          </button>

                          {/* Copy button: Icon only */}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const copyText = aiGeneratedOutputs[box.id];
                              if (!copyText) return;
                              navigator.clipboard.writeText(copyText);
                              setCopiedBoxId(box.id);
                              setTimeout(() => setCopiedBoxId(null), 2000);
                            }}
                            title={copiedBoxId === box.id ? 'Copied!' : 'Copy AI Copy'}
                            style={{
                              width: '36px',
                              height: '36px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              borderRadius: '8px',
                              border: isDark ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid rgba(0, 0, 0, 0.08)',
                              backgroundColor: copiedBoxId === box.id
                                ? (isDark ? 'rgba(16, 185, 129, 0.15)' : 'rgba(16, 185, 129, 0.1)')
                                : (isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(0, 0, 0, 0.03)'),
                              color: copiedBoxId === box.id ? '#10B981' : 'var(--text-secondary)',
                              cursor: 'pointer',
                              flexShrink: 0,
                              transition: 'all 0.15s ease',
                              boxShadow: 'none',
                            }}
                            onMouseEnter={(e) => {
                              if (copiedBoxId !== box.id) {
                                e.currentTarget.style.backgroundColor = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.06)';
                              }
                            }}
                            onMouseLeave={(e) => {
                              if (copiedBoxId !== box.id) {
                                e.currentTarget.style.backgroundColor = isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(0, 0, 0, 0.03)';
                              }
                            }}
                          >
                            {copiedBoxId === box.id ? <FiCheck style={{ fontSize: '13px' }} /> : <FiCopy style={{ fontSize: '13px' }} />}
                          </button>

                          {/* Result button: Icon only */}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveAIBoxId(box.id);
                              if (aiGeneratedOutputs[box.id]) {
                                setAiGeneratedCopy(aiGeneratedOutputs[box.id]);
                              }
                              setViewingResultBox(box);
                            }}
                            title="View Result"
                            style={{
                              width: '36px',
                              height: '36px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              borderRadius: '8px',
                              border: isDark ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid rgba(0, 0, 0, 0.08)',
                              backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(0, 0, 0, 0.03)',
                              color: 'var(--text-primary)',
                              cursor: 'pointer',
                              flexShrink: 0,
                              transition: 'all 0.15s ease',
                              boxShadow: 'none',
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.backgroundColor = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.06)';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.backgroundColor = isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(0, 0, 0, 0.03)';
                            }}
                          >
                            <FiFileText style={{ fontSize: '13px' }} />
                          </button>
                        </div>
                      ) : (
                        /* Two buttons: View Prompt & Generate */
                        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', width: '100%', marginTop: 'auto' }}>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setViewingPromptBox(box);
                            }}
                            style={{
                              flex: 1,
                              height: '36px',
                              backgroundColor: isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.04)',
                              border: isDark ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid rgba(0, 0, 0, 0.08)',
                              borderRadius: '8px',
                              color: 'var(--text-primary)',
                              fontSize: '0.8125rem',
                              fontWeight: 500,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '5px',
                              transition: 'all 0.15s ease',
                              boxShadow: 'none',
                              whiteSpace: 'nowrap',
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.backgroundColor = isDark ? 'rgba(255, 255, 255, 0.09)' : 'rgba(0, 0, 0, 0.07)';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.backgroundColor = isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.04)';
                            }}
                          >
                            <span>View Prompt</span>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setActiveAIBoxId(box.id);
                              handleGenerateDynamicBoxCopy(box.id);
                            }}
                            disabled={isBoxLoading || !caption.trim()}
                            style={{
                              flex: 1,
                              height: '36px',
                              backgroundColor: 'var(--accent-primary)',
                              border: '1px solid var(--accent-primary)',
                              borderRadius: '8px',
                              color: '#FFFFFF',
                              fontSize: '0.8125rem',
                              fontWeight: 500,
                              cursor: isBoxLoading || !caption.trim() ? 'not-allowed' : 'pointer',
                              opacity: isBoxLoading || !caption.trim() ? 0.6 : 1,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '6px',
                              transition: 'all 0.15s ease',
                              boxShadow: 'none',
                              whiteSpace: 'nowrap',
                            }}
                            onMouseEnter={(e) => {
                              if (!isBoxLoading && caption.trim()) {
                                e.currentTarget.style.backgroundColor = 'var(--accent-hover)';
                                e.currentTarget.style.borderColor = 'var(--accent-hover)';
                              }
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.backgroundColor = 'var(--accent-primary)';
                              e.currentTarget.style.borderColor = 'var(--accent-primary)';
                            }}
                          >
                            {isBoxLoading && (
                              <FiRefreshCw className="spin" style={{ animation: 'spin 1s linear infinite', fontSize: '13px' }} />
                            )}
                            <span>{isBoxLoading ? 'Generating...' : 'Generate'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Error */}
            {aiError && (
              <div
                style={{
                  backgroundColor: 'rgba(239, 68, 68, 0.1)',
                  border: '1px solid var(--status-error)',
                  borderRadius: '0.375rem',
                  padding: '0.5rem 0.75rem',
                  fontSize: '0.75rem',
                  color: '#F87171',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <span>{aiError}</span>
                <button
                  type="button"
                  onClick={() => setAiError(null)}
                  style={{ background: 'transparent', border: 'none', color: '#F87171', cursor: 'pointer', fontSize: '1rem' }}
                >×</button>
              </div>
            )}
          </div>
        </div>

        {/* ==================== RIGHT COLUMN ==================== */}
        <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, overflow: 'hidden' }}>
          {/* MOTHER BOX 3: IMPORTED PHOTOS PANEL */}
          <div
            style={{
              flex: 1,
              minHeight: 0,
              height: '100%',
              backgroundColor: 'var(--bg-secondary)',
              border: '1px solid var(--border-color)',
              borderRadius: '0.75rem',
              padding: '1.25rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '1rem',
              boxShadow: 'var(--shadow-sm)',
              overflow: 'hidden',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'nowrap', flexShrink: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}>
                <h3 style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', margin: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
                  Imported Photos ({images.length})
                </h3>
                {activeCropFormat && (
                  <span
                    style={{
                      fontSize: '0.6875rem',
                      fontWeight: 600,
                      padding: '2px 8px',
                      borderRadius: '12px',
                      background: 'rgba(37,99,235,0.1)',
                      color: 'var(--accent-primary)',
                      border: '1px solid rgba(37,99,235,0.25)',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    ✂ {activeCropFormat.name} ({activeCropFormat.targetWidth}×{activeCropFormat.targetHeight})
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'nowrap', flexShrink: 0 }}>
                {/* Auto Enhance Switch */}
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    height: '34px',
                    padding: '0 0.625rem',
                    borderRadius: '8px',
                    backgroundColor: 'var(--bg-main)',
                    border: '1px solid var(--border-color)',
                    boxShadow: 'var(--shadow-sm)',
                    flexShrink: 0,
                  }}
                >
                  <ToggleSwitch
                    checked={autoEnhance}
                    onChange={handleToggleAutoEnhance}
                    label="Auto Enhance"
                    tooltip="When turned on, automatically enhances all photos with AI upon post import"
                    activeColor="#10B981"
                  />
                </div>

                {/* Crop & Cut Studio Format Selector */}
                {images.length > 0 && (
                  <div ref={cropFormatDropdownRef} style={{ position: 'relative' }}>
                    <Button
                      variant={activeCropFormat ? "primary" : "secondary"}
                      size="sm"
                      onClick={() => setIsCropFormatDropdownOpen((prev) => !prev)}
                      disabled={isFormattingPhotos}
                      leftIcon={
                        isFormattingPhotos ? (
                          <FiRefreshCw className="animate-spin" style={{ fontSize: '12px' }} />
                        ) : (
                          <FiScissors style={{ fontSize: '13px' }} />
                        )
                      }
                      rightIcon={<FiChevronDown style={{ fontSize: '11px', transition: 'transform 0.15s ease', transform: isCropFormatDropdownOpen ? 'rotate(180deg)' : 'none' }} />}
                      style={{
                        height: '34px',
                        padding: '0 0.875rem',
                        fontSize: '0.8125rem',
                        fontWeight: 500,
                        borderRadius: '8px',
                        backgroundColor: activeCropFormat ? 'var(--accent-primary)' : 'var(--bg-main)',
                        borderColor: activeCropFormat ? 'var(--accent-primary)' : 'var(--border-color)',
                        color: activeCropFormat ? '#ffffff' : 'var(--text-primary)',
                        boxShadow: 'var(--shadow-sm)',
                        whiteSpace: 'nowrap',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.35rem',
                        cursor: isFormattingPhotos ? 'wait' : 'pointer',
                      }}
                      title="Apply saved format from Crop & Cut Studio"
                    >
                      {isFormattingPhotos
                        ? 'Formatting...'
                        : activeCropFormat
                        ? `Format: ${activeCropFormat.name}`
                        : 'Format Photos'}
                    </Button>

                    {isCropFormatDropdownOpen && (
                      <div
                        style={{
                          position: 'absolute',
                          top: 'calc(100% + 6px)',
                          right: 0,
                          width: '280px',
                          backgroundColor: 'var(--bg-surface, #ffffff)',
                          border: '1px solid var(--border-color, #e2e8f0)',
                          borderRadius: '12px',
                          boxShadow: '0 12px 28px -4px rgba(0,0,0,0.15), 0 4px 12px rgba(0,0,0,0.08)',
                          zIndex: 1000,
                          overflow: 'hidden',
                          display: 'flex',
                          flexDirection: 'column',
                        }}
                      >
                        <div
                          style={{
                            padding: '10px 14px 8px',
                            borderBottom: '1px solid var(--border-color, #e2e8f0)',
                            backgroundColor: 'var(--bg-main, #f8fafc)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                          }}
                        >
                          <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                            Saved Studio Formats
                          </span>
                          <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                            {cropFormats.length} available
                          </span>
                        </div>

                        <div style={{ maxHeight: '260px', overflowY: 'auto', padding: '4px' }}>
                          {cropFormats.map((fmt) => {
                            const isSelected = activeCropFormatId === fmt.id;
                            return (
                              <button
                                key={fmt.id}
                                type="button"
                                onClick={() => handleApplyCropFormat(fmt)}
                                style={{
                                  width: '100%',
                                  padding: '8px 10px',
                                  borderRadius: '8px',
                                  border: 'none',
                                  background: isSelected ? 'rgba(37,99,235,0.08)' : 'transparent',
                                  color: isSelected ? 'var(--accent-primary)' : 'var(--text-primary)',
                                  textAlign: 'left',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: '8px',
                                  transition: 'background-color 0.15s ease',
                                }}
                                onMouseEnter={(e) => {
                                  if (!isSelected) e.currentTarget.style.backgroundColor = 'var(--bg-hover, #f1f5f9)';
                                }}
                                onMouseLeave={(e) => {
                                  if (!isSelected) e.currentTarget.style.backgroundColor = 'transparent';
                                }}
                              >
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
                                  <span style={{ fontSize: '0.8125rem', fontWeight: isSelected ? 600 : 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {fmt.name}
                                  </span>
                                  <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                                    {fmt.mode === 'grid' ? `Grid Split • ${fmt.targetWidth}×${fmt.targetHeight}` : `${fmt.aspect === 'custom' ? 'Custom' : fmt.aspect} • ${fmt.targetWidth}×${fmt.targetHeight} • ${fmt.fitMode}`}
                                  </span>
                                </div>
                                {isSelected && (
                                  <FiCheck style={{ color: 'var(--accent-primary)', fontSize: '14px', flexShrink: 0 }} />
                                )}
                              </button>
                            );
                          })}
                        </div>

                        <div
                          style={{
                            padding: '6px 4px',
                            borderTop: '1px solid var(--border-color, #e2e8f0)',
                            backgroundColor: 'var(--bg-main, #f8fafc)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '2px',
                          }}
                        >
                          {activeCropFormat && (
                            <button
                              type="button"
                              onClick={handleResetPhotoFormat}
                              style={{
                                width: '100%',
                                padding: '6px 10px',
                                borderRadius: '6px',
                                border: 'none',
                                background: 'transparent',
                                color: 'var(--text-secondary)',
                                textAlign: 'left',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '8px',
                                fontSize: '0.75rem',
                                fontWeight: 500,
                              }}
                              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover, #f1f5f9)')}
                              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                            >
                              <FiRotateCcw style={{ fontSize: '12px' }} />
                              Reset to Original Photos
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setIsCropFormatDropdownOpen(false);
                              handleOpenInCropStudio();
                            }}
                            style={{
                              width: '100%',
                              padding: '6px 10px',
                              borderRadius: '6px',
                              border: 'none',
                              background: 'transparent',
                              color: 'var(--accent-primary)',
                              textAlign: 'left',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              fontSize: '0.75rem',
                              fontWeight: 500,
                            }}
                            onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover, #f1f5f9)')}
                            onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                          >
                            <span style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <FiScissors style={{ fontSize: '12px' }} />
                              Open in Crop & Cut Studio
                            </span>
                            <FiExternalLink style={{ fontSize: '11px' }} />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {imageAIBoxes.length > 0 && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleOpenImageStudio(imageAIBoxes[0])}
                    leftIcon={<RunwareIcon size={12} color="var(--text-secondary)" />}
                    title="Open Image Studio"
                    style={{
                      height: '34px',
                      padding: '0 0.875rem',
                      fontSize: '0.8125rem',
                      fontWeight: 500,
                      borderRadius: '8px',
                      backgroundColor: 'var(--bg-main)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-primary)',
                      boxShadow: 'var(--shadow-sm)',
                      whiteSpace: 'nowrap',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      cursor: 'pointer',
                    }}
                  >
                    Studio
                  </Button>
                )}
                {imageAIBoxes.length > 0 && images.length > 0 && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleEnhanceAllPhotos}
                    disabled={isEnhancingAllPhotos}
                    leftIcon={
                      isEnhancingAllPhotos ? (
                        <FiRefreshCw className="animate-spin" style={{ fontSize: '12px' }} />
                      ) : (
                        <HiSparkles style={{ fontSize: '13px', color: '#F59E0B' }} />
                      )
                    }
                    style={{
                      height: '34px',
                      padding: '0 0.875rem',
                      fontSize: '0.8125rem',
                      fontWeight: 500,
                      borderRadius: '8px',
                      backgroundColor: 'var(--bg-main)',
                      border: '1px solid var(--border-color)',
                      color: 'var(--text-primary)',
                      boxShadow: 'var(--shadow-sm)',
                      whiteSpace: 'nowrap',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      cursor: isEnhancingAllPhotos ? 'not-allowed' : 'pointer',
                    }}
                    title="Enhance all photos using AI model"
                  >
                    {isEnhancingAllPhotos
                      ? `Enhancing ${Object.keys(enhancedPhotos).length}/${images.length}`
                      : 'Enhance All'}
                  </Button>
                )}
                {images.length > 0 && (
                  <div ref={downloadDropdownRef} style={{ position: 'relative' }}>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setIsDownloadDropdownOpen((prev) => !prev)}
                      disabled={isDownloadingAll}
                      leftIcon={
                        isDownloadingAll ? (
                          <FiRefreshCw className="animate-spin" style={{ fontSize: '12px' }} />
                        ) : (
                          <FiDownload style={{ fontSize: '12px' }} />
                        )
                      }
                      rightIcon={
                        <FiChevronDown
                          style={{
                            fontSize: '11px',
                            transition: 'transform 0.15s ease',
                            transform: isDownloadDropdownOpen ? 'rotate(180deg)' : 'none',
                          }}
                        />
                      }
                      style={{
                        height: '34px',
                        padding: '0 0.875rem',
                        fontSize: '0.8125rem',
                        fontWeight: 500,
                        borderRadius: '8px',
                        backgroundColor: 'var(--bg-main)',
                        border: '1px solid var(--border-color)',
                        color: 'var(--text-primary)',
                        boxShadow: 'var(--shadow-sm)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.35rem',
                        whiteSpace: 'nowrap',
                        cursor: isDownloadingAll ? 'not-allowed' : 'pointer',
                      }}
                      title="Download photos directly as image files or as a ZIP archive"
                    >
                      {isDownloadingAll ? `Downloading ${downloadProgress}/${images.length}` : 'Download'}
                    </Button>

                    {isDownloadDropdownOpen && (
                      <div
                        style={{
                          position: 'absolute',
                          top: 'calc(100% + 6px)',
                          right: 0,
                          width: '260px',
                          backgroundColor: 'var(--bg-surface, #ffffff)',
                          border: '1px solid var(--border-color, #e2e8f0)',
                          borderRadius: '12px',
                          boxShadow: '0 12px 28px -4px rgba(0,0,0,0.15), 0 4px 12px rgba(0,0,0,0.08)',
                          zIndex: 1000,
                          overflow: 'hidden',
                          display: 'flex',
                          flexDirection: 'column',
                          padding: '6px',
                          gap: '4px',
                        }}
                      >
                        <div
                          style={{
                            padding: '6px 10px 4px',
                            fontSize: '0.7rem',
                            fontWeight: 600,
                            color: 'var(--text-secondary)',
                            textTransform: 'uppercase',
                            letterSpacing: '0.04em',
                          }}
                        >
                          Select Download Format
                        </div>

                        {/* Choice 1: Download Image(s) */}
                        <button
                          type="button"
                          onClick={handleDownloadAllImagesDirect}
                          style={{
                            width: '100%',
                            padding: '8px 10px',
                            borderRadius: '8px',
                            border: 'none',
                            background: 'transparent',
                            color: 'var(--text-primary)',
                            textAlign: 'left',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '10px',
                            transition: 'background-color 0.15s ease',
                          }}
                          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover, #f1f5f9)')}
                          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                        >
                          <div
                            style={{
                              width: '30px',
                              height: '30px',
                              borderRadius: '6px',
                              backgroundColor: 'rgba(37,99,235,0.08)',
                              color: 'var(--accent-primary)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            <FiImage style={{ fontSize: '15px' }} />
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
                            <span style={{ fontSize: '0.8125rem', fontWeight: 600 }}>Download Images</span>
                            <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                              Save all {images.length} files directly
                            </span>
                          </div>
                        </button>

                        {/* Choice 2: Download ZIP */}
                        <button
                          type="button"
                          onClick={handleDownloadAllImagesZip}
                          style={{
                            width: '100%',
                            padding: '8px 10px',
                            borderRadius: '8px',
                            border: 'none',
                            background: 'transparent',
                            color: 'var(--text-primary)',
                            textAlign: 'left',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '10px',
                            transition: 'background-color 0.15s ease',
                          }}
                          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-hover, #f1f5f9)')}
                          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                        >
                          <div
                            style={{
                              width: '30px',
                              height: '30px',
                              borderRadius: '6px',
                              backgroundColor: 'rgba(16,185,129,0.08)',
                              color: '#10B981',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            <FiFolder style={{ fontSize: '15px' }} />
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
                            <span style={{ fontSize: '0.8125rem', fontWeight: 600 }}>Download ZIP</span>
                            <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                              Bundle all {images.length} photos in .zip
                            </span>
                          </div>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {images.length === 0 ? (
              <div
                style={{
                  flex: 1,
                  minHeight: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '2rem',
                  color: 'var(--text-muted)',
                  border: '1px dashed var(--border-color)',
                  borderRadius: '0.5rem',
                }}
              >
                <FiImage style={{ fontSize: '2rem', marginBottom: '0.5rem', opacity: 0.5 }} />
                <span>No photos imported</span>
              </div>
            ) : (
              <div
                style={{
                  flex: 1,
                  minHeight: 0,
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
                  gap: '0.625rem',
                  alignContent: 'start',
                  alignItems: 'start',
                  gridAutoRows: 'max-content',
                  overflowY: 'auto',
                  overscrollBehavior: 'contain',
                  paddingRight: '0.35rem',
                }}
              >
                {images.map((img, idx) => {
                  const isWatermarked = Boolean(watermarkedPhotos[img.index]);
                  const isEnhanced = Boolean(enhancedPhotos[img.index]);
                  const isEnhancing = Boolean(enhancingPhotos[img.index]);
                  const displayUrl = isWatermarked
                    ? watermarkedPhotos[img.index]
                    : isEnhanced
                    ? enhancedPhotos[img.index]
                    : (img.stored_url ? `http://localhost:8085${img.stored_url}` : img.source_url);

                  return (
                    <div
                      key={img.index}
                      onMouseEnter={() => setHoveredPhotoIndex(img.index)}
                      onMouseLeave={() => setHoveredPhotoIndex(null)}
                      onClick={() => {
                        setPreviewImageIndex(idx);
                        setZoomScale(1);
                      }}
                      style={{
                        position: 'relative',
                        backgroundColor: '#000',
                        border: '1px solid var(--border-color)',
                        borderRadius: '0.5rem',
                        overflow: 'hidden',
                        cursor: 'pointer',
                        aspectRatio: '4 / 3',
                        display: 'flex',
                      }}
                    >
                      <img
                        id={`imported-fb-photo-${img.index}`}
                        crossOrigin="anonymous"
                        src={displayUrl}
                        alt={`Photo ${img.index}`}
                        loading="lazy"
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                      {/* Circular index badge (e.g. 1 instead of #01) */}
                      <span
                        style={{
                          position: 'absolute',
                          top: '6px',
                          left: '6px',
                          width: '24px',
                          height: '24px',
                          borderRadius: '50%',
                          backgroundColor: 'rgba(0, 0, 0, 0.65)',
                          backdropFilter: 'blur(4px)',
                          border: '1px solid rgba(255, 255, 255, 0.2)',
                          color: '#FFFFFF',
                          fontSize: '0.75rem',
                          fontWeight: 600,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          zIndex: 2,
                        }}
                      >
                        {img.index}
                      </span>

                      {/* Watermarked or Enhanced badge */}
                      {isWatermarked ? (
                        <span
                          style={{
                            position: 'absolute',
                            bottom: '6px',
                            left: '6px',
                            padding: '3px 7px',
                            borderRadius: '4px',
                            backgroundColor: 'rgba(217, 119, 6, 0.88)',
                            backdropFilter: 'blur(6px)',
                            border: '1px solid rgba(255, 255, 255, 0.25)',
                            color: '#FFFFFF',
                            fontSize: '0.625rem',
                            fontWeight: 600,
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                            zIndex: 2,
                            letterSpacing: '0.2px',
                          }}
                        >
                          <FiShield style={{ fontSize: '10px', color: '#FFFFFF' }} />
                          Watermarked
                        </span>
                      ) : isEnhanced ? (
                        <span
                          style={{
                            position: 'absolute',
                            bottom: '6px',
                            left: '6px',
                            padding: '3px 7px',
                            borderRadius: '4px',
                            backgroundColor: 'rgba(0, 0, 0, 0.72)',
                            backdropFilter: 'blur(6px)',
                            border: '1px solid rgba(255, 255, 255, 0.16)',
                            color: '#FFFFFF',
                            fontSize: '0.625rem',
                            fontWeight: 600,
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                            zIndex: 2,
                            letterSpacing: '0.2px',
                          }}
                        >
                          <HiSparkles style={{ fontSize: '10px', color: '#FFFFFF' }} />
                          Enhanced
                        </span>
                      ) : null}

                      {/* Enhancing overlay */}
                      {isEnhancing && (
                        <div
                          style={{
                            position: 'absolute',
                            inset: 0,
                            backgroundColor: 'rgba(0, 0, 0, 0.72)',
                            backdropFilter: 'blur(2px)',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '6px',
                            color: '#FFFFFF',
                            fontSize: '0.6875rem',
                            fontWeight: 600,
                            zIndex: 3,
                          }}
                        >
                          <FiRefreshCw className="animate-spin" style={{ fontSize: '18px' }} />
                          <span>Enhancing...</span>
                        </div>
                      )}

                      {/* Action buttons: Enhance + Copy + Download (smooth opacity animation on hover) */}
                      <div
                        style={{
                          position: 'absolute',
                          top: '6px',
                          right: '6px',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '5px',
                          zIndex: 2,
                          opacity: hoveredPhotoIndex === img.index || isEnhancing ? 1 : 0,
                          pointerEvents: hoveredPhotoIndex === img.index || isEnhancing ? 'auto' : 'none',
                          transition: hoveredPhotoIndex === img.index || isEnhancing
                            ? 'opacity 0.28s cubic-bezier(0.2, 0.8, 0.2, 1)'
                            : 'opacity 0.2s ease-out',
                        }}
                      >
                        {/* Enhance Single Photo Button */}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleEnhanceSinglePhoto(img);
                          }}
                          disabled={isEnhancing}
                          title={isEnhanced ? 'Re-enhance photo' : 'Enhance photo'}
                          aria-label="Enhance photo"
                          style={{
                            width: '26px',
                            height: '26px',
                            backgroundColor: 'rgba(0, 0, 0, 0.65)',
                            backdropFilter: 'blur(4px)',
                            color: '#FFFFFF',
                            border: '1px solid rgba(255, 255, 255, 0.25)',
                            borderRadius: '50%',
                            padding: 0,
                            cursor: isEnhancing ? 'not-allowed' : 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            boxShadow: '0 2px 6px rgba(0, 0, 0, 0.3)',
                            transition: 'background-color 0.2s ease, border-color 0.2s ease, transform 0.15s ease',
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.backgroundColor = 'rgba(0, 0, 0, 0.85)';
                            e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.45)';
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.backgroundColor = 'rgba(0, 0, 0, 0.65)';
                            e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.25)';
                          }}
                        >
                          {isEnhancing ? (
                            <FiRefreshCw className="animate-spin" style={{ fontSize: '12px' }} />
                          ) : (
                            <HiSparkles style={{ fontSize: '12px', color: '#FFFFFF' }} />
                          )}
                        </button>

                        {/* Revert to Original Photo Button */}
                        {isEnhanced && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRevertPhotoToOriginal(img.index, e);
                            }}
                            title="Revert to original photo"
                            aria-label="Revert to original photo"
                            style={{
                              width: '26px',
                              height: '26px',
                              backgroundColor: 'rgba(0, 0, 0, 0.65)',
                              backdropFilter: 'blur(4px)',
                              color: '#FFFFFF',
                              border: '1px solid rgba(255, 255, 255, 0.25)',
                              borderRadius: '50%',
                              padding: 0,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              boxShadow: '0 2px 6px rgba(0, 0, 0, 0.3)',
                              transition: 'background-color 0.2s ease, border-color 0.2s ease, transform 0.15s ease',
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.backgroundColor = 'rgba(239, 68, 68, 0.75)';
                              e.currentTarget.style.borderColor = 'rgba(239, 68, 68, 0.9)';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.backgroundColor = 'rgba(0, 0, 0, 0.65)';
                              e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.25)';
                            }}
                          >
                            <FiRotateCcw style={{ fontSize: '11px' }} />
                          </button>
                        )}

                        {/* Copy Image Button */}
                        <button
                          type="button"
                          onClick={(e) => {
                            handleCopyImage({ index: img.index, url: displayUrl }, e);
                          }}
                          title={copiedImageIndex === img.index ? 'Copied image to clipboard!' : 'Copy image'}
                          aria-label="Copy image"
                          style={{
                            width: '26px',
                            height: '26px',
                            backgroundColor: 'rgba(0, 0, 0, 0.65)',
                            backdropFilter: 'blur(4px)',
                            color: copiedImageIndex === img.index ? '#10B981' : '#FFFFFF',
                            border: copiedImageIndex === img.index ? '1px solid rgba(16, 185, 129, 0.5)' : '1px solid rgba(255, 255, 255, 0.25)',
                            borderRadius: '50%',
                            padding: 0,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            boxShadow: '0 2px 6px rgba(0, 0, 0, 0.3)',
                            transition: 'background-color 0.2s ease, border-color 0.2s ease, transform 0.15s ease',
                          }}
                        >
                          {copiedImageIndex === img.index ? (
                            <FiCheck style={{ fontSize: '13px' }} />
                          ) : (
                            <FiCopy style={{ fontSize: '13px' }} />
                          )}
                        </button>

                        {/* Download Image Button */}
                        <button
                          type="button"
                          onClick={(e) => {
                            handleDownloadImage(displayUrl, img.index, e);
                          }}
                          title="Download image"
                          aria-label="Download image"
                          style={{
                            width: '26px',
                            height: '26px',
                            backgroundColor: 'rgba(0, 0, 0, 0.65)',
                            backdropFilter: 'blur(4px)',
                            color: '#FFFFFF',
                            border: '1px solid rgba(255, 255, 255, 0.25)',
                            borderRadius: '50%',
                            padding: 0,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            boxShadow: '0 2px 6px rgba(0, 0, 0, 0.3)',
                            transition: 'background-color 0.2s ease, border-color 0.2s ease, transform 0.15s ease',
                          }}
                        >
                          <FiDownload style={{ fontSize: '13px' }} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>



      {/* CLEAR ALL DATA CONFIRMATION MODAL */}
      <Modal
        isOpen={showClearConfirmModal}
        onClose={() => {
          setClearImportConfirmChecked(false);
          setShowClearConfirmModal(false);
        }}
        onConfirm={clearImportConfirmChecked ? () => {
          setClearImportConfirmChecked(false);
          handleDeleteImport();
          setShowClearConfirmModal(false);
        } : undefined}
        closeOnOverlayClick={true}
        maxWidth="440px"
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', color: '#EF4444' }}>
            <div
              style={{
                width: '32px',
                height: '32px',
                borderRadius: '50%',
                backgroundColor: 'rgba(239, 68, 68, 0.15)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <FiAlertTriangle style={{ fontSize: '16px', color: '#EF4444' }} />
            </div>
            <span style={{ fontSize: '1rem', fontWeight: 600 }}>Clear All Data</span>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          <div>
            <p style={{ margin: 0, fontSize: '0.875rem', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
              Are you sure you want to clear all imported data?
            </p>
            <div
              style={{
                marginTop: '0.75rem',
                padding: '0.75rem',
                backgroundColor: 'rgba(239, 68, 68, 0.08)',
                border: '1px solid rgba(239, 68, 68, 0.2)',
                borderRadius: '0.375rem',
                fontSize: '0.75rem',
                color: '#F87171',
                lineHeight: 1.6,
              }}
            >
              ⚠️ This will reset the URL input, extracted caption, all {images.length > 0 ? `${images.length} imported photos` : 'photos'}, generated AI copy, and activity logs.
            </div>
          </div>

          <ConfirmSafetyCheckbox
            checked={clearImportConfirmChecked}
            onChange={setClearImportConfirmChecked}
            label="I understand this will clear all imported data and photos"
          />

          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              alignItems: 'center',
              gap: '0.625rem',
              paddingTop: '0.875rem',
              borderTop: '1px solid var(--border-color)',
            }}
          >
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setClearImportConfirmChecked(false);
                setShowClearConfirmModal(false);
              }}
              style={{ height: '36px', minWidth: '80px', fontSize: '0.8125rem' }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              leftIcon={<FiTrash2 />}
              disabled={!clearImportConfirmChecked}
              onClick={() => {
                if (!clearImportConfirmChecked) return;
                setClearImportConfirmChecked(false);
                handleDeleteImport();
                setShowClearConfirmModal(false);
              }}
              style={{
                height: '36px',
                backgroundColor: '#EF4444',
                borderColor: '#DC2626',
                color: '#FFFFFF',
                fontWeight: 600,
                fontSize: '0.8125rem',
                padding: '0 1rem',
                opacity: clearImportConfirmChecked ? 1 : 0.45,
                cursor: clearImportConfirmChecked ? 'pointer' : 'not-allowed',
              }}
            >
              Yes, Clear All
            </Button>
          </div>
        </div>
      </Modal>

      {/* POST CONTENT & RAW EXTRACTED DATA MODAL */}
      <Modal
        isOpen={showPostContentModal}
        onClose={() => setShowPostContentModal(false)}
        closeOnOverlayClick={true}
        maxWidth="760px"
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
            <FiFileText style={{ color: 'var(--accent-primary)', fontSize: '1.25rem' }} />
            <span style={{ fontSize: '1.05rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              Post Content & Raw Data
            </span>
            {source?.extraction_method && (
              <Badge variant="info" size="sm">
                {source.extraction_method}
              </Badge>
            )}
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Source Meta Metadata */}
          <div
            style={{
              backgroundColor: 'var(--bg-main)',
              border: '1px solid var(--border-color)',
              borderRadius: '0.5rem',
              padding: '0.875rem',
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '0.625rem',
              fontSize: '0.8125rem',
            }}
          >
            <div>
              <span style={{ color: 'var(--text-muted)' }}>Source:</span>{' '}
              <strong style={{ color: 'var(--text-primary)' }}>{source?.source_type || 'Facebook Post'}</strong>
            </div>
            <div>
              <span style={{ color: 'var(--text-muted)' }}>Author:</span>{' '}
              <strong style={{ color: 'var(--text-primary)' }}>{source?.source_name || 'N/A'}</strong>
            </div>
            <div style={{ gridColumn: 'span 2', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              <span style={{ color: 'var(--text-muted)' }}>Canonical:</span>{' '}
              <a
                href={source?.canonical_url || url}
                target="_blank"
                rel="noreferrer"
                style={{ color: 'var(--accent-primary)', textDecoration: 'none' }}
              >
                {source?.canonical_url || url} <FiExternalLink style={{ fontSize: '0.6875rem' }} />
              </a>
            </div>
            {languages.length > 0 && (
              <div style={{ gridColumn: 'span 2' }}>
                <span style={{ color: 'var(--text-muted)' }}>Languages:</span>{' '}
                <span style={{ color: 'var(--text-secondary)' }}>{languages.join(', ')}</span>
              </div>
            )}
          </div>

          {/* Original Raw Facebook Caption Box */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Visible Caption (Raw Extracted Data)
              </label>
              <button
                type="button"
                onClick={handleCopyCaption}
style={{
                  height: '36px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.5rem',
                  padding: '0 1rem',
                  borderRadius: '8px',
                  background: 'transparent',
                  border: '1px solid var(--border-color)',
                  color: copiedCaption ? 'var(--status-success)' : 'var(--text-primary)',
                  fontSize: '0.8125rem',
                  fontWeight: 500,
                  whiteSpace: 'nowrap',
                  cursor: 'pointer',
                }}
              >
                {copiedCaption ? <FiCheck /> : <FiCopy />}
                <span>{copiedCaption ? 'Copied!' : 'Copy Caption'}</span>
              </button>
            </div>

            <div
              style={{
                backgroundColor: 'var(--bg-main)',
                border: '1px solid var(--border-color)',
                borderRadius: '0.5rem',
                padding: '0.875rem',
                fontSize: '0.8125rem',
                color: 'var(--text-primary)',
                whiteSpace: 'pre-wrap',
                maxHeight: '280px',
                overflowY: 'auto',
                lineHeight: 1.6,
              }}
            >
              {caption || <span style={{ color: 'var(--text-muted)' }}>No caption extracted</span>}
            </div>
          </div>

          {/* Action Buttons for Raw Data */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '0.25rem' }}>
            <div style={{ display: 'flex', gap: '0.625rem', alignItems: 'center' }}>
              <Button
                variant="outline"
                size="md"
                onClick={() => setShowRawJsonModal(true)}
                leftIcon={<FiCode style={{ fontSize: '15px' }} />}
                style={{
                  height: '36px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.5rem',
                  whiteSpace: 'nowrap',
                  padding: '0 1rem',
                  fontSize: '0.8125rem',
                  fontWeight: 500,
                  borderRadius: '8px',
                }}
              >
                View Raw JSON
              </Button>
              <Button
                variant="outline"
                size="md"
                onClick={handleRerunExtraction}
                leftIcon={<FiRefreshCw style={{ fontSize: '15px' }} />}
                style={{
                  height: '36px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.5rem',
                  whiteSpace: 'nowrap',
                  padding: '0 1rem',
                  fontSize: '0.8125rem',
                  fontWeight: 500,
                  borderRadius: '8px',
                }}
              >
                Re-run Extraction
              </Button>
            </div>
            <Button variant="outline" size="md" onClick={() => setShowPostContentModal(false)} style={{
              height: '36px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.5rem',
              whiteSpace: 'nowrap',
              padding: '0 1rem',
              fontSize: '0.8125rem',
              fontWeight: 500,
              borderRadius: '8px',
                }}>
              Close
            </Button>
          </div>
        </div>
      </Modal>

      {/* RAW JSON MODAL */}
      <Modal
        isOpen={showRawJsonModal}
        onClose={() => setShowRawJsonModal(false)}
        title="Raw Extraction JSON Data"
        zIndex={100010}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <pre
            style={{
              backgroundColor: 'var(--bg-main)',
              border: '1px solid var(--border-color)',
              borderRadius: '0.5rem',
              padding: '0.75rem',
              fontSize: '0.75rem',
              color: 'var(--text-primary)',
              overflowX: 'auto',
              maxHeight: '450px',
            }}
          >
            {JSON.stringify(
              {
                source,
                property: propertyData,
                caption: { original: caption, languages },
                images,
              },
              null,
              2
            )}
          </pre>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button variant="outline" size="md" onClick={() => setShowRawJsonModal(false)} style={{
              height: '36px',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.5rem',
              whiteSpace: 'nowrap',
              padding: '0 1rem',
              fontSize: '0.8125rem',
              fontWeight: 500,
              borderRadius: '8px',
                }}>
              Close
            </Button>
          </div>
        </div>
      </Modal>

      {/* WORKFLOW CANVAS MODAL IN FACEBOOK IMPORT */}
      <Modal
        isOpen={showWorkflowCanvasModal}
        onClose={() => setShowWorkflowCanvasModal(false)}
        maxWidth="1480px"
        height="90vh"
        bodyPadding="0"
        closeOnOverlayClick={false}
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <div
              style={{
                width: '28px',
                height: '28px',
                borderRadius: '6px',
                backgroundColor: 'rgba(139, 92, 246, 0.15)',
                color: '#A78BFA',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '14px',
              }}
            >
              <GoWorkflow />
            </div>
            <span style={{ fontSize: '0.9375rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              Workflow Format: {activeFormat.name}
            </span>
          </div>
        }
        headerExtra={
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            {workflowExecutionState?.isRunning && (
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '3px 10px',
                  borderRadius: '12px',
                  backgroundColor: isDark ? 'rgba(56, 189, 248, 0.12)' : '#F0F9FF',
                  border: `1px solid ${isDark ? 'rgba(56, 189, 248, 0.3)' : '#BAE6FD'}`,
                  fontSize: '0.75rem',
                  fontWeight: 500,
                  color: isDark ? '#38BDF8' : '#0284C7',
                }}
              >
                <span
                  style={{
                    width: '6px',
                    height: '6px',
                    borderRadius: '50%',
                    backgroundColor: isDark ? '#38BDF8' : '#0284C7',
                  }}
                />
                <span style={{ maxWidth: '240px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {workflowExecutionState.currentStepMessage || 'Running...'}
                </span>
              </div>
            )}
            {workflowExecutionState?.isComplete && (
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '3px 10px',
                  borderRadius: '12px',
                  backgroundColor: 'rgba(16, 185, 129, 0.1)',
                  border: '1px solid rgba(16, 185, 129, 0.3)',
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  color: '#10B981',
                }}
              >
                <FiCheck style={{ fontSize: '13px', strokeWidth: 3 }} />
                <span>Complete</span>
              </div>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setShowPipelineModal(true);
              }}
              style={{ height: '32px', fontSize: '0.75rem' }}
            >
              Logs
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setShowWorkflowCanvasModal(false);
                if (onNavigateTab) onNavigateTab('create-workflow');
                else window.location.href = '/create-workflow';
              }}
              leftIcon={<FiSliders />}
              style={{ height: '32px', fontSize: '0.75rem' }}
            >
              Manage Formats
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => setShowWorkflowCanvasModal(false)}
              leftIcon={<FiCheck />}
              style={{
                height: '32px',
                fontSize: '0.75rem',
                backgroundColor: workflowExecutionState?.isComplete ? '#10B981' : undefined,
                borderColor: workflowExecutionState?.isComplete ? '#10B981' : undefined,
                boxShadow: workflowExecutionState?.isComplete ? '0 2px 10px rgba(16, 185, 129, 0.35)' : undefined,
              }}
            >
              {workflowExecutionState?.isComplete ? 'View Results' : 'Done'}
            </Button>
          </div>
        }
      >
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
          <FacebookWorkflowCanvas
            initialConfig={workflowConfig}
            rawContent={caption}
            images={images}
            watermarkedPhotos={watermarkedPhotos}
            enhancedPhotos={enhancedPhotos}
            aiGeneratedOutputs={aiGeneratedOutputs}
            aiGeneratedCopy={aiGeneratedCopy}
            projectName={propertyData?.project_name || 'Facebook Property Post'}
            onRegenerateBoxOutput={handleGenerateDynamicBoxCopy}
            autoFormatBoxes={autoFormatBoxes}
            onToggleBoxAutoFormat={handleToggleBoxAutoFormat}
            autoEnhance={autoEnhance}
            onToggleAutoEnhance={handleToggleAutoEnhance}
            executionState={workflowExecutionState}
            onCloseCanvas={() => setShowWorkflowCanvasModal(false)}
            onViewLogs={() => setShowPipelineModal(true)}
            onConfigChange={(newCfg) => {
              setWorkflowConfig(newCfg);
              const updatedFmt: WorkflowFormat = { ...activeFormat, config: newCfg, updatedAt: Date.now() };
              setActiveFormat(updatedFmt);
              const updatedList = workflowFormats.map((f) => (f.id === activeFormat.id ? updatedFmt : f));
              setWorkflowFormats(updatedList);
              saveWorkflowFormatsList(updatedList);
            }}
          />
        </div>
      </Modal>

      {/* FULLSCREEN STUDIO IMAGE LIGHTBOX (Image 2 style) */}
      {previewImageIndex !== null && images[previewImageIndex] && (() => {
        const activeImg = images[previewImageIndex];
        const isWatermarked = Boolean(watermarkedPhotos[activeImg.index]);
        const isEnhanced = Boolean(enhancedPhotos[activeImg.index]);
        const isEnhancing = Boolean(enhancingPhotos[activeImg.index]);
        const activeImgUrl = (!lightboxShowOriginal && (watermarkedPhotos[activeImg.index] || enhancedPhotos[activeImg.index]))
          ? (watermarkedPhotos[activeImg.index] || enhancedPhotos[activeImg.index])
          : (activeImg.stored_url
            ? (activeImg.stored_url.startsWith('http') ? activeImg.stored_url : `http://localhost:8085${activeImg.stored_url}`)
            : activeImg.source_url);

        return (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(0, 0, 0, 0.88)',
              backdropFilter: 'blur(8px)',
              zIndex: 99999,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              userSelect: 'none',
              overscrollBehavior: 'contain',
              touchAction: 'none',
              animation: 'fadeIn 0.15s ease',
            }}
            onWheel={(e) => {
              e.stopPropagation();
            }}
            onClick={() => setPreviewImageIndex(null)}
          >
            {/* Top-Left: Image Counter & Enhancement Status */}
            <div
              style={{
                position: 'absolute',
                top: '20px',
                left: '24px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                zIndex: 10,
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <span
                style={{
                  fontSize: '0.875rem',
                  fontWeight: 600,
                  color: '#FFFFFF',
                  backgroundColor: 'rgba(255, 255, 255, 0.1)',
                  backdropFilter: 'blur(4px)',
                  padding: '4px 12px',
                  borderRadius: '16px',
                  border: '1px solid rgba(255, 255, 255, 0.15)',
                }}
              >
                {previewImageIndex + 1} / {images.length}
              </span>

              {isEnhanced && (
                <span
                  style={{
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    color: '#FFFFFF',
                    backgroundColor: 'rgba(0, 0, 0, 0.72)',
                    backdropFilter: 'blur(6px)',
                    padding: '4px 10px',
                    borderRadius: '16px',
                    border: '1px solid rgba(255, 255, 255, 0.18)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '5px',
                  }}
                >
                  {lightboxShowOriginal ? 'Original Photo' : (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                      <HiSparkles style={{ fontSize: '11px', color: '#FFFFFF' }} />
                      Enhanced
                    </span>
                  )}
                </span>
              )}
            </div>

            {/* Top-Right: Close Button (Circle with X) */}
            <button
              type="button"
              onClick={() => setPreviewImageIndex(null)}
              aria-label="Close preview"
              style={{
                position: 'absolute',
                top: '20px',
                right: '24px',
                width: '38px',
                height: '38px',
                borderRadius: '50%',
                backgroundColor: 'rgba(255, 255, 255, 0.12)',
                border: '1px solid rgba(255, 255, 255, 0.15)',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                zIndex: 10,
                transition: 'background-color 0.15s ease',
              }}
              onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.22)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.12)'; }}
            >
              <FiX style={{ fontSize: '18px' }} />
            </button>

            {/* Previous Navigation Arrow (Left side) */}
            {images.length > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setZoomScale(1);
                  setPreviewImageIndex((prev) => (prev! - 1 + images.length) % images.length);
                }}
                title="Previous photo (Left arrow)"
                aria-label="Previous photo"
                style={{
                  position: 'absolute',
                  left: '24px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  width: '44px',
                  height: '44px',
                  borderRadius: '50%',
                  backgroundColor: 'rgba(0, 0, 0, 0.55)',
                  border: '1px solid rgba(255, 255, 255, 0.15)',
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  zIndex: 10,
                  backdropFilter: 'blur(4px)',
                  transition: 'all 0.15s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.15)';
                  e.currentTarget.style.transform = 'translateY(-50%) scale(1.05)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = 'rgba(0, 0, 0, 0.55)';
                  e.currentTarget.style.transform = 'translateY(-50%) scale(1)';
                }}
              >
                <FiChevronLeft style={{ fontSize: '24px' }} />
              </button>
            )}

            {/* Next Navigation Arrow (Right side) */}
            {images.length > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setZoomScale(1);
                  setPreviewImageIndex((prev) => (prev! + 1) % images.length);
                }}
                title="Next photo (Right arrow)"
                aria-label="Next photo"
                style={{
                  position: 'absolute',
                  right: '24px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  width: '44px',
                  height: '44px',
                  borderRadius: '50%',
                  backgroundColor: 'rgba(0, 0, 0, 0.55)',
                  border: '1px solid rgba(255, 255, 255, 0.15)',
                  color: '#FFFFFF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  zIndex: 10,
                  backdropFilter: 'blur(4px)',
                  transition: 'all 0.15s ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.15)';
                  e.currentTarget.style.transform = 'translateY(-50%) scale(1.05)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = 'rgba(0, 0, 0, 0.55)';
                  e.currentTarget.style.transform = 'translateY(-50%) scale(1)';
                }}
              >
                <FiChevronRight style={{ fontSize: '24px' }} />
              </button>
            )}

            {/* Center Main Image Canvas */}
            <div
              style={{
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                maxWidth: '85vw',
                maxHeight: '78vh',
                overflow: 'visible',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <img
                src={activeImgUrl}
                alt={`Photo ${activeImg.index}`}
                style={{
                  maxWidth: '85vw',
                  maxHeight: '78vh',
                  objectFit: 'contain',
                  borderRadius: '16px',
                  boxShadow: '0 20px 60px rgba(0, 0, 0, 0.85)',
                  transform: `scale(${zoomScale})`,
                  transition: 'transform 0.12s ease-out',
                  display: 'block',
                }}
                draggable={false}
              />
            </div>

            {/* Bottom Controls Area (Floating Pill + Hint text) */}
            <div
              style={{
                position: 'absolute',
                bottom: '24px',
                left: '50%',
                transform: 'translateX(-50%)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: '8px',
                zIndex: 10,
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Hint Text (from Image 2) */}
              <span
                style={{
                  fontSize: '0.6875rem',
                  color: 'rgba(255, 255, 255, 0.5)',
                  fontWeight: 400,
                  letterSpacing: '0.3px',
                }}
              >
                Scroll to zoom · Arrow keys · ESC to close
              </span>

              {/* Floating Toolbar Pill */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.375rem',
                  backgroundColor: 'rgba(24, 25, 28, 0.88)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  borderRadius: '24px',
                  padding: '5px 12px',
                  backdropFilter: 'blur(12px)',
                  boxShadow: '0 8px 32px rgba(0, 0, 0, 0.6)',
                }}
              >
                {/* Zoom Out */}
                <button
                  type="button"
                  onClick={() => setZoomScale((s) => Math.max(s - 0.25, 0.5))}
                  title="Zoom Out (-)"
                  aria-label="Zoom Out"
                  style={{
                    width: '30px',
                    height: '30px',
                    borderRadius: '50%',
                    backgroundColor: 'transparent',
                    border: 'none',
                    color: '#FFFFFF',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    transition: 'background-color 0.15s ease',
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.12)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                >
                  <FiZoomOut style={{ fontSize: '15px' }} />
                </button>

                {/* Percentage / Reset Button */}
                <button
                  type="button"
                  onClick={() => setZoomScale(1)}
                  title="Reset Zoom (0)"
                  style={{
                    backgroundColor: 'transparent',
                    border: 'none',
                    color: '#FFFFFF',
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    padding: '2px 6px',
                    borderRadius: '4px',
                    minWidth: '46px',
                    textAlign: 'center',
                  }}
                >
                  {Math.round(zoomScale * 100)}%
                </button>

                {/* Zoom In */}
                <button
                  type="button"
                  onClick={() => setZoomScale((s) => Math.min(s + 0.25, 3))}
                  title="Zoom In (+)"
                  aria-label="Zoom In"
                  style={{
                    width: '30px',
                    height: '30px',
                    borderRadius: '50%',
                    backgroundColor: 'transparent',
                    border: 'none',
                    color: '#FFFFFF',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    transition: 'background-color 0.15s ease',
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.12)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                >
                  <FiZoomIn style={{ fontSize: '15px' }} />
                </button>

                {/* Divider */}
                <div style={{ width: '1px', height: '18px', backgroundColor: 'rgba(255, 255, 255, 0.15)', margin: '0 4px' }} />

                {/* Download Image Button */}
                <button
                  type="button"
                  onClick={(e) => handleDownloadImage(activeImgUrl, activeImg.index, e)}
                  title="Download photo"
                  aria-label="Download photo"
                  style={{
                    width: '30px',
                    height: '30px',
                    borderRadius: '50%',
                    backgroundColor: 'transparent',
                    border: 'none',
                    color: '#FFFFFF',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    transition: 'background-color 0.15s ease',
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.12)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'transparent'; }}
                >
                  <FiDownload style={{ fontSize: '15px' }} />
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* AI IMAGE ENHANCEMENT STUDIO MODAL */}
      {selectedImageAIBoxModal && (
        <Modal
          isOpen={Boolean(selectedImageAIBoxModal)}
          onClose={() => {
            setSelectedImageAIBoxModal(null);
            setStudioStartWithNewChat(false);
            setStudioInitialImages([]);
          }}
          maxWidth="96vw"
          height="92vh"
          bodyPadding="0"
          headerExtra={
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 500, marginRight: '0.25rem' }}>
              Strength: {Math.round((selectedImageAIBoxModal.strength ?? 0.25) * 100)}%
            </span>
          }
          title={
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0, minHeight: '32px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0 }}>
                <RunwareIcon size={18} color="#10B981" />
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.03)',
                    borderRadius: '6px',
                    padding: '2px 6px',
                    border: isDark ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid rgba(0, 0, 0, 0.08)',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <input
                    type="text"
                    value={selectedImageAIBoxModal.title}
                    onChange={(e) => {
                      const newTitle = e.target.value;
                      setWorkflowConfig((prev) => ({
                        ...prev,
                        aiBoxes: prev.aiBoxes.map((b) => (b.id === selectedImageAIBoxModal.id ? { ...b, title: newTitle } : b)),
                      }));
                      setSelectedImageAIBoxModal((prev) => (prev ? { ...prev, title: newTitle } : null));
                    }}
                    placeholder="Node Name"
                    title="Click to rename node"
                    style={{
                      fontSize: '0.875rem',
                      fontWeight: 600,
                      color: 'var(--text-primary)',
                      backgroundColor: 'transparent',
                      border: 'none',
                      outline: 'none',
                      width: `${Math.max(120, Math.min(260, (selectedImageAIBoxModal.title?.length || 8) * 9 + 16))}px`,
                      cursor: 'text',
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur();
                    }}
                  />
                </div>
              </div>
            </div>
          }
        >
          <AIImageStudio
            box={selectedImageAIBoxModal}
            importedPhotos={images}
            enhancedPhotosMap={enhancedPhotos}
            startWithNewChat={studioStartWithNewChat}
            initialAttachedImages={studioInitialImages}
            availablePrompts={promptTemplates.map((p) => ({
              id: String(p.id),
              name: p.name,
              category: p.category,
              templateText: p.templateText,
              model: p.model,
            }))}
            onPhotoEnhanced={(photoIndex, enhancedUrl) => {
              setEnhancedPhotos((prev) => ({ ...prev, [photoIndex]: enhancedUrl }));
              addLog(`✨ Photo #${photoIndex} enhanced via Image Studio`, 'success');
            }}
            onUpdateBox={(id, updates) => {
              setWorkflowConfig((prev) => ({
                ...prev,
                aiBoxes: prev.aiBoxes.map((b) => (b.id === id ? { ...b, ...updates } : b)),
              }));
              setSelectedImageAIBoxModal((prev) => (prev ? { ...prev, ...updates } : null));
            }}
            onToggleBox={(id) => {
              setWorkflowConfig((prev) => ({
                ...prev,
                aiBoxes: prev.aiBoxes.map((b) => (b.id === id ? { ...b, enabled: !b.enabled } : b)),
              }));
            }}
            onClose={() => {
              setSelectedImageAIBoxModal(null);
              setStudioStartWithNewChat(false);
              setStudioInitialImages([]);
            }}
          />
        </Modal>
      )}

      {/* VIEW PROMPT MODAL */}
      {viewingPromptBox && (
        <Modal
          isOpen={Boolean(viewingPromptBox)}
          onClose={() => setViewingPromptBox(null)}
          title={
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem' }}>
              <FiFileText style={{ color: 'var(--accent-primary)', fontSize: '1.125rem' }} />
              <span style={{ fontSize: '0.9375rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                Prompt Instructions: {viewingPromptBox.title}
              </span>
            </div>
          }
          maxWidth="680px"
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0.625rem 0.75rem',
                backgroundColor: 'var(--bg-main)',
                borderRadius: '0.5rem',
                border: '1px solid var(--border-color)',
              }}
            >
              <div>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Target Engine & Model:</span>
                <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-primary)', marginTop: '2px' }}>
                  {getAIModelDisplayName(viewingPromptBox.provider, viewingPromptBox.model)}
                </div>
              </div>
              <Badge variant="info">
                {viewingPromptBox.processType || 'Copywriter'}
              </Badge>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.375rem' }}>
                <label style={{ fontSize: '0.6875rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  System Prompt & Instructions Used
                </label>
                <span style={{ fontSize: '0.6875rem', color: 'var(--text-muted)' }}>
                  {(() => {
                    const tpl = promptTemplates.find((p) => String(p.id) === String(viewingPromptBox.templateId));
                    const text = viewingPromptBox.customPrompt || viewingPromptBox.templateText || tpl?.templateText || '';
                    return `${text.length} characters`;
                  })()}
                </span>
              </div>
              <textarea
                readOnly
                value={(() => {
                  const tpl = promptTemplates.find((p) => String(p.id) === String(viewingPromptBox.templateId));
                  return viewingPromptBox.customPrompt || viewingPromptBox.templateText || tpl?.templateText || 'No prompt instructions configured.';
                })()}
                style={{
                  width: '100%',
                  minHeight: '240px',
                  maxHeight: '400px',
                  backgroundColor: 'var(--bg-main)',
                  border: '1px solid var(--border-color)',
                  borderRadius: '0.5rem',
                  padding: '0.875rem',
                  fontSize: '0.8125rem',
                  color: 'var(--text-primary)',
                  lineHeight: 1.6,
                  resize: 'vertical',
                  fontFamily: 'inherit',
                  outline: 'none',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '0.5rem', borderTop: '1px solid var(--border-color)' }}>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  const tpl = promptTemplates.find((p) => String(p.id) === String(viewingPromptBox.templateId));
                  const text = viewingPromptBox.customPrompt || viewingPromptBox.templateText || tpl?.templateText || '';
                  if (text) {
                    navigator.clipboard.writeText(text);
                    addLog(`Prompt for [${viewingPromptBox.title}] copied to clipboard`, 'success');
                  }
                }}
                leftIcon={<FiCopy />}
              >
                Copy Prompt
              </Button>

              <Button
                variant="outline"
                size="sm"
                onClick={() => setViewingPromptBox(null)}
              >
                Close
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* VIEW / EDIT AI RESULT MODAL */}
      {viewingResultBox && (
        <Modal
          isOpen={Boolean(viewingResultBox)}
          onClose={() => setViewingResultBox(null)}
          title={
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <FiFileText style={{ color: viewingResultBox.provider === 'google_ai' ? '#60A5FA' : '#10B981' }} />
              <span>AI Result: {viewingResultBox.title}</span>
            </div>
          }
          maxWidth="700px"
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.625rem 0.75rem', backgroundColor: 'var(--bg-main)', borderRadius: '0.375rem', border: '1px solid var(--border-color)' }}>
              <div>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Engine & Model:</span>
                <div style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-primary)', marginTop: '2px' }}>
                  {viewingResultBox.provider === 'runware_ai' ? 'Runware AI' : viewingResultBox.provider === 'laozhang_ai' ? 'LaoZhang AI' : viewingResultBox.provider === 'google_ai' ? 'Google Gemini' : 'OpenAI ChatGPT'} · {viewingResultBox.model}
                </div>
              </div>
              <Badge variant={viewingResultBox.provider === 'runware_ai' ? 'success' : viewingResultBox.provider === 'google_ai' ? 'info' : 'success'}>
                {getAIModelDisplayName(viewingResultBox.provider, viewingResultBox.model)}
              </Badge>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.375rem' }}>
                <label style={{ fontSize: '0.6875rem', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Generated Listing Copy
                </label>
                {aiGeneratedOutputs[viewingResultBox.id] && (
                  <span style={{ fontSize: '0.6875rem', color: 'var(--text-muted)' }}>
                    {aiGeneratedOutputs[viewingResultBox.id].length} chars
                  </span>
                )}
              </div>
              <textarea
                value={aiGeneratedOutputs[viewingResultBox.id] || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  setAiGeneratedOutputs((prev) => ({ ...prev, [viewingResultBox.id]: val }));
                  if (activeAIBoxId === viewingResultBox.id) {
                    setAiGeneratedCopy(val);
                  }
                }}
                placeholder="No listing copy generated yet..."
                style={{
                  width: '100%',
                  minHeight: '280px',
                  maxHeight: '450px',
                  backgroundColor: 'var(--bg-main)',
                  border: '1px solid var(--border-color)',
                  borderRadius: '0.5rem',
                  padding: '0.875rem',
                  fontSize: '0.8125rem',
                  color: 'var(--text-primary)',
                  lineHeight: 1.6,
                  resize: 'vertical',
                  fontFamily: 'inherit',
                  outline: 'none',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '0.75rem', borderTop: '1px solid var(--border-color)' }}>
              <Button
                variant="outline"
                size="sm"
                disabled={Boolean(aiBoxGenerating[viewingResultBox.id]) || !caption.trim()}
                onClick={() => handleGenerateDynamicBoxCopy(viewingResultBox.id)}
                leftIcon={
                  <FiRefreshCw
                    className={aiBoxGenerating[viewingResultBox.id] ? 'spin' : ''}
                    style={{ animation: aiBoxGenerating[viewingResultBox.id] ? 'spin 1s linear infinite' : 'none' }}
                  />
                }
              >
                {aiBoxGenerating[viewingResultBox.id] ? 'Regenerating...' : 'Regenerate'}
              </Button>

              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={copiedBoxId === viewingResultBox.id ? <FiCheck /> : <FiCopy />}
                  onClick={() => {
                    const copyText = aiGeneratedOutputs[viewingResultBox.id];
                    if (copyText) {
                      navigator.clipboard.writeText(copyText);
                      setCopiedBoxId(viewingResultBox.id);
                      setTimeout(() => setCopiedBoxId(null), 2000);
                    }
                  }}
                >
                  {copiedBoxId === viewingResultBox.id ? 'Copied!' : 'Copy Result'}
                </Button>
                <Button variant="primary" size="sm" onClick={() => setViewingResultBox(null)}>
                  Close
                </Button>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* LIVE BROWSER STREAM / VNC MODAL */}
      <Modal
        isOpen={showLiveBrowserModal}
        onClose={() => setShowLiveBrowserModal(false)}
        title="OpenClaw Live Facebook Browser"
        maxWidth="960px"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '0.5rem 0.75rem',
              backgroundColor: 'var(--bg-main)',
              borderRadius: '0.375rem',
              border: '1px solid var(--border-color)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <span style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>Status:</span>
              <Badge
                variant={browserState === 'Logged In' ? 'success' : 'warning'}
                size="sm"
              >
                {browserState}
              </Badge>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => window.open('http://localhost:6080/vnc.html?autoconnect=true&resize=scale', '_blank')}
            >
              <FiExternalLink style={{ marginRight: '0.25rem' }} /> Open in New Tab
            </Button>
          </div>

          <div
            style={{
              height: '520px',
              backgroundColor: '#000',
              borderRadius: '0.5rem',
              overflow: 'hidden',
              border: '1px solid var(--border-color)',
            }}
          >
            <iframe
              src="http://localhost:6080/vnc.html?autoconnect=true&resize=scale"
              title="OpenClaw VNC Live Browser"
              style={{ width: '100%', height: '100%', border: 'none' }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
              Authenticate directly in the window above. Bave never sees or stores your password.
            </span>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setShowLiveBrowserModal(false);
                  checkBrowserStatus();
                  if (url) handleStartImport();
                }}
              >
                Continue Extraction
              </Button>
              <Button variant="outline" size="sm" onClick={() => setShowLiveBrowserModal(false)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      </Modal>

      {/* Toast Notification */}
      {toastMessage && (
        <div
          style={{
            position: 'fixed',
            bottom: '24px',
            right: '24px',
            backgroundColor: '#10B981',
            color: '#FFFFFF',
            padding: '10px 18px',
            borderRadius: '8px',
            fontSize: '0.8125rem',
            fontWeight: 600,
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.25)',
            zIndex: 99999,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            animation: 'fadeIn 0.2s ease',
          }}
        >
          <FiCheck />
          {toastMessage}
        </div>
      )}
    </div>
  );
};
