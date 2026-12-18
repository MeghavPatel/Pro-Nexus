(() => {
  const api = window.nexusAPI;
  const shell = document.getElementById('shell');
  const orbBtn = document.getElementById('orbBtn');
  const miniOrbBtn = document.getElementById('miniOrbBtn');
  const menuHeader = document.getElementById('menuHeader');
  const eyesWrap = document.getElementById('eyesWrap');
  const miniEyesWrap = document.getElementById('miniEyesWrap');
  const statusTitle = document.getElementById('statusTitle');
  const statusSub = document.getElementById('statusSub');
  const collapseBtn = document.getElementById('collapseBtn');
  const openMainBtn = document.getElementById('openMainBtn');
  const snapBtn = document.getElementById('snapBtn');
  const snapLabel = document.getElementById('snapLabel');
  const visionBtn = document.getElementById('visionBtn');
  const visionBadge = document.getElementById('visionBadge');
  const hideBtn = document.getElementById('hideBtn');

  const menuView = document.getElementById('menuView');
  const pickerView = document.getElementById('pickerView');
  const previewView = document.getElementById('previewView');
  const captureNotice = document.getElementById('captureNotice');
  const pickerBackBtn = document.getElementById('pickerBackBtn');
  const captureRegionBtn = document.getElementById('captureRegionBtn');
  const sourceList = document.getElementById('sourceList');
  const previewBackBtn = document.getElementById('previewBackBtn');
  const previewImg = document.getElementById('previewImg');
  const previewMeta = document.getElementById('previewMeta');
  const previewStorageNote = document.getElementById('previewStorageNote');
  const confirmCaptureBtn = document.getElementById('confirmCaptureBtn');
  const retakeCaptureBtn = document.getElementById('retakeCaptureBtn');
  const discardCaptureBtn = document.getElementById('discardCaptureBtn');

  const COLLAPSED_SIZE = { width: 84, height: 84 };
  const VIEW_SIZES = {
    menu: { width: 236, height: 224 },
    picker: { width: 284, height: 326 },
    preview: { width: 304, height: 356 },
  };
  const DRAG_THRESHOLD_PX = 6;
  const CLICK_DISAMBIGUATION_MS = 220;

  let expanded = false;
  let activeView = 'menu';
  let currentCapture = null;
  let isCapturing = false;
  let clickTimer = null;
  let blinkTimer = null;
  let blinkEndTimer = null;
  let suppressClickUntil = 0;
  let cornerIndex = 0;

  const isHidden = () => document.visibilityState === 'hidden';

  const setEyeBlink = (blinking) => {
    for (const el of document.querySelectorAll('.eye')) {
      el.classList.toggle('blink', blinking);
    }
  };

  const setEyeGaze = (gx, gy) => {
    const t = `translate(${gx}px, ${gy}px)`;
    if (eyesWrap) eyesWrap.style.transform = t;
    if (miniEyesWrap) miniEyesWrap.style.transform = t;
  };

  const stopBlinkLoop = () => {
    if (blinkTimer) {
      clearTimeout(blinkTimer);
      blinkTimer = null;
    }
    if (blinkEndTimer) {
      clearTimeout(blinkEndTimer);
      blinkEndTimer = null;
    }
    setEyeBlink(false);
  };

  const scheduleBlink = () => {
    stopBlinkLoop();
    if (isHidden()) return;
    const delay = 3200 + Math.random() * 3400;
    blinkTimer = setTimeout(() => {
      if (isHidden()) return;
      setEyeBlink(true);
      blinkEndTimer = setTimeout(() => {
        setEyeBlink(false);
        scheduleBlink();
      }, 125);
    }, delay);
  };

  const syncVisibility = () => {
    const hidden = isHidden();
    document.documentElement.classList.toggle('window-hidden', hidden);
    if (hidden) {
      stopBlinkLoop();
      setEyeGaze(0, 0);
    } else {
      scheduleBlink();
    }
  };

  syncVisibility();
  document.addEventListener('visibilitychange', syncVisibility);

  function showNotice(text, tone = 'error') {
    if (!captureNotice) return;
    if (!text) {
      captureNotice.textContent = '';
      captureNotice.className = 'notice-banner';
      return;
    }
    captureNotice.textContent = text;
    captureNotice.className = `notice-banner visible ${tone === 'ok' ? 'ok' : ''}`;
  }

  function setCapturingIndicator(capturing) {
    isCapturing = Boolean(capturing);
    orbBtn?.classList.toggle('thinking', isCapturing);
    miniOrbBtn?.classList.toggle('thinking', isCapturing);
    if (statusSub) {
      statusSub.textContent = isCapturing ? 'Capturing screen…' : 'Dark Glass Companion';
    }
  }

  function setView(viewName) {
    activeView = viewName;
    menuView?.classList.toggle('active', viewName === 'menu');
    pickerView?.classList.toggle('active', viewName === 'picker');
    previewView?.classList.toggle('active', viewName === 'preview');
    if (expanded) {
      const size = VIEW_SIZES[viewName] || VIEW_SIZES.menu;
      api?.companion?.setExpanded?.({
        expanded: true,
        width: size.width,
        height: size.height,
      });
    }
  }

  function clearPreviewImageElement() {
    if (previewImg) {
      previewImg.removeAttribute('src');
    }
  }

  function setExpanded(nextExpanded, nextView) {
    expanded = Boolean(nextExpanded);
    if (!expanded) {
      showNotice('');
      if (!currentCapture?.confirmed && previewImg) {
        clearPreviewImageElement();
      }
    }
    if (shell) {
      shell.classList.toggle('expanded', expanded);
    }
    if (orbBtn) {
      orbBtn.classList.toggle('curious', expanded);
    }
    if (expanded && nextView) {
      setView(nextView);
      return;
    }
    if (!expanded) {
      api?.companion?.setExpanded?.({
        expanded: false,
        width: COLLAPSED_SIZE.width,
        height: COLLAPSED_SIZE.height,
      });
      return;
    }
    const targetView = currentCapture ? activeView : 'menu';
    setView(targetView);
  }

  function renderCapturePreview(capture) {
    currentCapture = capture;
    if (previewImg) {
      previewImg.src = capture.previewDataUrl;
    }
    if (previewMeta) {
      const kb = Math.max(1, Math.round((capture.byteLength || 0) / 1024));
      previewMeta.textContent = `${capture.sourceLabel} · ${capture.width}×${capture.height} (${Math.round(
        (capture.scaleFactor || 1) * 100
      )}%) · ${kb} KB`;
    }
    if (previewStorageNote) {
      previewStorageNote.textContent = capture.confirmed
        ? 'Confirmed in local RAM · Batch 5 will attach local vision analysis.'
        : capture.storageNote || 'Stored in RAM only · Not saved to disk · Camera & AI OFF.';
    }
    if (confirmCaptureBtn) {
      confirmCaptureBtn.textContent = capture.confirmed ? 'Confirmed' : 'Confirm';
      confirmCaptureBtn.classList.toggle('confirmed', Boolean(capture.confirmed));
      confirmCaptureBtn.disabled = Boolean(capture.confirmed);
    }
    setExpanded(true, 'preview');
  }

  async function discardCurrentCapture() {
    const id = currentCapture?.captureId;
    currentCapture = null;
    clearPreviewImageElement();
    if (api?.companion?.captureDiscard) {
      try {
        await api.companion.captureDiscard(id);
      } catch {
        // Ignore discard cleanup errors
      }
    }
  }

  async function openCapturePicker() {
    showNotice('');
    setExpanded(true, 'picker');
    if (!sourceList) return;
    sourceList.textContent = 'Loading displays & windows…';

    if (!api?.companion?.captureListSources) {
      sourceList.textContent = '';
      showNotice('Screen capture IPC is unavailable.');
      return;
    }

    try {
      const data = await api.companion.captureListSources();
      const displays = Array.isArray(data?.displays) ? data.displays : [];
      const windows = Array.isArray(data?.windows) ? data.windows : [];
      sourceList.textContent = '';

      for (const disp of displays) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'source-item';
        btn.textContent = `Display: ${disp.label}`;
        btn.addEventListener('click', () => {
          void runTargetedCapture({ mode: 'display', sourceId: disp.sourceId });
        });
        sourceList.appendChild(btn);
      }

      for (const win of windows) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'source-item';
        btn.textContent = `Window: ${win.name}`;
        btn.title = win.name;
        btn.addEventListener('click', () => {
          void runTargetedCapture({ mode: 'window', sourceId: win.id });
        });
        sourceList.appendChild(btn);
      }

      if (displays.length === 0 && windows.length === 0) {
        sourceList.textContent = 'No displays or windows available.';
      }
    } catch (err) {
      sourceList.textContent = '';
      showNotice(err instanceof Error ? err.message : 'Failed to list capture sources.');
    }
  }

  async function runTargetedCapture(req) {
    if (isCapturing || !api?.companion?.captureScreen) return;
    showNotice('');
    setCapturingIndicator(true);
    try {
      const res = await api.companion.captureScreen(req);
      if (!res?.ok || !res.capture) {
        showNotice(res?.error || 'Could not capture selected target.');
        return;
      }
      renderCapturePreview(res.capture);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Screen capture failed.');
    } finally {
      setCapturingIndicator(false);
    }
  }

  async function runRegionCapture() {
    if (isCapturing || !api?.companion?.captureStartRegion) return;
    showNotice('');
    setCapturingIndicator(true);
    try {
      const res = await api.companion.captureStartRegion();
      if (res?.cancelled) {
        setExpanded(true, 'picker');
        showNotice('Region selection cancelled.', 'ok');
        return;
      }
      if (!res?.ok || !res.capture) {
        setExpanded(true, 'picker');
        showNotice(res?.error || 'Could not capture selected region.');
        return;
      }
      renderCapturePreview(res.capture);
    } catch (err) {
      setExpanded(true, 'picker');
      showNotice(err instanceof Error ? err.message : 'Region capture failed.');
    } finally {
      setCapturingIndicator(false);
    }
  }

  function triggerOpenMainOnce() {
    if (clickTimer) {
      clearTimeout(clickTimer);
      clickTimer = null;
    }
    api?.companion?.sendAction?.('open_main');
  }

  // Absolute-anchor drag controller: prevents double-applying deltas and never steals clicks
  function installDragBehavior(handleEl, { allowClickOnOrb = false } = {}) {
    if (!handleEl) return;

    let pointerActive = false;
    let pointerId = null;
    let didDrag = false;
    let startScreenX = 0;
    let startScreenY = 0;
    let startWinX = 0;
    let startWinY = 0;
    let rafId = null;
    let inFlightMove = false;
    let queuedPos = null;

    const flushMove = () => {
      rafId = null;
      if (inFlightMove || !queuedPos || !api?.companion?.moveTo) return;
      const target = queuedPos;
      queuedPos = null;
      inFlightMove = true;
      Promise.resolve(api.companion.moveTo(target))
        .catch(() => {})
        .finally(() => {
          inFlightMove = false;
          if (queuedPos) {
            flushMove();
          }
        });
    };

    handleEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (!allowClickOnOrb && e.target instanceof Element && e.target.closest('button')) {
        return;
      }
      pointerActive = true;
      pointerId = e.pointerId;
      didDrag = false;
      startScreenX = e.screenX;
      startScreenY = e.screenY;
      startWinX = Number.isFinite(window.screenX) ? window.screenX : 0;
      startWinY = Number.isFinite(window.screenY) ? window.screenY : 0;

      if (typeof handleEl.setPointerCapture === 'function') {
        try {
          handleEl.setPointerCapture(e.pointerId);
        } catch {
          // Ignore synthetic test environments
        }
      }

      if (api?.companion?.getFloatingState) {
        void Promise.resolve(api.companion.getFloatingState())
          .then((st) => {
            if (pointerActive && !didDrag && st?.bounds) {
              startWinX = st.bounds.x;
              startWinY = st.bounds.y;
            }
          })
          .catch(() => {});
      }
    });

    handleEl.addEventListener('pointermove', (e) => {
      if (allowClickOnOrb && !pointerActive && !isHidden()) {
        const rect = handleEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
          const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
          setEyeGaze(
            Math.max(-3.5, Math.min(3.5, Math.round(nx * 3.5))),
            Math.max(-2.5, Math.min(2.5, Math.round(ny * 2.5)))
          );
        }
      }

      if (!pointerActive || e.pointerId !== pointerId) return;
      const totalDx = Math.round(e.screenX - startScreenX);
      const totalDy = Math.round(e.screenY - startScreenY);

      if (!didDrag && Math.hypot(totalDx, totalDy) < DRAG_THRESHOLD_PX) {
        return;
      }

      if (!didDrag) {
        didDrag = true;
        if (clickTimer) {
          clearTimeout(clickTimer);
          clickTimer = null;
        }
        orbBtn?.classList.add('dragging');
      }

      queuedPos = {
        x: Math.round(startWinX + totalDx),
        y: Math.round(startWinY + totalDy),
      };
      if (rafId === null) {
        rafId = requestAnimationFrame(flushMove);
      }
    });

    const endPointer = (e) => {
      if (!pointerActive || (pointerId !== null && e.pointerId !== pointerId)) return;
      pointerActive = false;
      pointerId = null;
      orbBtn?.classList.remove('dragging');
      if (didDrag) {
        suppressClickUntil = Date.now() + 260;
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        flushMove();
      }
      didDrag = false;
    };

    handleEl.addEventListener('pointerup', endPointer);
    handleEl.addEventListener('pointercancel', endPointer);
    handleEl.addEventListener('pointerleave', () => {
      if (!pointerActive) {
        setEyeGaze(0, 0);
      }
    });
  }

  installDragBehavior(orbBtn, { allowClickOnOrb: true });
  installDragBehavior(menuHeader, { allowClickOnOrb: false });

  // Single-click vs Double-click disambiguation on floating orb
  orbBtn?.addEventListener('click', (e) => {
    if (Date.now() < suppressClickUntil) return;
    if (e.detail >= 2) return;
    if (clickTimer) clearTimeout(clickTimer);
    clickTimer = setTimeout(() => {
      clickTimer = null;
      if (expanded) {
        setExpanded(false);
      } else if (currentCapture) {
        renderCapturePreview(currentCapture);
      } else {
        setExpanded(true, 'menu');
      }
    }, CLICK_DISAMBIGUATION_MS);
  });

  orbBtn?.addEventListener('dblclick', () => {
    if (Date.now() < suppressClickUntil) return;
    triggerOpenMainOnce();
  });

  miniOrbBtn?.addEventListener('click', () => setExpanded(false));
  collapseBtn?.addEventListener('click', () => setExpanded(false));

  openMainBtn?.addEventListener('click', () => {
    triggerOpenMainOnce();
  });

  visionBtn?.addEventListener('click', () => {
    void openCapturePicker();
  });

  pickerBackBtn?.addEventListener('click', () => {
    showNotice('');
    setView('menu');
  });

  previewBackBtn?.addEventListener('click', () => {
    showNotice('');
    setView('menu');
  });

  captureRegionBtn?.addEventListener('click', () => {
    void runRegionCapture();
  });

  confirmCaptureBtn?.addEventListener('click', async () => {
    if (!currentCapture?.captureId || !api?.companion?.captureConfirm) return;
    showNotice('');
    try {
      const res = await api.companion.captureConfirm(currentCapture.captureId);
      if (!res?.ok) {
        showNotice(res?.error || 'Could not confirm capture.');
        return;
      }
      currentCapture = { ...currentCapture, confirmed: true };
      renderCapturePreview(currentCapture);
      showNotice('Screenshot confirmed in local RAM. Ready for future Batch 5 analysis.', 'ok');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Confirmation failed.');
    }
  });

  retakeCaptureBtn?.addEventListener('click', async () => {
    await discardCurrentCapture();
    await openCapturePicker();
  });

  discardCaptureBtn?.addEventListener('click', async () => {
    await discardCurrentCapture();
    showNotice('');
    setView('menu');
  });

  snapBtn?.addEventListener('click', async () => {
    const sw = window.screen?.availWidth || 1920;
    const sh = window.screen?.availHeight || 1040;
    const curSize = expanded ? VIEW_SIZES[activeView] || VIEW_SIZES.menu : COLLAPSED_SIZE;
    const w = curSize.width;
    const h = curSize.height;
    const corners = [
      { label: 'Top-Right', x: Math.max(16, sw - w - 20), y: 20 },
      { label: 'Bot-Right', x: Math.max(16, sw - w - 20), y: Math.max(20, sh - h - 20) },
      { label: 'Bot-Left', x: 20, y: Math.max(20, sh - h - 20) },
      { label: 'Top-Left', x: 20, y: 20 },
    ];
    cornerIndex = (cornerIndex + 1) % corners.length;
    const next = corners[cornerIndex];
    if (snapLabel) snapLabel.textContent = next.label;
    try {
      await api?.companion?.moveTo?.({ x: next.x, y: next.y });
    } catch {
      // Ignore if move IPC unavailable
    }
  });

  hideBtn?.addEventListener('click', async () => {
    if (!currentCapture?.confirmed) {
      await discardCurrentCapture();
    }
    setExpanded(false);
    if (api?.companion?.hideFloating) {
      await api.companion.hideFloating();
    } else {
      api?.companion?.close?.();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && expanded) {
      setExpanded(false);
    }
  });

  // Read capability contract cleanly (camera and Ollama calls stay disabled in Batch 4)
  if (api?.companion?.getVisionCapabilities) {
    void Promise.resolve(api.companion.getVisionCapabilities())
      .then((caps) => {
        if (visionBtn) {
          visionBtn.disabled = !caps?.screenCaptureSupported;
        }
        if (visionBadge) {
          visionBadge.textContent = caps?.screenCaptureSupported ? 'Ready' : 'Locked';
        }
      })
      .catch(() => {});
  }

  api?.companion?.onStateChange?.((state) => {
    if (!state || typeof state !== 'object') return;
    if (state.type === 'background_task') {
      if (statusTitle && state.title) statusTitle.textContent = String(state.title);
      if (statusSub && !isCapturing && state.detail) statusSub.textContent = String(state.detail);
      const isThinking = Boolean(state.active) || isCapturing;
      orbBtn?.classList.toggle('thinking', isThinking);
      miniOrbBtn?.classList.toggle('thinking', isThinking);
    }
  });
})();
