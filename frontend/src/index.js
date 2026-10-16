/*
 * As páginas do FitScan (index.html, receitas.html) são HTML/CSS/JS estáticos em /public.
 * O bundle React (e seu CSS global) só é carregado se a página tiver um #root,
 * evitando que o Tailwind/shadcn sobrescreva as variáveis de design das páginas estáticas.
 */
const rootEl = document.getElementById("root");
if (rootEl) {
  import("@/bootstrap").then(({ mount }) => mount(rootEl));
}
