/* =========================================
   FitScan — Busca inteligente (vanilla JS)
   - Sugestões em tempo real
   - Tolerância a erros de digitação (Levenshtein)
   - Busca por prefixo (consulta incompleta)
   - Detecção de intenção por categoria
   ========================================= */
(function () {
  "use strict";

  const input = document.getElementById("busca");
  const form = document.querySelector(".search-form");
  const listbox = document.getElementById("busca-sugestoes");
  const status = document.querySelector(".filter-status");
  const statusSearch = status.querySelector(".s-busca");
  const noResults = document.querySelector(".no-results");
  const grid = document.querySelector(".grid");
  const radios = Array.from(document.querySelectorAll(".filter-input"));
  if (!input || !listbox) return;

  /* ---------- Normalização ---------- */
  const STOP = new Set(["de", "da", "do", "das", "dos", "com", "e", "a", "o", "as", "os", "para", "em", "sem", "um", "uma", "no", "na", "ao", "que", "receita", "receitas", "quero", "algo", "alguma", "coisa"]);
  const norm = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const tokenize = (s) => norm(s).split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !STOP.has(t));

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

  /* Pontuação de um token da consulta contra um token do índice */
  function matchToken(q, tok) {
    if (tok === q) return { score: 3, exact: true };
    if (tok.startsWith(q)) return { score: 2.4, exact: true };
    if (q.length >= 4 && tok.includes(q)) return { score: 2, exact: true };
    const maxD = q.length <= 3 ? 0 : q.length <= 5 ? 1 : 2;
    if (!maxD) return null;
    const dFull = Math.abs(tok.length - q.length) <= maxD ? levenshtein(q, tok) : Infinity;
    const dPrefix = tok.length > q.length ? levenshtein(q, tok.slice(0, q.length)) : Infinity;
    const d = Math.min(dFull, dPrefix);
    if (d <= maxD) return { score: 1.6 - d * 0.35, exact: false };
    return null;
  }

  /* ---------- Índice das receitas (lido do próprio HTML) ---------- */
  const CATS = {
    hiper: { label: "Hiperproteicas", radio: "f-hiper", keys: "hiperproteica hiperproteicas proteina proteinas proteico proteica massa muscular hipertrofia ganhar" },
    carbo: { label: "Baixo Carbo", radio: "f-carbo", keys: "baixo carbo carboidrato lowcarb low carb emagrecer emagrecimento dieta leve light cetogenica keto" },
    snack: { label: "Snacks Rápidos", radio: "f-snack", keys: "snack snacks lanche lanches rapido rapida pre treino pretreino energia pratico" },
    doce: { label: "Doces Fit", radio: "f-doce", keys: "doce doces sobremesa sobremesas chocolate bolo acucar guloseima" },
  };
  Object.values(CATS).forEach((c) => (c.tokens = new Set(tokenize(c.label + " " + c.keys))));

  const recipes = Array.from(document.querySelectorAll(".card")).map((el, i) => {
    const title = el.querySelector(".card-title").textContent.trim();
    const text = (sel) => Array.from(el.querySelectorAll(sel)).map((n) => n.textContent).join(" ");
    const titleTokens = new Set(tokenize(title));
    const all = new Set([
      ...titleTokens,
      ...tokenize(text(".badge")),
      ...tokenize(text(".card-desc")),
      ...tokenize(text(".more-body ul li")),
      ...tokenize(el.dataset.tags || ""),
    ]);
    return { el, i, title, cat: el.dataset.cat, badge: el.querySelector(".badge").textContent.trim(), titleTokens, all };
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
    /* Termos com correspondência exata/prefixo em alguma receita não aceitam fuzzy (evita falsos positivos) */
    const strict = new Set(
      qTokens.filter((q) => recipes.some((r) => Array.from(r.all).some((t) => { const m = matchToken(q, t); return m && m.exact; })))
    );
    let results = recipes.map((r) => scoreRecipe(r, qTokens, strict)).filter(Boolean);
    /* Fallback: se nenhum card atende a todos os termos, aceita qualquer termo */
    if (!results.length && qTokens.length > 1) {
      results = recipes
        .map((r) => {
          const parts = qTokens.map((q) => scoreRecipe(r, [q], strict)).filter(Boolean);
          if (!parts.length) return null;
          return { recipe: r, score: parts.reduce((s, p) => s + p.score, 0) / qTokens.length, corrections: parts.flatMap((p) => p.corrections) };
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

  /* ---------- Aplicação da busca ao grid ---------- */
  let currentQuery = "";

  function visibleCount() {
    const checked = radios.find((r) => r.checked);
    const cat = checked && checked.id !== "f-todas" ? checked.id.replace("f-", "") : null;
    return recipes.filter((r) => !r.el.classList.contains("is-hidden") && (!cat || r.cat === cat)).length;
  }

  function updateStatus(results) {
    const n = visibleCount();
    if (!currentQuery) {
      status.classList.remove("is-searching");
      noResults.classList.remove("is-visible");
      return;
    }
    const corr = results.length ? results[0].corrections : [];
    const corrected = corr.length ? corr.map((c) => c.to).join(" ") : null;
    const shown = corrected || currentQuery;
    const label = n === 1 ? "1 receita encontrada" : n + " receitas encontradas";
    statusSearch.innerHTML =
      '<strong>' + label + '</strong> para “<em>' + escapeHtml(shown) + '</em>”' +
      (corrected ? ' <span class="did-you-mean">(corrigido de “' + escapeHtml(currentQuery) + '”)</span>' : "") +
      ' <button type="button" class="clear-search" data-testid="search-clear">Limpar busca</button>';
    status.classList.add("is-searching");
    noResults.classList.toggle("is-visible", n === 0);
    noResults.querySelector("strong").textContent = currentQuery;
  }

  function applySearch(query) {
    currentQuery = query.trim();
    const qTokens = tokenize(currentQuery);
    if (!qTokens.length) {
      currentQuery = "";
      recipes.forEach((r) => {
        r.el.classList.remove("is-hidden");
        r.el.style.order = "";
      });
      grid.classList.remove("is-searching");
      updateStatus([]);
      return [];
    }
    const results = rank(qTokens);
    const pos = new Map(results.map((res, idx) => [res.recipe, idx]));
    recipes.forEach((r) => {
      const hit = pos.has(r);
      r.el.classList.toggle("is-hidden", !hit);
      r.el.style.order = hit ? pos.get(r) : "";
    });
    grid.classList.add("is-searching");
    updateStatus(results);
    return results;
  }

  /* ---------- Sugestões (dropdown) ---------- */
  const POPULAR = ["frango", "aveia", "mug cake", "low carb", "pré-treino", "sem açúcar"];
  let items = [];
  let active = -1;

  function escapeHtml(s) {
    return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function highlight(text, qTokens) {
    const n = norm(text);
    const ranges = [];
    for (const q of qTokens) {
      let idx = n.indexOf(q);
      if (idx === -1) continue;
      ranges.push([idx, idx + q.length]);
    }
    if (!ranges.length) return escapeHtml(text);
    ranges.sort((a, b) => a[0] - b[0]);
    let out = "", cursor = 0;
    for (const [s, e] of ranges) {
      if (s < cursor) continue;
      out += escapeHtml(text.slice(cursor, s)) + "<mark>" + escapeHtml(text.slice(s, e)) + "</mark>";
      cursor = e;
    }
    return out + escapeHtml(text.slice(cursor));
  }

  const ICONS = {
    recipe: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h16M6 12a6 6 0 0 1 12 0M5 16h14"/></svg>',
    cat: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg>',
    popular: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 3 5 14h6l-1 7 8-11h-6l1-7z"/></svg>',
  };

  function buildSuggestions(query) {
    const qTokens = tokenize(query);
    if (!qTokens.length) {
      return POPULAR.map((p) => ({ type: "popular", label: p, meta: "Busca popular", icon: ICONS.popular, html: escapeHtml(p) }));
    }
    const list = [];
    const results = rank(qTokens).slice(0, 5);
    results.forEach((res) => {
      const corrected = res.corrections.length ? res.corrections.map((c) => c.to) : [];
      list.push({
        type: "recipe",
        recipe: res.recipe,
        label: res.recipe.title,
        meta: res.recipe.badge,
        icon: ICONS.recipe,
        html: highlight(res.recipe.title, [...qTokens, ...corrected]),
      });
    });
    detectCategories(qTokens).slice(0, 2).forEach((c) => {
      list.push({ type: "cat", cat: c, label: "Ver todas: " + c.label, meta: "Categoria", icon: ICONS.cat, html: "Ver todas: <strong>" + c.label + "</strong>" });
    });
    return list;
  }

  function renderSuggestions(query) {
    items = buildSuggestions(query);
    active = -1;
    if (!items.length) {
      listbox.innerHTML =
        '<li class="suggest-empty" role="option" aria-disabled="true" data-testid="search-suggest-empty">Nenhuma sugestão para “' +
        escapeHtml(query.trim()) + '”. Tente <strong>frango</strong>, <strong>aveia</strong> ou <strong>doce</strong>.</li>';
    } else {
      const header = tokenize(query).length ? "Sugestões" : "Buscas populares";
      listbox.innerHTML =
        '<li class="suggest-head" role="presentation">' + header + "</li>" +
        items
          .map(
            (it, idx) =>
              '<li class="suggest-item suggest-' + it.type + '" role="option" id="sug-' + idx + '" aria-selected="false" data-index="' + idx +
              '" data-testid="search-suggestion-' + idx + '">' +
              '<span class="suggest-icon">' + it.icon + "</span>" +
              '<span class="suggest-label">' + it.html + "</span>" +
              '<span class="suggest-meta">' + escapeHtml(it.meta) + "</span></li>"
          )
          .join("");
    }
    openList();
  }

  function openList() {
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
    } else {
      input.removeAttribute("aria-activedescendant");
    }
  }

  function scrollToRecipes() {
    document.getElementById("receitas").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function choose(item) {
    closeList();
    if (item.type === "cat") {
      input.value = "";
      applySearch("");
      document.getElementById(item.cat.radio).checked = true;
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
    } else {
      scrollToRecipes();
    }
  }

  /* ---------- Eventos ---------- */
  let timer;
  input.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      renderSuggestions(input.value);
      applySearch(input.value);
    }, 110);
  });

  input.addEventListener("focus", () => renderSuggestions(input.value));

  input.addEventListener("keydown", (e) => {
    const open = listbox.dataset.open === "true";
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) renderSuggestions(input.value);
      setActive(Math.min(active + 1, items.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive(Math.max(active - 1, -1));
    } else if (e.key === "Escape") {
      closeList();
    } else if (e.key === "Enter" && open && active >= 0) {
      e.preventDefault();
      choose(items[active]);
    }
  });

  listbox.addEventListener("mousedown", (e) => e.preventDefault()); // mantém o foco no input
  listbox.addEventListener("click", (e) => {
    const li = e.target.closest(".suggest-item");
    if (li) choose(items[Number(li.dataset.index)]);
  });
  listbox.addEventListener("mousemove", (e) => {
    const li = e.target.closest(".suggest-item");
    if (li) setActive(Number(li.dataset.index));
  });

  document.addEventListener("click", (e) => {
    if (!form.contains(e.target)) closeList();
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    closeList();
    document.getElementById("f-todas").checked = true;
    const results = applySearch(input.value);
    if (results.length && results[0].corrections.length && tokenize(input.value).length) {
      /* Mostra o termo corrigido direto no campo quando houve "você quis dizer" */
      input.value = results[0].corrections.map((c) => c.to).join(" ");
    }
    scrollToRecipes();
  });

  input.addEventListener("search", () => {
    if (!input.value) {
      applySearch("");
      closeList();
    }
  });

  status.addEventListener("click", (e) => {
    if (e.target.closest(".clear-search")) {
      input.value = "";
      applySearch("");
      input.focus();
    }
  });
  noResults.addEventListener("click", (e) => {
    if (e.target.closest(".clear-search")) {
      input.value = "";
      applySearch("");
      input.focus();
    }
  });

  radios.forEach((r) => r.addEventListener("change", () => updateStatus(currentQuery ? rank(tokenize(currentQuery)) : [])));
})();
