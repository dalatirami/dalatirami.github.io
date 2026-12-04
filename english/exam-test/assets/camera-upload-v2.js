(() => {
  "use strict";

  const SCRIPT = document.currentScript;
  const WORKFLOW = SCRIPT?.dataset?.workflow === "reissue" ? "reissue" : "exam";
  const API_URL = "https://dvgwpbssubkdkwplacdr.supabase.co/functions/v1/camera-capture-upload";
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
    .camera-v2-progress{height:5px;border-radius:9px;background:var(--border-soft,#ddd);overflow:hidden;margin-top:10px;display:none}
    .camera-v2-progress span{display:block;width:0;height:100%;background:var(--accent-strong,#b85318);transition:width 3s linear}
    .camera-v2-panel [hidden]{display:none!important}
  `;
  document.head.appendChild(style);

  let stream = null;
  let currentBlob = null;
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

  const clearPreview = () => {
    if (currentPreviewUrl) URL.revokeObjectURL(currentPreviewUrl);
    currentPreviewUrl = null;
    currentBlob = null;
    uploadSucceeded = false;
    const image = document.getElementById("cameraV2Preview");
    const video = document.getElementById("cameraV2Video");
    if (image) { image.removeAttribute("src"); image.hidden = true; }
    if (video) video.hidden = false;
    const send = document.getElementById("cameraV2Send");
    const retake = document.getElementById("cameraV2Retake");
    const capture = document.getElementById("cameraV2Capture");
    const start = document.getElementById("cameraV2Start");
    if (send) { send.hidden = false; send.disabled = true; }
    if (retake) { retake.hidden = false; retake.disabled = true; }
    if (capture) capture.hidden = true;
    if (start) start.hidden = false;
    const progress = document.getElementById("cameraV2Progress");
    if (progress) progress.style.display = "none";
    const bar = progress?.querySelector("span");
    if (bar) bar.style.width = "0";
  };

  const status = (message, type = "") => {
    const node = document.getElementById("cameraV2Status");
    if (!node) return;
    node.textContent = message;
    node.className = "camera-v2-status" + (type ? " " + type : "");
  };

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
        <img id="cameraV2Preview" alt="معاينة الصورة الملتقطة" hidden>
        <div class="camera-v2-placeholder" id="cameraV2Placeholder">
          <strong>التقط صورة واضحة للوثيقة</strong>
          <span>افتح الكاميرا وأعطِ الصلاحيات من المتصفح.</span>
        </div>
      </div>
      <div class="camera-v2-actions">
        <button type="button" class="camera-v2-btn camera-v2-primary" id="cameraV2Start">فتح الكاميرا</button>
        <button type="button" class="camera-v2-btn camera-v2-primary" id="cameraV2Capture" hidden>التقاط الصورة</button>
        <button type="button" class="camera-v2-btn camera-v2-primary" id="cameraV2Send" disabled>إرسال</button>
        <button type="button" class="camera-v2-btn camera-v2-secondary" id="cameraV2Retake" disabled>إعادة التصوير</button>
      </div>
      <div class="camera-v2-progress" id="cameraV2Progress"><span></span></div>
      <p class="camera-v2-status" id="cameraV2Status" role="status" aria-live="polite">اضغط على فتح الكاميرا للبدء.</p>
      <div class="camera-v2-fallback" id="cameraV2Fallback">
        <label for="cameraV2File">اختيار صورة من الجهاز</label>
        <input id="cameraV2File" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif">
      </div>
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
    send.addEventListener("click", runSendAnimation);
    retake.addEventListener("click", () => {
      clearPreview();
      status("سيتم التقاط صورة جديدة. الصورة السابقة محفوظة ولن تُحذف.", "success");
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
      if (file.size > (WORKFLOW === "exam" ? 7_500_000 : 20 * 1024 * 1024)) {
        status("حجم الصورة يتجاوز الحد المسموح.", "error");
        fileInput.value = "";
        return;
      }
      stopCamera();
      clearPreview();
      currentBlob = file;
      currentPreviewUrl = URL.createObjectURL(file);
      document.getElementById("cameraV2Preview").src = currentPreviewUrl;
      document.getElementById("cameraV2Preview").hidden = false;
      video.hidden = true;
      document.getElementById("cameraV2Placeholder").hidden = true;
      start.hidden = true;
      retake.hidden = false;
      status("تم اختيار الصورة. جارٍ رفعها تلقائيًا...", "");
      await uploadCurrentImage();
    });
  }

  async function startCamera() {
    const mapping = currentMapping();
    if (!mapping) return;
    currentField = mapping;
    clearPreview();
    stopCamera();
    const isSelfie = mapping.field === "selfie";
    const frame = document.getElementById("cameraV2Frame");
    const video = document.getElementById("cameraV2Video");
    const placeholder = document.getElementById("cameraV2Placeholder");
    const start = document.getElementById("cameraV2Start");
    const capture = document.getElementById("cameraV2Capture");
    const fallback = document.getElementById("cameraV2Fallback");
    frame.classList.toggle("landscape", !isSelfie);
    video.classList.toggle("mirror", isSelfie);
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
      status("الكاميرا جاهزة. ضع الصورة داخل الإطار ثم التقطها.", "success");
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

  function capturePhoto() {
    const video = document.getElementById("cameraV2Video");
    const mapping = currentMapping();
    if (!video?.videoWidth || !mapping) {
      status("انتظر حتى تظهر صورة الكاميرا بوضوح.", "error");
      return;
    }
    const isSelfie = mapping.field === "selfie";
    const targetRatio = isSelfie ? 3 / 4 : 16 / 10;
    const sourceRatio = video.videoWidth / video.videoHeight;
    let sx = 0, sy = 0, sw = video.videoWidth, sh = video.videoHeight;
    if (sourceRatio > targetRatio) {
      sw = video.videoHeight * targetRatio;
      sx = (video.videoWidth - sw) / 2;
    } else {
      sh = video.videoWidth / targetRatio;
      sy = (video.videoHeight - sh) / 2;
    }
    const width = isSelfie ? 900 : 1600;
    const height = isSelfie ? 1200 : 1000;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (isSelfie) { context.translate(width, 0); context.scale(-1, 1); }
    context.drawImage(video, sx, sy, sw, sh, 0, 0, width, height);
    canvas.toBlob(async (blob) => {
      if (!blob) {
        status("تعذّر تجهيز الصورة. حاول مرة أخرى.", "error");
        return;
      }
      stopCamera();
      currentBlob = new File([blob], `capture-${crypto.randomUUID()}.jpg`, { type: "image/jpeg" });
      if (currentPreviewUrl) URL.revokeObjectURL(currentPreviewUrl);
      currentPreviewUrl = URL.createObjectURL(blob);
      const image = document.getElementById("cameraV2Preview");
      image.src = currentPreviewUrl;
      image.hidden = false;
      video.hidden = true;
      document.getElementById("cameraV2Placeholder").hidden = true;
      document.getElementById("cameraV2Capture").hidden = true;
      document.getElementById("cameraV2Retake").hidden = false;
      document.getElementById("cameraV2Start").hidden = true;
      status("انتظر ثواني لتثبيت اهتزاز الصورة...", "");
      await uploadCurrentImage();
    }, "image/jpeg", 0.88);
  }

  async function uploadCurrentImage() {
    const mapping = currentMapping();
    if (!mapping || !currentBlob || busy) return;
    const form = new FormData();
    const captureId = crypto.randomUUID();
    form.append("workflow", WORKFLOW);
    form.append("application_id", app.applicationId || "");
    form.append("upload_token", app.uploadToken || "");
    form.append("file_field", mapping.field);
    form.append("capture_id", captureId);
    form.append("file", currentBlob, currentBlob.name || `capture-${captureId}.jpg`);
    busy = true;
    const send = document.getElementById("cameraV2Send");
    if (send) send.disabled = true;
    const retake = document.getElementById("cameraV2Retake");
    if (retake) retake.disabled = true;
    try {
      const response = await fetch(API_URL, {
        method: "POST",
        headers: { apikey: API_KEY },
        body: form,
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) throw new Error(result.error || "تعذّر رفع الصورة.");
      uploadSucceeded = true;
      app.uploadedFiles ||= new Set();
      app.uploadedFiles.add(mapping.field);
      if (send) { send.hidden = false; send.disabled = false; }
      if (retake) { retake.hidden = false; retake.disabled = false; }
    } catch (error) {
      uploadSucceeded = false;
      status(error.message || "فشل رفع الصورة. أعد المحاولة أو التقط صورة جديدة.", "error");
      if (send) { send.hidden = false; send.disabled = true; }
      if (retake) { retake.hidden = false; retake.disabled = false; }
    } finally {
      busy = false;
    }
  }

  async function runSendAnimation() {
    if (!uploadSucceeded || busy) return;
    busy = true;

    const send = document.getElementById("cameraV2Send");
    const retake = document.getElementById("cameraV2Retake");
    const panel = document.getElementById("cameraV2Panel");
    const scanning = document.getElementById("kycScanningUI");
    const mapping = currentMapping();

    if (!scanning) {
      busy = false;
      status("تعذّر عرض واجهة محاكاة الفحص.", "error");
      return;
    }

    if (send) send.disabled = true;
    if (retake) retake.disabled = true;

    // Reuse the original exam's scanning interface and visual effects.
    const displayName = typeof app.getDocumentDisplayName === "function"
      ? app.getDocumentDisplayName()
      : (mapping?.type === "national_id" ? "بطاقة الهوية" : mapping?.type === "passport" ? "جواز السفر" : "الوثيقة");

    const badgeText = scanning.querySelector(".kyc-scan-badge span");
    const title = document.getElementById("kycScanTitle");
    const subtitle = document.getElementById("kycScanSubtitle");
    const scanImage = document.getElementById("kycScanDocImg");
    const scanFallback = document.getElementById("kycScanDocFallback");
    const scanFallbackName = document.getElementById("kycScanFallbackName");
    const description = scanning.querySelector(".kyc-scan-desc");
    const securityNote = scanning.querySelector(".kyc-scan-security-note span");

    if (badgeText) badgeText.textContent = "محاكاة الفحص الآمن";
    if (title) title.textContent = "جارٍ فحص " + displayName + "...";
    if (subtitle) subtitle.textContent = mapping?.label || "";

    if (currentBlob?.type?.startsWith("image/") && currentPreviewUrl) {
      if (scanImage) {
        scanImage.src = currentPreviewUrl;
        scanImage.style.display = "block";
      }
      if (scanFallback) scanFallback.style.display = "none";
    } else {
      if (scanImage) scanImage.style.display = "none";
      if (scanFallback) scanFallback.style.display = "flex";
      if (scanFallbackName) scanFallbackName.textContent = currentBlob?.name || "الصورة الملتقطة";
    }

    if (description) {
      description.textContent = "هذه محاكاة مرئية لمرحلة فحص الوثيقة بعد اكتمال رفع الصورة، ولا يجري خلالها تحليل آلي فعلي.";
    }
    if (securityNote) {
      securityNote.textContent = "خصوصيتك مهمة لنا. يتم رفع الصورة عبر اتصال آمن.";
    }

    const hideSelectors = [
      "#kycDropzone",
      "#substepBtn",
      ".kyc-tips-row",
      ".kyc-guidance-card",
      "#substepStatus",
      "#kycExampleImageContainer",
      "#kycVideoContainer"
    ];
    hideSelectors.forEach((selector) => {
      const node = document.querySelector(selector);
      if (node) node.style.display = "none";
    });

    if (panel) panel.style.display = "none";
    scanning.style.display = "flex";
    try {
      scanning.scrollIntoView({ behavior: "smooth", block: "center" });
    } catch (_) {}

    // Keep the legacy scan animation duration and then continue to the next step.
    await new Promise((resolve) => setTimeout(resolve, 3000));

    scanning.style.display = "none";
    busy = false;
    advanceStep();
  }

  function advanceStep() {
    const mappings = app.currentMappings || [];
    const next = Number(app.currentSubStep) + 1;
    if (next < mappings.length) {
      app.showSubStep(next);
      return;
    }
    if (typeof app.completeApplication === "function") {
      app.completeApplication(app.selectedDocType);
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
        status("سبق رفع هذه الوثيقة. يمكنك المتابعة أو التقاط صورة جديدة.", "success");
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
  window.addEventListener("pagehide", stopCamera);
})();