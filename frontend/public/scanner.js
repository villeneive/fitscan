/* =========================================
   FitScan — Scanner com IA (vanilla JS)
   Upload/arraste → redimensiona → POST /api/scan → renderiza resultado
   ========================================= */
(function () {
  "use strict";

  const widget = document.querySelector(".scanner");
  const dropzone = document.querySelector(".dropzone");
  const fileInput = document.getElementById("foto");
  const preview = document.querySelector(".preview");
  const previewImg = document.getElementById("preview-img");
  const statusEl = document.querySelector(".scan-status");
  const errorEl = document.querySelector(".scan-error");
  const analyzeBtn = document.getElementById("analisar");
  const changeBtn = document.getElementById("trocar");
  const newBtn = document.getElementById("novo-scan");
  const result = document.getElementById("resultado");

  const MAX_SIDE = 1280;
  const MAX_BYTES = 6 * 1024 * 1024;
  const ALLOWED = ["image/jpeg", "image/png", "image/webp"];
  const STATUS_STEPS = ["Enviando imagem…", "Identificando alimentos…", "Estimando porções…", "Calculando macros…", "Preparando dicas…"];

  let currentBase64 = null;
  let statusTimer = null;

  /* ---------- Estado ---------- */
  function setState(state) {
    widget.dataset.state = state;
    analyzeBtn.disabled = state === "loading";
    changeBtn.disabled = state === "loading";
  }
  function showError(msg) {
    errorEl.textContent = msg;
    errorEl.hidden = !msg;
  }
  function startStatus() {
    let i = 0;
    statusEl.textContent = STATUS_STEPS[0];
    statusTimer = setInterval(() => {
      i = Math.min(i + 1, STATUS_STEPS.length - 1);
      statusEl.textContent = STATUS_STEPS[i];
    }, 1500);
  }
  function stopStatus() {
    clearInterval(statusTimer);
    statusEl.textContent = "";
  }

  /* ---------- Leitura e redimensionamento ---------- */
  function loadImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Não foi possível ler a imagem.")); };
      img.src = url;
    });
  }

  async function prepareFile(file) {
    showError("");
    if (!ALLOWED.includes(file.type)) {
      showError("Formato não suportado. Envie uma foto em JPG, PNG ou WEBP.");
      return;
    }
    if (file.size > MAX_BYTES * 2) {
      showError("Arquivo muito grande. Tente uma foto com menos de 12 MB.");
      return;
    }
    try {
      const img = await loadImage(file);
      const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", 0.86);
      currentBase64 = dataUrl.split(",")[1];
      previewImg.src = dataUrl;
      dropzone.hidden = true;
      preview.hidden = false;
      result.hidden = true;
      setState("ready");
      analyzeBtn.focus();
    } catch (err) {
      showError(err.message || "Não foi possível processar a imagem.");
    }
  }

  function resetWidget() {
    currentBase64 = null;
    fileInput.value = "";
    previewImg.removeAttribute("src");
    preview.hidden = true;
    dropzone.hidden = false;
    result.hidden = true;
    showError("");
    setState("idle");
  }

  /* ---------- Chamada à API ---------- */
  async function analyze() {
    if (!currentBase64) return;
    showError("");
    setState("loading");
    startStatus();
    try {
      const res = await fetch("/api/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image_base64: currentBase64, mime_type: "image/jpeg" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Não foi possível analisar agora. Tente novamente.");
      renderResult(data);
      setState("done");
    } catch (err) {
      showError(err.message || "Falha de conexão. Verifique sua internet e tente de novo.");
      setState("ready");
    } finally {
      stopStatus();
    }
  }

  /* ---------- Renderização ---------- */
  const q = (sel) => result.querySelector(sel);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const CONF_LABEL = { alta: "Confiança alta", media: "Confiança média", baixa: "Confiança baixa" };

  function renderResult(d) {
    q('[data-testid="result-dish-name"]').textContent = d.dish_name || "Prato não identificado";
    q('[data-testid="result-portion"]').textContent = d.is_food ? d.portion : "Isso não parece comida. Envie uma foto do prato com boa iluminação.";
    const conf = q('[data-testid="result-confidence"]');
    conf.textContent = CONF_LABEL[d.confidence] || CONF_LABEL.media;
    conf.dataset.conf = d.confidence || "media";

    q('[data-testid="result-calories"]').textContent = d.calories;
    q('[data-testid="result-protein"]').textContent = d.protein_g;
    q('[data-testid="result-carbs"]').textContent = d.carbs_g;
    q('[data-testid="result-fat"]').textContent = d.fat_g;
    q('[data-testid="result-fiber"]').textContent = d.fiber_g;

    /* Barras proporcionais à energia de cada macro (4/4/9 kcal por g) */
    const kcalP = d.protein_g * 4, kcalC = d.carbs_g * 4, kcalF = d.fat_g * 9;
    const total = Math.max(1, kcalP + kcalC + kcalF);
    const bars = { protein: kcalP, carbs: kcalC, fat: kcalF };
    requestAnimationFrame(() => {
      Object.entries(bars).forEach(([k, v]) => { q('[data-bar="' + k + '"]').style.width = Math.round((v / total) * 100) + "%"; });
      q("#ring-fg").style.strokeDashoffset = String(326.7 * (1 - (d.fit_score || 0) / 10));
    });
    q('[data-testid="result-fit-score"]').textContent = d.fit_score;

    q('[data-testid="result-items"]').innerHTML = (d.items || []).length
      ? d.items.map((it) => '<li><span>' + esc(it.name) + "</span><span>" + (it.grams ? "~" + it.grams + " g · " : "") + (it.calories || 0) + " kcal</span></li>").join("")
      : "<li><span>Nenhum alimento identificado.</span></li>";
    q('[data-testid="result-tags"]').innerHTML = (d.tags || []).map((t) => "<li>" + esc(t) + "</li>").join("");
    q('[data-testid="result-tips"]').innerHTML = (d.tips || []).map((t) => "<li>" + esc(t) + "</li>").join("");

    const term = (d.search_terms || [])[0];
    const link = q('[data-testid="result-recipes-link"]');
    link.href = term ? "receitas.html?q=" + encodeURIComponent(term) : "receitas.html";

    result.hidden = false;
    result.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  /* ---------- Eventos ---------- */
  fileInput.addEventListener("change", () => fileInput.files[0] && prepareFile(fileInput.files[0]));
  analyzeBtn.addEventListener("click", analyze);
  changeBtn.addEventListener("click", () => fileInput.click());
  newBtn.addEventListener("click", () => {
    resetWidget();
    document.getElementById("top").scrollIntoView({ behavior: "smooth" });
  });

  /* Arrastar e soltar (no widget inteiro) */
  ["dragenter", "dragover"].forEach((ev) =>
    widget.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.add("is-over"); })
  );
  ["dragleave", "drop"].forEach((ev) =>
    widget.addEventListener(ev, (e) => { e.preventDefault(); dropzone.classList.remove("is-over"); })
  );
  widget.addEventListener("drop", (e) => {
    const file = e.dataTransfer && e.dataTransfer.files[0];
    if (file) prepareFile(file);
  });

  /* Colar imagem da área de transferência */
  document.addEventListener("paste", (e) => {
    const item = Array.from(e.clipboardData?.items || []).find((i) => i.type.startsWith("image/"));
    if (item) prepareFile(item.getAsFile());
  });
})();
