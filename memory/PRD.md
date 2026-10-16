# PRD — FitScan · Guia de Receitas Fitness

## Problema original
Criar uma página estática de Guia de Receitas Fitness (HTML + CSS, sem scripts) em português, mobile-first e elegante em desktop, com paleta definida (#0076FF, #F3F6FB, #FFFFFF, #0B1220, #2E3A4A, #A8B4C8), títulos estilo "Futurama" geométrico + Manrope, header sticky com backdrop-filter, hero com busca, filtros de categoria com estados nítidos, grid de cards (mín. 6), rodapé em 3 blocos, HTML semântico e acessibilidade WCAG (foco visível, contraste, hover refinados, Heurísticas de Nielsen).

## Decisões do usuário (ask_human)
- Fonte dos títulos: estilo Futurama → **Orbitron** (peso forte geométrico)
- Imagens: **fotos reais** (Unsplash/Pexels)
- Cards: **8** (2 por categoria)
- Logotipo: **FitScan** ("Scan" em #0076FF)
- Extra: estratégias de marketing (selo "gratuito/sem cadastro", prova social "Mais buscada", chips de confiança, marquee promocional, contador "8 receitas")

## Arquitetura
- `/app/frontend/public/receitas.html` — página única semântica (header, nav, main, hero, marquee, section receitas, footer), favicon SVG próprio (moldura de scan + halter).
- `/app/frontend/public/receitas.css` — CSS mobile-first estruturado por tokens/seções, sem JS.
- Filtro de categorias em **CSS puro** (radios ocultos + combinadores `:checked ~`), sem script.
- Menu hambúrguer CSS-only (checkbox acessível via teclado), marquee CSS, reveal do hero por keyframes com máscara de linha, cartão hero com moldura de scan e linha animada.
- Servida pelo dev server do CRA em `/receitas.html` (public/).

## Acessibilidade
skip-link, aria-current, aria-live no status do filtro, roles/labels, foco visível 3px #0076FF, contraste AA, prefers-reduced-motion, imagens com alt, HTML semântico, data-testid em todos os interativos.

## Implementado (2026-10-16)
- Header sticky com blur, logo FitScan, nav responsiva (hambúrguer ≤960px), link ativo "Guia de Receitas".
- Hero: badge "100% gratuito • Sem cadastro", H1 com reveal mascarado, sub com propósito social (orçamento de estudante), busca com ícone + CTA âncora, 3 chips de confiança, cartão visual "Receita da semana" com macros flutuantes.
- Marquee editorial inclinado (pausa no hover, duplicado apenas para loop contínuo, aria-hidden).
- Filtros: Todas / Hiperproteicas / Baixo Carbo / Snacks Rápidos / Doces Fit — funcionais em CSS puro, com status dinâmico (aria-live).
- Grid responsivo 1→2→3 colunas com 8 cards completos (badge, título, descrição, macros 🔥/💪, <details> "Ver receita" com ingredientes e preparo).
- Footer #0B1220 em 3 blocos: marca + info autoral (placeholders [Seu Nome]/[Instituição]), links rápidos, propósito. Linha final com © 2026.
- Correção de overflow horizontal (wrapper de recorte no marquee).

## Verificação
- HTTP 200 para receitas.html, receitas.css, favicon.svg no host externo de preview.
- Filtro "Hiperproteicas" → 2 cards visíveis (testado por clique automatizado).
- Menu hambúrguer abre/fecha (visibility toggled).
- Screenshots 1440×900 e 390×844: sem overflow (0px), layout íntegro.

## Implementado (2026-10-16) — Busca inteligente
- `/app/frontend/public/receitas.js` (vanilla, `defer`): índice construído a partir dos próprios cards (título, badge, descrição, ingredientes + `data-tags` de sinônimos/intenções por card).
- Tolerância a erros: distância de Levenshtein (≤1 para 4–5 letras, ≤2 para 6+), busca por prefixo (consulta incompleta: "avei" → aveia), comparação com prefixo do token (typo + incompleto).
- Anti-falso-positivo: termo com match exato/prefixo em alguma receita não aceita fuzzy.
- Intenção: mapa de categorias (proteína → Hiperproteicas, low carb/emagrecer → Baixo Carbo, lanche/rápido/pré-treino → Snacks, doce/chocolate → Doces) gera sugestão "Ver todas: <categoria>" que marca o rádio do filtro CSS.
- Dropdown de sugestões (combobox/listbox ARIA, setas/Enter/Esc, mouse), "Buscas populares" com campo vazio, destaque `<mark>` do termo, estado vazio com dicas.
- Resultados: cards filtrados (`.is-hidden`) e ordenados por relevância (`order`), status "N receitas encontradas para “x” (corrigido de “y”)" + botão Limpar, bloco "Nenhuma receita encontrada". Funciona em conjunto com o filtro de categoria (interseção). Submit corrige o termo no campo e rola até #receitas; escolher receita rola até o card e destaca.
- CSS: `.hero-actions` com z-index para o dropdown sobrepor os chips; hero sem `overflow: clip`.

## Implementado (2026-10-16) — Scanner com IA, filtros por macros e favoritos
- **Backend** `/app/backend/scanner.py` (router incluído em server.py): `POST /api/scan` {image_base64, mime_type} → Gemini `gemini-2.5-flash` via emergentintegrations (EMERGENT_LLM_KEY em backend/.env) → JSON validado (ScanResult: dish_name, confidence, portion, calories, protein/carbs/fat/fiber, items, fit_score 0–10, tags, tips, search_terms). Validações: mime (jpeg/png/webp) 400, base64 400, >6 MB 413, falha do modelo 502. Resultado salvo em Mongo `scans` (sem a imagem). `GET /api/scan/recent`. Testes: `/app/backend/tests/test_scanner.py` + `test_scanner_api.py`.
- **index.html (Scanner)** estático + `scanner.css` + `scanner.js`: dropzone (clique/câmera/arrastar/colar), redimensiona para 1280px JPEG no canvas, preview com moldura de scan e status animado, resultado com cards de macros, barras proporcionais, anel SVG da nota fit, alimentos, tags, dicas, link "Ver receitas parecidas" → `receitas.html?q=<termo>`, erro inline, "Analisar outro prato". Nav com link ativo.
- **React desativado nas páginas estáticas**: `src/index.js` só importa `bootstrap.js` (React + index.css) via import dinâmico quando existe `#root` — evita o CSS do shadcn sobrescrever `--accent` etc. Template `public/index.html` exige restart do frontend para ser relido.
- **Receitas — filtros por macros/tempo + ordenação**: barra "refine" com chips (Calorias até 200/300/450 · Proteína +10/+25/+40 g · Tempo até 5/15/30 min; um por grupo, clique repetido desmarca) e select Ordenar (relevância, menos calorias, mais proteína, mais rápidas). Cards ganharam `data-time` e chip "⏱ N min". Status unificado em JS ("N receitas encontradas … · até 200 kcal · +25 g …", botão Limpar filtros) e estado vazio contextual.
- **Favoritos locais**: coração em cada card (`.fav-btn`, aria-pressed), localStorage `fitscan:favoritos`, aba "Minhas receitas" (rádio `f-fav` + CSS `.is-fav`) com contador, estado vazio explicativo. Persistem após reload.
- Busca: lê `?q=` na URL; corrigido Escape reabrindo sugestões.
- Teste E2E (testing agent, iteration_1): 11/11 backend, todos os fluxos frontend OK.

## Backlog (não pedido / próximo)
- Histórico "Últimos scans" na página do Scanner (endpoint GET /api/scan/recent já existe).
- Compartilhar receita/resultado por link.
- placeholders do rodapé ([Seu Nome], [Instituição]) a preencher pelo usuário.
