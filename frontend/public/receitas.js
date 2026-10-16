/* =========================================
   FitScan — Guia de Receitas (vanilla JS)
   - Busca com sugestões e tolerância a erros
   - Filtros por macros/tempo + ordenação
   - Favoritos locais (localStorage)
   ========================================= */
(function () {
  "use strict";

  const input = document.getElementById("busca");
  const form = document.querySelector(".search-form");
  const listbox = document.getElementById("busca-sugestoes");
  const status = document.querySelector(".filter-status");
  const statusJs = status.querySelector(".s-busca");
  const noResults = document.querySelector(".no-results");
  const grid = document.querySelector(".grid");
  const radios = Array.from(document.querySelectorAll(".filter-input"));
  const refineBtns = Array.from(document.querySelectorAll(".refine-chip"));
  const sortSelect = document.getElementById("ordenar");
  const favRadio = document.getElementById("f-fav");
  const favCount = document.querySelector('[data-testid="fav-count"]');
  if (!input || !listbox) return;

  /* ---------- Normalização ---------- */
  const STOP = new Set(["de", "da", "do", "das", "dos", "com", "e", "a", "o", "as", "os", "para", "em", "sem", "um", "uma", "no", "na", "ao", "que", "receita", "receitas", "quero", "algo", "alguma", "coisa"]);
  const norm = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const tokenize = (s) => norm(s).split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !STOP.has(t));
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function levenshtein(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      }
      prev = cur;
    }
    return prev[b.length];
  }

  function matchToken(q, tok) {
    if (tok === q) return { score: 3, exact: true };
    if (tok.startsWith(q)) return { score: 2.4, exact: true };
    if (q.length >= 4 && tok.includes(q)) return { score: 2, exact: true };
    const maxD = q.length <= 3 ? 0 : q.length <= 5 ? 1 : 2;
    if (!maxD) return null;
    const dFull = Math.abs(tok.length - q.length) <= maxD ? levenshtein(q, tok) : Infinity;
    const dPrefix = tok.length > q.length ? levenshtein(q, tok.slice(0, q.length)) : Infinity;
    const d = Math.min(dFull, dPrefix);
    return d <= maxD ? { score: 1.6 - d * 0.35, exact: false } : null;
  }

  /* ---------- Índice das receitas ---------- */
  const CATS = {
    hiper: { label: "Hiperproteicas", radio: "f-hiper", keys: "hiperproteica hiperproteicas proteina proteinas proteico proteica massa muscular hipertrofia ganhar" },
    carbo: { label: "Baixo Carbo", radio: "f-carbo", keys: "baixo carbo carboidrato lowcarb low carb emagrecer emagrecimento dieta leve light cetogenica keto" },
    snack: { label: "Snacks Rápidos", radio: "f-snack", keys: "snack snacks lanche lanches rapido rapida pre treino pretreino energia pratico" },
    doce: { label: "Doces Fit", radio: "f-doce", keys: "doce doces sobremesa sobremesas chocolate bolo acucar guloseima" },
  };
  Object.values(CATS).forEach((c) => (c.tokens = new Set(tokenize(c.label + " " + c.keys))));

  const num = (el) => Number((el && el.textContent.replace(/[^\d]/g, "")) || 0);
  const recipes = Array.from(document.querySelectorAll(".card")).map((el, i) => {
    const title = el.querySelector(".card-title").textContent.trim();
    const text = (sel) => Array.from(el.querySelectorAll(sel)).map((n) => n.textContent).join(" ");
    const titleTokens = new Set(tokenize(title));
    const macros = el.querySelectorAll(".macro strong");
    return {
      el, i, title,
      id: el.dataset.id || "r" + (i + 1),
      cat: el.dataset.cat,
      badge: el.querySelector(".badge").textContent.trim(),
      kcal: num(macros[0]),
      prot: num(macros[1]),
      time: Number(el.dataset.time || 0),
      titleTokens,
      all: new Set([...titleTokens, ...tokenize(text(".badge")), ...tokenize(text(".card-desc")), ...tokenize(text(".more-body ul li")), ...tokenize(el.dataset.tags || "")]),
    };
  });

  function scoreRecipe(r, qTokens, strict) {
    let score = 0;
    const corrections = [];
    for (const q of qTokens) {
      let best = null;
      for (const tok of r.all) {
        const m = matchToken(q, tok);
        if (!m || (strict && strict.has(q) && !m.exact)) continue;
        const weighted = m.score * (r.titleTokens.has(tok) ? 1.6 : 1);
        if (!best || weighted > best.weighted) best = { ...m, weighted, tok };
      }
      if (!best) return null;
      score += best.weighted;
      if (!best.exact) corrections.push({ from: q, to: best.tok });
    }
    return { recipe: r, score, corrections };
  }

  function rank(qTokens) {
    const strict = new Set(qTokens.filter((q) => recipes.some((r) => Array.from(r.all).some((t) => { const m = matchToken(q, t); return m && m.exact; }))));
    let results = recipes.map((r) => scoreRecipe(r, qTokens, strict)).filter(Boolean);
    if (!results.length && qTokens.length > 1) {
      results = recipes
        .map((r) => {
          const parts = qTokens.map((q) => scoreRecipe(r, [q], strict)).filter(Boolean);
          return parts.length ? { recipe: r, score: parts.reduce((s, p) => s + p.score, 0) / qTokens.length, corrections: parts.flatMap((p) => p.corrections) } : null;
        })
        .filter(Boolean);
    }
    return results.sort((a, b) => b.score - a.score);
  }

  function detectCategories(qTokens) {
    return Object.entries(CATS)
      .filter(([, c]) => qTokens.some((q) => Array.from(c.tokens).some((t) => matchToken(q, t))))
      .map(([key, c]) => ({ key, ...c }));
  }

  /* ---------- Favoritos (localStorage) ---------- */
  const FAV_KEY = "fitscan:favoritos";
  let favs = new Set();
  try { favs = new Set(JSON.parse(localStorage.getItem(FAV_KEY) || "[]")); } catch (_) { favs = new Set(); }

  function persistFavs() {
    try { localStorage.setItem(FAV_KEY, JSON.stringify(Array.from(favs))); } catch (_) { /* modo privado */ }
  }
  function paintFavs() {
    recipes.forEach((r) => {
      const on = favs.has(r.id);
      r.el.classList.toggle("is-fav", on);
      const btn = r.el.querySelector(".fav-btn");
      btn.setAttribute("aria-pressed", String(on));
      btn.setAttribute("aria-label", on ? "Remover dos favoritos" : "Salvar nos favoritos");
    });
    favCount.textContent = favs.size;
    favCount.hidden = favs.size === 0;
  }
  function toggleFav(r, btn) {
    if (favs.has(r.id)) favs.delete(r.id); else { favs.add(r.id); btn.classList.add("is-pop"); setTimeout(() => btn.classList.remove("is-pop"), 450); }
    persistFavs();
    paintFavs();
    refresh();
  }

  /* ---------- Estado dos filtros ---------- */
  const state = { query: "", kcal: null, prot: null, time: null, sort: "relevance" };
  let lastResults = [];

  const currentCat = () => { const c = radios.find((r) => r.checked); return c && c.id !== "f-todas" && c.id !== "f-fav" ? c.id.replace("f-", "") : null; };
  const favMode = () => favRadio.checked;
  const hasRefine = () => state.kcal !== null || state.prot !== null || state.time !== null;

  function passesRefine(r) {
    return (state.kcal === null || r.kcal <= state.kcal) && (state.prot === null || r.prot >= state.prot) && (state.time === null || r.time <= state.time);
  }

  function refresh() {
    const qTokens = tokenize(state.query);
    lastResults = qTokens.length ? rank(qTokens) : [];
    const pos = new Map(lastResults.map((res, idx) => [res.recipe, idx]));

    const cat = currentCat();
    let visible = 0;
    recipes.forEach((r) => {
      const hit = (!qTokens.length || pos.has(r)) && passesRefine(r);
      r.el.classList.toggle("is-hidden", !hit);
      if (hit && (!cat || r.cat === cat) && (!favMode() || favs.has(r.id))) visible++;
    });
    applySort(pos);
    updateStatus(visible);
  }

  function applySort(pos) {
    const keyFns = {
      relevance: (r) => (pos.has(r) ? pos.get(r) : r.i),
      "kcal-asc": (r) => r.kcal,
      "prot-desc": (r) => -r.prot,
      "time-asc": (r) => r.time,
    };
    const fn = keyFns[state.sort] || keyFns.relevance;
    const ordered = recipes.slice().sort((a, b) => fn(a) - fn(b) || a.i - b.i);
    ordered.forEach((r, idx) => { r.el.style.order = state.sort === "relevance" && !pos.size ? "" : idx; });
  }

  function refineSummary() {
    const parts = [];
    if (state.kcal !== null) parts.push("até " + state.kcal + " kcal");
    if (state.prot !== null) parts.push("+" + state.prot + " g de proteína");
    if (state.time !== null) parts.push("até " + state.time + " min");
    return parts;
  }

  function updateStatus(n) {
    const active = state.query || hasRefine() || favMode();
    status.classList.toggle("is-searching", Boolean(active));
    if (!active) { noResults.classList.remove("is-visible"); return; }

    const corr = lastResults.length ? lastResults[0].corrections : [];
    const corrected = corr.length ? corr.map((c) => c.to).join(" ") : null;
    let html = "<strong>" + (n === 1 ? "1 receita encontrada" : n + " receitas encontradas") + "</strong>";
    if (favMode()) html += " nos seus favoritos";
    if (state.query) {
      html += " para “<em>" + esc(corrected || state.query) + "</em>”";
      if (corrected) html += ' <span class="did-you-mean">(corrigido de “' + esc(state.query) + '”)</span>';
    }
    const parts = refineSummary();
    if (parts.length) html += ' <span class="refine-summary">· ' + parts.join(" · ") + "</span>";
    html += ' <button type="button" class="clear-search" data-testid="search-clear">Limpar filtros</button>';
    statusJs.innerHTML = html;

    noResults.classList.toggle("is-visible", n === 0);
    const title = noResults.querySelector(".no-results-title");
    const hint = noResults.querySelector(".no-results-hint");
    if (favMode() && !favs.size) {
      title.innerHTML = "Você ainda não salvou nenhuma receita.";
      hint.textContent = "Toque no coração de um card para guardá-lo aqui — fica salvo no seu navegador, sem cadastro.";
    } else if (state.query) {
      title.innerHTML = "Nenhuma receita encontrada para “<strong>" + esc(state.query) + "</strong>”.";
      hint.textContent = "Tente outro ingrediente (frango, aveia, ovo, banana) ou um objetivo (proteína, low carb, doce).";
    } else {
      title.innerHTML = "Nenhuma receita combina com esses filtros.";
      hint.textContent = "Afrouxe o limite de calorias, proteína ou tempo — ou troque a categoria.";
    }
  }

  function clearAll() {
    state.query = ""; state.kcal = null; state.prot = null; state.time = null;
    input.value = "";
    refineBtns.forEach((b) => b.setAttribute("aria-pressed", "false"));
    if (favMode() && !favs.size) document.getElementById("f-todas").checked = true;
    refresh();
  }

  function applySearch(query) {
    state.query = query.trim();
    refresh();
    return lastResults;
  }

  /* ---------- Sugestões ---------- */
  const POPULAR = ["frango", "aveia", "mug cake", "low carb", "pré-treino", "sem açúcar"];
  let items = [];
  let active = -1;

  function highlight(text, qTokens) {
    const n = norm(text);
    const ranges = qTokens.map((q) => { const i = n.indexOf(q); return i === -1 ? null : [i, i + q.length]; }).filter(Boolean).sort((a, b) => a[0] - b[0]);
    if (!ranges.length) return esc(text);
    let out = "", cursor = 0;
    for (const [s, e] of ranges) {
      if (s < cursor) continue;
      out += esc(text.slice(cursor, s)) + "<mark>" + esc(text.slice(s, e)) + "</mark>";
      cursor = e;
    }
    return out + esc(text.slice(cursor));
  }

  const ICONS = {
    recipe: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h16M6 12a6 6 0 0 1 12 0M5 16h14"/></svg>',
    cat: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg>',
    popular: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 3 5 14h6l-1 7 8-11h-6l1-7z"/></svg>',
  };

  function buildSuggestions(query) {
    const qTokens = tokenize(query);
    if (!qTokens.length) return POPULAR.map((p) => ({ type: "popular", label: p, meta: "Busca popular", icon: ICONS.popular, html: esc(p) }));
    const list = rank(qTokens).slice(0, 5).map((res) => ({
      type: "recipe", recipe: res.recipe, label: res.recipe.title, meta: res.recipe.badge, icon: ICONS.recipe,
      html: highlight(res.recipe.title, [...qTokens, ...res.corrections.map((c) => c.to)]),
    }));
    detectCategories(qTokens).slice(0, 2).forEach((c) => list.push({ type: "cat", cat: c, label: "Ver todas: " + c.label, meta: "Categoria", icon: ICONS.cat, html: "Ver todas: <strong>" + c.label + "</strong>" }));
    return list;
  }

  function renderSuggestions(query) {
    items = buildSuggestions(query);
    active = -1;
    if (!items.length) {
      listbox.innerHTML = '<li class="suggest-empty" role="option" aria-disabled="true" data-testid="search-suggest-empty">Nenhuma sugestão para “' + esc(query.trim()) + '”. Tente <strong>frango</strong>, <strong>aveia</strong> ou <strong>doce</strong>.</li>';
    } else {
      listbox.innerHTML =
        '<li class="suggest-head" role="presentation">' + (tokenize(query).length ? "Sugestões" : "Buscas populares") + "</li>" +
        items.map((it, idx) =>
          '<li class="suggest-item suggest-' + it.type + '" role="option" id="sug-' + idx + '" aria-selected="false" data-index="' + idx + '" data-testid="search-suggestion-' + idx + '">' +
          '<span class="suggest-icon">' + it.icon + '</span><span class="suggest-label">' + it.html + '</span><span class="suggest-meta">' + esc(it.meta) + "</span></li>"
        ).join("");
    }
    listbox.dataset.open = "true";
    input.setAttribute("aria-expanded", "true");
  }
  function closeList() {
    listbox.dataset.open = "false";
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    active = -1;
  }
  function setActive(idx) {
    const opts = listbox.querySelectorAll(".suggest-item");
    opts.forEach((o) => o.setAttribute("aria-selected", "false"));
    active = idx;
    if (idx >= 0 && opts[idx]) {
      opts[idx].setAttribute("aria-selected", "true");
      opts[idx].scrollIntoView({ block: "nearest" });
      input.setAttribute("aria-activedescendant", opts[idx].id);
    } else input.removeAttribute("aria-activedescendant");
  }
  const scrollToRecipes = () => document.getElementById("receitas").scrollIntoView({ behavior: "smooth", block: "start" });

  function choose(item) {
    closeList();
    if (item.type === "cat") {
      input.value = "";
      document.getElementById(item.cat.radio).checked = true;
      applySearch("");
      scrollToRecipes();
      return;
    }
    input.value = item.label;
    document.getElementById("f-todas").checked = true;
    applySearch(item.label);
    if (item.type === "recipe") {
      item.recipe.el.scrollIntoView({ behavior: "smooth", block: "center" });
      recipes.forEach((r) => r.el.classList.remove("is-highlight"));
      item.recipe.el.classList.add("is-highlight");
      setTimeout(() => item.recipe.el.classList.remove("is-highlight"), 2200);
    } else scrollToRecipes();
  }

  /* ---------- Eventos ---------- */
  let timer;
  let suppressSuggest = false; /* Escape em input[type=search] limpa o campo e dispara 'input' */
  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!suppressSuggest) renderSuggestions(input.value);
      suppressSuggest = false;
      applySearch(input.value);
    }, 110);
  });
  input.addEventListener("focus", () => renderSuggestions(input.value));
  input.addEventListener("keydown", (e) => {
    const open = listbox.dataset.open === "true";
    suppressSuggest = e.key === "Escape";
    if (e.key === "ArrowDown") { e.preventDefault(); if (!open) renderSuggestions(input.value); setActive(Math.min(active + 1, items.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive(Math.max(active - 1, -1)); }
    else if (e.key === "Escape") closeList();
    else if (e.key === "Enter" && open && active >= 0) { e.preventDefault(); choose(items[active]); }
  });
  listbox.addEventListener("mousedown", (e) => e.preventDefault());
  listbox.addEventListener("click", (e) => { const li = e.target.closest(".suggest-item"); if (li) choose(items[Number(li.dataset.index)]); });
  listbox.addEventListener("mousemove", (e) => { const li = e.target.closest(".suggest-item"); if (li) setActive(Number(li.dataset.index)); });
  document.addEventListener("click", (e) => { if (!form.contains(e.target)) closeList(); });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    closeList();
    document.getElementById("f-todas").checked = true;
    const results = applySearch(input.value);
    if (results.length && results[0].corrections.length && tokenize(input.value).length) input.value = results[0].corrections.map((c) => c.to).join(" ");
    scrollToRecipes();
  });
  input.addEventListener("search", () => { if (!input.value) { applySearch(""); closeList(); } });

  document.addEventListener("click", (e) => { if (e.target.closest(".clear-search")) { clearAll(); input.focus(); } });

  radios.forEach((r) => r.addEventListener("change", refresh));

  refineBtns.forEach((btn) =>
    btn.addEventListener("click", () => {
      const key = btn.dataset.filter, value = Number(btn.dataset.value);
      const wasOn = btn.getAttribute("aria-pressed") === "true";
      refineBtns.filter((b) => b.dataset.filter === key).forEach((b) => b.setAttribute("aria-pressed", "false"));
      state[key] = wasOn ? null : value;
      if (!wasOn) btn.setAttribute("aria-pressed", "true");
      refresh();
    })
  );
  sortSelect.addEventListener("change", () => { state.sort = sortSelect.value; refresh(); });

  grid.addEventListener("click", (e) => {
    const btn = e.target.closest(".fav-btn");
    if (!btn) return;
    const r = recipes.find((x) => x.el === btn.closest(".card"));
    if (r) toggleFav(r, btn);
  });

  /* ---------- Inicialização ---------- */
  paintFavs();
  const params = new URLSearchParams(location.search);
  const initialQ = (params.get("q") || "").trim();
  if (initialQ) {
    input.value = initialQ;
    applySearch(initialQ);
    if (lastResults.length && lastResults[0].corrections.length) input.value = lastResults[0].corrections.map((c) => c.to).join(" ");
    setTimeout(scrollToRecipes, 350);
  } else refresh();
})();
