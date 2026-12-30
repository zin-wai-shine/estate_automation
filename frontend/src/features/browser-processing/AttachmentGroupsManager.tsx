import React, { useState, useMemo, useEffect } from 'react';
import { apiUrl } from '../../services/apiClient';
import {
  FiLayers,
  FiUpload,
  FiFolder,
  FiCheck,
  FiCheckSquare,
  FiPlus,
  FiMinus,
  FiTrash2,
  FiChevronDown,
  FiChevronUp,
  FiX,
  FiImage,
  FiMonitor,
  FiRefreshCw,
  FiLoader,
} from 'react-icons/fi';
import { ToggleSwitch } from '../../components/ui/ToggleSwitch';
import { Select } from '../../components/ui/Select';
import { LazyImage } from '../../components/ui/LazyImage';
import { Skeleton } from '../../components/ui/Skeleton';
import { matchesFormatEvent } from '../workflow/canvasIsolationStorage';
import {
  findBestMatchingCondoFolder,
  matchesCondoFolder,
  normalizeCondoSearchText,
} from './condoSearchUtils';
import { extractCleanCondoNameFromAiText } from './browserPromptUtils';
import {
  saveGroupReferenceImage,
  loadGroupReferenceImage,
  deleteGroupReferenceImage,
} from './referenceImageStorage';
import type { WorkflowImageSource } from './ChromeTabGroupConnectDrawer';
export type { WorkflowImageSource };

export interface WorkflowTextSourceOption {
  id: string;
  title: string;
  subtitle?: string;
  text?: string;
}

export interface AttachmentStep {
  id: string;
  title: string;
  count: number;
  sourceType: 'folder' | 'upload' | 'workflow' | 'enhanced' | 'reference';
  workflowSourceId?: string;
  folderName: string;
  folderSourceType?: 'local' | 'gdrive';
  folderBasePath?: string;
  folderDriveUrl?: string;
  folderLookupSourceId?: string; // 'manual' / undefined = manual subfolder picker; or workflow node ID (e.g. 'get-content' or 'ai-box-...')
  folderImages?: Array<{ filename: string; data_url?: string; full_path?: string; index?: number }>;
  imageSelection?: string;
  uploadedUrls?: string[];
  referenceImageUrl?: string;
  selectedIndices?: number[];
  enabled: boolean;
}

export function extractCondoLookupQuery(rawText?: string): string {
  const cleaned = extractCleanCondoNameFromAiText(rawText);
  if (cleaned) return cleaned;
  const raw = String(rawText || '').trim();
  if (!raw) return '';
  const first = raw
    .slice(0, 260)
    .split(/\r?\n/)
    .map((l) =>
      l
        .replace(/^[\s\*#\-•`"'"]+/, '')
        .replace(/[\s\*`"'"]+$/, '')
        .replace(/^(condo name|project name|condominium|project|ชื่อโครงการ|โครงการ)[\s:：\-–—]+/i, '')
        .trim()
    )
    .find((l) => l.length > 0 && l.toUpperCase() !== 'NOT_FOUND');
  return first || '';
}

export async function resolveDynamicFolderStepsPhotos(
  steps: AttachmentStep[],
  textOutputs: Record<string, string> = {},
  fallbackCondoName: string = ''
): Promise<string[]> {
  if (!Array.isArray(steps) || steps.length === 0) return [];
  const collected: string[] = [];

  for (const step of steps) {
    if (step.enabled === false) continue;
    const count = Math.max(1, step.count || 1);

    if (step.sourceType === 'upload') {
      (step.uploadedUrls || []).slice(0, count).forEach((u) => {
        if (u) collected.push(u);
      });
      continue;
    }

    if (step.sourceType === 'folder') {
      const lookupSrc = (step.folderLookupSourceId || '').trim();
      const useWorkflowLookup = Boolean(lookupSrc && lookupSrc !== 'manual');
      let targetFolder = (step.folderName || '').trim();

      if (useWorkflowLookup) {
        const rawSrcText = textOutputs[lookupSrc] || '';
        const queryName = extractCondoLookupQuery(rawSrcText) || (fallbackCondoName || '').trim();
        if (queryName) targetFolder = queryName;
      }

      const srcType = step.folderSourceType === 'gdrive' ? 'gdrive' : 'local';
      let urlsForStep: string[] = [];

      if (srcType === 'gdrive') {
        const driveUrl = (step.folderDriveUrl || '').trim();
        if (driveUrl) {
          try {
            const resp = await fetch(apiUrl('/api/google-drive/list-folder-images'), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                driveUrl,
                folderName: targetFolder,
                maxCount: 30,
              }),
            });
            const data = await resp.json();
            if (data?.status === 'ok' && Array.isArray(data.images)) {
              urlsForStep = data.images
                .map((im: any) => {
                  const u = String(im.url || im.data_url || '');
                  return u.startsWith('/') ? apiUrl(u) : u;
                })
                .filter(Boolean);
            }
          } catch {}
        }
      } else {
        const baseDir = (step.folderBasePath || DEFAULT_CONDO_BASE_DIR).trim() || DEFAULT_CONDO_BASE_DIR;
        if (targetFolder || baseDir) {
          try {
            const resp = await fetch(
              `http://127.0.0.1:9224/condo-images?condo_name=${encodeURIComponent(targetFolder)}&folder=${encodeURIComponent(targetFolder)}&base_dir=${encodeURIComponent(baseDir)}`
            );
            const data = await resp.json();
            const rawList = (data?.available_images && data.available_images.length > 0)
              ? data.available_images
              : (data?.images || []);
            urlsForStep = rawList
              .map((im: any) => String(im.data_url || im.url || im.full_path || ''))
              .filter(Boolean);
          } catch {}
        }
      }

      if (urlsForStep.length === 0 && !useWorkflowLookup && Array.isArray(step.folderImages)) {
        urlsForStep = step.folderImages
          .map((im) => im.data_url || im.full_path || '')
          .filter(Boolean);
      }

      if (urlsForStep.length > 0) {
        if (!useWorkflowLookup && Array.isArray(step.selectedIndices) && step.selectedIndices.length > 0) {
          const picked = step.selectedIndices
            .map((idx) => urlsForStep[idx])
            .filter(Boolean)
            .slice(0, count);
          collected.push(...picked);
        } else {
          collected.push(...urlsForStep.slice(0, count));
        }
      }
    }
  }

  return collected;
}

export interface ResolvedAttachedPhoto {
  index: number;
  filename: string;
  url: string;
  data_url: string;
  full_path?: string;
}

export function resolveAttachedPhotosFromSteps(
  steps: AttachmentStep[],
  workflowImageSources: WorkflowImageSource[] = [],
  propertyImages: Array<{ url: string; index?: number; filename?: string }> = [],
  enhancedImages: Array<{ url: string; index?: number; filename?: string }> = [],
  _condoName: string = '',
  strictWorkflowSources: boolean = false
): ResolvedAttachedPhoto[] {
  const result: ResolvedAttachedPhoto[] = [];
  if (!Array.isArray(steps)) return result;

  let globalIndex = 1;
  for (const step of steps) {
    if (step.enabled === false) continue;
    const count = Math.max(1, step.count || 1);

    if (step.sourceType === 'reference') {
      const refUrl = (step.referenceImageUrl || '').trim();
      if (refUrl) {
        result.push({
          index: globalIndex++,
          filename: step.title ? `${step.title} (Reference)` : 'Reference Image',
          url: refUrl,
          data_url: refUrl,
        });
      }
    } else if (step.sourceType === 'upload') {
      const urls = step.uploadedUrls || [];
      if (urls.length > 0) {
        const validIndices = (step.selectedIndices || []).filter((idx) => typeof idx === 'number' && idx >= 0 && idx < urls.length);
        const chosen = validIndices.length > 0
          ? validIndices.map((idx) => urls[idx]).filter(Boolean)
          : urls.slice(0, count);
        for (let i = 0; i < chosen.length; i++) {
          result.push({
            index: globalIndex++,
            filename: `Upload Photo #${i + 1}`,
            url: chosen[i],
            data_url: chosen[i],
          });
        }
      }
    } else if (step.sourceType === 'folder') {
      const fImgs = step.folderImages || [];
      if (fImgs.length > 0) {
        const validIndices = (step.selectedIndices || []).filter((idx) => typeof idx === 'number' && idx >= 0 && idx < fImgs.length);
        const chosen = validIndices.length > 0
          ? validIndices.map((idx) => fImgs[idx]).filter(Boolean)
          : fImgs.slice(0, count);
        for (let i = 0; i < chosen.length; i++) {
          const u = chosen[i].data_url || chosen[i].full_path || '';
          result.push({
            index: globalIndex++,
            filename: chosen[i].filename || `Condo Photo #${i + 1}`,
            url: u,
            data_url: u,
            full_path: chosen[i].full_path || '',
          });
        }
      }
    } else {
      // workflow or enhanced
      const src = (workflowImageSources && workflowImageSources.length > 0)
        ? (workflowImageSources.find((s) => s.id === step.workflowSourceId) || workflowImageSources[0])
        : null;
      const isEnhance = (src?.nodeType === 'enhance') || (src?.title?.toLowerCase().includes('enhance')) || step.workflowSourceId === 'enhanced-images' || step.sourceType === 'enhanced';
      const isFolderNode = src?.nodeType === 'folder-images';
      const imgs = strictWorkflowSources
        ? (src?.images || [])
        : (src?.images && src.images.length > 0)
        ? src.images
        : isEnhance
        ? (enhancedImages && enhancedImages.length > 0 ? enhancedImages : [])
        : isFolderNode
        ? []
        : propertyImages;

      if (imgs && imgs.length > 0) {
        const validIndices = (step.selectedIndices || []).filter((idx) => typeof idx === 'number' && idx >= 0 && idx < imgs.length);
        const chosen = validIndices.length > 0
          ? validIndices.map((idx) => imgs[idx]).filter(Boolean)
          : imgs.slice(0, count);
        for (let i = 0; i < chosen.length; i++) {
          const u = chosen[i].url || (chosen[i] as any).data_url || '';
          result.push({
            index: globalIndex++,
            filename: chosen[i].filename || `Workflow Photo #${i + 1}`,
            url: u,
            data_url: u,
            full_path: (chosen[i] as any).full_path || '',
          });
        }
      }
    }
  }

  return result.slice(0, 10);
}

interface AttachmentGroupsManagerProps {
  steps: AttachmentStep[];
  onChange: (steps: AttachmentStep[]) => void;
  isDark: boolean;
  useCondoImages: boolean;
  onToggleUseCondoImages: (enabled: boolean) => void;
  workflowImageSources?: WorkflowImageSource[];
  workflowTextSources?: WorkflowTextSourceOption[];
  propertyImages?: Array<{ url: string; index?: number; filename?: string }>;
  enhancedImages?: Array<{ url: string; index?: number; filename?: string }>;
  condoName?: string;
  title?: string;
  subtitle?: string;
  boxless?: boolean;
  flat?: boolean;
  hideToggle?: boolean;
  hideAddGroup?: boolean;
  hideDeleteGroup?: boolean;
  isMainBox?: boolean;
  allowReference?: boolean;
  allowReorder?: boolean;
  strictWorkflowSources?: boolean;
  storageScopeId?: string;
  formatId?: string;
}

const DEFAULT_CONDO_BASE_DIR = '/Users/zinwaishine/Desktop/Condo Building';

// Global in-memory cache preserved across unmounts/sidebar toggles, strictly scoped by box/source/location
export const globalCondoImagesCache: Record<string, Array<{ filename: string; data_url?: string; full_path?: string; index?: number }>> = {};
const globalFoldersBySource: Record<string, string[]> = {};

export function clearCondoFolderCache() {
  for (const k in globalCondoImagesCache) delete globalCondoImagesCache[k];
  for (const k in globalFoldersBySource) delete globalFoldersBySource[k];
}

