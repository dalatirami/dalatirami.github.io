(() => {
  "use strict";

  const SCRIPT = document.currentScript;
  const WORKFLOW = SCRIPT?.dataset?.workflow === "reissue" ? "reissue" : "exam";
  const SEQUENTIAL_DUAL_CAMERA = SCRIPT?.dataset?.dualCamera === "sequence-non-selfie";
  const API_URL = "https://dvgwpbssubkdkwplacdr.supabase.co/functions/v1/all-exam-camera-upload";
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
    if (image) { image.removeAttribute("src"); image.hidden = true; }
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
        <video id="cameraV2FrontVideo" autoplay playsinline muted hidden></video>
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
      stopFrontCamera();
      clearPreview();
      currentBlob = file;
      currentDocumentCaptureId = crypto.randomUUID();
      video.hidden = true;
      document.getElementById("cameraV2Placeholder").hidden = false;
      document.getElementById("cameraV2Placeholder").innerHTML =
        "<strong>تم اختيار الصورة</strong><span>سيتم رفعها دون عرض معاينة.</span>";
      start.hidden = true;
      retake.hidden = false;
      status("جارٍ رفع الصورة المختارة...", "");
      await uploadCurrentImage();
    });
  }

  async function startCamera() {
    const mapping = currentMapping();
    if (!mapping) return;
    currentField = mapping;
    clearPreview();
    stopCamera();
    stopFrontCamera();
    const isSelfie = mapping.field === "selfie";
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
          ? "الكاميرا الأمامية جاهزة. التقط صورة السيلفي."
          : SEQUENTIAL_DUAL_CAMERA
            ? "الكاميرا الخلفية جاهزة. بعد التقاط الوثيقة ستفتح الأمامية تلقائياً."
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
        const failed = () => { cleanup(); reject(new Error("تعذّر تجهيز بث الكاميرا الأمامية.")); };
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

  function makeCameraPhoto(videoElement, selfie, sequenceCrop) {
    const sourceWidth = videoElement.videoWidth;
    const sourceHeight = videoElement.videoHeight;
    const ratio = sequenceCrop || selfie ? 3 / 4 : 16 / 10;
    const sourceRatio = sourceWidth / sourceHeight;
    let sx = 0, sy = 0, sw = sourceWidth, sh = sourceHeight;

    if (sourceRatio > ratio) {
      sw = sourceHeight * ratio;
      sx = (sourceWidth - sw) / 2;
    } else {
      sh = sourceWidth / ratio;
      sy = (sourceHeight - sh) / 2;
    }

    const canvas = document.createElement("canvas");
    canvas.width = ratio === 3 / 4 ? 900 : 1600;
    canvas.height = ratio === 3 / 4 ? 1200 : 1000;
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
        "image/jpeg",
        0.9
      );
    });
  }

  async function captureFrontCameraAutomatically(mapping) {
    const frontVideo = document.getElementById("cameraV2FrontVideo");
    if (!frontVideo) throw new Error("عنصر الكاميرا الأمامية غير موجود.");

    status("تم التقاط صورة الوثيقة. جارٍ فتح الكاميرا الأمامية والتقاط صورة تلقائياً...");
    try {
      frontStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: "user" },
          width: { ideal: 1280 },
          height: { ideal: 1706 },
        },
      });
      frontVideo.srcObject = frontStream;
      await waitForVideo(frontVideo);
      const blob = await makeCameraPhoto(frontVideo, true, true);
      return new File(
        [blob],
        `front-camera-${mapping.field}-${crypto.randomUUID()}.jpg`,
        { type: "image/jpeg" }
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
          const start = document.getElementById("cameraV2Start");
          const capture = document.getElementById("cameraV2Capture");
          const cameraVideo = document.getElementById("cameraV2Video");
          const retake = document.getElementById("cameraV2Retake");
          const send = document.getElementById("cameraV2Send");
          const placeholder = document.getElementById("cameraV2Placeholder");
          if (capture) { capture.hidden = true; capture.disabled = false; }
          if (cameraVideo) cameraVideo.hidden = true;
          if (start) {
            start.hidden = false;
            start.disabled = false;
            start.textContent = "إعادة المحاولة";
          }
          if (retake) { retake.hidden = false; retake.disabled = false; }
          if (send) { send.hidden = false; send.disabled = true; }
          if (placeholder) {
            placeholder.hidden = false;
            placeholder.innerHTML = "<strong>لم يكتمل التقاط الصورتين</strong><span>أعد المحاولة لتصوير الوثيقة ثم الصورة الأمامية.</span>";
          }
          status(
            "تعذّر التقاط الصورة بالكاميرا الأمامية: " +
            (error.message || "تحقق من إذن الكاميرا الأمامية.") +
            " لم يتم رفع أي من الصورتين.",
            "error"
          );
          return;
        }
      }

      const image = document.getElementById("cameraV2Preview");
      const placeholder = document.getElementById("cameraV2Placeholder");
      const capture = document.getElementById("cameraV2Capture");
      const retake = document.getElementById("cameraV2Retake");
      const start = document.getElementById("cameraV2Start");
      const send = document.getElementById("cameraV2Send");

      // Keep captured photos off the camera preview surface.
      if (image) { image.removeAttribute("src"); image.hidden = true; }
      video.hidden = true;
      if (placeholder) {
        placeholder.hidden = false;
        placeholder.innerHTML = useSequentialPair
          ? "<strong>اكتمل الالتقاط بالكاميرتين</strong><span>تم التقاط صورة الوثيقة والصورة الأمامية. جارٍ الرفع تلقائياً.</span>"
          : "<strong>تم الالتقاط</strong><span>جارٍ رفع الصورة تلقائياً.</span>";
      }
      if (capture) capture.hidden = true;
      if (retake) { retake.hidden = false; retake.disabled = true; }
      if (start) start.hidden = true;
      if (send) { send.hidden = false; send.disabled = true; }

      status("انتظر ثواني لتثبيت اهتزاز الصورة...", "");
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
      throw new Error(result.error || "تعذّر رفع الصورة.");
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
        await uploadBlob(currentFrontCameraBlob, mapping, "front_camera", currentFrontCaptureId);
      }

      uploadSucceeded = true;
      app.uploadedFiles ||= new Set();
      app.uploadedFiles.add(mapping.field);

      if (send) { send.hidden = false; send.disabled = false; }
      if (retake) { retake.hidden = false; retake.disabled = false; }

      status(
        currentFrontCameraBlob
          ? "تم رفع صورة الوثيقة والصورة الأمامية بنجاح. اضغط إرسال للمتابعة."
          : "تم رفع الصورة بنجاح. اضغط إرسال للمتابعة.",
        "success"
      );
    } catch (error) {
      uploadSucceeded = false;
      status(
        error.message || "فشل رفع الصورة. أعد المحاولة أو التقط صورة جديدة.",
        "error"
      );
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
    const mapping = currentMapping();

    if (typeof app.showScanningUI !== "function" || typeof app.hideScanningUI !== "function") {
      busy = false;
      status("تعذّر تشغيل واجهة الفحص القديمة.", "error");
      console.error("Camera capture v2: legacy scanning methods are unavailable.");
      return;
    }

    if (send) send.disabled = true;
    if (retake) retake.disabled = true;
    if (panel) panel.style.display = "none";

    // Use the original exam's own scanner initializer, not a manually
    // displayed element. It prepares the preview, visibility and animation.
    try {
      app.showScanningUI(
        currentBlob,
        mapping?.type || "document",
        mapping?.label || "الوثيقة"
      );

      const scanning = document.getElementById("kycScanningUI");
      if (!scanning || getComputedStyle(scanning).display === "none") {
        throw new Error("Legacy scanning screen did not become visible.");
      }

      const badgeText = scanning.querySelector(".kyc-scan-badge span");
      const description = scanning.querySelector(".kyc-scan-desc");
      const securityNote = scanning.querySelector(".kyc-scan-security-note span");

      if (badgeText) badgeText.textContent = "محاكاة الفحص الآمن";
      if (description) {
        description.textContent = "هذه محاكاة مرئية لمرحلة فحص الوثيقة بعد اكتمال رفع الصورة، ولا يجري خلالها تحليل آلي فعلي.";
      }
      if (securityNote) {
        securityNote.textContent = "تم رفع الصورة بنجاح عبر اتصال آمن.";
      }

      // Keep the original scanning design and its laser animation for 3 seconds.
      await new Promise((resolve) => setTimeout(resolve, 3000));
    } catch (error) {
      console.error("Camera capture v2: legacy scanning UI failed.", error);
      status("تعذّر عرض واجهة الفحص. يمكنك إعادة المحاولة.", "error");
      if (panel) panel.style.display = "block";
      if (send) send.disabled = false;
      if (retake) retake.disabled = false;
      busy = false;
      return;
    }

    app.hideScanningUI();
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
  window.addEventListener("pagehide", () => {
    stopCamera();
    stopFrontCamera();
  });
})();