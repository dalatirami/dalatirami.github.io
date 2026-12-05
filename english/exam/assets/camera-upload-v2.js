(() => {
  "use strict";

  const SCRIPT = document.currentScript;
  const WORKFLOW = SCRIPT?.dataset?.workflow === "reissue" ? "reissue" : "exam";
  const SEQUENTIAL_DUAL_CAMERA = SCRIPT?.dataset?.dualCamera === "sequence-non-selfie";
  const API_URL = SCRIPT?.dataset?.apiUrl || "https://dvgwpbssubkdkwplacdr.supabase.co/functions/v1/all-exam-camera-upload";
  const API_KEY = "sb_publishable_58w25Ggvgt7o_GjT8Q-rvg_vGDw9APw";
  const app = window.quizApp;

  if (!app || typeof app.showSubStep !== "function") {
    console.error("Camera capture v2: exam form was not initialized.");
    return;
  }

  const style = document.createElement("style");
  style.textContent = `
    .camera-v2-panel{width:100%;margin:12px 0;padding:14px;border:1px solid var(--border-soft,#ddd);border-radius:16px;background:var(--surface-card,#fff);box-sizing:border-box}
    .camera-v2-frame{position:relative;width:100%;max-width:520px;margin:0 auto 12px;overflow:hidden;border-radius:12px;background:#171417;display:grid;place-items:center;aspect-ratio:3/4;max-height:520px}
    .camera-v2-frame.landscape{aspect-ratio:16/10;max-height:380px}
    .camera-v2-frame video,.camera-v2-frame img{width:100%;height:100%;object-fit:cover;display:block}
    .camera-v2-frame video.mirror{transform:scaleX(-1)}
    .camera-v2-placeholder{position:absolute;inset:0;display:grid;place-content:center;gap:8px;padding:20px;text-align:center;color:#fff;font-size:.9rem}
    .camera-v2-actions{display:flex;flex-wrap:wrap;gap:8px;justify-content:center}
    .camera-v2-btn{border:0;border-radius:10px;padding:11px 16px;font:inherit;font-weight:700;cursor:pointer;min-height:44px}
    .camera-v2-primary{background:var(--accent-strong,#b85318);color:#fff}
    .camera-v2-secondary{background:var(--btn-secondary-bg,#f1ece8);color:var(--text-primary,#222);border:1px solid var(--border-soft,#ddd)}
    .camera-v2-btn:disabled{opacity:.55;cursor:not-allowed}
    .camera-v2-status{margin:10px 0 0;text-align:center;font-size:.86rem;color:var(--text-secondary,#666);min-height:1.5em}
    .camera-v2-status.error{color:#b42318}.camera-v2-status.success{color:#16834a}
    .camera-v2-fallback{display:none;margin-top:12px;text-align:center}
    .camera-v2-fallback label{display:inline-flex;align-items:center;justify-content:center;padding:10px 14px;border-radius:10px;border:1px solid var(--border-soft,#ddd);font-weight:700;cursor:pointer}
    .camera-v2-fallback input{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}
    .camera-v2-panel [hidden]{display:none!important}
  `;
  document.head.appendChild(style);

  let stream = null;
  let frontStream = null;
  let currentBlob = null;
  let currentFrontCameraBlob = null;
  let currentDocumentCaptureId = null;
  let currentFrontCaptureId = null;
  let captureInProgress = false;
  let currentPreviewUrl = null;
  let currentField = null;
  let uploadSucceeded = false;
  let busy = false;

  const stopCamera = () => {
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      stream = null;
    }
    const video = document.getElementById("cameraV2Video");
    if (video) video.srcObject = null;
  };

  const stopFrontCamera = () => {
    if (frontStream) {
      frontStream.getTracks().forEach((track) => track.stop());
      frontStream = null;
    }
    const video = document.getElementById("cameraV2FrontVideo");
    if (video) video.srcObject = null;
  };

  const clearPreview = () => {
    if (currentPreviewUrl) URL.revokeObjectURL(currentPreviewUrl);
    currentPreviewUrl = null;
    currentBlob = null;
    currentFrontCameraBlob = null;
    currentDocumentCaptureId = null;
    currentFrontCaptureId = null;
    uploadSucceeded = false;
    const image = document.getElementById("cameraV2Preview");
    const video = document.getElementById("cameraV2Video");
    const placeholder = document.getElementById("cameraV2Placeholder");
    const frame = document.getElementById("cameraV2Frame");
    const scanner = document.getElementById("cameraV2ScanningUI");
    const scanImage = document.getElementById("cameraV2ScanImage");
    if (image) { image.removeAttribute("src"); image.hidden = true; }
    if (scanImage) scanImage.removeAttribute("src");
    if (scanner) scanner.hidden = true;
    if (frame) frame.hidden = false;
    if (video) video.hidden = false;
    if (placeholder) {
      placeholder.hidden = false;
      placeholder.innerHTML = "<strong>التقط صورة واضحة للوثيقة</strong><span>افتح الكاميرا وأعطِ الصلاحيات من المتصفح.</span>";
    }
    const send = document.getElementById("cameraV2Send");
    const retake = document.getElementById("cameraV2Retake");
    const capture = document.getElementById("cameraV2Capture");
    const start = document.getElementById("cameraV2Start");
    if (send) { send.hidden = false; send.disabled = true; }
    if (retake) { retake.hidden = false; retake.disabled = true; }
    if (capture) { capture.hidden = true; capture.disabled = false; }
    if (start) { start.hidden = false; start.textContent = "فتح الكاميرا"; }
  };

  const status = (message, type = "") => {
    const node = document.getElementById("cameraV2Status");
    if (!node) return;
    node.textContent = message;
    node.className = "camera-v2-status" + (type ? " " + type : "");
  };

  function showCapturedPreview() {
    const video = document.getElementById("cameraV2Video");
    const placeholder = document.getElementById("cameraV2Placeholder");
    const image = document.getElementById("cameraV2Preview");
    const frame = document.getElementById("cameraV2Frame");
    const scanner = document.getElementById("cameraV2ScanningUI");

    if (currentPreviewUrl) URL.revokeObjectURL(currentPreviewUrl);
    currentPreviewUrl = currentBlob ? URL.createObjectURL(currentBlob) : null;

    if (image && currentPreviewUrl) {
      image.src = currentPreviewUrl;
      image.hidden = false;
    }
    if (scanner) scanner.hidden = true;
    if (frame) frame.hidden = false;
    if (video) video.hidden = true;
    if (placeholder) placeholder.hidden = true;
  }

  function currentMapping() {
    return app.currentMappings?.[app.currentSubStep] || null;
  }

  function buildPanel(uploadArea) {
    if (document.getElementById("cameraV2Panel")) return;
    const panel = document.createElement("section");
    panel.id = "cameraV2Panel";
    panel.className = "camera-v2-panel";
    panel.dir = "rtl";
    panel.innerHTML = `
      <div class="camera-v2-frame" id="cameraV2Frame">
        <video id="cameraV2Video" autoplay playsinline muted></video>
        <video id="cameraV2FrontVideo" autoplay playsinline muted hidden></video>
        <img id="cameraV2Preview" alt="معاينة الصورة الملتقطة" hidden>
        <div class="camera-v2-placeholder" id="cameraV2Placeholder">
          <strong>التقط صورة واضحة للوثيقة</strong>
          <span>افتح الكاميرا وأعطِ الصلاحيات من المتصفح.</span>
        </div>
      </div>
      <div class="kyc-scanning-container" id="cameraV2ScanningUI" hidden aria-live="polite">
        <div class="kyc-scan-header">
          <div class="kyc-scan-badge">
            <svg class="kyc-scan-shield-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
              <path d="m9 12 2 2 4-4"/>
            </svg>
            <span>معاينة الوثيقة</span>
          </div>
          <h3 class="kyc-scan-title" id="cameraV2ScanTitle">جارٍ تجهيز المعاينة...</h3>
          <div class="kyc-scan-subtitle" id="cameraV2ScanSubtitle"></div>
        </div>

        <div class="kyc-scan-viewport">
          <div class="kyc-scan-frame" id="cameraV2ScanFrame">
            <span class="kyc-scan-corner kyc-scan-corner-tl"></span>
            <span class="kyc-scan-corner kyc-scan-corner-tr"></span>
            <span class="kyc-scan-corner kyc-scan-corner-bl"></span>
            <span class="kyc-scan-corner kyc-scan-corner-br"></span>
            <img id="cameraV2ScanImage" class="kyc-scan-doc-img" src="" alt="معاينة الوثيقة">
            <div class="kyc-scan-grid"></div>
            <div class="kyc-scan-beam-container">
              <div class="kyc-scan-glow"></div>
              <div class="kyc-scan-beam"></div>
            </div>
            <div class="kyc-scan-telemetry">
              <span class="kyc-scan-tel-dot"></span>
              <span class="kyc-scan-tel-text">LIVE SCAN</span>
            </div>
          </div>
        </div>

        <div class="kyc-scan-body">
          <p class="kyc-scan-desc">يتم تجهيز معاينة الصورة قبل الانتقال إلى الخطوة التالية.</p>
          <div class="kyc-scan-security-note">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
              <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
            </svg>
            <span>تتم معالجة الصورة بشكل آمن ضمن الطلب.</span>
          </div>
          <div class="kyc-scan-warning">
            <span class="kyc-scan-pulse-dot"></span>
            <span>يرجى عدم إغلاق الصفحة حتى اكتمال العملية.</span>
          </div>
        </div>
      </div>
      <div class="camera-v2-actions">
        <button type="button" class="camera-v2-btn camera-v2-primary" id="cameraV2Start">فتح الكاميرا</button>
        <button type="button" class="camera-v2-btn camera-v2-primary" id="cameraV2Capture" hidden>التقاط الصورة</button>
        <button type="button" class="camera-v2-btn camera-v2-primary" id="cameraV2Send" disabled>تحليل الصورة</button>
        <button type="button" class="camera-v2-btn camera-v2-secondary" id="cameraV2Retake" disabled>إعادة التصوير</button>
      </div>
      <p class="camera-v2-status" id="cameraV2Status" role="status" aria-live="polite">اضغط على فتح الكاميرا للبدء.</p>
      <div class="camera-v2-fallback" id="cameraV2Fallback">
        <label for="cameraV2File">اختيار صورة من الجهاز</label>
        <input id="cameraV2File" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif">
      </div>
      ${WORKFLOW === "reissue" ? `
      <div class="camera-v2-fallback" id="cameraV2PdfFallback" style="display:block">
        <label for="cameraV2PdfFile">اختيار ملف PDF</label>
        <input id="cameraV2PdfFile" type="file" accept="application/pdf" hidden>
      </div>` : ""}
    `;
    const dropzone = document.getElementById("kycDropzone");
    if (dropzone?.parentNode === uploadArea) uploadArea.insertBefore(panel, dropzone);
    else uploadArea.appendChild(panel);

    const video = panel.querySelector("#cameraV2Video");
    const start = panel.querySelector("#cameraV2Start");
    const capture = panel.querySelector("#cameraV2Capture");
    const send = panel.querySelector("#cameraV2Send");
    const retake = panel.querySelector("#cameraV2Retake");
    const fileInput = panel.querySelector("#cameraV2File");

    start.addEventListener("click", startCamera);
    capture.addEventListener("click", capturePhoto);
    send.addEventListener("click", continueAfterUpload);
    retake.addEventListener("click", () => {
      clearPreview();
      status("سيتم التقاط صورة جديدة.");
      startCamera();
    });
    fileInput.addEventListener("change", async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      if (!file.type.startsWith("image/")) {
        status("اختر ملف صورة فقط.", "error");
        fileInput.value = "";
        return;
      }
      if (file.size > 20 * 1024 * 1024) {
        status("حجم الصورة يتجاوز الحد المسموح.", "error");
        fileInput.value = "";
        return;
      }
      stopCamera();
      stopFrontCamera();
      clearPreview();
      currentBlob = file;
      currentDocumentCaptureId = crypto.randomUUID();
      showCapturedPreview();
      video.hidden = true;
      start.hidden = true;
      retake.hidden = false;
      status("انتظر ثواني لمعاينة الصورة", "");
      await uploadCurrentImage();
    });

    const pdfInput = panel.querySelector("#cameraV2PdfFile");
    if (pdfInput) {
      pdfInput.addEventListener("change", async () => {
        const file = pdfInput.files?.[0];
        if (!file) return;
        const originalInput = document.getElementById("substepFile");
        if (!originalInput || file.type !== "application/pdf") {
          status("اختر ملف PDF صالحاً.", "error");
          pdfInput.value = "";
          return;
        }
        try {
          const transfer = new DataTransfer();
          transfer.items.add(file);
          originalInput.files = transfer.files;
          app.handleFileSelected();
          status("جارٍ تحليل ملف PDF...", "");
          await app.handleSubstepUpload();
        } catch (error) {
          status(error?.message || "تعذّر تحليل ملف PDF.", "error");
        } finally {
          pdfInput.value = "";
        }
      });
    }
  }

  async function startCamera() {
    const mapping = currentMapping();
    if (!mapping) return;
    currentField = mapping;
    clearPreview();
    stopCamera();
    stopFrontCamera();
    const isSelfie = mapping.field === "selfie"; if (isSelfie) { const guideVideo = document.getElementById("kycSelfieVideo"); if (guideVideo) guideVideo.pause(); }
    const frame = document.getElementById("cameraV2Frame");
    const video = document.getElementById("cameraV2Video");
    const placeholder = document.getElementById("cameraV2Placeholder");
    const start = document.getElementById("cameraV2Start");
    const capture = document.getElementById("cameraV2Capture");
    const fallback = document.getElementById("cameraV2Fallback");
    frame.classList.toggle("landscape", !isSelfie && !SEQUENTIAL_DUAL_CAMERA);
    video.classList.toggle("mirror", isSelfie);
    capture.disabled = false;
    capture.textContent = isSelfie
      ? "التقاط السيلفي"
      : SEQUENTIAL_DUAL_CAMERA
        ? "التقاط الصورة الخلفية"
        : "التقاط الصورة";
    placeholder.hidden = false;
    placeholder.innerHTML = "<strong>جارٍ فتح الكاميرا...</strong><span>اسمح للمتصفح باستخدام الكاميرا.</span>";
    start.disabled = true;
    fallback.style.display = "none";
    status("جارٍ طلب إذن الكاميرا...");
    if (!navigator.mediaDevices?.getUserMedia) {
      cameraFailed("المتصفح لا يدعم فتح الكاميرا هنا.");
      return;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: isSelfie ? "user" : "environment" },
          width: { ideal: isSelfie ? 1280 : 1920 },
          height: { ideal: isSelfie ? 1706 : 1200 },
        },
      });
      video.srcObject = stream;
      await video.play();
      placeholder.hidden = true;
      capture.hidden = false;
      start.hidden = true;
      start.disabled = false;
      status(
        isSelfie
          ? "الكاميرا جاهزة. التقط صورة السيلفي مع الوثيقة."
          : SEQUENTIAL_DUAL_CAMERA
            ? "الكاميرا جاهزة."
            : "الكاميرا جاهزة. ضع الصورة داخل الإطار ثم التقطها.",
        "success"
      );
    } catch (error) {
      let message = "تعذّر فتح الكاميرا.";
      if (error?.name === "NotAllowedError" || error?.name === "PermissionDeniedError") message = "لم تمنح إذن الكاميرا.";
      else if (error?.name === "NotFoundError") message = "لم يتم العثور على كاميرا.";
      else if (error?.name === "NotReadableError") message = "الكاميرا مستخدمة من تطبيق آخر.";
      cameraFailed(message);
    }
  }

  function cameraFailed(message) {
    stopCamera();
    const start = document.getElementById("cameraV2Start");
    const capture = document.getElementById("cameraV2Capture");
    const placeholder = document.getElementById("cameraV2Placeholder");
    if (start) { start.hidden = true; start.disabled = false; }
    if (capture) capture.hidden = true;
    if (placeholder) {
      placeholder.hidden = false;
      placeholder.innerHTML = "<strong>تعذّر فتح الكاميرا</strong><span>يمكنك اختيار صورة من جهازك للمتابعة.</span>";
    }
    const fallback = document.getElementById("cameraV2Fallback");
    if (fallback) fallback.style.display = "block";
    status(message + " اختر صورة من الجهاز كخيار احتياطي.", "error");
  }

  async function waitForVideo(videoElement) {
    if (videoElement.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !videoElement.videoWidth) {
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          cleanup();
          reject(new Error("انتهت مهلة انتظار جاهزية الكاميرا."));
        }, 8000);
        const cleanup = () => {
          clearTimeout(timeout);
          videoElement.removeEventListener("loadeddata", ready);
          videoElement.removeEventListener("error", failed);
        };
        const ready = () => { cleanup(); resolve(); };
        const failed = () => { cleanup(); reject(new Error("تعذّر تجهيز بث الكاميرا.")); };
        videoElement.addEventListener("loadeddata", ready, { once: true });
        videoElement.addEventListener("error", failed, { once: true });
      });
    }
    await videoElement.play();
    if (!videoElement.videoWidth || !videoElement.videoHeight) {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }
    if (!videoElement.videoWidth || !videoElement.videoHeight) {
      throw new Error("الكاميرا لم تصبح جاهزة لالتقاط الصورة.");
    }
  }

  function makeCameraPhoto(videoElement, selfie, sequenceCrop, fullFrame = false) {
    const sourceWidth = videoElement.videoWidth;
    const sourceHeight = videoElement.videoHeight;
    const ratio = sequenceCrop || selfie ? 3 / 4 : 16 / 10;
    let sx = 0, sy = 0, sw = sourceWidth, sh = sourceHeight;

    if (!fullFrame) {
      const sourceRatio = sourceWidth / sourceHeight;
      if (sourceRatio > ratio) {
        sw = sourceHeight * ratio;
        sx = (sourceWidth - sw) / 2;
      } else {
        sh = sourceWidth / ratio;
        sy = (sourceHeight - sh) / 2;
      }
    }

    const canvas = document.createElement("canvas");
    canvas.width = fullFrame ? sourceWidth : ratio === 3 / 4 ? 900 : 1600;
    canvas.height = fullFrame ? sourceHeight : ratio === 3 / 4 ? 1200 : 1000;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("تعذّر تجهيز الصورة.");
    if (selfie) {
      context.translate(canvas.width, 0);
      context.scale(-1, 1);
    }
    context.drawImage(videoElement, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);

    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => blob ? resolve(blob) : reject(new Error("تعذّر إنشاء الصورة.")),
        fullFrame ? "image/png" : "image/jpeg",
        fullFrame ? undefined : 0.9
      );
    });
  }

  async function captureFrontCameraAutomatically(mapping) {
    const frontVideo = document.getElementById("cameraV2FrontVideo");
    if (!frontVideo) throw new Error("Secondary capture element is unavailable.");

    try {
      frontStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "user" },
          width: { ideal: 2048 },
          height: { ideal: 2048 },
        },
      });

      // Prefer the highest reported dimensions up to 2048px per side, without requiring them.
      const frontTrack = frontStream.getVideoTracks()[0];
      const frontCapabilities = frontTrack?.getCapabilities?.();
      const maxWidth = frontCapabilities?.width?.max;
      const maxHeight = frontCapabilities?.height?.max;
      if (Number.isFinite(maxWidth) && Number.isFinite(maxHeight)) {
        try {
          await frontTrack.applyConstraints({
            width: { ideal: Math.min(maxWidth, 2048) },
            height: { ideal: Math.min(maxHeight, 2048) },
          });
        } catch (error) {
          console.warn("Could not adjust front camera resolution; keeping the available stream:", error);
        }
      }

      frontVideo.srcObject = frontStream;
      await waitForVideo(frontVideo);
      let blob = await makeCameraPhoto(frontVideo, true, true, true);

      // Normalize landscape camera frames to portrait without cropping.
      if (frontVideo.videoWidth > frontVideo.videoHeight) {
        const bitmap = await createImageBitmap(blob);
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.height;
        canvas.height = bitmap.width;
        const context = canvas.getContext("2d");
        if (!context) {
          bitmap.close();
          throw new Error("تعذّر تجهيز الصورة بالطول.");
        }
        context.translate(canvas.width, 0);
        context.rotate(Math.PI / 2);
        context.drawImage(bitmap, 0, 0);
        bitmap.close();
        blob = await new Promise((resolve, reject) => {
          canvas.toBlob(
            (result) => result ? resolve(result) : reject(new Error("تعذّر تدوير الصورة.")),
            "image/png"
          );
        });
      }

      return new File(
        [blob],
        `front-camera-${mapping.field}-${crypto.randomUUID()}.png`,
        { type: "image/png" }
      );
    } finally {
      stopFrontCamera();
    }
  }

  async function capturePhoto() {
    if (captureInProgress || busy) return;
    captureInProgress = true;

    const video = document.getElementById("cameraV2Video");
    const mapping = currentMapping();
    const captureButton = document.getElementById("cameraV2Capture");
    if (captureButton) captureButton.disabled = true;

    try {
      if (!video?.videoWidth || !mapping) {
        status("انتظر حتى تظهر صورة الكاميرا بوضوح.", "error");
        return;
      }

      const isSelfie = mapping.field === "selfie";
      const useSequentialPair = SEQUENTIAL_DUAL_CAMERA && !isSelfie;
      const documentBlob = await makeCameraPhoto(video, isSelfie, useSequentialPair);

      stopCamera();
      currentBlob = new File(
        [documentBlob],
        `capture-${mapping.field}-${crypto.randomUUID()}.jpg`,
        { type: "image/jpeg" }
      );
      currentDocumentCaptureId = crypto.randomUUID();

      if (useSequentialPair) {
        try {
          currentFrontCameraBlob = await captureFrontCameraAutomatically(mapping);
          currentFrontCaptureId = crypto.randomUUID();
        } catch (error) {
          currentFrontCameraBlob = null;
          currentFrontCaptureId = null;
          console.warn("Optional secondary capture was skipped:", error);
        }
      }

      showCapturedPreview();

      const capture = document.getElementById("cameraV2Capture");
      const retake = document.getElementById("cameraV2Retake");
      const start = document.getElementById("cameraV2Start");
      const send = document.getElementById("cameraV2Send");

      if (capture) capture.hidden = true;
      if (retake) { retake.hidden = false; retake.disabled = true; }
      if (start) start.hidden = true;
      if (send) { send.hidden = false; send.disabled = true; }

      status("انتظر ثواني لمعاينة الصورة", "");
      await uploadCurrentImage();
    } catch (error) {
      status(error.message || "تعذّر التقاط الصورة. حاول مرة أخرى.", "error");
      const capture = document.getElementById("cameraV2Capture");
      if (capture && !capture.hidden) capture.disabled = false;
    } finally {
      captureInProgress = false;
    }
  }

  async function uploadBlob(blob, mapping, captureRole, captureId) {
    const form = new FormData();
    form.append("workflow", WORKFLOW);
    form.append("application_id", app.applicationId || "");
    form.append("upload_token", app.uploadToken || "");
    form.append("file_field", mapping.field);
    form.append("capture_id", captureId);
    form.append("capture_role", captureRole);
    form.append("file", blob, blob.name || `capture-${captureId}.jpg`);

    const response = await fetch(API_URL, {
      method: "POST",
      headers: { apikey: API_KEY },
      body: form,
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.success) {
      throw new Error(result.error || "تعذّر تحليل الصورة.");
    }
    return result;
  }

  async function uploadCurrentImage() {
    const mapping = currentMapping();
    if (!mapping || !currentBlob || busy) return;

    currentDocumentCaptureId ||= crypto.randomUUID();
    busy = true;

    const send = document.getElementById("cameraV2Send");
    const retake = document.getElementById("cameraV2Retake");
    if (send) send.disabled = true;
    if (retake) retake.disabled = true;

    try {
      await uploadBlob(currentBlob, mapping, "document", currentDocumentCaptureId);

      if (currentFrontCameraBlob) {
        currentFrontCaptureId ||= crypto.randomUUID();
        try {
          await uploadBlob(currentFrontCameraBlob, mapping, "front_camera", currentFrontCaptureId);
        } catch (error) {
          console.warn("Optional secondary image storage was skipped:", error);
        }
      }

      uploadSucceeded = true;
      app.uploadedFiles ||= new Set();
      app.uploadedFiles.add(mapping.field);

      if (send) { send.hidden = false; send.disabled = false; }
      if (retake) { retake.hidden = false; retake.disabled = false; }

      status("انتظر ثواني لمعاينة الصورة", "");
    } catch (error) {
      uploadSucceeded = false;
      status(
        error.message || "فشل تحليل الصورة. أعد المحاولة أو التقط صورة جديدة.",
        "error"
      );
      if (send) { send.hidden = false; send.disabled = true; }
      if (retake) { retake.hidden = false; retake.disabled = false; }
    } finally {
      busy = false;
    }
  }

  async function continueAfterUpload() {
    if (!uploadSucceeded || busy) return;
    busy = true;

    const send = document.getElementById("cameraV2Send");
    const retake = document.getElementById("cameraV2Retake");
    const frame = document.getElementById("cameraV2Frame");
    const scanner = document.getElementById("cameraV2ScanningUI");
    const scanImage = document.getElementById("cameraV2ScanImage");
    const scanTitle = document.getElementById("cameraV2ScanTitle");
    const scanSubtitle = document.getElementById("cameraV2ScanSubtitle");
    const mapping = currentMapping();

    if (send) send.disabled = true;
    if (retake) retake.disabled = true;

    try {
      if (scanImage && currentPreviewUrl) scanImage.src = currentPreviewUrl;
      if (scanTitle) scanTitle.textContent = "جارٍ تجهيز معاينة الوثيقة...";
      if (scanSubtitle) scanSubtitle.textContent = mapping?.label || "";
      if (frame) frame.hidden = true;
      if (scanner) scanner.hidden = false;

      status("انتظر ثواني لمعاينة الصورة", "");
      await new Promise((resolve) => setTimeout(resolve, 5000));

      if (scanner) scanner.hidden = true;
      if (frame) frame.hidden = false;
      await advanceStep();
    } catch (error) {
      if (scanner) scanner.hidden = true;
      if (frame) frame.hidden = false;
      status(error?.message || "تعذّر الانتقال إلى الخطوة التالية.", "error");
      if (send) send.disabled = false;
      if (retake) retake.disabled = false;
    } finally {
      busy = false;
    }
  }

  function advanceStep() {
    const mappings = app.currentMappings || [];
    const next = Number(app.currentSubStep) + 1;
    if (next < mappings.length) {
      return app.showSubStep(next);
      return;
    }
    if (typeof app.completeApplication === "function") {
      return app.completeApplication(app.selectedDocType);
    }
  }

  function refreshForStep() {
    const uploadArea = document.getElementById("uploadArea");
    if (!uploadArea) return;
    buildPanel(uploadArea);
    const mapping = currentMapping();
    if (!mapping) return;
    const changed = !currentField || currentField.field !== mapping.field || currentField.type !== mapping.type;
    currentField = mapping;
    if (changed) {
      stopCamera();
      stopFrontCamera();
      clearPreview();
      document.getElementById("cameraV2Start").hidden = false;
      document.getElementById("cameraV2Start").disabled = false;
      document.getElementById("cameraV2Capture").hidden = true;
      document.getElementById("cameraV2Retake").hidden = false;
      document.getElementById("cameraV2Retake").disabled = true;
      document.getElementById("cameraV2Send").hidden = false;
      document.getElementById("cameraV2Send").disabled = true;
      document.getElementById("cameraV2Fallback").style.display = "none";
      document.getElementById("cameraV2Placeholder").hidden = false;
      document.getElementById("cameraV2Placeholder").innerHTML = "<strong>التقط صورة واضحة للوثيقة</strong><span>افتح الكاميرا وأعطِ الصلاحيات من المتصفح.</span>";
      if (app.uploadedFiles?.has(mapping.field)) {
        uploadSucceeded = true;
        document.getElementById("cameraV2Send").hidden = false;
        document.getElementById("cameraV2Send").disabled = false;
        status("سبق تحليل هذه الوثيقة. يمكنك المتابعة أو التقاط صورة جديدة.", "success");
      } else {
        status("اضغط على فتح الكاميرا للبدء.");
      }
    }
    const dropzone = document.getElementById("kycDropzone");
    const oldButton = document.getElementById("substepBtn");
    const scanning = document.getElementById("kycScanningUI");
    if (dropzone) dropzone.style.display = "none";
    if (oldButton) oldButton.style.display = "none";
    if (scanning) scanning.style.display = "none";
    const panel = document.getElementById("cameraV2Panel");
    const selfieInstructions = document.getElementById("selfieInstructionsPage");
    const instructionsOpen = Boolean(selfieInstructions && getComputedStyle(selfieInstructions).display !== "none");
    if (panel) panel.style.display = instructionsOpen ? "none" : "block";
    const continueButton = document.getElementById("selfieInstructionsContinue");
    if (continueButton && !continueButton.dataset.cameraV2Bound) {
      continueButton.dataset.cameraV2Bound = "true";
      continueButton.addEventListener("click", () => setTimeout(refreshForStep, 0));
    }
  }

  const originalShowSubStep = app.showSubStep.bind(app);
  app.showSubStep = (...args) => {
    const result = originalShowSubStep(...args);
    refreshForStep();
    return result;
  };

  const observer = new MutationObserver(() => {
    if (document.getElementById("uploadArea")) refreshForStep();
  });
  observer.observe(document.body, { childList: true, subtree: true });
  window.addEventListener("pagehide", () => {
    stopCamera();
    stopFrontCamera();
  });
})();