export const AttachmentGroupsManager: React.FC<AttachmentGroupsManagerProps> = React.memo(({
  steps,
  onChange,
  isDark,
  useCondoImages,
  onToggleUseCondoImages,
  workflowImageSources = [],
  workflowTextSources = [],
  propertyImages = [],
  enhancedImages = [],
  condoName = '',
  title = 'Condo Photos',
  subtitle = 'Exterior & facility photos (10 max combined across all groups)',
  boxless = false,
  flat = false,
  hideToggle = false,
  hideAddGroup = false,
  hideDeleteGroup = false,
  isMainBox = false,
  allowReference = false,
  allowReorder = false,
  strictWorkflowSources = false,
  storageScopeId = '',
  formatId = '',
}) => {
  const getScopedRefKey = (stepId: string) => (storageScopeId ? `${storageScopeId}__${stepId}` : stepId);
  const getSourceLocKey = (step?: Pick<AttachmentStep, 'folderSourceType' | 'folderBasePath' | 'folderDriveUrl'>) => {
    const srcType = step?.folderSourceType === 'gdrive' ? 'gdrive' : 'local';
    const loc = srcType === 'gdrive'
      ? (step?.folderDriveUrl || '').trim()
      : ((step?.folderBasePath || DEFAULT_CONDO_BASE_DIR).trim() || DEFAULT_CONDO_BASE_DIR);
    return `${srcType}::${loc}`;
  };
  const getStepCacheKey = (step: Pick<AttachmentStep, 'folderSourceType' | 'folderBasePath' | 'folderDriveUrl'>, folderQuery: string) => {
    const normFolder = normalizeCondoSearchText(folderQuery) || folderQuery.trim().toLowerCase() || '__root__';
    return `${storageScopeId || 'default'}::${getSourceLocKey(step)}::${normFolder}`;
  };

  const [defaultLocalFolders, setDefaultLocalFolders] = useState<string[]>(() => globalFoldersBySource[`local::${DEFAULT_CONDO_BASE_DIR}`] || []);
  const [foldersByStep, setFoldersByStep] = useState<Record<string, string[]>>({});
  const [folderErrorsByStep, setFolderErrorsByStep] = useState<Record<string, string>>({});
  const [activeFolderDropdownStepId, setActiveFolderDropdownStepId] = useState<string | null>(null);
  const [dragStepIdx, setDragStepIdx] = useState<number | null>(null);
  const [dragOverStepIdx, setDragOverStepIdx] = useState<number | null>(null);
  const [activeWorkflowDropdownStepId, setActiveWorkflowDropdownStepId] = useState<string | null>(null);
  const [manualChooseModalStepId, setManualChooseModalStepId] = useState<string | null>(null);
  const [folderSearchFilter, setFolderSearchFilter] = useState<string>('');
  const [reloadingStepId, setReloadingStepId] = useState<string | null>(null);
  const [loadingSteps, setLoadingSteps] = useState<Record<string, boolean>>({});

  // Resolved workflow sources with fallbacks
  const activeSources = useMemo<WorkflowImageSource[]>(() => {
    if (strictWorkflowSources) {
      return workflowImageSources || [];
    }
    if (workflowImageSources && workflowImageSources.length > 0) {
      return workflowImageSources.filter((s) => !s.groupTitle || (!s.title?.toLowerCase().startsWith('external browser') && s.title !== s.groupTitle));
    }
    const defs: WorkflowImageSource[] = [];
    if (propertyImages && propertyImages.length > 0) {
      defs.push({
        id: 'get-images',
        title: 'Get Images (All Media)',
        nodeType: 'get-images',
        images: propertyImages,
        count: propertyImages.length,
        description: `${propertyImages.length} listing photos`,
      });
    }
    defs.push({
      id: 'enhanced-images',
      title: 'Enhance IMG',
      groupTitle: 'External Browser #1',
      nodeType: 'enhance',
      images: enhancedImages && enhancedImages.length > 0 ? enhancedImages : [],
      count: enhancedImages && enhancedImages.length > 0 ? enhancedImages.length : 0,
      description: `${enhancedImages?.length || 0} enhanced photos`,
    });
    defs.push({
      id: 'hero-images',
      title: 'FB Hero',
      groupTitle: 'External Browser #1',
      nodeType: 'hero',
      images: propertyImages.slice(0, 1),
      count: 1,
      description: '1 hero photo',
    });
    return defs;
  }, [workflowImageSources, propertyImages, enhancedImages]);

  // Load available condo folders from companion or Google Drive for a specific step/source
  const loadCondoFolders = async (
    stepId?: string,
    overrideSourceType?: 'local' | 'gdrive',
    overrideLoc?: string
  ): Promise<string[]> => {
    const currentSteps = stepsRef.current || steps;
    const targetStep = stepId ? currentSteps.find((s) => s.id === stepId) : undefined;
    const srcType = overrideSourceType || (targetStep?.folderSourceType === 'gdrive' ? 'gdrive' : 'local');
    const loc = (overrideLoc !== undefined
      ? overrideLoc
      : srcType === 'gdrive'
        ? (targetStep?.folderDriveUrl || '')
        : (targetStep?.folderBasePath || DEFAULT_CONDO_BASE_DIR)
    ).trim() || (srcType === 'local' ? DEFAULT_CONDO_BASE_DIR : '');

    if (srcType === 'gdrive') {
      if (!loc) {
        if (stepId) setFoldersByStep((prev) => ({ ...prev, [stepId]: [] }));
        return [];
      }
      try {
        const resp = await fetch(apiUrl('/api/google-drive/list-folder-images'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ driveUrl: loc, folderName: '', maxCount: 30 }),
        });
        const data = await resp.json();
        const subfolders = Array.isArray(data?.subfolders) ? data.subfolders : [];
        globalFoldersBySource[`gdrive::${loc}`] = subfolders;
        if (stepId) {
          setFoldersByStep((prev) => ({ ...prev, [stepId]: subfolders }));
        }
        return subfolders;
      } catch (_) {
        return [];
      }
    }

    try {
      const resp = await fetch(`http://127.0.0.1:9224/condo-folders?base_dir=${encodeURIComponent(loc)}`);
      const data = await resp.json();
      if (data?.status === 'success' && Array.isArray(data.folders)) {
        globalFoldersBySource[`local::${loc}`] = data.folders;
        if (loc === DEFAULT_CONDO_BASE_DIR) {
          setDefaultLocalFolders(data.folders);
        }
        if (stepId) {
          setFoldersByStep((prev) => ({ ...prev, [stepId]: data.folders }));
        }
        return data.folders;
      }
    } catch (_) {}
    return [];
  };

  // Stable ref to always have latest steps in async callbacks and prevent race-condition overwrite
  const stepsRef = React.useRef<AttachmentStep[]>(steps);
  stepsRef.current = steps;

  const inFlightFetchRef = React.useRef<Record<string, boolean>>({});
  const lastLookupSigRef = React.useRef<Record<string, string>>({});

  const fetchImagesForStep = async (
    stepId: string,
    folder: string,
    forceReload: boolean = false,
    overrideConfig?: { sourceType?: 'local' | 'gdrive'; basePath?: string; driveUrl?: string; directQuery?: boolean }
  ) => {
    const currentSteps = stepsRef.current || steps;
    const stepSnapshot = currentSteps.find((s) => s.id === stepId);
    const srcType: 'local' | 'gdrive' = overrideConfig?.sourceType ?? (stepSnapshot?.folderSourceType === 'gdrive' ? 'gdrive' : 'local');
    const stepBaseDir = (overrideConfig?.basePath ?? stepSnapshot?.folderBasePath ?? DEFAULT_CONDO_BASE_DIR).trim() || DEFAULT_CONDO_BASE_DIR;
    const stepDriveUrl = (overrideConfig?.driveUrl ?? stepSnapshot?.folderDriveUrl ?? '').trim();
    const effectiveStepCfg = {
      folderSourceType: srcType,
      folderBasePath: stepBaseDir,
      folderDriveUrl: stepDriveUrl,
    };

    if (srcType === 'gdrive' && !stepDriveUrl) {
      setFolderErrorsByStep((prev) => {
        if (!prev[stepId]) return prev;
        const next = { ...prev };
        delete next[stepId];
        return next;
      });
      return;
    }

    const trimmed = (folder || '').trim();
    if (srcType === 'local' && !trimmed && !overrideConfig?.basePath && !stepSnapshot?.folderBasePath) return;

    const isAutoLookup = Boolean(
      overrideConfig?.directQuery ||
      (stepSnapshot?.folderLookupSourceId && stepSnapshot.folderLookupSourceId !== 'manual')
    );
    const knownFolders = foldersByStep[stepId] || globalFoldersBySource[getSourceLocKey(effectiveStepCfg)] || (srcType === 'local' ? defaultLocalFolders : []);
    const exactKnown = trimmed
      ? knownFolders.find((f) => f.trim().toLowerCase() === trimmed.toLowerCase())
      : undefined;
    // Match Image 2 (Folder Images): for auto lookup, send the raw condo query directly to the backend resolver
    const matchedFolder = trimmed
      ? (isAutoLookup ? (exactKnown || trimmed) : (findBestMatchingCondoFolder(trimmed, knownFolders) || trimmed))
      : (srcType === 'local' ? (stepBaseDir.split('/').filter(Boolean).pop() || '') : '');
    const cacheKey = getStepCacheKey(effectiveStepCfg, matchedFolder);
    const fetchKey = `${stepId}:${cacheKey}`;

    if (!forceReload) {
      if (inFlightFetchRef.current[fetchKey]) return;
      if (globalCondoImagesCache[cacheKey] && globalCondoImagesCache[cacheKey].length > 0) {
        const latestSteps = stepsRef.current || steps;
        const targetStep = latestSteps.find((s) => s.id === stepId);
        if (targetStep?.folderImages && targetStep.folderImages.length === globalCondoImagesCache[cacheKey].length) {
          return;
        }
        handleUpdateStep(stepId, {
          ...(matchedFolder ? { folderName: matchedFolder } : {}),
          folderImages: globalCondoImagesCache[cacheKey],
        });
        return;
      }
    }

    inFlightFetchRef.current[fetchKey] = true;
    setLoadingSteps((prev) => ({ ...prev, [stepId]: true }));
    setFolderErrorsByStep((prev) => {
      if (!prev[stepId]) return prev;
      const next = { ...prev };
      delete next[stepId];
      return next;
    });

    try {
      if (srcType === 'gdrive') {
        const requestDrive = async (folderQuery: string) => {
          const resp = await fetch(apiUrl('/api/google-drive/list-folder-images'), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              driveUrl: stepDriveUrl,
              folderName: folderQuery,
              maxCount: 30,
            }),
          });
          return resp.json();
        };

        let data = await requestDrive(matchedFolder);
        if (Array.isArray(data?.subfolders)) {
          globalFoldersBySource[`gdrive::${stepDriveUrl}`] = data.subfolders;
          setFoldersByStep((prev) => ({ ...prev, [stepId]: data.subfolders }));
        }
        // If user pasted a direct Drive condo folder URL with no subfolders, retry root directly
        if (data?.status !== 'ok' && matchedFolder && (!Array.isArray(data?.subfolders) || data.subfolders.length === 0)) {
          const rootData = await requestDrive('');
          if (rootData?.status === 'ok' && Array.isArray(rootData.images) && rootData.images.length > 0) {
            data = rootData;
          }
        }

        if (data?.status === 'ok' && Array.isArray(data.images)) {
          const mappedImages = data.images.map((im: any, idx: number) => {
            const rawUrl = String(im.url || im.data_url || '');
            const resolvedUrl = rawUrl.startsWith('/') ? apiUrl(rawUrl) : rawUrl;
            return {
              filename: im.name || im.filename || `Drive Photo #${idx + 1}`,
              data_url: resolvedUrl,
              full_path: '',
              index: idx + 1,
            };
          });
          globalCondoImagesCache[cacheKey] = mappedImages;
          const resolvedMatchedFolder = String(data?.matched_folder || data?.matchedFolder || '').trim();
          handleUpdateStep(stepId, {
            ...(resolvedMatchedFolder && stepSnapshot?.folderLookupSourceId && stepSnapshot.folderLookupSourceId !== 'manual'
              ? { folderName: resolvedMatchedFolder }
              : {}),
            folderImages: mappedImages,
          });
          return;
        }
        if (data?.error) {
          setFolderErrorsByStep((prev) => ({ ...prev, [stepId]: String(data.error) }));
          handleUpdateStep(stepId, { folderImages: [] });
          return;
        }
      } else {
        let mappedImages: Array<{ filename: string; data_url?: string; full_path?: string; index?: number }> = [];
        let resolvedLocalFolder = '';

        const resp = await fetch(
          `http://127.0.0.1:9224/condo-images?condo_name=${encodeURIComponent(matchedFolder)}&folder=${encodeURIComponent(matchedFolder)}&base_dir=${encodeURIComponent(stepBaseDir)}`
        );
        const data = await resp.json();
        if (data?.status === 'success') {
          const rawList = (data.available_images && data.available_images.length > 0)
            ? data.available_images
            : (data.images || []);
          resolvedLocalFolder = String(data.matched_folder || data.matchedFolder || '').trim();
          mappedImages = rawList.map((im: any, idx: number) => ({
            filename: im.filename || `Photo #${idx + 1}`,
            data_url: im.data_url || im.url || '',
            full_path: im.full_path || '',
            index: idx + 1,
          }));
        }

        // Fallback to /list-folder-images (same resolver used by Folder Images node) when /condo-images finds none
        if (mappedImages.length === 0) {
          try {
            const listResp = await fetch('http://127.0.0.1:9224/list-folder-images', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ basePath: stepBaseDir, folderName: matchedFolder, maxCount: 30 }),
            });
            const listData = await listResp.json();
            if (listData?.status === 'ok' && Array.isArray(listData.images) && listData.images.length > 0) {
              resolvedLocalFolder = String(listData.matchedFolder || '').trim();
              mappedImages = listData.images.map((im: any, idx: number) => ({
                filename: im.name || im.filename || `Photo #${idx + 1}`,
                data_url: im.url || im.data_url || '',
                full_path: im.path || im.full_path || '',
                index: idx + 1,
              }));
            }
          } catch {}
        }

        if (mappedImages.length > 0) {
          globalCondoImagesCache[cacheKey] = mappedImages;
          handleUpdateStep(stepId, {
            ...(resolvedLocalFolder && isAutoLookup ? { folderName: resolvedLocalFolder } : {}),
            folderImages: mappedImages,
          });
          return;
        }
        if (data?.message && overrideConfig?.basePath) {
          setFolderErrorsByStep((prev) => ({ ...prev, [stepId]: String(data.message) }));
        }
      }
    } catch (err: any) {
      if (srcType === 'gdrive') {
        setFolderErrorsByStep((prev) => ({ ...prev, [stepId]: err?.message || 'Failed to load Google Drive folder' }));
      }
    } finally {
      inFlightFetchRef.current[fetchKey] = false;
      setLoadingSteps((prev) => ({ ...prev, [stepId]: false }));
    }

    // Only fall back to connected Folder Images workflow node when using default local config
    if (srcType === 'local' && !stepSnapshot?.folderBasePath) {
      const folderWorkflowSrc = activeSources.find((s) => s.nodeType === 'folder-images' && s.images && s.images.length > 0);
      if (folderWorkflowSrc && folderWorkflowSrc.images) {
        const mapped = folderWorkflowSrc.images.map((im, idx) => ({
          filename: im.filename || `Photo #${idx + 1}`,
          data_url: im.url || '',
          full_path: '',
          index: idx + 1,
        }));
        globalCondoImagesCache[cacheKey] = mapped;
        handleUpdateStep(stepId, { folderImages: mapped });
      }
    }
  };

  useEffect(() => {
    const current = stepsRef.current || steps;
    current.forEach((s) => {
      if (s.sourceType === 'folder') {
        loadCondoFolders(s.id);
      }
    });
    if (current.every((s) => s.folderSourceType !== 'local' && s.sourceType !== 'folder')) {
      loadCondoFolders(undefined, 'local', DEFAULT_CONDO_BASE_DIR);
    }
    const handleWorkflowCleared = (e: Event) => {
      if (!matchesFormatEvent(e, formatId)) return;
      clearCondoFolderCache();
      prevCondoNameRef.current = '';
      setLoadingSteps({});
      setReloadingStepId(null);
      setFolderErrorsByStep({});
      // Clean all steps so folderName, folderImages, and selectedIndices are reset to clean initial state
      const current = stepsRef.current || steps;
      const cleaned = current.map((s) => ({
        ...s,
        folderName: '',
        folderImages: [],
        selectedIndices: undefined,
      }));
      stepsRef.current = cleaned;
      onChange(cleaned);
    };
    window.addEventListener('ea_workflow_cleared', handleWorkflowCleared);
    return () => {
      window.removeEventListener('ea_workflow_cleared', handleWorkflowCleared);
    };
  }, [formatId]);

  // Auto-sync folderName with condoName only when condo name actually changes
  const prevCondoNameRef = React.useRef<string>((condoName || '').trim());

  useEffect(() => {
    const trimmedCondo = (condoName || '').trim();
    if (!trimmedCondo) return;

    const prevCondo = prevCondoNameRef.current;
    const normPrev = normalizeCondoSearchText(prevCondo);
    const normNext = normalizeCondoSearchText(trimmedCondo);
    prevCondoNameRef.current = trimmedCondo;

    const current = stepsRef.current || steps;
    let changed = false;
    const next = current.map((s) => {
      if (s.folderLookupSourceId && s.folderLookupSourceId !== 'manual') return s;
      const shouldSyncEmpty = !s.folderName && (!s.folderImages || s.folderImages.length === 0);
      const nameChanged = Boolean(normNext && ((normPrev && normPrev !== normNext) || shouldSyncEmpty));
      if (!nameChanged) return s;
      if (s.id === 'group-1' || s.sourceType === 'folder') {
        changed = true;
        fetchImagesForStep(s.id, trimmedCondo, true, { directQuery: true });
        return {
          ...s,
          sourceType: 'folder' as const,
          folderName: trimmedCondo,
          selectedIndices: undefined,
        };
      }
      return s;
    });
    if (changed) {
      stepsRef.current = next;
      onChange(next);
    }
  }, [condoName]);

  // Auto-match condo subfolder whenever a step's selected Workflow Text Source outputs/updates a condo name (same process as Folder Images node)
  const workflowTextKey = workflowTextSources
    .map((src) => `${src.id}:${extractCondoLookupQuery(src.text)}`)
    .join('|');
  const lookupStepsKey = steps
    .map((s) => `${s.id}:${s.sourceType}:${s.folderLookupSourceId || 'manual'}:${s.folderSourceType || 'local'}:${(s.folderDriveUrl || '').trim()}:${(s.folderBasePath || '').trim()}`)
    .join('|');

  useEffect(() => {
    const current = stepsRef.current || steps;
    current.forEach((s) => {
      if (s.sourceType !== 'folder') return;
      const srcId = (s.folderLookupSourceId || '').trim();
      if (!srcId || srcId === 'manual') return;
      const matchedSrc = workflowTextSources.find((src) => src.id === srcId);
      const query = extractCondoLookupQuery(matchedSrc?.text);
      if (!query) return;

      const srcType = s.folderSourceType === 'gdrive' ? 'gdrive' : 'local';
      const baseLoc = srcType === 'gdrive'
        ? (s.folderDriveUrl || '').trim()
        : (s.folderBasePath || DEFAULT_CONDO_BASE_DIR).trim();
      const sig = `${srcId}::${srcType}::${baseLoc}::${normalizeCondoSearchText(query)}`;
      const needsFetch = lastLookupSigRef.current[s.id] !== sig || !s.folderImages || s.folderImages.length === 0;
      if (needsFetch) {
        lastLookupSigRef.current[s.id] = sig;
        fetchImagesForStep(s.id, query, true, { directQuery: true });
      }
    });
  }, [workflowTextKey, lookupStepsKey]);

  // When step folderName or folder source/path/url changes and folderImages is missing, load from cache or backend/companion
  const stepsFolderKey = steps
    .map((s) => `${s.id}:${s.sourceType}:${s.folderSourceType || 'local'}:${(s.folderBasePath || '').trim()}:${(s.folderDriveUrl || '').trim()}:${(s.folderName || '').trim().toLowerCase()}`)
    .join('|');
  useEffect(() => {
    const timer = setTimeout(() => {
      const current = stepsRef.current || steps;
      current.forEach((s) => {
        if (s.sourceType === 'folder' || (isMainBox && s.id === 'group-1')) {
          const srcType = s.folderSourceType === 'gdrive' ? 'gdrive' : 'local';
          const folder = (s.folderName || condoName || '').trim();
          const hasDriveUrl = Boolean((s.folderDriveUrl || '').trim());
          if (srcType === 'gdrive') {
            if (hasDriveUrl && (!s.folderImages || s.folderImages.length === 0)) {
              fetchImagesForStep(s.id, folder, false);
            }
          } else if ((folder || (s.folderBasePath || '').trim()) && (!s.folderImages || s.folderImages.length === 0)) {
            fetchImagesForStep(s.id, folder, false);
          }
        }
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [stepsFolderKey, condoName, isMainBox]);

  const totalCondoImagesCount = useMemo(() => {
    return steps.filter((s) => s.enabled).reduce((acc, s) => acc + s.count, 0);
  }, [steps]);

  const handleUpdateStep = (id: string, updates: Partial<AttachmentStep>) => {
    const current = stepsRef.current || steps;
    const next = current.map((s) => (s.id === id ? { ...s, ...updates } : s));
    stepsRef.current = next;
    onChange(next);
  };

  const handleAddStep = () => {
    const currentSteps = stepsRef.current || steps;
    const nextIdx = currentSteps.length + 1;
    const currentTotal = currentSteps.filter((s) => s.enabled).reduce((acc, s) => acc + s.count, 0);
    const remaining = Math.max(1, 10 - currentTotal);
    const newStepId = `group-${Date.now()}`;
    const initialFolder = (condoName || defaultLocalFolders[0] || '').trim();
    const initialStepStub: AttachmentStep = {
      id: newStepId,
      title: `Group ${nextIdx}`,
      count: Math.min(remaining, 1),
      sourceType: initialFolder ? 'folder' : 'upload',
      workflowSourceId: activeSources[0]?.id || 'get-images',
      folderName: initialFolder,
      folderSourceType: 'local',
      imageSelection: '',
      enabled: true,
    };
    const cachedImages = initialFolder
      ? (globalCondoImagesCache[getStepCacheKey(initialStepStub, initialFolder)] || [])
      : [];

    const newStep: AttachmentStep = {
      ...initialStepStub,
      folderImages: cachedImages.length > 0 ? cachedImages : undefined,
    };
    const nextSteps = [...currentSteps, newStep];
    stepsRef.current = nextSteps;
    onChange(nextSteps);

    if (initialFolder && cachedImages.length === 0) {
      fetchImagesForStep(newStepId, initialFolder);
    }
  };

  const handleRemoveStep = (id: string) => {
    const current = stepsRef.current || steps;
    const removed = current.find((s) => s.id === id);
    if (removed?.sourceType === 'reference' || removed?.referenceImageUrl) {
      deleteGroupReferenceImage(getScopedRefKey(id));
    }
    const next = current.filter((s) => s.id !== id);
    stepsRef.current = next;
    onChange(next);
  };

  const handleMoveStep = (fromIdx: number, toIdx: number) => {
    const current = stepsRef.current || steps;
    if (fromIdx < 0 || toIdx < 0 || fromIdx >= current.length || toIdx >= current.length || fromIdx === toIdx) return;
    const next = [...current];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    const reindexed = next.map((s, idx) => ({
      ...s,
      title: /^Group \d+$/.test(s.title || '') ? `Group ${idx + 1}` : s.title,
    }));
    stepsRef.current = reindexed;
    onChange(reindexed);
  };

  // Hydrate persisted Reference Images on mount and preserve them after Clear Canvas until explicitly deleted
  useEffect(() => {
    let cancelled = false;
    const hydrateRefs = async () => {
      const current = stepsRef.current || steps;
      const refSteps = current.filter((s) => s.sourceType === 'reference' && !s.referenceImageUrl);
      if (refSteps.length === 0) return;
      const updates: Record<string, string> = {};
      await Promise.all(
        refSteps.map(async (s) => {
          const saved = await loadGroupReferenceImage(getScopedRefKey(s.id));
          if (saved) updates[s.id] = saved;
        })
      );
      if (cancelled || Object.keys(updates).length === 0) return;
      const next = (stepsRef.current || steps).map((s) =>
        updates[s.id] ? { ...s, referenceImageUrl: updates[s.id] } : s
      );
      stepsRef.current = next;
      onChange(next);
    };
    hydrateRefs();

    const onCleared = (e: Event) => {
      if (!matchesFormatEvent(e, formatId)) return;
      setTimeout(() => {
        if (!cancelled) hydrateRefs();
      }, 60);
    };
    window.addEventListener('ea_workflow_cleared', onCleared);
    return () => {
      cancelled = true;
      window.removeEventListener('ea_workflow_cleared', onCleared);
    };
  }, [formatId, steps.map((s) => `${s.id}:${s.sourceType}:${Boolean(s.referenceImageUrl)}`).join('|')]);

  const renderCountStepper = (s: AttachmentStep) => {
    if (isMainBox) return null;
    const otherGroupsCount = steps
      .filter((other) => other.id !== s.id && other.enabled)
      .reduce((acc, other) => acc + other.count, 0);
    const maxAllowed = Math.max(1, 10 - otherGroupsCount);
    const isAtMax = s.count >= maxAllowed;

    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
        <span style={{ fontSize: '0.625rem', color: isDark ? '#8B949E' : '#64748B', whiteSpace: 'nowrap', flexShrink: 0 }}>Attach:</span>
        <div
          className="ea-stepper-wrap"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            backgroundColor: isDark ? 'var(--bg-secondary)' : '#FFFFFF',
            borderRadius: '4px',
            border: isDark ? '1px solid var(--border-color)' : '1px solid #CBD5E1',
            height: '24px',
            padding: '0 2px',
          }}
        >
          <button
            type="button"
            className="ea-stepper-btn"
            disabled={s.count <= 1}
            onClick={() => {
              const newCount = Math.max(1, s.count - 1);
              const updates: any = { count: newCount };
              if (s.selectedIndices && s.selectedIndices.length > 0) {
                updates.selectedIndices = s.selectedIndices.slice(0, newCount);
              }
              handleUpdateStep(s.id, updates);
            }}
            style={{
              width: '20px',
              height: '20px',
              borderRadius: '3px',
              border: 'none',
              backgroundColor: 'transparent',
              color: s.count <= 1 ? (isDark ? '#484F58' : '#94A3B8') : (isDark ? '#C9D1D9' : '#334155'),
              cursor: s.count <= 1 ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 0,
            }}
          >
            <FiMinus size={10} />
          </button>
          <input
            type="text"
            className="ea-stepper-input"
            inputMode="numeric"
            pattern="[0-9]*"
            value={s.count}
            onChange={(e) => {
              const val = parseInt(e.target.value.replace(/[^0-9]/g, ''), 10);
              const newCount = isNaN(val) ? 1 : Math.min(maxAllowed, Math.max(1, val));
              const updates: any = { count: newCount };
              if (s.selectedIndices && s.selectedIndices.length > 0) {
                updates.selectedIndices = s.selectedIndices.slice(0, newCount);
              }
              handleUpdateStep(s.id, updates);
            }}
            style={{
              width: '22px',
              height: '20px',
              textAlign: 'center',
              border: 'none',
              backgroundColor: 'transparent',
              color: isDark ? '#F0F6FC' : '#0F172A',
              fontSize: '0.75rem',
              fontWeight: 600,
              outline: 'none',
              padding: 0,
              margin: 0,
            }}
          />
          <button
            type="button"
            className="ea-stepper-btn"
            disabled={isAtMax}
            onClick={() => {
              if (s.count < maxAllowed) {
                const newCount = s.count + 1;
                const updates: any = { count: newCount };
                if (s.selectedIndices && s.selectedIndices.length > 0) {
                  const allIdxs = Array.from({ length: 25 }, (_, i) => i);
                  const nextUnselected = allIdxs.find((idx) => !s.selectedIndices!.includes(idx));
                  if (nextUnselected !== undefined) {
                    updates.selectedIndices = [...s.selectedIndices, nextUnselected];
                  }
                }
                handleUpdateStep(s.id, updates);
              }
            }}
            style={{
              width: '20px',
              height: '20px',
              borderRadius: '3px',
              border: 'none',
              backgroundColor: 'transparent',
              color: isAtMax ? (isDark ? '#484F58' : '#94A3B8') : (isDark ? '#C9D1D9' : '#334155'),
              cursor: isAtMax ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 0,
            }}
          >
            <FiPlus size={10} />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div
      className="ea-attach-root"
      style={
        flat
          ? {
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }
          : boxless
          ? {
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              padding: '12px 14px',
              borderRadius: '10px',
              backgroundColor: isDark ? 'rgba(255, 255, 255, 0.025)' : '#FFFFFF',
              border: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #E2E8F0',
            }
          : {
              borderRadius: '12px',
              backgroundColor: isDark ? 'rgba(255, 255, 255, 0.03)' : '#FFFFFF',
              border: '1px solid var(--border-color)',
              boxShadow: isDark ? '0 1px 3px rgba(0,0,0,0.2)' : '0 1px 3px rgba(0,0,0,0.05)',
              padding: '0.875rem 1rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.75rem',
            }
      }
    >
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: boxless ? '8px' : '9px' }}>
          {boxless ? (
            <FiFolder size={15} style={{ color: '#60A5FA', flexShrink: 0 }} />
          ) : (
            <div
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
              <FiFolder size={14} />
            </div>
          )}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: isDark ? '#F0F6FC' : '#0F172A' }}>
                {title}
              </span>
              <span
                className="ea-attach-count-badge"
                style={{
                  fontSize: '0.6875rem',
                  fontWeight: 700,
                  padding: '2px 8px',
                  borderRadius: '999px',
                  backgroundColor: '#326EE6',
                  color: '#FFFFFF',
                }}
              >
                {totalCondoImagesCount}/10
              </span>
            </div>
            <div className="ea-mobile-hide-hint" style={{ fontSize: '0.625rem', color: isDark ? '#8B949E' : '#64748B' }}>
              {subtitle}
            </div>
          </div>
        </div>
        {!hideToggle && (
          <ToggleSwitch checked={useCondoImages} onChange={onToggleUseCondoImages} size="sm" activeColor="#2563EB" />
        )}
      </div>

      {(hideToggle || useCondoImages) && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {steps.map((step, sIdx) => {
            const selectedSource = activeSources.find((s) => s.id === step.workflowSourceId) || activeSources[0];
            const isEnhance = selectedSource?.nodeType === 'enhance' || selectedSource?.title?.toLowerCase().includes('enhance') || step.sourceType === 'enhanced' || step.workflowSourceId === 'enhanced-images';
            const sourceImages = strictWorkflowSources
              ? (selectedSource?.images || [])
              : (selectedSource?.images && selectedSource.images.length > 0 && (!isEnhance || selectedSource.images !== propertyImages))
              ? selectedSource.images
              : (isEnhance ? (enhancedImages && enhancedImages.length > 0 ? enhancedImages : []) : propertyImages);

            return (
              <div
                key={step.id}
                className="ea-attach-group"
                draggable={allowReorder && steps.length > 1}
                onDragStart={(e) => {
                  if (!allowReorder || steps.length <= 1) return;
                  setDragStepIdx(sIdx);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(e) => {
                  if (!allowReorder || dragStepIdx === null) return;
                  e.preventDefault();
                  if (dragOverStepIdx !== sIdx) setDragOverStepIdx(sIdx);
                }}
                onDrop={(e) => {
                  if (!allowReorder || dragStepIdx === null) return;
                  e.preventDefault();
                  handleMoveStep(dragStepIdx, sIdx);
                  setDragStepIdx(null);
                  setDragOverStepIdx(null);
                }}
                onDragEnd={() => {
                  setDragStepIdx(null);
                  setDragOverStepIdx(null);
                }}
                style={{
                  border:
                    allowReorder && dragOverStepIdx === sIdx && dragStepIdx !== sIdx
                      ? '1px dashed #10B981'
                      : isDark
                      ? '1px solid rgba(255, 255, 255, 0.08)'
                      : '1px solid #E2E8F0',
                  borderRadius: '8px',
                  backgroundColor: isDark ? 'rgba(0, 0, 0, 0.22)' : '#F8FAFC',
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  opacity: allowReorder && dragStepIdx === sIdx ? 0.55 : 1,
                  transition: 'border-color 0.15s ease, opacity 0.15s ease',
                }}
              >
                {/* Group Top Bar: Title + Reorder + Source Selector + Trash */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    {allowReorder && steps.length > 1 && (
                      <span
                        title="Drag to reorder group"
                        style={{
                          cursor: 'grab',
                          color: isDark ? '#6E7681' : '#94A3B8',
                          fontSize: '0.75rem',
                          lineHeight: 1,
                          userSelect: 'none',
                          letterSpacing: '-1px',
                        }}
                      >
                        ⋮⋮
                      </span>
                    )}
                    <span style={{ fontSize: '0.75rem', fontWeight: 600, color: isDark ? '#F0F6FC' : '#0F172A' }}>
                      Group {sIdx + 1}
                    </span>
                    {allowReorder && steps.length > 1 && (
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '2px' }}>
                        <button
                          type="button"
                          disabled={sIdx === 0}
                          onClick={() => handleMoveStep(sIdx, sIdx - 1)}
                          title="Move group up"
                          style={{
                            width: '18px',
                            height: '18px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderRadius: '4px',
                            border: isDark ? '1px solid rgba(255,255,255,0.08)' : '1px solid #CBD5E1',
                            backgroundColor: 'transparent',
                            color: sIdx === 0 ? (isDark ? '#484F58' : '#CBD5E1') : (isDark ? '#8B949E' : '#475569'),
                            cursor: sIdx === 0 ? 'default' : 'pointer',
                            padding: 0,
                          }}
                        >
                          <FiChevronUp size={11} />
                        </button>
                        <button
                          type="button"
                          disabled={sIdx === steps.length - 1}
                          onClick={() => handleMoveStep(sIdx, sIdx + 1)}
                          title="Move group down"
                          style={{
                            width: '18px',
                            height: '18px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderRadius: '4px',
                            border: isDark ? '1px solid rgba(255,255,255,0.08)' : '1px solid #CBD5E1',
                            backgroundColor: 'transparent',
                            color: sIdx === steps.length - 1 ? (isDark ? '#484F58' : '#CBD5E1') : (isDark ? '#8B949E' : '#475569'),
                            cursor: sIdx === steps.length - 1 ? 'default' : 'pointer',
                            padding: 0,
                          }}
                        >
                          <FiChevronDown size={11} />
                        </button>
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    {/* Source Selector Tabs / Badge */}
                    {isMainBox ? (
                      <span
                        className="ea-attach-main-badge"
                        style={{
                          padding: '2px 8px',
                          borderRadius: '5px',
                          fontSize: '0.6875rem',
                          fontWeight: 600,
                          backgroundColor: isDark ? 'rgba(59, 130, 246, 0.16)' : '#E2E8F0',
                          color: isDark ? '#93C5FD' : '#334155',
                          border: isDark ? '1px solid rgba(59, 130, 246, 0.3)' : 'none',
                        }}
                      >
                        {step.sourceType === 'folder' ? 'Folder' : step.sourceType === 'upload' ? 'Upload' : step.sourceType === 'reference' ? 'Reference' : 'Workflow'}
                      </span>
                    ) : (
                      <div
                        className="ea-attach-tabs"
                        style={{
                          display: 'inline-flex',
                          padding: '2px',
                          borderRadius: '7px',
                          backgroundColor: isDark ? 'rgba(0, 0, 0, 0.35)' : '#E2E8F0',
                          border: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid rgba(0, 0, 0, 0.06)',
                          gap: '2px',
                        }}
                      >
                        {(allowReference ? (['folder', 'upload', 'workflow', 'reference'] as const) : (['folder', 'upload', 'workflow'] as const)).map((st) => {
                          const isCurrent = step.sourceType === st;
                          const label = st === 'folder' ? 'Folder' : st === 'upload' ? 'Upload' : st === 'reference' ? 'Ref' : 'Workflow';
                          return (
                            <button
                              key={st}
                              type="button"
                              className={isCurrent ? 'is-active' : undefined}
                              title={st === 'reference' ? 'Reference Image (persists across Clear Canvas until deleted)' : label}
                              onClick={() => handleUpdateStep(step.id, { sourceType: st })}
                              style={{
                                padding: allowReference ? '3px 7px' : '3px 9px',
                                borderRadius: '5px',
                                border: 'none',
                                fontSize: '0.6875rem',
                                fontWeight: 600,
                                backgroundColor: isCurrent ? (isDark ? '#326EE6' : '#0F172A') : 'transparent',
                                color: isCurrent ? '#FFFFFF' : (isDark ? '#8B949E' : '#64748B'),
                                cursor: 'pointer',
                                transition: 'all 0.15s ease',
                              }}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {!hideDeleteGroup && steps.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveStep(step.id)}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: isDark ? '#8B949E' : '#64748B',
                          cursor: 'pointer',
                          padding: '2px',
                        }}
                      >
                        <FiTrash2 size={12} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Source 1: Folder */}
                {step.sourceType === 'folder' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {!isMainBox && (
                      <div
                        className="ea-attach-subbox"
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '8px',
                          padding: '8px 10px',
                          borderRadius: '8px',
                          backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : '#F8FAFC',
                          border: isDark ? '1px solid rgba(255,255,255,0.07)' : '1px solid #E2E8F0',
                        }}
                      >
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                          <span className="ea-attach-sublabel" style={{ fontSize: '0.6875rem', fontWeight: 600, color: isDark ? '#9BA1A8' : '#475569' }}>
                            Image Source
                          </span>
                          <div className="ea-attach-source-track" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                            <button
                              type="button"
                              className={`ea-attach-source-btn${(step.folderSourceType || 'local') === 'local' ? ' is-active' : ''}`}
                              onClick={() => {
                                if ((step.folderSourceType || 'local') === 'local') return;
                                handleUpdateStep(step.id, {
                                  folderSourceType: 'local',
                                  folderImages: undefined,
                                  selectedIndices: undefined,
                                });
                                loadCondoFolders(step.id, 'local', step.folderBasePath || DEFAULT_CONDO_BASE_DIR);
                              }}
                              style={{
                                height: '32px',
                                borderRadius: '8px',
                                fontSize: '0.72rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                                outline: 'none',
                                border: (step.folderSourceType || 'local') === 'local'
                                  ? '1px solid #326EE6'
                                  : (isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #CBD5E1'),
                                backgroundColor: (step.folderSourceType || 'local') === 'local'
                                  ? (isDark ? '#326EE6' : '#0F172A')
                                  : (isDark ? '#1D1F22' : '#FFFFFF'),
                                color: (step.folderSourceType || 'local') === 'local' ? '#FFFFFF' : 'var(--text-secondary)',
                              }}
                            >
                              <span className="ea-desktop-only">Local Folder</span>
                              <span className="ea-mobile-only">Local</span>
                            </button>
                            <button
                              type="button"
                              className={`ea-attach-source-btn${step.folderSourceType === 'gdrive' ? ' is-active' : ''}`}
                              onClick={() => {
                                if (step.folderSourceType === 'gdrive') return;
                                handleUpdateStep(step.id, {
                                  folderSourceType: 'gdrive',
                                  folderImages: undefined,
                                  selectedIndices: undefined,
                                });
                                if (step.folderDriveUrl?.trim()) {
                                  loadCondoFolders(step.id, 'gdrive', step.folderDriveUrl.trim());
                                }
                              }}
                              style={{
                                height: '32px',
                                borderRadius: '8px',
                                fontSize: '0.72rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                                outline: 'none',
                                border: step.folderSourceType === 'gdrive'
                                  ? '1px solid #326EE6'
                                  : (isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #CBD5E1'),
                                backgroundColor: step.folderSourceType === 'gdrive'
                                  ? (isDark ? '#326EE6' : '#0F172A')
                                  : (isDark ? '#1D1F22' : '#FFFFFF'),
                                color: step.folderSourceType === 'gdrive' ? '#FFFFFF' : 'var(--text-secondary)',
                              }}
                            >
                              <span className="ea-desktop-only">Google Drive Link</span>
                              <span className="ea-mobile-only">Google Drive</span>
                            </button>
                          </div>
                        </div>

                        {step.folderSourceType === 'gdrive' ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                            <label style={{ fontSize: '0.6875rem', fontWeight: 600, color: isDark ? '#9BA1A8' : '#475569' }}>
                              <span className="ea-desktop-only">Google Drive Public Folder URL / ID</span>
                              <span className="ea-mobile-only">Drive Folder URL</span>
                            </label>
                            <input
                              type="text"
                              value={step.folderDriveUrl || ''}
                              onChange={(e) => {
                                const nextUrl = e.target.value;
                                handleUpdateStep(step.id, {
                                  folderSourceType: 'gdrive',
                                  folderDriveUrl: nextUrl,
                                  folderImages: undefined,
                                  selectedIndices: undefined,
                                });
                              }}
                              placeholder="https://drive.google.com/drive/folders/..."
                              style={{
                                width: '100%',
                                height: '32px',
                                padding: '0 0.65rem',
                                borderRadius: '7px',
                                border: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #CBD5E1',
                                backgroundColor: isDark ? '#1D1F22' : '#FFFFFF',
                                color: isDark ? '#ECEEF0' : '#0F172A',
                                fontSize: '0.72rem',
                                boxSizing: 'border-box',
                                outline: 'none',
                              }}
                            />
                            <span className="ea-mobile-hide-hint" style={{ fontSize: '0.625rem', color: isDark ? '#7D828A' : '#64748B', lineHeight: 1.35 }}>
                              Share your root Drive folder as &quot;Anyone with the link can view&quot;. Subfolders inherit access automatically.
                            </span>
                          </div>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                            <label style={{ fontSize: '0.6875rem', fontWeight: 600, color: isDark ? '#9BA1A8' : '#475569' }}>
                              Base Folder Path
                            </label>
                            <div style={{ display: 'flex', gap: '6px' }}>
                              <input
                                type="text"
                                className="ea-attach-path-input"
                                value={step.folderBasePath ?? DEFAULT_CONDO_BASE_DIR}
                                onChange={(e) => {
                                  const nextPath = e.target.value;
                                  handleUpdateStep(step.id, {
                                    folderSourceType: 'local',
                                    folderBasePath: nextPath,
                                    folderImages: undefined,
                                    selectedIndices: undefined,
                                  });
                                }}
                                placeholder={DEFAULT_CONDO_BASE_DIR}
                                style={{
                                  flex: 1,
                                  minWidth: 0,
                                  height: '32px',
                                  padding: '0 0.65rem',
                                  borderRadius: '7px',
                                  border: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #CBD5E1',
                                  backgroundColor: isDark ? '#1D1F22' : '#FFFFFF',
                                  color: isDark ? '#ECEEF0' : '#0F172A',
                                  fontSize: '0.72rem',
                                  boxSizing: 'border-box',
                                  outline: 'none',
                                }}
                              />
                              <button
                                type="button"
                                className="ea-attach-browse-btn"
                                onClick={async () => {
                                  try {
                                    const r = await fetch('http://127.0.0.1:9224/pick-folder');
                                    const data = await r.json();
                                    if (data?.status === 'ok' && data.path) {
                                      handleUpdateStep(step.id, {
                                        folderSourceType: 'local',
                                        folderBasePath: data.path,
                                        folderImages: undefined,
                                        selectedIndices: undefined,
                                      });
                                      await loadCondoFolders(step.id, 'local', data.path);
                                      fetchImagesForStep(step.id, step.folderName || '', true, {
                                        sourceType: 'local',
                                        basePath: data.path,
                                      });
                                    }
                                  } catch {}
                                }}
                                style={{
                                  height: '32px',
                                  padding: '0 10px',
                                  borderRadius: '7px',
                                  border: isDark ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid #CBD5E1',
                                  backgroundColor: isDark ? '#1D1F22' : '#FFFFFF',
                                  color: isDark ? '#ECEEF0' : '#0F172A',
                                  fontSize: '0.72rem',
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  flexShrink: 0,
                                }}
                              >
                                <FiFolder size={12} />
                                <span>Browse</span>
                              </button>
                            </div>
                          </div>
                        )}
                        {/* Condo Name Lookup Source (Manual vs Workflow Output Text) */}
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '2px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                            <label style={{ fontSize: '0.6875rem', fontWeight: 600, color: isDark ? '#9BA1A8' : '#475569', whiteSpace: 'nowrap', flexShrink: 0 }}>
                              <span className="ea-desktop-only">Condo Name Folder Search</span>
                              <span className="ea-mobile-only">Folder Search</span>
                            </label>
                            {(() => {
                              const activeSrcId = (step.folderLookupSourceId || '').trim();
                              if (!activeSrcId || activeSrcId === 'manual') return null;
                              const srcObj = workflowTextSources.find((x) => x.id === activeSrcId);
                              const q = extractCondoLookupQuery(srcObj?.text);
                              return (
                                <span
                                  style={{
                                    fontSize: '0.6rem',
                                    fontWeight: 600,
                                    color: q ? '#10B981' : '#F59E0B',
                                    maxWidth: '175px',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    whiteSpace: 'nowrap',
                                  }}
                                  title={q ? `Matching "${q}" from ${srcObj?.title || activeSrcId}` : 'Waiting for workflow output text'}
                                >
                                  {q ? `Looking up: "${q}"` : 'Awaiting node output...'}
                                </span>
                              );
                            })()}
                          </div>
                          <Select
                            options={[
                              { value: 'manual', label: 'Manual (Choose Subfolder Below)' },
                              ...workflowTextSources.map((src) => {
                                const rawPreview = extractCondoLookupQuery(src.text);
                                const shortPreview = rawPreview.length > 36 ? `${rawPreview.slice(0, 36)}…` : rawPreview;
                                return {
                                  value: src.id,
                                  label: shortPreview ? `${src.title} — "${shortPreview}"` : `${src.title} (Workflow Text)`,
                                };
                              }),
                            ]}
                            value={step.folderLookupSourceId || 'manual'}
                            onChange={(nextSrcId) => {
                              if (nextSrcId === 'manual') {
                                handleUpdateStep(step.id, { folderLookupSourceId: 'manual' });
                                return;
                              }
                              const matchedSrc = workflowTextSources.find((src) => src.id === nextSrcId);
                              const query = extractCondoLookupQuery(matchedSrc?.text);
                              if (query) {
                                const srcType = step.folderSourceType === 'gdrive' ? 'gdrive' : 'local';
                                const baseLoc = srcType === 'gdrive'
                                  ? (step.folderDriveUrl || '').trim()
                                  : (step.folderBasePath || DEFAULT_CONDO_BASE_DIR).trim();
                                lastLookupSigRef.current[step.id] = `${nextSrcId}::${srcType}::${baseLoc}::${normalizeCondoSearchText(query)}`;
                                handleUpdateStep(step.id, {
                                  folderLookupSourceId: nextSrcId,
                                  folderName: query,
                                  folderImages: undefined,
                                  selectedIndices: undefined,
                                });
                                fetchImagesForStep(step.id, query, true, { directQuery: true });
                              } else {
                                handleUpdateStep(step.id, {
                                  folderLookupSourceId: nextSrcId,
                                  selectedIndices: undefined,
                                });
                              }
                            }}
                            height="32px"
                            isSearchable={true}
                          />
                        </div>
                      </div>
                    )}

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, width: '100%' }}>
                      {isMainBox ? (
                        <div
                          style={{
                            flex: 1,
                            minWidth: 0,
                            height: '30px',
                            padding: '0 10px',
                            borderRadius: '6px',
                            border: isDark ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid #CBD5E1',
                            backgroundColor: isDark ? '#25282B' : '#FFFFFF',
                            color: isDark ? '#ECEEF0' : '#0F172A',
                            fontSize: '0.72rem',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '6px',
                            overflow: 'hidden',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, overflow: 'hidden' }}>
                            <FiFolder size={12} style={{ color: step.folderSourceType === 'gdrive' ? '#60A5FA' : (isDark ? '#9BA1A8' : '#64748B'), flexShrink: 0 }} />
                            <span style={{ textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap', fontWeight: 500 }}>
                              {step.folderName || (step.folderSourceType === 'gdrive' ? 'Google Drive Folder' : (condoName || 'Condo Building'))}
                            </span>
                          </div>
                          <span
                            style={{
                              fontSize: '0.6rem',
                              fontWeight: 600,
                              padding: '1px 6px',
                              borderRadius: '4px',
                              backgroundColor: step.folderSourceType === 'gdrive'
                                ? 'rgba(50, 110, 230, 0.18)'
                                : (isDark ? 'rgba(255,255,255,0.06)' : '#F1F5F9'),
                              color: step.folderSourceType === 'gdrive' ? '#60A5FA' : (isDark ? '#9BA1A8' : '#64748B'),
                              flexShrink: 0,
                            }}
                          >
                            {step.folderSourceType === 'gdrive' ? 'Drive' : 'Local'}
                          </span>
                        </div>
                      ) : (() => {
                        const stepFolders = foldersByStep[step.id] || globalFoldersBySource[getSourceLocKey(step)] || (step.folderSourceType === 'gdrive' ? [] : defaultLocalFolders);
                        const filteredStepFolders = folderSearchFilter.trim()
                          ? stepFolders.filter((f) => matchesCondoFolder(f, folderSearchFilter)).slice(0, 25)
                          : stepFolders.slice(0, 25);

                        return (
                          <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
                            <button
                              type="button"
                              className="ea-folder-trigger-btn"
                              onClick={() => {
                                const nextOpen = activeFolderDropdownStepId === step.id ? null : step.id;
                                setActiveFolderDropdownStepId(nextOpen);
                                if (nextOpen) {
                                  loadCondoFolders(step.id);
                                }
                              }}
                              style={{
                                width: '100%',
                                height: '30px',
                                padding: '0 10px',
                                borderRadius: '6px',
                                border: isDark ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid #CBD5E1',
                                backgroundColor: isDark ? '#1D1F22' : '#FFFFFF',
                                color: isDark ? '#ECEEF0' : '#0F172A',
                                fontSize: '0.72rem',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '8px',
                                cursor: 'pointer',
                                minWidth: 0,
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1, overflow: 'hidden' }}>
                                <FiFolder size={11} style={{ color: '#58A6FF', flexShrink: 0 }} />
                                <span style={{ textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                                  {step.folderName || (step.folderSourceType === 'gdrive' ? 'Root Drive Folder (or pick subfolder)...' : 'Select folder...')}
                                </span>
                              </div>
                              <FiChevronDown size={11} style={{ color: isDark ? '#8B949E' : '#64748B', flexShrink: 0 }} />
                            </button>

                            {activeFolderDropdownStepId === step.id && (
                              <>
                                <div style={{ position: 'fixed', inset: 0, zIndex: 40 }} onClick={() => setActiveFolderDropdownStepId(null)} />
                                <div
                                  style={{
                                    position: 'absolute',
                                    top: '31px',
                                    left: 0,
                                    right: 0,
                                    zIndex: 50,
                                    maxHeight: '175px',
                                    overflowY: 'auto',
                                    borderRadius: '6px',
                                    border: isDark ? '1px solid var(--border-color)' : '1px solid #CBD5E1',
                                    backgroundColor: isDark ? 'var(--bg-secondary)' : '#FFFFFF',
                                    boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
                                    padding: '4px',
                                  }}
                                >
                                  <input
                                    type="text"
                                    placeholder="Search folders..."
                                    value={folderSearchFilter}
                                    onChange={(e) => setFolderSearchFilter(e.target.value)}
                                    style={{
                                      width: '100%',
                                      height: '24px',
                                      padding: '0 6px',
                                      borderRadius: '4px',
                                      border: isDark ? '1px solid var(--border-color)' : '1px solid #E2E8F0',
                                      backgroundColor: isDark ? 'var(--bg-main)' : '#F8FAFC',
                                      color: isDark ? '#F0F6FC' : '#0F172A',
                                      fontSize: '0.625rem',
                                      marginBottom: '4px',
                                      outline: 'none',
                                      boxSizing: 'border-box',
                                    }}
                                  />
                                  {step.folderSourceType === 'gdrive' && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        handleUpdateStep(step.id, { folderName: '', folderImages: undefined, selectedIndices: undefined });
                                        fetchImagesForStep(step.id, '', true);
                                        setActiveFolderDropdownStepId(null);
                                      }}
                                      style={{
                                        width: '100%',
                                        height: '24px',
                                        padding: '0 6px',
                                        borderRadius: '4px',
                                        border: 'none',
                                        backgroundColor: !step.folderName ? (isDark ? 'var(--bg-surface-hover)' : '#E2E8F0') : 'transparent',
                                        color: isDark ? '#93C5FD' : '#2563EB',
                                        fontSize: '0.625rem',
                                        fontWeight: 600,
                                        textAlign: 'left',
                                        cursor: 'pointer',
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                        whiteSpace: 'nowrap',
                                      }}
                                    >
                                      Use Drive Folder Directly (Root)
                                    </button>
                                  )}
                                  {filteredStepFolders.map((f) => (
                                    <button
                                      key={f}
                                      type="button"
                                      onClick={() => {
                                        handleUpdateStep(step.id, { folderName: f, folderImages: undefined, selectedIndices: undefined });
                                        fetchImagesForStep(step.id, f, true);
                                        setActiveFolderDropdownStepId(null);
                                      }}
                                      style={{
                                        width: '100%',
                                        height: '24px',
                                        padding: '0 6px',
                                        borderRadius: '4px',
                                        border: 'none',
                                        backgroundColor: step.folderName === f ? (isDark ? 'var(--bg-surface-hover)' : '#E2E8F0') : 'transparent',
                                        color: isDark ? '#F0F6FC' : '#0F172A',
                                        fontSize: '0.625rem',
                                        textAlign: 'left',
                                        cursor: 'pointer',
                                        overflow: 'hidden',
                                        textOverflow: 'ellipsis',
                                        whiteSpace: 'nowrap',
                                      }}
                                    >
                                      {f}
                                    </button>
                                  ))}
                                  {filteredStepFolders.length === 0 && step.folderSourceType !== 'gdrive' && (
                                    <div style={{ padding: '6px', fontSize: '0.625rem', color: isDark ? '#7D828A' : '#64748B', textAlign: 'center' }}>
                                      No subfolders found
                                    </div>
                                  )}
                                </div>
                              </>
                            )}
                          </div>
                        );
                      })()}

                      {(() => {
                        const isStepLoading = Boolean(loadingSteps[step.id] || reloadingStepId === step.id);
                        return (
                          <button
                            type="button"
                            className="ea-folder-refresh-btn"
                            disabled={isStepLoading}
                            onClick={async () => {
                              if (isStepLoading) return;
                              const lookupSrcId = (step.folderLookupSourceId || '').trim();
                              const lookupSrcObj = lookupSrcId && lookupSrcId !== 'manual'
                                ? workflowTextSources.find((src) => src.id === lookupSrcId)
                                : undefined;
                              const lookupQuery = lookupSrcObj ? extractCondoLookupQuery(lookupSrcObj.text) : '';
                              const target = (lookupQuery || step.folderName || (step.folderSourceType === 'gdrive' ? '' : condoName) || '').trim();
                              setReloadingStepId(step.id);
                              const minTimer = new Promise((resolve) => setTimeout(resolve, 650));
                              try {
                                await Promise.all([
                                  loadCondoFolders(step.id),
                                  (target || step.folderSourceType === 'gdrive' || step.folderBasePath)
                                    ? fetchImagesForStep(step.id, target, true, lookupQuery ? { directQuery: true } : undefined)
                                    : Promise.resolve(),
                                  minTimer,
                                ]);
                              } finally {
                                setReloadingStepId(null);
                              }
                            }}
                            title="Reload folder photos from disk"
                            style={{
                              height: '28px',
                              width: '28px',
                              padding: 0,
                              borderRadius: '8px',
                              border: isStepLoading
                                ? '1px solid #2563EB'
                                : (isDark ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid rgba(0, 0, 0, 0.08)'),
                              backgroundColor: isStepLoading
                                ? (isDark ? 'rgba(37, 99, 235, 0.15)' : '#EFF6FF')
                                : (isDark ? 'rgba(255, 255, 255, 0.06)' : '#F1F5F9'),
                              color: isStepLoading ? '#2563EB' : 'var(--text-secondary)',
                              cursor: isStepLoading ? 'wait' : 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              transition: 'all 0.15s ease',
                              boxShadow: 'none',
                            }}
                          >
                            <FiRefreshCw
                              size={11}
                              style={{
                                animation: isStepLoading ? 'spin 0.75s linear infinite' : 'none',
                                color: isStepLoading ? '#2563EB' : undefined,
                              }}
                            />
                          </button>
                        );
                      })()}
                    </div>

                    {(() => {
                      const targetFolderQuery = (step.folderName || (step.folderSourceType === 'gdrive' ? '' : condoName) || '').trim();
                      const effectiveFolderImages = (step.folderImages && step.folderImages.length > 0)
                        ? step.folderImages
                        : (globalCondoImagesCache[getStepCacheKey(step, targetFolderQuery)] || []);
                      const isStepLoading = Boolean(loadingSteps[step.id] || reloadingStepId === step.id);
                      const stepFolderErr = folderErrorsByStep[step.id];

                      return (
                        <>
                          {stepFolderErr && (
                            <div
                              style={{
                                padding: '6px 8px',
                                borderRadius: '6px',
                                backgroundColor: 'rgba(239, 68, 68, 0.12)',
                                border: '1px solid rgba(239, 68, 68, 0.3)',
                                color: '#F87171',
                                fontSize: '0.625rem',
                                lineHeight: 1.35,
                              }}
                            >
                              {stepFolderErr}
                            </div>
                          )}
                          <div className="ea-attach-status-bar" style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1 }}>
                                {isStepLoading ? (
                                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: isDark ? '#60A5FA' : '#2563EB' }}>
                                    <FiLoader size={12} style={{ animation: 'spin 0.75s linear infinite', flexShrink: 0 }} />
                                    <span style={{ fontSize: '0.6875rem', fontWeight: 600 }}>
                                      {effectiveFolderImages.length > 0
                                        ? `Refreshing ${effectiveFolderImages.length} photos...`
                                        : 'Loading folder photos...'}
                                    </span>
                                  </div>
                                ) : (
                                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                                    {effectiveFolderImages.length > 0 && (
                                      <span
                                        style={{
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '4px',
                                          fontSize: '0.6875rem',
                                          fontWeight: 600,
                                          color: '#30D158',
                                          flexShrink: 0,
                                        }}
                                        title="Folder photos loaded and ready"
                                      >
                                        <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#30D158' }} />
                                        Ready
                                      </span>
                                    )}
                                    <span style={{ fontSize: '0.6875rem', color: isDark ? '#AEAEB2' : '#64748B', whiteSpace: 'nowrap' }}>
                                      {effectiveFolderImages.length} {effectiveFolderImages.length === 1 ? 'photo' : 'photos'}
                                    </span>
                                  </div>
                                )}
                              </div>
                              {renderCountStepper(step)}
                            </div>

                            {!isStepLoading && effectiveFolderImages.length > 0 && (() => {
                              const validChosen = Array.from(
                                new Set((step.selectedIndices || []).filter((idx) => typeof idx === 'number' && idx >= 0 && idx < effectiveFolderImages.length))
                              );
                              const isManuallyChosen = validChosen.length > 0;
                              const folderLabel = step.folderName || (step.folderSourceType === 'gdrive' ? 'Google Drive' : (condoName || 'folder'));
                              return (
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                                  <span
                                    style={{
                                      fontSize: '0.65625rem',
                                      color: isDark ? '#8E8E93' : '#64748B',
                                      overflow: 'hidden',
                                      textOverflow: 'ellipsis',
                                      whiteSpace: 'nowrap',
                                      minWidth: 0,
                                      flex: 1,
                                    }}
                                    title={folderLabel}
                                  >
                                    Folder: {folderLabel}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setManualChooseModalStepId(step.id)}
                                    style={{
                                      height: '28px',
                                      padding: '0 11px',
                                      borderRadius: '9999px',
                                      fontSize: '0.6875rem',
                                      fontWeight: 600,
                                      border: isManuallyChosen
                                        ? (isDark ? '1px solid rgba(10, 132, 255, 0.35)' : '1px solid #93C5FD')
                                        : (isDark ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid rgba(0, 0, 0, 0.08)'),
                                      backgroundColor: isManuallyChosen
                                        ? (isDark ? 'rgba(10, 132, 255, 0.16)' : '#EFF6FF')
                                        : (isDark ? 'rgba(255, 255, 255, 0.06)' : '#F1F5F9'),
                                      color: isManuallyChosen
                                        ? (isDark ? '#64D2FF' : '#007AFF')
                                        : (isDark ? '#E5E5EA' : 'var(--text-secondary)'),
                                      boxShadow: 'none',
                                      cursor: 'pointer',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '5px',
                                      flexShrink: 0,
                                      transition: 'all 0.15s ease',
                                    }}
                                  >
                                    <FiCheckSquare size={12} style={{ flexShrink: 0 }} />
                                    <span style={{ whiteSpace: 'nowrap' }}>
                                      {isManuallyChosen ? `Manual: ${validChosen.length} Chosen` : 'Manual Choose'}
                                    </span>
                                  </button>
                                </div>
                              );
                            })()}
                          </div>

                          {isStepLoading && effectiveFolderImages.length === 0 && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', overflowX: 'auto', padding: '3px 0' }}>
                              {Array.from({ length: Math.max(1, step.count || 1) }, (_, i) => i + 1).map((n) => (
                                <Skeleton
                                  key={n}
                                  width="64px"
                                  height="64px"
                                  borderRadius="8px"
                                  style={{
                                    border: isDark ? '1px solid var(--border-color)' : '1px solid #E2E8F0',
                                  }}
                                />
                              ))}
                            </div>
                          )}

                          {effectiveFolderImages.length > 0 && (() => {
                            const targetCount = Math.max(1, step.count || 1);
                            const currentSelected = (step.selectedIndices && step.selectedIndices.length > 0)
                              ? step.selectedIndices
                              : Array.from({ length: Math.min(targetCount, effectiveFolderImages.length) }, (_, i) => i);

                            return (
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', overflowX: 'auto', padding: '3px 0' }}>
                                {effectiveFolderImages.map((img, idx) => {
                                  const isSelected = currentSelected.includes(idx);
                                  const selectionOrder = currentSelected.indexOf(idx) + 1;

                                  return (
                                    <div
                                      key={idx}
                                      onClick={() => {
                                        let updated = [...currentSelected];
                                        if (updated.includes(idx)) {
                                          if (targetCount === 1) {
                                            // only 1 allowed, keep selected
                                          } else if (updated.length > 1) {
                                            updated = updated.filter((i) => i !== idx);
                                          }
                                        } else {
                                          if (targetCount === 1) {
                                            updated = [idx];
                                          } else if (updated.length < targetCount) {
                                            updated.push(idx);
                                          } else {
                                            // At setup count: replace first pick with new pick
                                            updated = [...updated.slice(1), idx];
                                          }
                                        }
                                        const cleanUpdated = Array.from(new Set(updated)).filter((i) => i >= 0 && i < effectiveFolderImages.length);
                                        handleUpdateStep(step.id, { selectedIndices: cleanUpdated });
                                      }}
                                      style={{
                                        width: '64px',
                                        height: '64px',
                                        borderRadius: '8px',
                                        border: isSelected
                                          ? (isDark ? '2px solid rgba(5, 150, 105, 0.95)' : '2px solid #059669')
                                          : (isDark ? '1px dashed var(--border-color)' : '1px dashed #CBD5E1'),
                                        opacity: isSelected ? 1 : 0.45,
                                        overflow: 'hidden',
                                        position: 'relative',
                                        flexShrink: 0,
                                        cursor: 'pointer',
                                        backgroundColor: isSelected
                                          ? (isDark ? 'rgba(5, 150, 105, 0.08)' : 'rgba(5, 150, 105, 0.04)')
                                          : (isDark ? 'var(--bg-main)' : '#F1F5F9'),
                                        boxShadow: isSelected
                                          ? (isDark ? '0 0 0 1px rgba(5, 150, 105, 0.3), 0 2px 8px rgba(5, 150, 105, 0.25)' : '0 0 0 1px rgba(5, 150, 105, 0.2), 0 2px 8px rgba(5, 150, 105, 0.2)')
                                          : 'none',
                                        transition: 'all 0.15s ease',
                                      }}
                                    >
                                      {img.data_url ? (
                                        <LazyImage src={img.data_url} alt={`#${idx + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                      ) : (
                                        <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                          <FiImage size={16} color={isDark ? '#8B949E' : '#64748B'} />
                                        </div>
                                      )}
                                      {isSelected && (
                                        <div
                                          style={{
                                            position: 'absolute',
                                            top: 3,
                                            right: 3,
                                            width: '18px',
                                            height: '18px',
                                            borderRadius: '50%',
                                            backgroundColor: '#059669',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            color: '#FFFFFF',
                                            fontSize: '10px',
                                            fontWeight: 700,
                                            boxShadow: '0 2px 4px rgba(0,0,0,0.35)',
                                          }}
                                        >
                                          ✓
                                        </div>
                                      )}
                                      <span
                                        style={{
                                          position: 'absolute',
                                          bottom: 3,
                                          right: 3,
                                          backgroundColor: isSelected ? 'rgba(5, 150, 105, 0.95)' : 'rgba(0,0,0,0.65)',
                                          color: '#fff',
                                          fontSize: '8px',
                                          fontWeight: 600,
                                          padding: '1px 5px',
                                          borderRadius: '9999px',
                                          backdropFilter: 'blur(3px)',
                                          boxShadow: isSelected ? '0 1px 3px rgba(0,0,0,0.3)' : 'none',
                                        }}
                                      >
                                        #{idx + 1}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            );
                          })()}
                        </>
                      );
                    })()}
                  </div>
                )}

                {/* Source 4: Reference Image (Persists across Clear Canvas until explicitly deleted) */}
                {step.sourceType === 'reference' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <input
                        type="text"
                        placeholder="Paste reference image URL or upload..."
                        value={step.referenceImageUrl || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          handleUpdateStep(step.id, { referenceImageUrl: val });
                          if (val.trim()) {
                            saveGroupReferenceImage(getScopedRefKey(step.id), val.trim());
                          } else {
                            deleteGroupReferenceImage(getScopedRefKey(step.id));
                          }
                        }}
                        style={{
                          flex: 1,
                          height: '28px',
                          padding: '0 8px',
                          borderRadius: '5px',
                          border: isDark ? '1px solid var(--border-color)' : '1px solid #CBD5E1',
                          backgroundColor: isDark ? 'var(--bg-main)' : '#FFFFFF',
                          color: isDark ? '#F0F6FC' : '#0F172A',
                          fontSize: '0.6875rem',
                          outline: 'none',
                          minWidth: 0,
                        }}
                      />
                      <label
                        style={{
                          height: '28px',
                          padding: '0 8px',
                          borderRadius: '5px',
                          border: isDark ? '1px solid var(--border-color)' : '1px solid #CBD5E1',
                          backgroundColor: isDark ? 'var(--bg-main)' : '#FFFFFF',
                          color: isDark ? '#F0F6FC' : '#0F172A',
                          fontSize: '0.6875rem',
                          fontWeight: 500,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          whiteSpace: 'nowrap',
                          flexShrink: 0,
                        }}
                      >
                        <FiUpload size={11} style={{ color: '#10B981' }} />
                        <span>Upload</span>
                        <input
                          type="file"
                          accept="image/*"
                          style={{ display: 'none' }}
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            const reader = new FileReader();
                            reader.onload = async (ev) => {
                              if (typeof ev.target?.result === 'string') {
                                const saved = await saveGroupReferenceImage(getScopedRefKey(step.id), ev.target.result);
                                handleUpdateStep(step.id, { referenceImageUrl: saved || ev.target.result });
                              }
                            };
                            reader.readAsDataURL(file);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>

                    {step.referenceImageUrl ? (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                          padding: '6px',
                          borderRadius: '6px',
                          border: isDark ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid #A7F3D0',
                          backgroundColor: isDark ? 'rgba(16, 185, 129, 0.08)' : '#ECFDF5',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                          <img
                            src={step.referenceImageUrl}
                            alt="Reference"
                            style={{
                              width: '36px',
                              height: '36px',
                              borderRadius: '4px',
                              objectFit: 'cover',
                              flexShrink: 0,
                              border: '1px solid rgba(255,255,255,0.1)',
                            }}
                          />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: '0.6875rem', fontWeight: 600, color: isDark ? '#34D399' : '#065F46' }}>
                              Reference Image Saved
                            </div>
                            <div style={{ fontSize: '0.6rem', color: isDark ? '#8B949E' : '#64748B' }}>
                              Stays saved on Clear Canvas until deleted
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteGroupReferenceImage(getScopedRefKey(step.id));
                            handleUpdateStep(step.id, { referenceImageUrl: '' });
                          }}
                          title="Delete reference image"
                          style={{
                            height: '24px',
                            padding: '0 7px',
                            borderRadius: '4px',
                            border: '1px solid rgba(239, 68, 68, 0.35)',
                            backgroundColor: isDark ? 'rgba(239, 68, 68, 0.12)' : '#FEF2F2',
                            color: '#EF4444',
                            fontSize: '0.625rem',
                            fontWeight: 600,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            cursor: 'pointer',
                            flexShrink: 0,
                          }}
                        >
                          <FiTrash2 size={11} />
                          <span>Delete</span>
                        </button>
                      </div>
                    ) : (
                      <div style={{ fontSize: '0.625rem', color: isDark ? '#8B949E' : '#64748B' }}>
                        Upload or paste a reference image — it will stay saved even after Clear Canvas until you delete it.
                      </div>
                    )}
                  </div>
                )}

                {/* Source 2: Upload */}
                {step.sourceType === 'upload' && (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'nowrap', minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flexShrink: 0 }}>
                      <label
                        style={{
                          height: '26px',
                          padding: '0 8px',
                          borderRadius: '4px',
                          border: isDark ? '1px solid var(--border-color)' : '1px solid #CBD5E1',
                          backgroundColor: isDark ? 'var(--bg-main)' : '#FFFFFF',
                          color: isDark ? '#F0F6FC' : '#0F172A',
                          fontSize: '0.625rem',
                          fontWeight: 500,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          whiteSpace: 'nowrap',
                          minWidth: 'max-content',
                          flexShrink: 0,
                          userSelect: 'none',
                        }}
                      >
                        <FiUpload size={11} style={{ color: '#58A6FF', flexShrink: 0 }} />
                        <span style={{ whiteSpace: 'nowrap', display: 'inline-block' }}>{step.uploadedUrls?.length ? `${step.uploadedUrls.length}/${step.count} Selected` : 'Choose Files'}</span>
                        <input
                          type="file"
                          multiple
                          accept="image/*"
                          style={{ display: 'none' }}
                          onChange={(e) => {
                            const files = Array.from(e.target.files || []);
                            if (files.length === 0) return;
                            const urls: string[] = [];
                            let readCount = 0;
                            files.slice(0, step.count).forEach((f) => {
                              const reader = new FileReader();
                              reader.onload = (ev) => {
                                if (ev.target?.result) urls.push(ev.target.result as string);
                                readCount++;
                                if (readCount === Math.min(files.length, step.count)) {
                                  handleUpdateStep(step.id, { uploadedUrls: urls });
                                }
                              };
                              reader.readAsDataURL(f);
                            });
                          }}
                        />
                      </label>
                      <span style={{ fontSize: '0.625rem', color: isDark ? '#8B949E' : '#64748B', whiteSpace: 'nowrap', minWidth: 'max-content', flexShrink: 0 }}>
                        Max {step.count} image(s)
                      </span>
                    </div>
                    {renderCountStepper(step)}
                  </div>
                )}

                {/* Source 3: Workflow */}
                {(step.sourceType === 'workflow' || step.sourceType === 'enhanced') && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {/* Workflow Source Selector */}
                    {isMainBox ? (
                      <div
                        style={{
                          width: '100%',
                          height: '30px',
                          padding: '0 10px',
                          borderRadius: '6px',
                          border: isDark ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid #CBD5E1',
                          backgroundColor: isDark ? '#25282B' : '#FFFFFF',
                          color: isDark ? '#ECEEF0' : '#0F172A',
                          fontSize: '0.72rem',
                          fontWeight: 500,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', overflow: 'hidden' }}>
                          <FiLayers size={12} style={{ color: isDark ? '#9BA1A8' : '#64748B', flexShrink: 0 }} />
                          <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {selectedSource?.title || 'Select workflow source...'}
                          </span>
                        </div>
                        <span
                          style={{
                            fontSize: '0.625rem',
                            padding: '1px 6px',
                            borderRadius: '5px',
                            backgroundColor: isDark ? '#2A2D32' : '#F1F5F9',
                            color: isDark ? '#9BA1A8' : '#64748B',
                            border: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #E2E8F0',
                          }}
                        >
                          {sourceImages.length} photo{sourceImages.length !== 1 ? 's' : ''}
                        </span>
                      </div>
                    ) : (
                      <div style={{ position: 'relative' }}>
                        <button
                          type="button"
                          onClick={() => setActiveWorkflowDropdownStepId(activeWorkflowDropdownStepId === step.id ? null : step.id)}
                          style={{
                            width: '100%',
                            height: '30px',
                            padding: '0 10px',
                            borderRadius: '6px',
                            border: isDark ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid #CBD5E1',
                            backgroundColor: isDark ? '#1D1F22' : '#FFFFFF',
                            color: isDark ? '#ECEEF0' : '#0F172A',
                            fontSize: '0.72rem',
                            fontWeight: 500,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            cursor: 'pointer',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', overflow: 'hidden' }}>
                            <FiLayers size={12} style={{ color: isDark ? '#9BA1A8' : '#64748B', flexShrink: 0 }} />
                            <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {selectedSource?.title || 'Select workflow source...'}
                            </span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <span
                              style={{
                                fontSize: '0.5625rem',
                                padding: '1px 5px',
                                borderRadius: '8px',
                                backgroundColor: isDark ? 'var(--bg-surface-hover)' : '#F1F5F9',
                                color: isDark ? '#8B949E' : '#64748B',
                                border: isDark ? '1px solid var(--border-color)' : '1px solid #E2E8F0',
                              }}
                            >
                              {sourceImages.length} photo{sourceImages.length !== 1 ? 's' : ''}
                            </span>
                            <FiChevronDown size={11} style={{ color: isDark ? '#8B949E' : '#64748B' }} />
                          </div>
                        </button>

                        {activeWorkflowDropdownStepId === step.id && (
                          <>
                            <div style={{ position: 'fixed', inset: 0, zIndex: 40 }} onClick={() => setActiveWorkflowDropdownStepId(null)} />
                            <div
                              style={{
                                position: 'absolute',
                                top: '29px',
                                left: 0,
                                right: 0,
                                zIndex: 50,
                                maxHeight: '170px',
                                overflowY: 'auto',
                                borderRadius: '5px',
                                border: isDark ? '1px solid var(--border-color)' : '1px solid #CBD5E1',
                                backgroundColor: isDark ? 'var(--bg-secondary)' : '#FFFFFF',
                                boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
                                padding: '4px',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '2px',
                              }}
                            >
                              {(() => {
                                const rootSources = activeSources.filter((s) => !s.groupTitle);
                                const groupedMap: Record<string, WorkflowImageSource[]> = {};
                                activeSources
                                  .filter((s) => s.groupTitle && s.title !== s.groupTitle && !s.title?.toLowerCase().startsWith('external browser'))
                                  .forEach((s) => {
                                    const g = s.groupTitle!;
                                    if (!groupedMap[g]) groupedMap[g] = [];
                                    groupedMap[g].push(s);
                                  });

                                const renderSourceBtn = (src: WorkflowImageSource, isIndented = false) => {
                                  const isCurrent = src.id === selectedSource?.id;
                                  const count = src.images?.length ?? src.count ?? 0;
                                  return (
                                    <button
                                      key={src.id}
                                      type="button"
                                      onClick={() => {
                                        handleUpdateStep(step.id, { workflowSourceId: src.id });
                                        setActiveWorkflowDropdownStepId(null);
                                      }}
                                      style={{
                                        width: '100%',
                                        height: '25px',
                                        padding: isIndented ? '0 8px 0 18px' : '0 8px',
                                        borderRadius: '3px',
                                        border: 'none',
                                        backgroundColor: isCurrent ? (isDark ? 'var(--bg-surface-hover)' : '#E2E8F0') : 'transparent',
                                        color: isCurrent ? (isDark ? '#F0F6FC' : '#0F172A') : (isDark ? '#C9D1D9' : '#334155'),
                                        fontSize: '0.65625rem',
                                        fontWeight: isCurrent ? 600 : 400,
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        cursor: 'pointer',
                                      }}
                                    >
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                                        <FiLayers size={11} style={{ color: isCurrent ? '#58A6FF' : (isDark ? '#8B949E' : '#64748B') }} />
                                        <span>{src.title}</span>
                                      </div>
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                        <span style={{ fontSize: '0.59375rem', color: isDark ? '#8B949E' : '#64748B' }}>
                                          {count} photo{count !== 1 ? 's' : ''}
                                        </span>
                                        {isCurrent && <FiCheck size={11} style={{ color: '#58A6FF' }} />}
                                      </div>
                                    </button>
                                  );
                                };

                                return (
                                  <>
                                    {rootSources.map((src) => renderSourceBtn(src, false))}
                                    {Object.entries(groupedMap).map(([groupTitle, items]) => (
                                      <div key={`group-${groupTitle}`} style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
                                        <div
                                          style={{
                                            padding: '5px 8px 3px 8px',
                                            marginTop: '3px',
                                            marginBottom: '1px',
                                            borderTop: isDark ? '1px solid var(--bg-surface-hover)' : '1px solid #F1F5F9',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                          }}
                                        >
                                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                            <FiMonitor size={11} style={{ color: '#06B6D4' }} />
                                            <span style={{ fontSize: '0.625rem', fontWeight: 600, color: isDark ? '#E6EDF3' : '#1E293B' }}>
                                              {groupTitle}
                                            </span>
                                          </div>
                                          <span
                                            style={{
                                              fontSize: '0.5rem',
                                              fontWeight: 600,
                                              padding: '1px 4px',
                                              borderRadius: '3px',
                                              backgroundColor: isDark ? 'var(--bg-surface-hover)' : '#F1F5F9',
                                              color: isDark ? '#8B949E' : '#64748B',
                                              textTransform: 'uppercase',
                                            }}
                                          >
                                            Main Box
                                          </span>
                                        </div>
                                        {items.map((src) => renderSourceBtn(src, true))}
                                      </div>
                                    ))}
                                  </>
                                );
                              })()}
                            </div>
                          </>
                        )}
                      </div>
                    )}

                    {/* Sub-bar with count & Manual Choose button */}
                    <div className="ea-attach-status-bar" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                        <span className="ea-mobile-hide-hint" style={{ fontSize: '0.625rem', color: isDark ? '#8B949E' : '#64748B', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {sourceImages.length > 0
                            ? `Found ${sourceImages.length} photo${sourceImages.length !== 1 ? 's' : ''} in ${selectedSource?.title || 'Workflow'}`
                            : `Found 0 photos in ${selectedSource?.title || 'Workflow'} (Awaiting results)`}
                        </span>
                        {sourceImages.length > 0 && (() => {
                          const validChosen = Array.from(
                            new Set((step.selectedIndices || []).filter((idx) => typeof idx === 'number' && idx >= 0 && idx < sourceImages.length))
                          );
                          const isManuallyChosen = validChosen.length > 0;
                          return (
                            <button
                              type="button"
                              onClick={() => setManualChooseModalStepId(step.id)}
                              style={{
                                height: '26px',
                                padding: '0 10px',
                                borderRadius: '8px',
                                fontSize: '0.6875rem',
                                fontWeight: 500,
                                border: isManuallyChosen
                                  ? (isDark ? '1px solid rgba(59, 130, 246, 0.5)' : '1px solid #93C5FD')
                                  : (isDark ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid rgba(0, 0, 0, 0.08)'),
                                backgroundColor: isManuallyChosen
                                  ? (isDark ? 'rgba(37, 99, 235, 0.2)' : '#EFF6FF')
                                  : (isDark ? 'rgba(255, 255, 255, 0.06)' : '#F1F5F9'),
                                color: isManuallyChosen
                                  ? (isDark ? '#93C5FD' : '#1D4ED8')
                                  : 'var(--text-secondary)',
                                boxShadow: 'none',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                flexShrink: 0,
                                transition: 'all 0.15s ease',
                              }}
                            >
                              <FiCheckSquare size={13} color={isManuallyChosen ? (isDark ? '#93C5FD' : '#1D4ED8') : 'var(--text-secondary)'} style={{ flexShrink: 0 }} />
                              <span style={{ whiteSpace: 'nowrap' }}>
                                {isManuallyChosen ? (
                                  <>
                                    <span className="ea-desktop-only">{`Manual: ${validChosen.length} Chosen`}</span>
                                    <span className="ea-mobile-only">{`Manual (${validChosen.length})`}</span>
                                  </>
                                ) : (
                                  'Manual Choose'
                                )}
                              </span>
                            </button>
                          );
                        })()}
                      </div>
                      {renderCountStepper(step)}
                    </div>

                    {sourceImages.length === 0 && (
                      <div
                        className="ea-mobile-hide-hint"
                        style={{
                          padding: '8px 10px',
                          borderRadius: '6px',
                          backgroundColor: isDark ? 'rgba(255, 255, 255, 0.02)' : '#F8FAFC',
                          border: isDark ? '1px dashed var(--border-color)' : '1px dashed #CBD5E1',
                          fontSize: '0.65625rem',
                          color: isDark ? '#8B949E' : '#64748B',
                          fontStyle: 'italic',
                          textAlign: 'center',
                        }}
                      >
                        No enhanced photos available yet. Run the Enhance IMG step to generate results.
                      </div>
                    )}

                    {/* Thumbnail carousel with toggleable selection */}
                    {sourceImages && sourceImages.length > 0 && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', overflowX: 'auto', padding: '3px 0' }}>
                        {sourceImages.map((img: any, tIdx: number) => {
                          const isSelected = step.selectedIndices && step.selectedIndices.length > 0
                            ? step.selectedIndices.includes(tIdx)
                            : tIdx < step.count;
                          const selectionIndex = step.selectedIndices && step.selectedIndices.length > 0
                            ? step.selectedIndices.indexOf(tIdx) + 1
                            : (tIdx < step.count ? tIdx + 1 : null);

                          return (
                            <div
                              key={tIdx}
                              onClick={() => {
                                const otherGroupsCount = steps
                                  .filter((other) => other.id !== step.id && other.enabled)
                                  .reduce((acc, other) => acc + other.count, 0);
                                const maxAllowed = Math.max(1, 10 - otherGroupsCount);

                                let currentSelected = step.selectedIndices
                                  ? [...step.selectedIndices]
                                  : Array.from({ length: Math.min(step.count, sourceImages.length) }, (_, i) => i);

                                if (currentSelected.includes(tIdx)) {
                                  if (currentSelected.length > 1) {
                                    currentSelected = currentSelected.filter((idx) => idx !== tIdx);
                                  }
                                } else {
                                  if (currentSelected.length < maxAllowed) {
                                    currentSelected.push(tIdx);
                                  }
                                }

                                const cleanSelected = Array.from(new Set(currentSelected)).filter((idx) => idx >= 0 && idx < sourceImages.length);
                                handleUpdateStep(step.id, {
                                  selectedIndices: cleanSelected,
                                  count: cleanSelected.length,
                                });
                              }}
                              style={{
                                width: '64px',
                                height: '64px',
                                borderRadius: '8px',
                                border: isSelected
                                  ? (isDark ? '2px solid rgba(5, 150, 105, 0.95)' : '2px solid #059669')
                                  : (isDark ? '1px dashed var(--border-color)' : '1px dashed #CBD5E1'),
                                opacity: isSelected ? 1 : 0.45,
                                overflow: 'hidden',
                                position: 'relative',
                                flexShrink: 0,
                                cursor: 'pointer',
                                backgroundColor: isSelected
                                  ? (isDark ? 'rgba(5, 150, 105, 0.08)' : 'rgba(5, 150, 105, 0.04)')
                                  : (isDark ? 'var(--bg-main)' : '#F1F5F9'),
                                boxShadow: isSelected
                                  ? (isDark ? '0 0 0 1px rgba(5, 150, 105, 0.3), 0 2px 8px rgba(5, 150, 105, 0.25)' : '0 0 0 1px rgba(5, 150, 105, 0.2), 0 2px 8px rgba(5, 150, 105, 0.2)')
                                  : 'none',
                                transition: 'all 0.15s ease',
                              }}
                            >
                              {img.url ? (
                                <LazyImage src={img.url} alt={`#${tIdx + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                              ) : (
                                <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                  <FiImage size={16} color={isDark ? '#8B949E' : '#64748B'} />
                                </div>
                              )}
                              {isSelected && (
                                <div
                                  style={{
                                    position: 'absolute',
                                    top: 3,
                                    right: 3,
                                    width: '18px',
                                    height: '18px',
                                    borderRadius: '50%',
                                    backgroundColor: '#059669',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    color: '#FFFFFF',
                                    fontSize: '10px',
                                    fontWeight: 700,
                                    boxShadow: '0 2px 4px rgba(0,0,0,0.35)',
                                  }}
                                >
                                  ✓
                                </div>
                              )}
                              <span
                                style={{
                                  position: 'absolute',
                                  bottom: 3,
                                  right: 3,
                                  backgroundColor: isSelected ? 'rgba(5, 150, 105, 0.95)' : 'rgba(0,0,0,0.65)',
                                  color: '#fff',
                                  fontSize: '8px',
                                  fontWeight: 600,
                                  padding: '1px 5px',
                                  borderRadius: '9999px',
                                  backdropFilter: 'blur(3px)',
                                  boxShadow: isSelected ? '0 1px 3px rgba(0,0,0,0.3)' : 'none',
                                }}
                              >
                                #{tIdx + 1}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* Add Group Button */}
          {!hideAddGroup && (
            <button
              type="button"
              className="ea-attach-add-group-btn"
              disabled={totalCondoImagesCount >= 10}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleAddStep();
              }}
              style={{
                height: '32px',
                borderRadius: '7px',
                border: isDark ? '1px solid rgba(255, 255, 255, 0.12)' : '1px solid #CBD5E1',
                backgroundColor: 'transparent',
                color: totalCondoImagesCount >= 10
                  ? (isDark ? '#484F58' : '#94A3B8')
                  : (isDark ? '#ECEEF0' : '#0F172A'),
                fontSize: '0.6875rem',
                fontWeight: 600,
                cursor: totalCondoImagesCount >= 10 ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                transition: 'all 0.15s ease',
              }}
              onMouseEnter={(e) => {
                if (totalCondoImagesCount < 10) {
                  e.currentTarget.style.backgroundColor = isDark ? '#2A2D32' : '#F1F5F9';
                  e.currentTarget.style.borderColor = isDark ? 'rgba(255, 255, 255, 0.2)' : '#94A3B8';
                }
              }}
              onMouseLeave={(e) => {
                if (totalCondoImagesCount < 10) {
                  e.currentTarget.style.backgroundColor = 'transparent';
                  e.currentTarget.style.borderColor = isDark ? 'rgba(255, 255, 255, 0.12)' : '#CBD5E1';
                }
              }}
            >
              <FiPlus size={13} />
              <span>Add Group ({steps.length + 1})</span>
            </button>
          )}
        </div>
      )}

      {/* Manual Choose Modal */}
      {manualChooseModalStepId && (() => {
        const modalStep = steps.find((s) => s.id === manualChooseModalStepId);
        if (!modalStep) return null;
        const isFolder = modalStep.sourceType === 'folder';
        const selectedSrc = activeSources.find((s) => s.id === modalStep.workflowSourceId) || activeSources[0];
        const isEnhanceModal = selectedSrc?.nodeType === 'enhance' || selectedSrc?.title?.toLowerCase().includes('enhance') || modalStep.sourceType === 'enhanced' || modalStep.workflowSourceId === 'enhanced-images';
        const modalFolderQuery = (modalStep.folderName || (modalStep.folderSourceType === 'gdrive' ? '' : condoName) || '').trim();
        const cachedFolderImages = isFolder
          ? ((modalStep.folderImages && modalStep.folderImages.length > 0)
              ? modalStep.folderImages
              : (globalCondoImagesCache[getStepCacheKey(modalStep, modalFolderQuery)] || []))
          : [];
        const imagesList = isFolder
          ? cachedFolderImages.map((f, i) => ({ url: f.data_url || f.full_path || '', filename: f.filename || `Photo #${i + 1}` }))
          : ((selectedSrc?.images && selectedSrc.images.length > 0 && (!isEnhanceModal || selectedSrc.images !== propertyImages))
              ? selectedSrc.images
              : (isEnhanceModal ? (enhancedImages && enhancedImages.length > 0 ? enhancedImages : []) : propertyImages));

        const otherGroupsCount = steps
          .filter((o) => o.id !== modalStep.id && o.enabled)
          .reduce((acc, o) => acc + o.count, 0);
        const maxAllowed = isFolder ? Math.max(1, modalStep.count || 1) : Math.max(1, 10 - otherGroupsCount);

        return (
          <ManualChoosePhotosDialog
            isDark={isDark}
            modalStep={modalStep}
            condoName={modalStep.folderName || (modalStep.folderSourceType === 'gdrive' ? 'Google Drive' : condoName) || ''}
            maxAllowed={maxAllowed}
            imagesList={imagesList}
            isFolder={isFolder}
            selectedSrc={selectedSrc}
            onClose={() => setManualChooseModalStepId(null)}
            onUpdateStep={handleUpdateStep}
          />
        );
      })()}
    </div>
  );
});

interface ManualChoosePhotosDialogProps {
  isDark: boolean;
  modalStep: AttachmentStep;
  condoName: string;
  maxAllowed: number;
  imagesList: Array<{ url: string; filename?: string; index?: number }>;
  isFolder: boolean;
  selectedSrc: any;
  onClose: () => void;
  onUpdateStep: (id: string, updates: Partial<AttachmentStep>) => void;
}

const ManualChoosePhotosDialog: React.FC<ManualChoosePhotosDialogProps> = ({
  isDark,
  modalStep,
  condoName,
  maxAllowed,
  imagesList,
  isFolder,
  selectedSrc,
  onClose,
  onUpdateStep,
}) => {
  const [localSelected, setLocalSelected] = useState<number[]>(() => {
    if (modalStep.selectedIndices && modalStep.selectedIndices.length > 0) {
      return [...modalStep.selectedIndices];
    }
    return Array.from({ length: Math.min(modalStep.count, imagesList.length) }, (_, i) => i);
  });

  const toggleSelect = (idx: number) => {
    let updated = Array.from(new Set(localSelected));
    const isChosen = updated.includes(idx);
    if (isFolder) {
      if (isChosen) {
        if (modalStep.count === 1) {
          return;
        } else if (updated.length > 1) {
          updated = updated.filter((i) => i !== idx);
        }
      } else {
        if (modalStep.count === 1) {
          updated = [idx];
        } else if (updated.length < modalStep.count) {
          updated.push(idx);
        } else {
          updated = [...updated.slice(1), idx];
        }
      }
      const cleanUpdated = Array.from(new Set(updated)).filter((i) => i >= 0 && i < imagesList.length);
      setLocalSelected(cleanUpdated);
      onUpdateStep(modalStep.id, { selectedIndices: cleanUpdated });
    } else {
      if (isChosen) {
        if (updated.length > 1) {
          updated = updated.filter((i) => i !== idx);
        }
      } else {
        if (updated.length < maxAllowed) {
          updated.push(idx);
        }
      }
      const cleanUpdated = Array.from(new Set(updated)).filter((i) => i >= 0 && i < imagesList.length);
      setLocalSelected(cleanUpdated);
      onUpdateStep(modalStep.id, { selectedIndices: cleanUpdated, count: cleanUpdated.length });
    }
  };

  const handleSelectFirst = () => {
    const firstN = Array.from({ length: Math.min(modalStep.count, imagesList.length) }, (_, i) => i);
    setLocalSelected(firstN);
    onUpdateStep(modalStep.id, isFolder ? { selectedIndices: firstN } : { selectedIndices: firstN, count: firstN.length });
  };

  const handleSelectAll = () => {
    const all = Array.from({ length: Math.min(maxAllowed, imagesList.length) }, (_, i) => i);
    setLocalSelected(all);
    onUpdateStep(modalStep.id, { selectedIndices: all, count: all.length });
  };

  const handleReset = () => {
    const resetIndices = [0];
    setLocalSelected(resetIndices);
    onUpdateStep(modalStep.id, isFolder ? { selectedIndices: resetIndices } : { selectedIndices: resetIndices, count: 1 });
  };

  return (
    <div
      className="ea-attach-root"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100,
        backgroundColor: 'rgba(0,0,0,0.7)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '780px',
          maxWidth: '95vw',
          maxHeight: '90vh',
          backgroundColor: isDark ? '#181A1F' : '#FFFFFF',
          borderRadius: '12px',
          border: isDark ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid #CBD5E1',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.55)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Modal Header */}
        <div
          style={{
            padding: '14px 18px',
            borderBottom: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #E2E8F0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '9px',
                backgroundColor: '#326EE6',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <FiCheckSquare size={17} />
            </div>
            <div>
              <div style={{ fontSize: '0.9375rem', fontWeight: 700, color: isDark ? '#F0F6FC' : '#0F172A', letterSpacing: '-0.01em' }}>
                Manual Choose Photos
              </div>
              <div style={{ fontSize: '0.72rem', color: isDark ? '#9BA1A8' : '#64748B', marginTop: '2px' }}>
                Select up to {maxAllowed} images from {isFolder ? (condoName || modalStep.folderName || 'Condo Folder') : (selectedSrc?.title || 'Workflow')} ({imagesList.length} photos found)
              </div>
            </div>
          </div>
          <button
            type="button"
            className="ea-soft-menu-item"
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              color: isDark ? '#9BA1A8' : '#64748B',
              cursor: 'pointer',
              width: '30px',
              height: '30px',
              borderRadius: '7px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <FiX size={17} />
          </button>
        </div>

        {/* Action Toolbar */}
        <div
          style={{
            padding: '10px 18px',
            backgroundColor: isDark ? '#131519' : '#F8FAFC',
            borderBottom: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #E2E8F0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 500, color: isDark ? '#9BA1A8' : '#475569' }}>
              Selected
            </span>
            <span
              style={{
                fontSize: '0.72rem',
                fontWeight: 700,
                padding: '2px 8px',
                borderRadius: '999px',
                backgroundColor: localSelected.length > 0 ? 'rgba(50, 110, 230, 0.16)' : (isDark ? 'rgba(255, 255, 255, 0.06)' : '#E2E8F0'),
                color: localSelected.length > 0 ? (isDark ? '#60A5FA' : '#2563EB') : (isDark ? '#9BA1A8' : '#64748B'),
              }}
            >
              {localSelected.length} / {maxAllowed} max
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <button
              type="button"
              className="ea-soft-menu-item"
              onClick={handleSelectFirst}
              style={{
                height: '28px',
                padding: '0 10px',
                borderRadius: '6px',
                border: isDark ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid #CBD5E1',
                backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : '#FFFFFF',
                color: isDark ? '#E2E8F0' : '#334155',
                fontSize: '0.72rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Select First {modalStep.count}
            </button>
            {!isFolder && (
              <button
                type="button"
                className="ea-soft-menu-item"
                onClick={handleSelectAll}
                style={{
                  height: '28px',
                  padding: '0 10px',
                  borderRadius: '6px',
                  border: isDark ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid #CBD5E1',
                  backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : '#FFFFFF',
                  color: isDark ? '#E2E8F0' : '#334155',
                  fontSize: '0.72rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Select All
              </button>
            )}
            <button
              type="button"
              className="ea-soft-menu-item"
              onClick={handleReset}
              style={{
                height: '28px',
                padding: '0 10px',
                borderRadius: '6px',
                border: isDark ? '1px solid rgba(255, 255, 255, 0.1)' : '1px solid #CBD5E1',
                backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : '#FFFFFF',
                color: isDark ? '#9BA1A8' : '#64748B',
                fontSize: '0.72rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Reset
            </button>
          </div>
        </div>

        {/* Grid of photos */}
        <div
          style={{
            padding: '16px 18px',
            overflowY: 'auto',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(145px, 1fr))',
            gap: '12px',
            flex: 1,
            maxHeight: '520px',
            backgroundColor: isDark ? '#14171C' : '#F8FAFC',
          }}
        >
          {imagesList.map((img: any, idx: number) => {
            const isChosen = localSelected.includes(idx);
            const orderNum = localSelected.indexOf(idx) + 1;
            return (
              <div
                key={idx}
                onClick={() => toggleSelect(idx)}
                style={{
                  aspectRatio: '1',
                  borderRadius: '9px',
                  border: isChosen
                    ? '2px solid #326EE6'
                    : (isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #CBD5E1'),
                  boxShadow: 'none',
                  opacity: isChosen ? 1 : 0.72,
                  overflow: 'hidden',
                  position: 'relative',
                  cursor: 'pointer',
                  backgroundColor: isDark ? '#0B0D10' : '#E2E8F0',
                  transition: 'border-color 0.15s ease, opacity 0.15s ease',
                }}
              >
                {img.url ? (
                  <LazyImage src={img.url} alt={`Photo #${idx + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                ) : (
                  <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <FiImage size={24} color={isDark ? '#8B949E' : '#64748B'} />
                  </div>
                )}
                <div
                  style={{
                    position: 'absolute',
                    top: 7,
                    right: 7,
                    minWidth: '22px',
                    height: '22px',
                    padding: isChosen && localSelected.length > 1 ? '0 7px' : '0',
                    borderRadius: '9999px',
                    backgroundColor: isChosen ? '#326EE6' : 'rgba(0, 0, 0, 0.45)',
                    border: isChosen ? 'none' : '1px solid rgba(255, 255, 255, 0.35)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#fff',
                    fontSize: '11px',
                    fontWeight: 700,
                    boxShadow: 'none',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {isChosen ? (localSelected.length > 1 ? `✓ #${orderNum}` : '✓') : ''}
                </div>
              </div>
            );
          })}
        </div>

        {/* Modal Footer */}
        <div
          style={{
            padding: '12px 18px',
            borderTop: isDark ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid #E2E8F0',
            backgroundColor: isDark ? '#181A1F' : '#FFFFFF',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
          }}
        >
          <button
            type="button"
            onClick={onClose}
            style={{
              height: '34px',
              padding: '0 16px',
              borderRadius: '8px',
              backgroundColor: '#326EE6',
              color: '#FFFFFF',
              border: 'none',
              fontSize: '0.8125rem',
              fontWeight: 600,
              cursor: 'pointer',
              boxShadow: 'none',
              transition: 'background-color 0.15s ease',
            }}
          >
            Done ({localSelected.length} Photos Selected)
          </button>
        </div>
      </div>
    </div>
  );
};
