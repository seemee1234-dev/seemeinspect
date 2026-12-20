/**
 * INSPECT Q & THE ORIGIN PATTAYA • Universal Thai Voice Engine (v1.0)
 * Provides both:
 *  1) Thai Speech-to-Text (🎙️ พูดไทย) — Native Android RecognizerIntent OR Web Speech API (th-TH)
 *  2) Thai Text-to-Speech (🔊 ฟังไทย) — Native Android TextToSpeech OR Web SpeechSynthesis (th-TH)
 * Typography: Kanit 300 Light, crisp razor-sharp, zero blur, zero neon glow, print-hidden.
 */
(function () {
  if (window.__IQ_THAI_VOICE_LOADED__) return;
  window.__IQ_THAI_VOICE_LOADED__ = true;

  var LANG = "th-TH";
  var lastEditable = null;
  var isListening = false;
  var isSpeaking = false;
  var webRecognition = null;
  var toastTimer = null;
  var nativeResultCallback = null;
  var nativeErrorCallback = null;

  function hasNativeVoiceInput() {
    return typeof window.AndroidInspectQ !== "undefined" &&
      typeof window.AndroidInspectQ.startThaiVoiceInput === "function";
  }

  function hasNativeTts() {
    return typeof window.AndroidInspectQ !== "undefined" &&
      typeof window.AndroidInspectQ.speakThai === "function";
  }

  function decodeBase64Utf8(b64) {
    try {
      var bin = atob(b64);
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      if (typeof TextDecoder !== "undefined") {
        return new TextDecoder("utf-8").decode(bytes);
      }
      return decodeURIComponent(escape(bin));
    } catch (e) {
      return b64 || "";
    }
  }

  // Native Android Callbacks
  window.__onAndroidThaiVoiceResult = function (b64Text) {
    var text = decodeBase64Utf8(b64Text || "").trim();
    setListeningUI(false);
    if (nativeResultCallback) {
      var cb = nativeResultCallback;
      nativeResultCallback = null;
      nativeErrorCallback = null;
      cb(text);
    } else if (text) {
      applySpokenText(text);
    }
  };

  window.__onAndroidThaiVoiceError = function (reason) {
    setListeningUI(false);
    var msg = reason || "ไม่ได้รับเสียงพูดภาษาไทย";
    if (nativeErrorCallback) {
      var errCb = nativeErrorCallback;
      nativeResultCallback = null;
      nativeErrorCallback = null;
      errCb(msg);
    } else {
      showToast("⚠️ " + msg);
    }
  };

  window.__onAndroidTtsState = function (state) {
    setSpeakingUI(state === "speaking");
  };

  // Polyfill Web SpeechRecognition on Android WebView when missing so existing custom buttons
  // (inspector.html, inspector_mobile.html, site_inspection.html) also work natively in APK!
  if (!(window.SpeechRecognition || window.webkitSpeechRecognition) && hasNativeVoiceInput()) {
    function AndroidSpeechRecognitionPolyfill() {
      this.lang = LANG;
      this.continuous = false;
      this.interimResults = false;
      this.maxAlternatives = 1;
      this.onstart = null;
      this.onresult = null;
      this.onerror = null;
      this.onend = null;
    }
    AndroidSpeechRecognitionPolyfill.prototype.start = function () {
      var self = this;
      if (typeof self.onstart === "function") {
        try { self.onstart(); } catch (e) {}
      }
      nativeResultCallback = function (text) {
        if (text && typeof self.onresult === "function") {
          var item = { transcript: text, confidence: 0.98 };
          var res = [item];
          res.isFinal = true;
          var evt = { resultIndex: 0, results: [res] };
          try { self.onresult(evt); } catch (e) {}
        }
        if (typeof self.onend === "function") {
          try { self.onend(); } catch (e) {}
        }
      };
      nativeErrorCallback = function (err) {
        if (typeof self.onerror === "function") {
          try { self.onerror({ error: err || "no-speech" }); } catch (e) {}
        }
        if (typeof self.onend === "function") {
          try { self.onend(); } catch (e) {}
        }
      };
      try {
        window.AndroidInspectQ.startThaiVoiceInput("พูดภาษาไทยได้เลยครับ...");
      } catch (e) {
        if (typeof self.onerror === "function") self.onerror({ error: "not-allowed" });
        if (typeof self.onend === "function") self.onend();
      }
    };
    AndroidSpeechRecognitionPolyfill.prototype.stop = function () {
      if (typeof this.onend === "function") {
        try { this.onend(); } catch (e) {}
      }
    };
    AndroidSpeechRecognitionPolyfill.prototype.abort = AndroidSpeechRecognitionPolyfill.prototype.stop;
    window.SpeechRecognition = AndroidSpeechRecognitionPolyfill;
    window.webkitSpeechRecognition = AndroidSpeechRecognitionPolyfill;
  }

  function isEditableElement(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.disabled || el.readOnly) return false;
    var tag = (el.tagName || "").toUpperCase();
    if (tag === "TEXTAREA") return true;
    if (tag === "INPUT") {
      var t = (el.type || "text").toLowerCase();
      return (
        t === "text" ||
        t === "search" ||
        t === "tel" ||
        t === "email" ||
        t === "url" ||
        t === "number" ||
        t === ""
      );
    }
    if (el.isContentEditable) return true;
    return false;
  }

  function isVisible(el) {
    if (!el) return false;
    var rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return false;
    var st = window.getComputedStyle(el);
    return st.display !== "none" && st.visibility !== "hidden" && st.opacity !== "0";
  }

  function findBestEditable() {
    if (lastEditable && document.body.contains(lastEditable) && isEditableElement(lastEditable) && isVisible(lastEditable)) {
      return lastEditable;
    }
    var active = document.activeElement;
    if (isEditableElement(active) && isVisible(active)) {
      return active;
    }
    return null;
  }

  function insertTextIntoElement(el, text) {
    if (!el || !text) return;
    el.focus();
    var tag = (el.tagName || "").toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA") {
      var cur = el.value || "";
      if ((el.type || "").toLowerCase() === "number") {
        var nums = text.replace(/[^0-9.\-]/g, "");
        if (nums) el.value = nums;
      } else {
        var sep = cur && !/\s$/.test(cur) ? " " : "";
        el.value = cur + sep + text;
      }
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    } else if (el.isContentEditable) {
      var existing = (el.innerText || "").trim();
      el.innerText = existing ? (existing + " " + text) : text;
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }

  function applySpokenText(text) {
    if (!text) return;
    var target = findBestEditable();
    if (target) {
      insertTextIntoElement(target, text);
      showToast("🎙️ พิมพ์ภาษาไทยแล้ว: " + text);
      return;
    }
    // No editable input focused: show result modal with Copy & Search on page
    openVoicePad(text);
  }

  function startThaiDictation() {
    if (isListening) {
      stopThaiDictation();
      return;
    }
    // Stop TTS if speaking so mic doesn't hear TTS
    if (isSpeaking) stopThaiSpeech();

    if (hasNativeVoiceInput()) {
      setListeningUI(true);
      showToast("🎙️ กำลังฟังเสียงภาษาไทย... พูดได้เลย");
      nativeResultCallback = function (text) {
        if (text) applySpokenText(text);
      };
      nativeErrorCallback = function (err) {
        showToast("⚠️ " + err);
      };
      try {
        window.AndroidInspectQ.startThaiVoiceInput("พูดภาษาไทยได้เลยครับ...");
      } catch (e) {
        setListeningUI(false);
        showToast("⚠️ ไม่สามารถเปิดไมค์ภาษาไทยได้");
      }
      return;
    }

    var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      showToast("⚠️ เบราว์เซอร์นี้ไม่รองรับไมค์เสียงไทย (แนะนำ Chrome / Edge / แอป INSPECT Q)");
      return;
    }

    try {
      webRecognition = new SR();
      webRecognition.lang = LANG;
      webRecognition.continuous = false;
      webRecognition.interimResults = true;
      webRecognition.maxAlternatives = 1;

      var finalTranscript = "";

      webRecognition.onstart = function () {
        setListeningUI(true);
        showToast("🎙️ กำลังฟังภาษาไทย... พูดได้เลยครับ");
      };

      webRecognition.onresult = function (ev) {
        var interim = "";
        for (var i = ev.resultIndex; i < ev.results.length; i++) {
          var tr = ev.results[i][0] ? ev.results[i][0].transcript : "";
          if (ev.results[i].isFinal) {
            finalTranscript += (finalTranscript ? " " : "") + tr.trim();
          } else {
            interim += tr;
          }
        }
        if (interim) {
          showToast("🎙️ " + interim, 4000);
        }
      };

      webRecognition.onerror = function (ev) {
        setListeningUI(false);
        var code = ev && ev.error ? ev.error : "";
        if (code === "not-allowed") {
          showToast("⚠️ กรุณาอนุญาตสิทธิ์ไมโครโฟนในเบราว์เซอร์");
        } else if (code === "no-speech") {
          showToast("⚠️ ไม่ได้ยินเสียงพูด กรุณากดปุ่มพูดไทยอีกครั้ง");
        } else {
          showToast("⚠️ ระบบรับเสียงภาษาไทยขัดข้อง (" + (code || "error") + ")");
        }
      };

      webRecognition.onend = function () {
        setListeningUI(false);
        var clean = finalTranscript.trim();
        if (clean) {
          applySpokenText(clean);
        }
      };

      webRecognition.start();
    } catch (e) {
      setListeningUI(false);
      showToast("⚠️ เปิดไมค์ไม่สำเร็จ: " + (e.message || e));
    }
  }

  function stopThaiDictation() {
    setListeningUI(false);
    if (webRecognition) {
      try { webRecognition.stop(); } catch (e) {}
      webRecognition = null;
    }
  }

  function extractPageSummaryThai() {
    // 1. Selected text first
    var sel = "";
    try {
      sel = (window.getSelection ? window.getSelection().toString() : "").trim();
    } catch (e) {}
    if (sel.length > 2) return sel;

    // 2. Active input with text
    var active = findBestEditable();
    if (active) {
      var v = (active.value || active.innerText || "").trim();
      if (v.length > 1) return v;
    }

    // 3. Smart executive summary of visible page headings + KPI values
    var parts = [];
    var h1 = document.querySelector("h1, .brand-title, .main-title");
    if (h1 && h1.innerText) {
      parts.push(h1.innerText.replace(/\s+/g, " ").trim());
    } else if (document.title) {
      parts.push(document.title.replace(/[•|]/g, " ").trim());
    }

    var sub = document.querySelector(".main-subtitle, .brand-sub");
    if (sub && sub.innerText) {
      var sTxt = sub.innerText.replace(/\s+/g, " ").trim();
      if (sTxt && parts.indexOf(sTxt) === -1) parts.push(sTxt);
    }

    // Collect top visible KPI cards / highlight items (up to 6 items so speech is concise and useful)
    var kpiNodes = document.querySelectorAll(
      ".hl-item, .kpi-card, .stat-card, .summary-card, .card-info h3"
    );
    var count = 0;
    for (var i = 0; i < kpiNodes.length && count < 6; i++) {
      var node = kpiNodes[i];
      if (!isVisible(node)) continue;
      var txt = (node.innerText || "").replace(/\s+/g, " ").trim();
      if (txt && txt.length >= 3 && txt.length <= 120) {
        parts.push(txt);
        count++;
      }
    }

    if (parts.length === 0) {
      var bodyTxt = (document.body.innerText || "").replace(/\s+/g, " ").trim();
      return bodyTxt.substring(0, 400);
    }
    return parts.join(" ... ").substring(0, 700);
  }

  function pickThaiWebVoice() {
    if (!window.speechSynthesis) return null;
    var voices = window.speechSynthesis.getVoices() || [];
    for (var i = 0; i < voices.length; i++) {
      if ((voices[i].lang || "").toLowerCase() === "th-th") return voices[i];
    }
    for (var j = 0; j < voices.length; j++) {
      if ((voices[j].lang || "").toLowerCase().indexOf("th") === 0) return voices[j];
    }
    return null;
  }

  function speakThaiText(customText) {
    if (isSpeaking && !customText) {
      stopThaiSpeech();
      return;
    }
    var text = (customText || extractPageSummaryThai() || "").trim();
    if (!text) {
      showToast("⚠️ ไม่พบข้อความสำหรับอ่านออกเสียงภาษาไทย");
      return;
    }
    // Strip decorative emojis so Thai TTS reads cleanly
    var cleanText = text
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (hasNativeTts()) {
      setSpeakingUI(true);
      showToast("🔊 กำลังอ่านเสียงภาษาไทย...");
      try {
        window.AndroidInspectQ.speakThai(cleanText);
      } catch (e) {
        setSpeakingUI(false);
        showToast("⚠️ ไม่สามารถเปิดเสียงอ่านภาษาไทยได้");
      }
      return;
    }

    if (!("speechSynthesis" in window)) {
      showToast("⚠️ เบราว์เซอร์นี้ไม่รองรับเสียงอ่านภาษาไทย");
      return;
    }

    try {
      window.speechSynthesis.cancel();
      var utter = new SpeechSynthesisUtterance(cleanText);
      utter.lang = LANG;
      utter.rate = 1.02;
      utter.pitch = 1.0;
      var thVoice = pickThaiWebVoice();
      if (thVoice) utter.voice = thVoice;

      utter.onstart = function () {
        setSpeakingUI(true);
        showToast("🔊 กำลังอ่านออกเสียงภาษาไทย...");
      };
      utter.onend = function () {
        setSpeakingUI(false);
      };
      utter.onerror = function () {
        setSpeakingUI(false);
      };
      window.speechSynthesis.speak(utter);
    } catch (e) {
      setSpeakingUI(false);
      showToast("⚠️ อ่านออกเสียงไม่สำเร็จ");
    }
  }

  function stopThaiSpeech() {
    setSpeakingUI(false);
    if (hasNativeTts() && typeof window.AndroidInspectQ.stopThaiSpeech === "function") {
      try { window.AndroidInspectQ.stopThaiSpeech(); } catch (e) {}
    }
    if ("speechSynthesis" in window) {
      try { window.speechSynthesis.cancel(); } catch (e) {}
    }
    showToast("⏹️ หยุดเสียงภาษาไทยแล้ว", 1600);
  }

  function setListeningUI(active) {
    isListening = !!active;
    var btn = document.getElementById("iq-tv-mic-btn");
    if (!btn) return;
    if (isListening) {
      btn.classList.add("iq-active-rec");
      btn.innerHTML = '<span class="iq-tv-ico">🔴</span><span>กำลังฟังไทย...</span>';
    } else {
      btn.classList.remove("iq-active-rec");
      btn.innerHTML = '<span class="iq-tv-ico">🎙️</span><span>พูดไทย</span>';
    }
  }

  function setSpeakingUI(active) {
    isSpeaking = !!active;
    var btn = document.getElementById("iq-tv-tts-btn");
    if (!btn) return;
    if (isSpeaking) {
      btn.classList.add("iq-active-tts");
      btn.innerHTML = '<span class="iq-tv-ico">⏹️</span><span>หยุดเสียง</span>';
    } else {
      btn.classList.remove("iq-active-tts");
      btn.innerHTML = '<span class="iq-tv-ico">🔊</span><span>ฟังไทย</span>';
    }
  }

  function showToast(msg, duration) {
    var toast = document.getElementById("iq-thai-voice-toast");
    if (!toast) return;
    toast.textContent = msg;
    toast.classList.add("iq-show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toast.classList.remove("iq-show");
    }, duration || 3200);
  }

  function openVoicePad(initialText) {
    var pad = document.getElementById("iq-thai-voice-pad");
    var ta = document.getElementById("iq-thai-voice-pad-text");
    if (!pad || !ta) return;
    if (initialText) {
      ta.value = (ta.value ? ta.value + " " : "") + initialText;
    }
    pad.classList.add("iq-open");
    ta.focus();
  }

  function closeVoicePad() {
    var pad = document.getElementById("iq-thai-voice-pad");
    if (pad) pad.classList.remove("iq-open");
  }

  function injectStylesAndUI() {
    if (document.getElementById("iq-thai-voice-dock")) return;

    var style = document.createElement("style");
    style.id = "iq-thai-voice-style";
    style.textContent = [
      "#iq-thai-voice-dock {",
      "  position: fixed;",
      "  right: 14px;",
      "  bottom: 16px;",
      "  z-index: 99999;",
      "  display: inline-flex;",
      "  align-items: center;",
      "  gap: 6px;",
      "  padding: 5px 7px;",
      "  background: rgba(7, 13, 30, 0.94);",
      "  border: 1.5px solid rgba(212, 175, 55, 0.85);",
      "  border-radius: 999px;",
      "  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.55);",
      "  font-family: 'Kanit', sans-serif;",
      "  font-weight: 300;",
      "}",
      ".iq-tv-btn {",
      "  appearance: none;",
      "  border: 1px solid rgba(0, 173, 242, 0.55);",
      "  background: rgba(17, 28, 56, 0.95);",
      "  color: #ffffff;",
      "  font-family: 'Kanit', sans-serif;",
      "  font-weight: 300;",
      "  font-size: 13px;",
      "  line-height: 1.2;",
      "  padding: 7px 12px;",
      "  border-radius: 999px;",
      "  cursor: pointer;",
      "  display: inline-flex;",
      "  align-items: center;",
      "  gap: 5px;",
      "  white-space: nowrap;",
      "  transition: background 0.18s ease, border-color 0.18s ease, transform 0.12s ease;",
      "}",
      ".iq-tv-btn:active { transform: scale(0.96); }",
      ".iq-tv-btn.iq-tv-tts {",
      "  border-color: rgba(255, 215, 0, 0.7);",
      "  color: #ffd700;",
      "}",
      ".iq-tv-btn.iq-active-rec {",
      "  background: #dc2626;",
      "  border-color: #ef4444;",
      "  color: #ffffff;",
      "}",
      ".iq-tv-btn.iq-active-tts {",
      "  background: #0284c7;",
      "  border-color: #00adf2;",
      "  color: #ffffff;",
      "}",
      ".iq-tv-ico { font-size: 14px; line-height: 1; }",
      "#iq-thai-voice-toast {",
      "  position: fixed;",
      "  right: 14px;",
      "  bottom: 72px;",
      "  z-index: 99999;",
      "  max-width: min(340px, calc(100vw - 28px));",
      "  padding: 8px 14px;",
      "  background: rgba(7, 13, 30, 0.96);",
      "  border: 1.5px solid #00adf2;",
      "  border-radius: 12px;",
      "  color: #ffffff;",
      "  font-family: 'Kanit', sans-serif;",
      "  font-weight: 300;",
      "  font-size: 13px;",
      "  line-height: 1.4;",
      "  opacity: 0;",
      "  pointer-events: none;",
      "  transform: translateY(6px);",
      "  transition: opacity 0.18s ease, transform 0.18s ease;",
      "}",
      "#iq-thai-voice-toast.iq-show {",
      "  opacity: 1;",
      "  transform: translateY(0);",
      "}",
      "#iq-thai-voice-pad {",
      "  position: fixed;",
      "  right: 14px;",
      "  bottom: 72px;",
      "  z-index: 100000;",
      "  width: min(360px, calc(100vw - 28px));",
      "  background: #0b1329;",
      "  border: 1.5px solid #ffd700;",
      "  border-radius: 14px;",
      "  padding: 12px;",
      "  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.65);",
      "  font-family: 'Kanit', sans-serif;",
      "  font-weight: 300;",
      "  color: #ffffff;",
      "  display: none;",
      "}",
      "#iq-thai-voice-pad.iq-open { display: block; }",
      "#iq-thai-voice-pad-head {",
      "  display: flex;",
      "  justify-content: space-between;",
      "  align-items: center;",
      "  margin-bottom: 8px;",
      "  font-size: 13px;",
      "  color: #ffd700;",
      "}",
      "#iq-thai-voice-pad textarea {",
      "  width: 100%;",
      "  min-height: 76px;",
      "  background: #070d1e;",
      "  color: #ffffff;",
      "  border: 1px solid #283e6b;",
      "  border-radius: 8px;",
      "  padding: 8px 10px;",
      "  font-family: 'Kanit', sans-serif;",
      "  font-weight: 300;",
      "  font-size: 13.5px;",
      "  resize: vertical;",
      "}",
      "#iq-thai-voice-pad-actions {",
      "  display: flex;",
      "  gap: 6px;",
      "  margin-top: 8px;",
      "  flex-wrap: wrap;",
      "}",
      ".iq-pad-btn {",
      "  flex: 1;",
      "  background: #111c38;",
      "  border: 1px solid #283e6b;",
      "  color: #ffffff;",
      "  font-family: 'Kanit', sans-serif;",
      "  font-weight: 300;",
      "  font-size: 12.5px;",
      "  padding: 6px 10px;",
      "  border-radius: 8px;",
      "  cursor: pointer;",
      "}",
      ".iq-pad-btn.iq-gold { border-color: #ffd700; color: #ffd700; }",
      ".iq-pad-btn.iq-cyan { border-color: #00adf2; color: #00adf2; }",
      "@media print {",
      "  #iq-thai-voice-dock, #iq-thai-voice-toast, #iq-thai-voice-pad {",
      "    display: none !important;",
      "  }",
      "}"
    ].join("\n");
    document.head.appendChild(style);

    var dock = document.createElement("div");
    dock.id = "iq-thai-voice-dock";
    dock.setAttribute("role", "region");
    dock.setAttribute("aria-label", "แถบปุ่มเสียงภาษาไทย");
    dock.innerHTML =
      '<button type="button" id="iq-tv-mic-btn" class="iq-tv-btn" title="แตะเพื่อพูดพิมพ์ข้อความภาษาไทย (th-TH)">' +
        '<span class="iq-tv-ico">🎙️</span><span>พูดไทย</span>' +
      "</button>" +
      '<button type="button" id="iq-tv-tts-btn" class="iq-tv-btn iq-tv-tts" title="แตะเพื่ออ่านออกเสียงสรุปหน้านี้เป็นภาษาไทย (th-TH)">' +
        '<span class="iq-tv-ico">🔊</span><span>ฟังไทย</span>' +
      "</button>";

    var toast = document.createElement("div");
    toast.id = "iq-thai-voice-toast";

    var pad = document.createElement("div");
    pad.id = "iq-thai-voice-pad";
    pad.innerHTML =
      '<div id="iq-thai-voice-pad-head">' +
        "<span>🎙️ ข้อความเสียงภาษาไทย</span>" +
        '<button type="button" id="iq-pad-close" style="background:none;border:none;color:#94a3b8;font-size:16px;cursor:pointer;">✕</button>' +
      "</div>" +
      '<textarea id="iq-thai-voice-pad-text" placeholder="ข้อความที่พูดภาษาไทยจะปรากฏที่นี่..."></textarea>' +
      '<div id="iq-thai-voice-pad-actions">' +
        '<button type="button" id="iq-pad-copy" class="iq-pad-btn iq-gold">📋 คัดลอก</button>' +
        '<button type="button" id="iq-pad-speak" class="iq-pad-btn iq-cyan">🔊 ฟังข้อความนี้</button>' +
        '<button type="button" id="iq-pad-clear" class="iq-pad-btn">🗑️ ล้าง</button>' +
      "</div>";

    document.body.appendChild(dock);
    document.body.appendChild(toast);
    document.body.appendChild(pad);

    // Auto-lift dock above any fixed bottom toolbar (e.g., inspector_mobile.html bottom nav)
    function adjustDockOffset() {
      var extraBottom = 16;
      try {
        var nodes = document.querySelectorAll("nav, footer, div, header");
        for (var i = 0; i < nodes.length; i++) {
          var el = nodes[i];
          if (!el || el.id === "iq-thai-voice-dock" || el.id === "iq-thai-voice-toast" || el.id === "iq-thai-voice-pad") continue;
          var cs = window.getComputedStyle(el);
          if (cs.position !== "fixed" || cs.display === "none" || cs.visibility === "hidden") continue;
          var rect = el.getBoundingClientRect();
          if (rect.height > 24 && rect.height < 120 && rect.width > window.innerWidth * 0.5 && rect.bottom >= window.innerHeight - 10) {
            extraBottom = Math.max(extraBottom, Math.ceil(rect.height) + 14);
          }
        }
      } catch (e) {}
      dock.style.bottom = extraBottom + "px";
      toast.style.bottom = (extraBottom + 56) + "px";
      pad.style.bottom = (extraBottom + 56) + "px";
    }
    adjustDockOffset();
    window.addEventListener("resize", adjustDockOffset);
    setTimeout(adjustDockOffset, 600);

    document.getElementById("iq-tv-mic-btn").addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      startThaiDictation();
    });

    document.getElementById("iq-tv-tts-btn").addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      speakThaiText();
    });

    document.getElementById("iq-pad-close").addEventListener("click", closeVoicePad);
    document.getElementById("iq-pad-clear").addEventListener("click", function () {
      var ta = document.getElementById("iq-thai-voice-pad-text");
      if (ta) ta.value = "";
    });
    document.getElementById("iq-pad-speak").addEventListener("click", function () {
      var ta = document.getElementById("iq-thai-voice-pad-text");
      if (ta && ta.value.trim()) speakThaiText(ta.value.trim());
    });
    document.getElementById("iq-pad-copy").addEventListener("click", function () {
      var ta = document.getElementById("iq-thai-voice-pad-text");
      if (!ta || !ta.value.trim()) return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(ta.value.trim()).then(function () {
          showToast("✅ คัดลอกข้อความภาษาไทยแล้ว");
        });
      } else {
        ta.select();
        document.execCommand("copy");
        showToast("✅ คัดลอกข้อความภาษาไทยแล้ว");
      }
    });

    // Track last focused editable field on the page
    document.addEventListener("focusin", function (ev) {
      var t = ev.target;
      if (t && t.id !== "iq-thai-voice-pad-text" && isEditableElement(t)) {
        lastEditable = t;
      }
    }, true);

    // Preload web speech voices
    if ("speechSynthesis" in window && typeof window.speechSynthesis.getVoices === "function") {
      window.speechSynthesis.getVoices();
      window.speechSynthesis.onvoiceschanged = function () {
        window.speechSynthesis.getVoices();
      };
    }
  }

  // Expose public API for any app script
  window.IQThaiVoice = {
    startDictation: startThaiDictation,
    stopDictation: stopThaiDictation,
    speakThai: speakThaiText,
    stopSpeech: stopThaiSpeech
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", injectStylesAndUI);
  } else {
    injectStylesAndUI();
  }
})();
