document.addEventListener('DOMContentLoaded', async () => {
  const COMPANION_URL = 'http://127.0.0.1:9224';

  // Nav tabs
  const navTabs = document.querySelectorAll('.nav-tab');
  const tabPanels = document.querySelectorAll('.tab-panel');
  navTabs.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-tab');
      navTabs.forEach((b) => b.classList.toggle('active', b === btn));
      tabPanels.forEach((p) => p.classList.toggle('active', p.id === `tab-${target}`));
    });
  });

  // Elements
  const profileSelect = document.getElementById('profile-select');
  const boxSelect = document.getElementById('box-select');
  const beaconText = document.getElementById('beacon-text');
  const companionBeacon = document.getElementById('companion-beacon');

  const syncDispatchBtn = document.getElementById('sync-dispatch-btn');
  const syncDispatchLabel = document.getElementById('sync-dispatch-label');
  const pullSiteBtn = document.getElementById('pull-site-btn');
  const pullSiteLabel = document.getElementById('pull-site-label');

  const queueSelectWrap = document.getElementById('queue-select-wrap');
  const queueSelect = document.getElementById('queue-select');
  const queueBatchBar = document.getElementById('queue-batch-bar');
  const queueBatchCount = document.getElementById('queue-batch-count');
  const queueBatchTitle = document.getElementById('queue-batch-title');
  const queuePrevBtn = document.getElementById('queue-prev-btn');
  const queueNextBtn = document.getElementById('queue-next-btn');
  const markDoneBtn = document.getElementById('mark-done-btn');
  const platformBadge = document.getElementById('platform-badge');
  const imageGrid = document.getElementById('image-grid');
  const imgPrevBtn = document.getElementById('img-prev-btn');
  const imgNextBtn = document.getElementById('img-next-btn');
  const toggleSidebarBtn = document.getElementById('toggle-sidebar-btn');
  const selectedImgCountEl = document.getElementById('selected-img-count');
  const totalImgCountEl = document.getElementById('total-img-count');
  const toggleAllImgsBtn = document.getElementById('toggle-all-imgs-btn');

  const tiktokBatchBar = document.getElementById('tiktok-batch-bar');
  const tiktokTitleWrap = document.getElementById('tiktok-title-wrap');
  const tiktokHashtagsWrap = document.getElementById('tiktok-hashtags-wrap');
  const descLabelText = document.getElementById('desc-label-text');
  const batchSizeSelect = document.getElementById('batch-size-select');
  const uploadModeSelect = document.getElementById('upload-mode-select');
  const batchProgressText = document.getElementById('batch-progress-text');
  const resetBatchBtn = document.getElementById('reset-batch-btn');

  const previewTitle = document.getElementById('preview-title');
  const previewDesc = document.getElementById('preview-desc');
  const previewHashtags = document.getElementById('preview-hashtags');
  const titleCounter = document.getElementById('title-counter');
  const descCounter = document.getElementById('desc-counter');
  const hashtagsCounter = document.getElementById('hashtags-counter');
  const fillBtn = document.getElementById('fill-btn');
  const fillBtnIcon = document.getElementById('fill-btn-icon');
  const fillBtnSpinner = document.getElementById('fill-btn-spinner');
  const fillBtnLabel = document.getElementById('fill-btn-label');
  const stopFillBtn = document.getElementById('stop-fill-btn');

  let isFilling = false;
  function setFillLoading(loading, label) {
    isFilling = loading;
    if (fillBtnIcon) fillBtnIcon.style.display = loading ? 'none' : '';
    if (fillBtnSpinner) fillBtnSpinner.style.display = loading ? 'inline-block' : 'none';
    if (label !== undefined && fillBtnLabel) fillBtnLabel.textContent = label;
    if (fillBtn) fillBtn.disabled = loading;
    if (stopFillBtn) stopFillBtn.style.display = loading ? 'inline-flex' : 'none';
    if (pullSiteBtn) pullSiteBtn.style.display = loading ? 'none' : '';
  }

  // Worker tabs elements
  const groupsContainer = document.getElementById('groups-container');
  const syncBtn = document.getElementById('sync-btn');
  const openWorkersBtn = document.getElementById('open-workers-btn');
  const tabsSummary = document.getElementById('tabs-summary');

  // State
  let dispatchItems = [];
  let activeItem = null;
  let batchStart = 0;
  let selectedBoxId = '';
  let batchProgressMap = {};

  // 1. Load saved profile, box assignment, sidebar state, and cached dispatch items
  const stored = await chrome.storage.local.get([
    'profileKey',
    'assignedBoxId',
    'bolthavenDispatchItems',
    'bolthavenBatchSize',
    'bolthavenSidebarOpen',
    'bolthavenBatchProgress',
    'bolthavenFillingState',
    'bolthavenUploadMode',
  ]);
  if (uploadModeSelect && stored.bolthavenUploadMode) {
    uploadModeSelect.value = stored.bolthavenUploadMode === 'parallel' ? 'parallel' : 'serial';
  }
  if (stored.bolthavenFillingState?.active && Date.now() - (stored.bolthavenFillingState.startedAt || 0) < 180000) {
    setFillLoading(true, stored.bolthavenFillingState.label || 'Filling...');
  }
  if (stored.bolthavenBatchProgress && typeof stored.bolthavenBatchProgress === 'object') {
    batchProgressMap = stored.bolthavenBatchProgress;
  }
  const getSavedBatchStart = (item) => {
    if (!item?.id) return 0;
    const entry = batchProgressMap[item.id];
    if (!entry) return item.nextBatchStart || 0;
    if (entry.updatedAt && item.updatedAt && entry.updatedAt !== item.updatedAt) {
      return 0;
    }
    return Number(entry.start) || 0;
  };
  const saveBatchProgress = (item, start) => {
    if (!item?.id) return;
    batchProgressMap[item.id] = { start, updatedAt: item.updatedAt || '' };
    chrome.storage.local.set({ bolthavenBatchProgress: batchProgressMap }).catch(() => {});
  };
  const setSidebarOpen = (open) => {
    document.documentElement.classList.toggle('sidebar-open', open);
    document.body.classList.toggle('sidebar-open', open);
    if (toggleSidebarBtn) {
      toggleSidebarBtn.style.color = open ? '#ECEEF0' : '';
      toggleSidebarBtn.style.background = open ? 'var(--bg-elevated)' : '';
    }
  };
  let isSidebarOpen = Boolean(stored.bolthavenSidebarOpen);
  setSidebarOpen(isSidebarOpen);
  toggleSidebarBtn?.addEventListener('click', async () => {
    isSidebarOpen = !isSidebarOpen;
    setSidebarOpen(isSidebarOpen);
    await chrome.storage.local.set({ bolthavenSidebarOpen: isSidebarOpen });
    requestAnimationFrame(updateImageCarouselArrows);
  });
  let profileKey = stored.profileKey || '';
  selectedBoxId = stored.assignedBoxId || '';
  if (batchSizeSelect && stored.bolthavenBatchSize) {
    batchSizeSelect.value = String(stored.bolthavenBatchSize);
  }
  if (Array.isArray(stored.bolthavenDispatchItems)) {
    dispatchItems = stored.bolthavenDispatchItems;
  }

  // Detect active tab platform for badge hint
  let detectedTabPlatform = 'auto';
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = (tab?.url || '').toLowerCase();
    if (url.includes('facebook.com/groups/')) {
      detectedTabPlatform = 'facebook_group';
    } else if (url.includes('business.facebook.com') || url.includes('facebook.com')) {
      detectedTabPlatform = 'meta';
    } else if (url.includes('tiktok.com')) {
      detectedTabPlatform = 'tiktok';
    }
  } catch (_) {}

  // 2. Check Companion Health
  fetch(`${COMPANION_URL}/status`)
    .then((r) => r.json())
    .then((data) => {
      if (data && data.status === 'online') {
        beaconText.textContent = 'Port :9224';
        companionBeacon.style.background = 'rgba(16, 185, 129, 0.08)';
        companionBeacon.style.color = '#10B981';
        companionBeacon.style.borderColor = 'rgba(16, 185, 129, 0.22)';
      }
    })
    .catch(() => {
      beaconText.textContent = 'Offline (:9224)';
      companionBeacon.style.background = 'rgba(239, 68, 68, 0.08)';
      companionBeacon.style.color = '#EF4444';
      companionBeacon.style.borderColor = 'rgba(239, 68, 68, 0.22)';
    });

  // 3. Populate Chrome Profiles
  fetch(`${COMPANION_URL}/profiles`)
    .then((r) => r.json())
    .then((data) => {
      if (data && data.status === 'success' && Array.isArray(data.profiles)) {
        profileSelect.innerHTML = '<option value="">Auto-Detect Profile</option>';
        data.profiles.forEach((p) => {
          const opt = document.createElement('option');
          opt.value = p.profile_key;
          opt.textContent = `${p.display_name} (${p.profile_key})`;
          if (p.profile_key === profileKey) opt.selected = true;
          profileSelect.appendChild(opt);
        });
      }
    })
    .catch(() => {});

  profileSelect?.addEventListener('change', async () => {
    const selectedKey = profileSelect.value;
    const selectedText = profileSelect.options[profileSelect.selectedIndex]?.text || selectedKey;
    profileKey = selectedKey;
    await chrome.storage.local.set({
      profileKey: selectedKey,
      profileName: selectedText,
      userExplicit: true,
    });
    syncDispatchQueue();
  });

  const hasItemContent = (item) => {
    if (!item) return false;
    return (
      (Array.isArray(item.images) && item.images.length > 0) ||
      Boolean((item.description || '').trim()) ||
      Boolean((item.title || '').trim()) ||
      (Array.isArray(item.hashtags) && item.hashtags.length > 0)
    );
  };

  boxSelect?.addEventListener('change', async () => {
    selectedBoxId = boxSelect.value;
    await chrome.storage.local.set({ assignedBoxId: selectedBoxId });
    const matching = (selectedBoxId
      ? dispatchItems.filter((x) => (x.boxId || x.id) === selectedBoxId)
      : dispatchItems
    ).slice().sort((a, b) => Number(hasItemContent(b)) - Number(hasItemContent(a)));
    activeItem = matching[0] || dispatchItems.find(hasItemContent) || dispatchItems[0] || null;
    batchStart = activeItem?.nextBatchStart || 0;
    renderQueueSelector(matching);
  });

  batchSizeSelect?.addEventListener('change', async () => {
    await chrome.storage.local.set({ bolthavenBatchSize: Number(batchSizeSelect.value) || 5 });
    updateBatchSummary();
  });

  uploadModeSelect?.addEventListener('change', async () => {
    await chrome.storage.local.set({
      bolthavenUploadMode: uploadModeSelect.value === 'parallel' ? 'parallel' : 'serial',
    });
  });

  function parseHashtagsInput(str) {
    return String(str || '')
      .split(/[\s,;]+/)
      .map((t) => t.trim().replace(/^#+/, ''))
      .filter(Boolean)
      .map((t) => `#${t}`);
  }

  function updateCounters() {
    if (titleCounter) titleCounter.textContent = `${(previewTitle.value || '').length}/90`;
    if (descCounter) descCounter.textContent = `${(previewDesc.value || '').length} chars`;
    if (hashtagsCounter && previewHashtags) {
      const count = parseHashtagsInput(previewHashtags.value).length;
      hashtagsCounter.textContent = `${count} tag${count === 1 ? '' : 's'}`;
    }
  }
  previewTitle?.addEventListener('input', () => {
    if (activeItem) activeItem.title = previewTitle.value;
    updateCounters();
  });
  previewDesc?.addEventListener('input', () => {
    if (activeItem) activeItem.description = previewDesc.value;
    updateCounters();
  });
  previewHashtags?.addEventListener('input', () => {
    if (activeItem) activeItem.hashtags = parseHashtagsInput(previewHashtags.value);
    updateCounters();
  });

  function updatePlatformBadge(itemPlatform) {
    const p = (itemPlatform && itemPlatform !== 'auto') ? itemPlatform : detectedTabPlatform;
    platformBadge.className = 'platform-pill';
    if (p === 'meta' || p === 'facebook_group') {
      platformBadge.classList.add('meta');
      platformBadge.textContent = p === 'facebook_group' ? 'FB Group' : 'Meta Business';
      if (tiktokTitleWrap) tiktokTitleWrap.style.display = 'none';
      if (tiktokHashtagsWrap) tiktokHashtagsWrap.style.display = 'none';
      if (tiktokBatchBar) tiktokBatchBar.style.display = 'flex';
      if (descLabelText) descLabelText.textContent = 'Description';
    } else if (p === 'tiktok') {
      platformBadge.classList.add('tiktok');
      platformBadge.textContent = 'TikTok Studio';
      if (tiktokTitleWrap) tiktokTitleWrap.style.display = 'block';
      if (tiktokHashtagsWrap) tiktokHashtagsWrap.style.display = 'block';
      if (tiktokBatchBar) tiktokBatchBar.style.display = 'flex';
      if (descLabelText) descLabelText.textContent = 'Description';
    } else {
      platformBadge.textContent = 'Auto Detect';
      if (tiktokTitleWrap) tiktokTitleWrap.style.display = 'block';
      if (tiktokHashtagsWrap) tiktokHashtagsWrap.style.display = 'block';
      if (tiktokBatchBar) tiktokBatchBar.style.display = 'flex';
      if (descLabelText) descLabelText.textContent = 'Description';
    }
  }

  function updateBatchSummary() {
    if (!activeItem || !Array.isArray(activeItem.images)) {
      batchProgressText.textContent = 'Ready';
      if (fillBtn && !isFilling) {
        fillBtn.disabled = false;
        if (fillBtnLabel && fillBtnLabel.textContent.startsWith('All Batches')) {
          fillBtnLabel.textContent = 'Fill Active Page';
        }
      }
      return;
    }
    const selected = activeItem.images.filter((img) => img.selected !== false);
    const total = selected.length;
    selectedImgCountEl.textContent = String(total);
    totalImgCountEl.textContent = String(activeItem.images.length);

    if (total === 0) {
      batchProgressText.textContent = '0 selected';
      if (fillBtn && !isFilling) fillBtn.disabled = false;
      return;
    }

    const size = Number(batchSizeSelect.value) || 5;

    if (batchStart >= total) {
      batchStart = total;
      batchProgressText.textContent = `All ${total}/${total} filled · Refill anytime`;
      if (fillBtn && !isFilling) {
        fillBtn.disabled = false;
        if (fillBtnLabel) fillBtnLabel.textContent = 'Refill Page';
      }
      return;
    }

    if (batchStart >= total) batchStart = 0;
    const end = Math.min(batchStart + size, total);
    const totalBatches = Math.ceil(total / size);
    const currentBatch = Math.floor(batchStart / size) + 1;
    batchProgressText.textContent = `Batch ${currentBatch}/${totalBatches} (#${batchStart + 1}–${end})`;
    if (fillBtn && !isFilling) {
      fillBtn.disabled = false;
      if (fillBtnLabel && (fillBtnLabel.textContent.startsWith('All Batches') || fillBtnLabel.textContent === 'Refill Page')) {
        fillBtnLabel.textContent = 'Fill Active Page';
      }
    }
  }

  function updateImageCarouselArrows() {
    if (!imageGrid || !imgPrevBtn || !imgNextBtn) return;
    const maxScroll = Math.max(0, imageGrid.scrollWidth - imageGrid.clientWidth);
    imgPrevBtn.disabled = imageGrid.scrollLeft <= 2;
    imgNextBtn.disabled = maxScroll <= 2 || imageGrid.scrollLeft >= maxScroll - 2;
  }

  imgPrevBtn?.addEventListener('click', () => {
    imageGrid?.scrollBy({ left: -210, behavior: 'smooth' });
  });
  imgNextBtn?.addEventListener('click', () => {
    imageGrid?.scrollBy({ left: 210, behavior: 'smooth' });
  });
  imageGrid?.addEventListener('scroll', updateImageCarouselArrows);

  function renderActiveItem() {
    if (!activeItem) {
      imageGrid.innerHTML = '<div class="empty-state" style="width: 100%;">No staged post for this profile/box yet. Click <strong>Sync Queue</strong> or <strong>Input from Site</strong>.</div>';
      selectedImgCountEl.textContent = '0';
      totalImgCountEl.textContent = '0';
      previewTitle.value = '';
      previewDesc.value = '';
      if (previewHashtags) previewHashtags.value = '';
      updatePlatformBadge('auto');
      updateCounters();
      updateBatchSummary();
      updateImageCarouselArrows();
      return;
    }

    updatePlatformBadge(activeItem.platform);
    previewTitle.value = activeItem.title || '';
    const tags = Array.isArray(activeItem.hashtags) && activeItem.hashtags.length > 0
      ? activeItem.hashtags.map((h) => (h.startsWith('#') ? h : `#${h}`)).join(' ')
      : '';
    previewDesc.value = activeItem.description || '';
    if (previewHashtags) previewHashtags.value = tags;
    updateCounters();

    const imgs = Array.isArray(activeItem.images) ? activeItem.images : [];
    if (imgs.length === 0) {
      imageGrid.innerHTML = '<div class="empty-state" style="width: 100%;">Text-only post (no photos attached).</div>';
    } else {
      imageGrid.innerHTML = '';
      imgs.forEach((img, idx) => {
        const tile = document.createElement('div');
        tile.className = `img-tile ${img.selected !== false ? 'selected' : ''}`;
        const src = img.dataUrl || img.url || '';
        tile.innerHTML = `
          <img src="${src}" alt="Photo ${idx + 1}" />
          <span class="img-idx">${idx + 1}</span>
          <span class="img-check">${img.selected !== false ? '✓' : ''}</span>
        `;
        tile.addEventListener('click', () => {
          img.selected = img.selected === false;
          batchStart = 0;
          renderActiveItem();
        });
        imageGrid.appendChild(tile);
      });
    }
    updateBatchSummary();
    requestAnimationFrame(updateImageCarouselArrows);
  }

  function populateBoxSelector() {
    if (!boxSelect) return;
    const seen = new Map();
    dispatchItems.forEach((item) => {
      const key = item.boxId || item.id;
      if (!key || seen.has(key)) return;
      const platTag = item.platform === 'meta' ? 'Meta' : item.platform === 'facebook_group' ? 'FB Group' : item.platform === 'tiktok' ? 'TikTok' : 'Auto';
      const label = item.boxLabel && item.boxId
        ? `${item.boxId} · ${item.boxLabel} (${platTag})`
        : (item.boxLabel || key);
      seen.set(key, label);
    });

    boxSelect.innerHTML = '';
    if (seen.size === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'No Boxes Synced Yet';
      boxSelect.appendChild(opt);
      return;
    }

    if (seen.size > 1) {
      const allOpt = document.createElement('option');
      allOpt.value = '';
      allOpt.textContent = `All Boxes (${seen.size})`;
      boxSelect.appendChild(allOpt);
    }

    seen.forEach((label, key) => {
      const opt = document.createElement('option');
      opt.value = key;
      opt.textContent = label;
      boxSelect.appendChild(opt);
    });

    // Auto-select saved boxId if present, or the only box if size === 1
    if (selectedBoxId && seen.has(selectedBoxId)) {
      boxSelect.value = selectedBoxId;
    } else if (seen.size === 1) {
      const onlyKey = Array.from(seen.keys())[0];
      selectedBoxId = onlyKey;
      boxSelect.value = onlyKey;
      chrome.storage.local.set({ assignedBoxId: onlyKey });
    } else {
      boxSelect.value = '';
    }
  }

  function getFilteredDispatchList() {
    return selectedBoxId
      ? dispatchItems.filter((x) => (x.boxId || x.id) === selectedBoxId)
      : dispatchItems;
  }

  function renderQueueSelector(filteredList) {
    const list = Array.isArray(filteredList)
      ? filteredList
      : getFilteredDispatchList();

    if ((!activeItem || !list.some((x) => x.id === activeItem.id)) && list.length > 0) {
      activeItem = list[0];
      batchStart = getSavedBatchStart(activeItem);
    } else if (list.length === 0) {
      activeItem = null;
    }

    if (list.length > 1) {
      queueSelectWrap.style.display = 'block';
      queueSelect.innerHTML = '';
      list.forEach((item, idx) => {
        const opt = document.createElement('option');
        opt.value = item.id;
        const posLabel = typeof item.batchIndex === 'number' ? `#${item.batchIndex + 1}` : `#${idx + 1}`;
        const subLabel = item.listingCode || item.boxLabel || item.boxId || 'Post';
        opt.textContent = `${posLabel} · ${subLabel} (${(item.images || []).length} photos)`;
        if (activeItem && activeItem.id === item.id) opt.selected = true;
        else if (!activeItem && idx === 0) opt.selected = true;
        queueSelect.appendChild(opt);
      });
    } else {
      queueSelectWrap.style.display = 'none';
    }

    if (queueBatchBar) {
      const hasBatchItems = list.length > 1 || Boolean(activeItem?.batchItemId);
      queueBatchBar.style.display = list.length > 0 && hasBatchItems ? 'flex' : 'none';
      if (list.length > 0 && activeItem) {
        const currentIdx = Math.max(0, list.findIndex((x) => x.id === activeItem.id));
        if (queueBatchCount) queueBatchCount.textContent = `${currentIdx + 1} / ${list.length}`;
        if (queueBatchTitle) {
          queueBatchTitle.textContent =
            activeItem.listingCode || activeItem.title || activeItem.boxLabel || activeItem.boxId || 'Post';
        }
        if (queuePrevBtn) queuePrevBtn.disabled = list.length <= 1;
        if (queueNextBtn) queueNextBtn.disabled = list.length <= 1;
      }
    }

    renderActiveItem();
  }

  function selectQueueRelative(delta) {
    const list = getFilteredDispatchList();
    if (list.length <= 1) return;
    const curIdx = Math.max(0, list.findIndex((x) => x.id === activeItem?.id));
    const nextIdx = (curIdx + delta + list.length) % list.length;
    activeItem = list[nextIdx];
    batchStart = getSavedBatchStart(activeItem);
    renderQueueSelector(list);
  }

  queuePrevBtn?.addEventListener('click', () => selectQueueRelative(-1));
  queueNextBtn?.addEventListener('click', () => selectQueueRelative(1));

  markDoneBtn?.addEventListener('click', () => {
    if (!activeItem?.id) return;
    const doneItem = activeItem;
    chrome.runtime.sendMessage(
      {
        action: 'MARK_DISPATCH_DONE',
        dispatchId: doneItem.id,
        boxId: doneItem.boxId || '',
        batchItemId: doneItem.batchItemId || '',
        via: 'popup_manual_done',
      },
      () => {
        dispatchItems = dispatchItems.filter((x) => x.id !== doneItem.id);
        activeItem = null;
        populateBoxSelector();
        renderQueueSelector();
      }
    );
  });

  queueSelect?.addEventListener('change', () => {
    const found = dispatchItems.find((x) => x.id === queueSelect.value);
    if (found) {
      activeItem = found;
      batchStart = getSavedBatchStart(found);
      renderQueueSelector();
    }
  });

  toggleAllImgsBtn?.addEventListener('click', () => {
    if (!activeItem || !Array.isArray(activeItem.images) || activeItem.images.length === 0) return;
    const allSelected = activeItem.images.every((i) => i.selected !== false);
    activeItem.images.forEach((i) => { i.selected = !allSelected; });
    batchStart = 0;
    renderActiveItem();
  });

  resetBatchBtn?.addEventListener('click', () => {
    batchStart = 0;
    saveBatchProgress(activeItem, 0);
    updateBatchSummary();
  });

  // Sync Queue from Mac Companion
  async function syncDispatchQueue(isBackground = false) {
    if (!isBackground && syncDispatchLabel) syncDispatchLabel.textContent = 'Syncing...';
    chrome.runtime.sendMessage(
      {
        action: 'SYNC_DISPATCH',
        profileKey: profileSelect?.value || profileKey,
        boxId: selectedBoxId || '',
        all: true,
      },
      (res) => {
        if (res && res.success) {
          const prevItem = activeItem;
          dispatchItems = (res.items || []).slice().sort((a, b) => Number(hasItemContent(b)) - Number(hasItemContent(a)));
          populateBoxSelector();
          const matching = selectedBoxId
            ? dispatchItems.filter((x) => (x.boxId || x.id) === selectedBoxId)
            : dispatchItems;
          const nextItem =
            (prevItem ? matching.find((x) => x.id === prevItem.id) : null) ||
            matching.find(hasItemContent) ||
            matching[0] ||
            dispatchItems.find(hasItemContent) ||
            dispatchItems[0] ||
            null;
          const isSameUnchangedItem =
            prevItem &&
            nextItem &&
            prevItem.id === nextItem.id &&
            (prevItem.updatedAt || '') === (nextItem.updatedAt || '') &&
            (prevItem.images?.length || 0) === (nextItem.images?.length || 0);

          if (!isBackground || !isSameUnchangedItem) {
            activeItem = nextItem;
            batchStart = isSameUnchangedItem ? batchStart : getSavedBatchStart(nextItem);
            renderQueueSelector(matching);
          }
          if (!isBackground && syncDispatchLabel) syncDispatchLabel.textContent = `Synced (${dispatchItems.length})`;
        } else if (!isBackground) {
          if (syncDispatchLabel) syncDispatchLabel.textContent = 'Sync Failed';
        }
        if (!isBackground) {
          setTimeout(() => {
            if (syncDispatchLabel) syncDispatchLabel.textContent = 'Sync Queue';
          }, 1800);
        }
      }
    );
  }

  chrome.storage.onChanged?.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    if (changes.bolthavenFillingState) {
      const fState = changes.bolthavenFillingState.newValue;
      if (fState?.active) {
        setFillLoading(true, fState.label || 'Filling...');
      } else if (isFilling) {
        setFillLoading(false);
        updateBatchSummary();
      }
    }
    if (changes.bolthavenDispatchItems) {
      const nextRaw = Array.isArray(changes.bolthavenDispatchItems.newValue)
        ? changes.bolthavenDispatchItems.newValue
        : [];
      const currentKey = activeItem?.id || '';
      dispatchItems = nextRaw;
      populateBoxSelector();
      if (currentKey && !dispatchItems.some((x) => x.id === currentKey)) {
        activeItem = null;
      }
      renderQueueSelector();
    }
  });

  syncDispatchBtn?.addEventListener('click', () => syncDispatchQueue(false));

  // Auto-sync on popup open and periodically while popup stays open
  syncDispatchQueue(false);
  setInterval(() => {
    const focused = document.activeElement;
    const isEditingField =
      focused === previewTitle || focused === previewDesc || focused === previewHashtags;
    if (!isFilling && !isEditingField) {
      syncDispatchQueue(true);
    }
  }, 5000);

  // Pull / Input from Active Site
  pullSiteBtn?.addEventListener('click', () => {
    if (pullSiteLabel) pullSiteLabel.textContent = 'Reading...';
    chrome.runtime.sendMessage({ action: 'PULL_FROM_SITE' }, (res) => {
      if (res && res.success) {
        if (!activeItem) {
          activeItem = {
            id: `site_${Date.now()}`,
            boxLabel: 'Pulled from Site',
            platform: res.platform || 'auto',
            title: res.title || '',
            description: res.description || '',
            hashtags: res.hashtags || [],
            images: [],
          };
          dispatchItems = [activeItem];
        } else {
          if (res.title) activeItem.title = res.title;
          if (res.description) activeItem.description = res.description;
          if (res.hashtags?.length) activeItem.hashtags = res.hashtags;
        }
        renderQueueSelector();
        if (pullSiteLabel) pullSiteLabel.textContent = 'Loaded ✓';
      } else {
        if (pullSiteLabel) pullSiteLabel.textContent = 'Nothing Found';
      }
      setTimeout(() => {
        if (pullSiteLabel) pullSiteLabel.textContent = 'Input from Site';
      }, 1800);
    });
  });

  // Fill Active Page (Meta Business Suite or TikTok Studio)
  fillBtn?.addEventListener('click', () => {
    const effectivePlatform = detectedTabPlatform !== 'auto' ? detectedTabPlatform : (activeItem?.platform || 'auto');
    const titleVal = effectivePlatform === 'meta' ? '' : previewTitle.value.trim();
    const descVal = previewDesc.value.trim();
    const hashtagsVal = effectivePlatform === 'meta' || !previewHashtags ? [] : parseHashtagsInput(previewHashtags.value);
    const selectedImages = (activeItem?.images || []).filter((img) => img.selected !== false);
    const batchSize = Number(batchSizeSelect.value) || 5;

    let batchImages = [];
    if (selectedImages.length > 0) {
      if (batchStart >= selectedImages.length) {
        batchStart = 0;
        saveBatchProgress(activeItem, 0);
      }
      batchImages = selectedImages.slice(batchStart, batchStart + batchSize);
    }

    if (!titleVal && !descVal && batchImages.length === 0) {
      fillBtnLabel.textContent = 'Nothing to Fill!';
      setTimeout(() => { fillBtnLabel.textContent = 'Fill Active Page'; }, 1800);
      return;
    }

    setFillLoading(
      true,
      batchImages.length > 0
        ? `Filling ${batchImages.length} photo(s)...`
        : 'Filling text...'
    );

    chrome.runtime.sendMessage(
      {
        action: 'FILL_ACTIVE_TAB',
        payload: {
          dispatchId: activeItem?.id || '',
          boxId: activeItem?.boxId || '',
          batchItemId: activeItem?.batchItemId || '',
          platform: effectivePlatform,
          uploadMode: uploadModeSelect?.value === 'parallel' ? 'parallel' : 'serial',
          title: titleVal,
          description: descVal,
          hashtags: hashtagsVal,
          images: batchImages,
        },
      },
      (res) => {
        setFillLoading(false);
        const lastErr = chrome.runtime.lastError?.message;
        if (res && res.success) {
          if (selectedImages.length > 0) {
            batchStart += batchImages.length;
            saveBatchProgress(activeItem, batchStart);
            updateBatchSummary();
            if (batchStart >= selectedImages.length) {
              fillBtn.disabled = false;
              fillBtnLabel.textContent = 'Refill Page';
            } else {
              fillBtn.disabled = false;
              fillBtnLabel.textContent = `Batch Filled ✓ (Next: #${batchStart + 1})`;
              setTimeout(() => {
                if (!isFilling && batchStart < selectedImages.length) {
                  fillBtnLabel.textContent = 'Fill Active Page';
                }
              }, 2500);
            }
          } else {
            fillBtn.disabled = false;
            fillBtnLabel.textContent = 'Refill Page';
          }
        } else {
          fillBtn.disabled = false;
          const errMsg = res?.error || lastErr || 'Fill Failed';
          fillBtnLabel.textContent = errMsg.toLowerCase().includes('stopped') ? 'Stopped' : `Error: ${errMsg.slice(0, 22)}`;
          setTimeout(() => {
            if (!isFilling) updateBatchSummary();
          }, 1800);
        }
      }
    );
  });

  stopFillBtn?.addEventListener('click', () => {
    chrome.runtime.sendMessage({ action: 'STOP_FILL_ACTIVE_TAB' }, () => {
      setFillLoading(false);
      if (fillBtnLabel) fillBtnLabel.textContent = 'Stopped';
      setTimeout(() => {
        if (!isFilling) updateBatchSummary();
      }, 1500);
    });
  });

  // Initial render & auto-sync on popup open
  populateBoxSelector();
  renderQueueSelector();
  syncDispatchQueue();

  // ══════════════════════════════════════════════════════════════════════════
  // TAB 2: WORKER TABS (Preserved Original Logic)
  // ══════════════════════════════════════════════════════════════════════════
  const renderGroups = (groups) => {
    if (!groups || groups.length === 0) {
      groupsContainer.innerHTML = '<div style="color: #64748B; font-size: 11px; padding: 12px 0; text-align: center;">No active or memorized tabs yet. Open ChatGPT tabs or run a workflow node.</div>';
      if (tabsSummary) tabsSummary.textContent = '0 Tabs';
      return;
    }

    let totalTabs = 0;
    groupsContainer.innerHTML = '';
    groups.forEach((g) => {
      const section = document.createElement('div');
      section.className = 'group-section';
      const tabCount = Array.isArray(g.tabs) ? g.tabs.length : (g.tabsCount || 0);
      totalTabs += tabCount;
      const isHero = (g.title || '').toLowerCase().includes('hero');
      const badgeText = isHero ? `${tabCount} Hero Worker` : `${tabCount} Worker Tabs`;

      section.innerHTML = `
        <div class="group-section-title">
          <span>${g.title}</span>
          <span class="group-badge">${badgeText}</span>
        </div>
        <div class="group-tabs-list"></div>
      `;

      const listEl = section.querySelector('.group-tabs-list');
      if (Array.isArray(g.tabs) && g.tabs.length > 0) {
        g.tabs.forEach((t, idx) => {
          const row = document.createElement('div');
          row.className = 'tab-item';
          const cleanUrl = t.url ? t.url.replace('https://', '') : 'chatgpt.com';
          const truncatedUrl = cleanUrl.length > 32 ? cleanUrl.substring(0, 32) + '...' : cleanUrl;
          const cleanTitle = t.title || `ChatGPT Tab #${idx + 1}`;
          row.innerHTML = `
            <div class="tab-left">
              <span class="tab-idx">${String(idx + 1).padStart(2, '0')}</span>
              <div class="tab-info">
                <div class="tab-title" title="${t.title || ''}">${cleanTitle}</div>
                <div class="tab-url" title="${t.url || ''}">${truncatedUrl}</div>
              </div>
            </div>
            <button class="focus-btn" data-tab-id="${t.id}" title="Focus tab in Chrome">Focus</button>
          `;
          row.querySelector('.focus-btn')?.addEventListener('click', () => {
            chrome.runtime.sendMessage({ action: 'FOCUS_TAB', tabId: t.id });
          });
          listEl.appendChild(row);
        });
      } else {
        listEl.innerHTML = '<div style="color: #64748B; font-size: 10px; font-style: italic;">No tabs assigned yet</div>';
      }
      groupsContainer.appendChild(section);
    });

    if (tabsSummary) tabsSummary.textContent = `${totalTabs} Memorized Tabs`;
  };

  chrome.runtime.sendMessage({ action: 'GET_GROUPS' }, (response) => {
    if (response && Array.isArray(response.groups)) renderGroups(response.groups);
  });

  syncBtn?.addEventListener('click', () => {
    const syncLabel = document.getElementById('sync-btn-label');
    if (syncLabel) syncLabel.textContent = 'Syncing memory...';
    chrome.runtime.sendMessage({ action: 'SYNC_NOW' }, (res) => {
      if (syncLabel) syncLabel.textContent = res && res.success ? 'Memory Synchronized' : 'Sync Failed';
      setTimeout(() => {
        if (syncLabel) syncLabel.textContent = 'Sync Memory to BoltHaven Workflow';
      }, 2000);
    });
  });

  openWorkersBtn?.addEventListener('click', () => {
    const openLabel = document.getElementById('open-btn-label');
    if (openLabel) openLabel.textContent = 'Focusing Tabs...';
    chrome.runtime.sendMessage({
      action: 'FOCUS_GROUP',
      payload: { groupName: 'Enhance IMG', workerCount: 4, reuseSessionTabs: true },
    });
    setTimeout(() => {
      if (openLabel) openLabel.textContent = 'Focus Active Worker Tabs';
      chrome.runtime.sendMessage({ action: 'GET_GROUPS' }, (response) => {
        if (response && Array.isArray(response.groups)) renderGroups(response.groups);
      });
    }, 1000);
  });

  // Custom dark dropdown menus replacing native OS <select> popups
  (function enhanceSidebarSelects() {
    let activeMenu = null;
    const closeAllMenus = () => {
      if (activeMenu) {
        activeMenu.classList.remove('open');
        activeMenu = null;
      }
    };

    document.addEventListener('mousedown', (e) => {
      if (activeMenu && !activeMenu.contains(e.target) && !e.target.closest('.custom-dd-trigger')) {
        closeAllMenus();
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeAllMenus();
    });

    document.querySelectorAll('select.sidebar-select').forEach((sel) => {
      const wrapper = sel.closest('.select-wrapper');
      if (!wrapper) return;

      sel.style.display = 'none';
      const trigger = document.createElement('button');
      trigger.type = 'button';
      trigger.className = 'custom-dd-trigger';
      trigger.title = sel.title || '';
      wrapper.insertBefore(trigger, sel);

      const menu = document.createElement('div');
      menu.className = 'custom-dd-menu';
      document.body.appendChild(menu);

      const syncFromSelect = () => {
        const selectedOpt = sel.options[sel.selectedIndex] || sel.options[0];
        trigger.textContent = selectedOpt ? selectedOpt.textContent : 'Select...';
        menu.innerHTML = '';
        Array.from(sel.options).forEach((opt) => {
          const itemBtn = document.createElement('button');
          itemBtn.type = 'button';
          itemBtn.className = 'custom-dd-option' + (opt.value === sel.value ? ' selected' : '');
          const lbl = document.createElement('span');
          lbl.className = 'custom-dd-option-label';
          lbl.textContent = opt.textContent;
          itemBtn.appendChild(lbl);
          if (opt.value === sel.value) {
            const check = document.createElement('span');
            check.textContent = '✓';
            check.style.color = '#3FB950';
            check.style.fontSize = '11px';
            check.style.flexShrink = '0';
            itemBtn.appendChild(check);
          }
          itemBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            if (sel.value !== opt.value) {
              sel.value = opt.value;
              sel.dispatchEvent(new Event('change', { bubbles: true }));
            }
            syncFromSelect();
            closeAllMenus();
          });
          menu.appendChild(itemBtn);
        });
      };

      trigger.addEventListener('click', (e) => {
        e.stopPropagation();
        const wasOpen = menu.classList.contains('open');
        closeAllMenus();
        if (wasOpen) return;

        syncFromSelect();
        const rect = wrapper.getBoundingClientRect();
        const menuW = Math.min(240, Math.max(170, rect.width + 24));
        menu.style.width = `${menuW}px`;
        menu.style.left = `${Math.min(window.innerWidth - menuW - 8, Math.max(8, rect.left))}px`;
        menu.classList.add('open');
        activeMenu = menu;

        const menuH = menu.offsetHeight || 160;
        const spaceBelow = window.innerHeight - rect.bottom - 8;
        if (spaceBelow < menuH && rect.top > menuH + 8) {
          menu.style.top = `${Math.max(8, rect.top - menuH - 4)}px`;
        } else {
          menu.style.top = `${Math.min(window.innerHeight - menuH - 8, rect.bottom + 4)}px`;
        }
      });

      const obs = new MutationObserver(syncFromSelect);
      obs.observe(sel, { childList: true, subtree: true, attributes: true });
      sel.addEventListener('change', syncFromSelect);
      syncFromSelect();
    });
  })();
});
