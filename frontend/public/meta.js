/* =========================================
   FitScan — Meta diária (localStorage)
   Expõe window.FitScanMeta = { render(result), bind() }
   ========================================= */
(function () {
  "use strict";

  const META_KEY = "fitscan:meta";
  const DAY_KEY = "fitscan:dia";
  const PRESETS = { emagrecer: { kcal: 1800, prot: 130 }, manter: { kcal: 2200, prot: 120 }, ganhar: { kcal: 2800, prot: 160 } };

  const card = document.querySelector(".goal-card");
  const kcalInput = document.getElementById("meta-kcal");
  const protInput = document.getElementById("meta-prot");
  const presetBtns = Array.from(document.querySelectorAll(".goal-preset"));
  const todayEl = document.querySelector(".goal-today");
  const resetBtn = document.getElementById("zerar-dia");
  const fitBlock = document.querySelector(".goal-fit");
  if (!card || !fitBlock) return;

  const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (_) { return null; } };
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* privado */ } };
  const todayKey = () => new Date().toISOString().slice(0, 10);

  let meta = read(META_KEY);
  let day = read(DAY_KEY);
  if (!day || day.date !== todayKey()) day = { date: todayKey(), kcal: 0, prot: 0, n: 0, ids: [] };

  const hasMeta = () => meta && meta.kcal > 0 && meta.prot > 0;
  const pct = (v, total) => (total > 0 ? Math.round((v / total) * 100) : 0);
  const clamp = (v) => Math.max(0, Math.min(100, v));

  /* ---------- Cartão de meta ---------- */
  function paintCard() {
    kcalInput.value = meta && meta.kcal ? meta.kcal : "";
    protInput.value = meta && meta.prot ? meta.prot : "";
    presetBtns.forEach((b) => {
      const p = PRESETS[b.dataset.preset];
      b.setAttribute("aria-pressed", String(Boolean(meta && p && meta.kcal === p.kcal && meta.prot === p.prot)));
    });
    card.dataset.state = hasMeta() ? "set" : "empty";

    if (!hasMeta() || !day.n) {
      todayEl.hidden = true;
      return;
    }
    todayEl.hidden = false;
    todayEl.querySelector('[data-today="kcal"]').textContent = day.kcal + " / " + meta.kcal + " kcal";
    todayEl.querySelector('[data-today="prot"]').textContent = day.prot + " / " + meta.prot + " g";
    todayEl.querySelector('[data-bar="today-kcal"]').style.width = clamp(pct(day.kcal, meta.kcal)) + "%";
    todayEl.querySelector('[data-bar="today-prot"]').style.width = clamp(pct(day.prot, meta.prot)) + "%";
    todayEl.querySelector('[data-today="n"]').textContent = day.n === 1 ? "1 prato adicionado hoje" : day.n + " pratos adicionados hoje";
  }

  function saveMeta(kcal, prot) {
    meta = { kcal: Math.max(0, Math.round(Number(kcal) || 0)), prot: Math.max(0, Math.round(Number(prot) || 0)) };
    write(META_KEY, meta);
    paintCard();
    if (lastResult) render(lastResult);
  }

  /* ---------- Bloco "Encaixe na sua meta" (no resultado) ---------- */
  let lastResult = null;

  function render(result) {
    lastResult = result;
    const body = fitBlock.querySelector(".goal-fit-body");
    if (!result.is_food) { fitBlock.hidden = true; return; }
    fitBlock.hidden = false;

    if (!hasMeta()) {
      fitBlock.dataset.state = "empty";
      body.innerHTML =
        '<p class="goal-fit-empty">Defina sua meta diária de calorias e proteína para ver quanto deste prato cabe no seu dia.</p>' +
        '<button type="button" class="btn-primary" data-action="definir-meta" data-testid="goal-fit-define-btn">Definir minha meta</button>';
      return;
    }

    fitBlock.dataset.state = "set";
    const pk = pct(result.calories, meta.kcal), pp = pct(result.protein_g, meta.prot);
    const added = day.ids.includes(result.id);
    const restKcal = meta.kcal - day.kcal - (added ? 0 : result.calories);
    const restProt = meta.prot - day.prot - (added ? 0 : result.protein_g);
    const verdict =
      pk > 60 ? "Prato pesado para uma única refeição — considere dividir a porção."
      : pp >= 30 && pk <= 40 ? "Ótimo encaixe: muita proteína para poucas calorias."
      : pp < 15 ? "Cabe nas calorias, mas rende pouca proteína — complemente com uma fonte proteica."
      : "Encaixe equilibrado dentro da sua meta.";

    body.innerHTML =
      '<p class="goal-fit-lead" data-testid="goal-fit-lead">Este prato cobre <strong>' + pk + '%</strong> das calorias e <strong>' + pp + '%</strong> da proteína da sua meta diária.</p>' +
      '<div class="goal-bars">' +
        '<div class="goal-bar"><span>Calorias <em>' + result.calories + ' / ' + meta.kcal + ' kcal</em></span><span class="macro-bar"><i style="width:' + clamp(pk) + '%"></i></span></div>' +
        '<div class="goal-bar"><span>Proteína <em>' + result.protein_g + ' / ' + meta.prot + ' g</em></span><span class="macro-bar macro-bar-prot"><i style="width:' + clamp(pp) + '%"></i></span></div>' +
      '</div>' +
      '<p class="goal-fit-verdict">' + verdict + '</p>' +
      '<p class="goal-fit-rest" data-testid="goal-fit-rest">' +
        (restKcal >= 0 ? 'Depois dele, sobram <strong>' + restKcal + ' kcal</strong>' : 'Com ele, você passa <strong>' + Math.abs(restKcal) + ' kcal</strong> da meta') +
        (restProt > 0 ? ' e faltam <strong>' + restProt + ' g de proteína</strong> para fechar o dia.' : ' e sua meta de proteína já está batida.') +
      '</p>' +
      '<button type="button" class="' + (added ? 'btn-ghost' : 'btn-primary') + '" data-action="adicionar-dia" ' + (added ? 'disabled' : '') + ' data-testid="goal-fit-add-btn">' +
        (added ? 'Adicionado ao seu dia ✓' : 'Adicionar ao meu dia') + '</button>';
  }

  function addToDay(result) {
    if (day.ids.includes(result.id)) return;
    day = { ...day, kcal: day.kcal + result.calories, prot: day.prot + result.protein_g, n: day.n + 1, ids: day.ids.concat(result.id) };
    write(DAY_KEY, day);
    paintCard();
    render(result);
  }

  /* ---------- Eventos ---------- */
  presetBtns.forEach((b) => b.addEventListener("click", () => { const p = PRESETS[b.dataset.preset]; if (p) saveMeta(p.kcal, p.prot); }));
  [kcalInput, protInput].forEach((el) => el.addEventListener("change", () => saveMeta(kcalInput.value, protInput.value)));
  resetBtn.addEventListener("click", () => {
    day = { date: todayKey(), kcal: 0, prot: 0, n: 0, ids: [] };
    write(DAY_KEY, day);
    paintCard();
    if (lastResult) render(lastResult);
  });
  fitBlock.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    if (btn.dataset.action === "definir-meta") {
      card.scrollIntoView({ behavior: "smooth", block: "center" });
      card.classList.add("is-highlight");
      setTimeout(() => { card.classList.remove("is-highlight"); kcalInput.focus(); }, 700);
    } else if (btn.dataset.action === "adicionar-dia" && lastResult) addToDay(lastResult);
  });

  paintCard();
  window.FitScanMeta = { render, hasMeta, remaining: () => (hasMeta() ? { kcal: meta.kcal - day.kcal, prot: meta.prot - day.prot } : null) };
})();
