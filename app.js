(() => {
  "use strict";

  const STORAGE_KEYS = {
    THEME: "pulso_clinico_theme",
    FAVORITES: "pulso_clinico_favorites",
    AI_BANNER_DISMISSED: "pulso_clinico_ai_banner_dismissed",
  };

  const TYPE_LABELS = {
    cientifico: "Artículo científico",
    noticia: "Noticia / Divulgación",
    recurso_3d: "Recurso 3D / Diseño abierto",
    guia_ia: "Guía / Caso práctico IA",
  };

  const state = {
    items: [],
    updatedAt: null,
    category: "Todas",
    search: "",
    type: "todos",
    lang: "todos",
    onlyFavorites: false,
    favorites: new Set(),
    aiSummaries: new Map(), // id -> string
    aiCapabilities: {
      supported: false,
      mode: "none", // "languageModel" | "summarizer" | "none"
      statusText: "IA local no disponible",
      hasTranslator: false,
    },
  };

  // Referencias DOM
  const els = {
    lastUpdatedText: document.getElementById("last-updated-text"),
    aiStatusPill: document.getElementById("ai-status-pill"),
    aiStatusText: document.getElementById("ai-status-text"),
    aiFallbackBanner: document.getElementById("ai-fallback-banner"),
    aiBannerClose: document.getElementById("ai-banner-close"),
    themeToggle: document.getElementById("theme-toggle"),
    themeIcon: document.getElementById("theme-icon"),
    themeLabel: document.getElementById("theme-label"),
    tabButtons: Array.from(document.querySelectorAll(".tab-btn")),
    searchInput: document.getElementById("search-input"),
    clearSearchBtn: document.getElementById("clear-search-btn"),
    typeFilter: document.getElementById("type-filter"),
    langFilter: document.getElementById("lang-filter"),
    favoritesToggle: document.getElementById("favorites-toggle"),
    favCount: document.getElementById("fav-count"),
    resultsSummary: document.getElementById("results-summary"),
    resetFiltersBtn: document.getElementById("reset-filters-btn"),
    cardsGrid: document.getElementById("cards-grid"),
    emptyState: document.getElementById("empty-state"),
    emptyTitle: document.getElementById("empty-title"),
    emptyDescription: document.getElementById("empty-description"),
    emptyResetBtn: document.getElementById("empty-reset-btn"),
  };

  /* ------------------------------------------------------------------
   * Tema claro / oscuro
   * ------------------------------------------------------------------ */
  function initTheme() {
    const saved = localStorage.getItem(STORAGE_KEYS.THEME);
    const prefersDark =
      window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    const theme = saved || (prefersDark ? "dark" : "light");
    applyTheme(theme);

    els.themeToggle.addEventListener("click", () => {
      const current = document.documentElement.getAttribute("data-theme") || "light";
      const next = current === "dark" ? "light" : "dark";
      applyTheme(next);
      localStorage.setItem(STORAGE_KEYS.THEME, next);
    });
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    const isDark = theme === "dark";
    els.themeToggle.setAttribute("aria-pressed", String(isDark));
    els.themeIcon.textContent = isDark ? "☀️" : "🌙";
    els.themeLabel.textContent = isDark ? "Modo claro" : "Modo oscuro";
  }

  /* ------------------------------------------------------------------
   * Favoritos en localStorage
   * ------------------------------------------------------------------ */
  function loadFavorites() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.FAVORITES);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          state.favorites = new Set(parsed);
        }
      }
    } catch {
      state.favorites = new Set();
    }
    updateFavCount();
  }

  function saveFavorites() {
    try {
      localStorage.setItem(STORAGE_KEYS.FAVORITES, JSON.stringify(Array.from(state.favorites)));
    } catch {
      // Ignorar si el almacenamiento está bloqueado
    }
    updateFavCount();
  }

  function toggleFavorite(id) {
    if (state.favorites.has(id)) {
      state.favorites.delete(id);
    } else {
      state.favorites.add(id);
    }
    saveFavorites();
    renderCards();
  }

  function updateFavCount() {
    els.favCount.textContent = String(state.favorites.size);
  }

  /* ------------------------------------------------------------------
   * Detección y uso de Gemini Nano (Chrome Built-in AI)
   * Soporta tanto las APIs globales actuales (LanguageModel, Summarizer,
   * Translator) como el espacio de nombres anterior (window.ai.*).
   * ------------------------------------------------------------------ */
  function getLanguageModelApi() {
    if (typeof self !== "undefined" && "LanguageModel" in self) return self.LanguageModel;
    if (window.ai && window.ai.languageModel) return window.ai.languageModel;
    return null;
  }

  function getSummarizerApi() {
    if (typeof self !== "undefined" && "Summarizer" in self) return self.Summarizer;
    if (window.ai && window.ai.summarizer) return window.ai.summarizer;
    return null;
  }

  function getTranslatorApi() {
    if (typeof self !== "undefined" && "Translator" in self) return self.Translator;
    if (window.ai && window.ai.translator) return window.ai.translator;
    return null;
  }

  function withTimeout(promise, ms, fallbackValue) {
    let timer;
    return Promise.race([
      promise,
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(fallbackValue), ms);
      }),
    ]).finally(() => clearTimeout(timer));
  }

  async function checkAvailability(api, options) {
    if (!api) return "unavailable";
    try {
      if (typeof api.availability === "function") {
        const res = await withTimeout(
          Promise.resolve(api.availability(options)),
          3000,
          "unavailable"
        );
        return res || "unavailable";
      }
      if (typeof api.capabilities === "function") {
        const cap = await withTimeout(
          Promise.resolve(api.capabilities()),
          3000,
          null
        );
        return cap?.available || "unavailable";
      }
    } catch {
      return "unavailable";
    }
    return "unavailable";
  }

  function isUsableAvailability(status) {
    return (
      status === "available" ||
      status === "readily" ||
      status === "downloadable" ||
      status === "after-download" ||
      status === "downloading"
    );
  }

  async function detectGeminiNano() {
    const lmApi = getLanguageModelApi();
    const sumApi = getSummarizerApi();
    const trApi = getTranslatorApi();

    const [lmStatus, sumStatus, trStatus] = await Promise.all([
      checkAvailability(lmApi),
      checkAvailability(sumApi),
      checkAvailability(trApi, {
        sourceLanguage: "en",
        targetLanguage: "es",
      }),
    ]);

    const hasTranslator = isUsableAvailability(trStatus);

    if (isUsableAvailability(lmStatus)) {
      state.aiCapabilities = {
        supported: true,
        mode: "languageModel",
        hasTranslator,
        statusText:
          lmStatus === "available" || lmStatus === "readily"
            ? "Gemini Nano listo (IA local)"
            : "Gemini Nano disponible (descargable)",
      };
    } else if (isUsableAvailability(sumStatus)) {
      state.aiCapabilities = {
        supported: true,
        mode: "summarizer",
        hasTranslator,
        statusText:
          sumStatus === "available" || sumStatus === "readily"
            ? "Gemini Nano Summarizer listo"
            : "Gemini Nano disponible (descargable)",
      };
    } else {
      state.aiCapabilities = {
        supported: false,
        mode: "none",
        hasTranslator: false,
        statusText: "IA local no disponible",
      };
    }

    els.aiStatusText.textContent = state.aiCapabilities.statusText;
    els.aiStatusPill.classList.toggle("is-ready", state.aiCapabilities.supported);

    const dismissed = localStorage.getItem(STORAGE_KEYS.AI_BANNER_DISMISSED) === "1";
    els.aiFallbackBanner.hidden = state.aiCapabilities.supported || dismissed;

    // Re-renderizar tarjetas por si los contenidos cargaron antes que la detección de IA
    if (state.items.length > 0) {
      renderCards();
    }
  }

  async function summarizeWithGeminiNano(item, onProgress) {
    const monitor = (m) => {
      if (m && typeof m.addEventListener === "function") {
        m.addEventListener("downloadprogress", (e) => {
          if (typeof e.loaded === "number") {
            const pct = Math.round(e.loaded * 100);
            onProgress?.(`Descargando modelo local (${pct}%)…`);
          }
        });
      }
    };

    // Opción 1: LanguageModel (ideal porque traduce y redacta en español con enfoque clínico/técnico medio)
    if (state.aiCapabilities.mode === "languageModel") {
      const lmApi = getLanguageModelApi();
      const session = await lmApi.create({
        systemPrompt:
          "Eres un asistente especializado en fisioterapia neurológica en parálisis cerebral, " +
          "atención a personas con grandes necesidades de apoyo, impresión 3D aplicada a ayudas técnicas " +
          "y uso práctico de inteligencia artificial (Claude, ChatGPT, Gemini y agentes). " +
          "Responde siempre en español claro, tono profesional de nivel intermedio y en máximo 4 líneas prácticas.",
        monitor,
      });

      try {
        const prompt =
          `Traduce al español el título y resume de forma práctica este recurso.\n` +
          `Formato:\n` +
          `- Título en español: ...\n` +
          `- Qué aporta y cómo aplicarlo en consulta, centro o trabajo diario (2-3 frases).\n\n` +
          `Categoría: ${item.category}\n` +
          `Título original: ${item.title}\n` +
          `Fuente: ${item.source}\n` +
          `Extracto: ${item.summary}`;

        const result = await session.prompt(prompt);
        return String(result || "").trim();
      } finally {
        if (typeof session.destroy === "function") {
          session.destroy();
        }
      }
    }

    // Opción 2: Summarizer (+ Translator si el artículo está en inglés)
    if (state.aiCapabilities.mode === "summarizer") {
      const sumApi = getSummarizerApi();
      const summarizer = await sumApi.create({
        type: "key-points",
        format: "plain-text",
        length: "short",
        monitor,
      });

      let textOut = "";
      try {
        textOut = await summarizer.summarize(`${item.title}. ${item.summary}`);
      } finally {
        if (typeof summarizer.destroy === "function") {
          summarizer.destroy();
        }
      }

      if (item.language !== "es" && state.aiCapabilities.hasTranslator) {
        const trApi = getTranslatorApi();
        const translator = await trApi.create({
          sourceLanguage: "en",
          targetLanguage: "es",
          monitor,
        });
        try {
          textOut = await translator.translate(textOut);
        } finally {
          if (typeof translator.destroy === "function") {
            translator.destroy();
          }
        }
      }

      return String(textOut || "").trim();
    }

    throw new Error("Gemini Nano no está disponible en este navegador.");
  }

  /* ------------------------------------------------------------------
   * Carga de datos y utilidades de formato
   * ------------------------------------------------------------------ */
  async function loadContent() {
    try {
      const resp = await fetch("data/content.json", { cache: "no-store" });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const data = await resp.json();
      state.items = Array.isArray(data.items) ? data.items : [];
      state.updatedAt = data.updated_at || null;
      updateHeaderTimestamp();
      updateCategoryCounts();
      renderCards();
    } catch (err) {
      console.error("Error cargando data/content.json:", err);
      els.lastUpdatedText.textContent = "Sin conexión con datos";
      els.resultsSummary.textContent = "No se pudo cargar el archivo de contenidos.";
      els.emptyTitle.textContent = "No se pudieron cargar los contenidos";
      els.emptyDescription.textContent =
        "Si abriste index.html directamente desde tu ordenador, pruébalo publicado en GitHub Pages o con un servidor local.";
      els.emptyState.hidden = false;
    }
  }

  function formatDateTimeEs(isoString) {
    if (!isoString) return "Pendiente de actualización";
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return isoString;
    return new Intl.DateTimeFormat("es-ES", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(d);
  }

  function formatDateShortEs(dateStr) {
    if (!dateStr) return "";
    const parts = dateStr.split("-");
    if (parts.length !== 3) return dateStr;
    const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
    if (Number.isNaN(d.getTime())) return dateStr;
    return new Intl.DateTimeFormat("es-ES", {
      day: "numeric",
      month: "short",
      year: "numeric",
    }).format(d);
  }

  function updateHeaderTimestamp() {
    els.lastUpdatedText.textContent = `Actualizado: ${formatDateTimeEs(state.updatedAt)}`;
  }

  function updateCategoryCounts() {
    const counts = {
      Todas: state.items.length,
      "Evidencia en Fisioterapia": 0,
      "Grandes Necesidades de Apoyo": 0,
      "Impresión 3D y Ayudas Técnicas": 0,
      "IA, Agentes y Casos Prácticos": 0,
    };
    for (const item of state.items) {
      if (counts[item.category] !== undefined) {
        counts[item.category] += 1;
      }
    }
    for (const [cat, count] of Object.entries(counts)) {
      const badge = document.querySelector(`[data-count-for="${cat}"]`);
      if (badge) badge.textContent = String(count);
    }
  }

  /* ------------------------------------------------------------------
   * Filtrado y renderizado de tarjetas
   * ------------------------------------------------------------------ */
  function getFilteredItems() {
    const q = state.search.trim().toLowerCase();

    return state.items.filter((item) => {
      if (state.category !== "Todas" && item.category !== state.category) {
        return false;
      }
      if (state.type !== "todos" && item.type !== state.type) {
        return false;
      }
      if (state.lang !== "todos" && item.language !== state.lang) {
        return false;
      }
      if (state.onlyFavorites && !state.favorites.has(item.id)) {
        return false;
      }
      if (q) {
        const haystack = [
          item.title,
          item.title_es,
          item.summary,
          item.summary_es,
          item.source,
          item.authors,
          item.category,
          ...(Array.isArray(item.tags) ? item.tags : []),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }

  function hasActiveFilters() {
    return (
      state.category !== "Todas" ||
      state.search.trim() !== "" ||
      state.type !== "todos" ||
      state.lang !== "todos" ||
      state.onlyFavorites
    );
  }

  function getCategoryBadgeClass(category) {
    if (category === "Evidencia en Fisioterapia") return "badge--cat-fisio";
    if (category === "Grandes Necesidades de Apoyo") return "badge--cat-apoyo";
    if (category === "IA, Agentes y Casos Prácticos") return "badge--cat-ia";
    return "badge--cat-3d";
  }

  function buildTranslateUrl(url) {
    return `https://translate.google.com/translate?sl=auto&tl=es&u=${encodeURIComponent(url)}`;
  }

  function renderCards() {
    const filtered = getFilteredItems();
    els.cardsGrid.innerHTML = "";

    const total = state.items.length;
    const shown = filtered.length;
    els.resultsSummary.textContent =
      shown === total
        ? `Mostrando ${shown} publicaciones y recursos`
        : `Mostrando ${shown} de ${total} publicaciones`;

    els.resetFiltersBtn.hidden = !hasActiveFilters();

    if (shown === 0) {
      els.emptyState.hidden = false;
      if (state.onlyFavorites && state.favorites.size === 0) {
        els.emptyTitle.textContent = "Todavía no tienes favoritos guardados";
        els.emptyDescription.textContent =
          "Pulsa el icono de estrella (★) en cualquier artículo o recurso para guardarlo aquí y consultarlo más tarde.";
      } else {
        els.emptyTitle.textContent = "No hay resultados con estos filtros";
        els.emptyDescription.textContent =
          "Prueba con otra palabra clave, cambia la categoría o restablece los filtros activos.";
      }
      return;
    }

    els.emptyState.hidden = true;
    const fragment = document.createDocumentFragment();

    for (const item of filtered) {
      fragment.appendChild(createCardElement(item));
    }

    els.cardsGrid.appendChild(fragment);
  }

  function createCardElement(item) {
    const article = document.createElement("article");
    article.className = "card";
    article.dataset.id = item.id;

    // Fila superior: badges + botón favorito
    const top = document.createElement("div");
    top.className = "card-top";

    const badges = document.createElement("div");
    badges.className = "card-badges";

    const catBadge = document.createElement("span");
    catBadge.className = `badge ${getCategoryBadgeClass(item.category)}`;
    catBadge.textContent = item.category;
    badges.appendChild(catBadge);

    const typeBadge = document.createElement("span");
    typeBadge.className = `badge badge--type-${item.type || "noticia"}`;
    typeBadge.textContent = TYPE_LABELS[item.type] || "Recurso";
    badges.appendChild(typeBadge);

    const langBadge = document.createElement("span");
    langBadge.className = "badge badge--lang";
    langBadge.textContent = (item.language || "en").toUpperCase();
    badges.appendChild(langBadge);

    const isFav = state.favorites.has(item.id);
    const favBtn = document.createElement("button");
    favBtn.type = "button";
    favBtn.className = "fav-btn";
    favBtn.setAttribute("aria-pressed", String(isFav));
    favBtn.setAttribute(
      "aria-label",
      isFav ? `Quitar "${item.title}" de favoritos` : `Guardar "${item.title}" en favoritos`
    );
    favBtn.title = isFav ? "Quitar de favoritos" : "Guardar en favoritos";
    favBtn.textContent = isFav ? "★" : "☆";
    favBtn.addEventListener("click", () => toggleFavorite(item.id));

    top.appendChild(badges);
    top.appendChild(favBtn);
    article.appendChild(top);

    // Título (prioriza la traducción al español si existe, conservando el original debajo)
    const displayTitle = item.title_es || item.title;
    const h2 = document.createElement("h2");
    h2.className = "card-title";
    const titleLink = document.createElement("a");
    titleLink.href = item.url;
    titleLink.target = "_blank";
    titleLink.rel = "noopener noreferrer";
    titleLink.textContent = displayTitle;
    h2.appendChild(titleLink);
    article.appendChild(h2);

    if (item.title_es && item.title_es !== item.title) {
      const origTitle = document.createElement("p");
      origTitle.className = "card-original-title";
      origTitle.textContent = `Original: ${item.title}`;
      article.appendChild(origTitle);
    }

    // Metadatos (fuente, fecha, autores)
    const meta = document.createElement("div");
    meta.className = "card-meta";

    const sourceSpan = document.createElement("span");
    sourceSpan.textContent = item.source || "Fuente externa";
    meta.appendChild(sourceSpan);

    if (item.date) {
      const dateSpan = document.createElement("time");
      dateSpan.dateTime = item.date;
      dateSpan.textContent = `· ${formatDateShortEs(item.date)}`;
      meta.appendChild(dateSpan);
    }

    if (item.authors) {
      const authSpan = document.createElement("span");
      authSpan.textContent = `· ${item.authors}`;
      meta.appendChild(authSpan);
    }
    article.appendChild(meta);

    // Extracto (en español si está traducido)
    const summary = document.createElement("p");
    summary.className = "card-summary";
    summary.textContent = item.summary_es || item.summary;
    article.appendChild(summary);

    // Etiquetas temáticas
    if (Array.isArray(item.tags) && item.tags.length > 0) {
      const tagsWrap = document.createElement("div");
      tagsWrap.className = "card-tags";
      for (const tag of item.tags) {
        const chip = document.createElement("span");
        chip.className = "tag-chip";
        chip.textContent = `#${tag}`;
        tagsWrap.appendChild(chip);
      }
      article.appendChild(tagsWrap);
    }

    // Contenedor de resumen IA local (si ya se generó o se genera al pulsar)
    const aiBox = document.createElement("div");
    aiBox.className = "ai-summary-box";
    aiBox.setAttribute("aria-live", "polite");
    aiBox.hidden = !state.aiSummaries.has(item.id);
    if (state.aiSummaries.has(item.id)) {
      populateAiSummaryBox(aiBox, state.aiSummaries.get(item.id));
    }
    article.appendChild(aiBox);

    // Acciones inferiores
    const actions = document.createElement("div");
    actions.className = "card-actions";

    const leftActions = document.createElement("div");
    leftActions.className = "card-actions-left";

    const openLink = document.createElement("a");
    openLink.className = "btn-link";
    openLink.href = item.url;
    openLink.target = "_blank";
    openLink.rel = "noopener noreferrer";
    openLink.textContent = "Abrir fuente ↗";
    leftActions.appendChild(openLink);

    if (state.aiCapabilities.supported) {
      const aiBtn = document.createElement("button");
      aiBtn.type = "button";
      aiBtn.className = "btn-ai";
      aiBtn.textContent = state.aiSummaries.has(item.id)
        ? "✨ Resumen IA generado"
        : "✨ Resumir / Traducir (IA local)";

      aiBtn.addEventListener("click", async () => {
        if (state.aiSummaries.has(item.id)) {
          aiBox.hidden = !aiBox.hidden;
          return;
        }
        aiBtn.disabled = true;
        aiBtn.textContent = "✨ Generando resumen…";
        try {
          const text = await summarizeWithGeminiNano(item, (msg) => {
            aiBtn.textContent = `✨ ${msg}`;
          });
          state.aiSummaries.set(item.id, text);
          populateAiSummaryBox(aiBox, text);
          aiBox.hidden = false;
          aiBtn.textContent = "✨ Ocultar / Ver resumen IA";
        } catch (err) {
          console.warn("Gemini Nano error:", err);
          populateAiSummaryBox(
            aiBox,
            "No se pudo generar el resumen local en este momento. Puedes abrir o traducir la fuente original directamente."
          );
          aiBox.hidden = false;
          aiBtn.textContent = "✨ Reintentar IA local";
        } finally {
          aiBtn.disabled = false;
        }
      });

      leftActions.appendChild(aiBtn);
    } else if (item.language !== "es") {
      // Fallback limpio y útil cuando Gemini Nano no está disponible
      const translateLink = document.createElement("a");
      translateLink.className = "btn-translate";
      translateLink.href = buildTranslateUrl(item.url);
      translateLink.target = "_blank";
      translateLink.rel = "noopener noreferrer";
      translateLink.textContent = "🌐 Traducir fuente";
      leftActions.appendChild(translateLink);
    }

    actions.appendChild(leftActions);
    article.appendChild(actions);

    return article;
  }

  function populateAiSummaryBox(box, text) {
    box.innerHTML = "";
    const header = document.createElement("div");
    header.className = "ai-summary-header";
    header.textContent = "✨ Resumen práctico en español · Gemini Nano (local)";
    box.appendChild(header);

    const content = document.createElement("div");
    content.className = "ai-summary-content";
    const paragraphs = String(text)
      .split(/\n+/)
      .map((p) => p.trim())
      .filter(Boolean);

    for (const pText of paragraphs) {
      const p = document.createElement("p");
      p.textContent = pText;
      content.appendChild(p);
    }
    box.appendChild(content);
  }

  /* ------------------------------------------------------------------
   * Eventos de filtros y controles
   * ------------------------------------------------------------------ */
  function bindControls() {
    els.tabButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        state.category = btn.dataset.category || "Todas";
        els.tabButtons.forEach((b) => {
          const active = b === btn;
          b.classList.toggle("is-active", active);
          b.setAttribute("aria-selected", String(active));
        });
        renderCards();
      });
    });

    els.searchInput.addEventListener("input", () => {
      state.search = els.searchInput.value;
      els.clearSearchBtn.hidden = state.search.length === 0;
      renderCards();
    });

    els.clearSearchBtn.addEventListener("click", () => {
      state.search = "";
      els.searchInput.value = "";
      els.clearSearchBtn.hidden = true;
      els.searchInput.focus();
      renderCards();
    });

    els.typeFilter.addEventListener("change", () => {
      state.type = els.typeFilter.value;
      renderCards();
    });

    els.langFilter.addEventListener("change", () => {
      state.lang = els.langFilter.value;
      renderCards();
    });

    els.favoritesToggle.addEventListener("click", () => {
      state.onlyFavorites = !state.onlyFavorites;
      els.favoritesToggle.setAttribute("aria-pressed", String(state.onlyFavorites));
      renderCards();
    });

    const resetAll = () => {
      state.category = "Todas";
      state.search = "";
      state.type = "todos";
      state.lang = "todos";
      state.onlyFavorites = false;

      els.searchInput.value = "";
      els.clearSearchBtn.hidden = true;
      els.typeFilter.value = "todos";
      els.langFilter.value = "todos";
      els.favoritesToggle.setAttribute("aria-pressed", "false");
      els.tabButtons.forEach((b) => {
        const active = b.dataset.category === "Todas";
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-selected", String(active));
      });
      renderCards();
    };

    els.resetFiltersBtn.addEventListener("click", resetAll);
    els.emptyResetBtn.addEventListener("click", resetAll);

    els.aiBannerClose.addEventListener("click", () => {
      els.aiFallbackBanner.hidden = true;
      localStorage.setItem(STORAGE_KEYS.AI_BANNER_DISMISSED, "1");
    });
  }

  /* ------------------------------------------------------------------
   * Inicialización
   * ------------------------------------------------------------------ */
  function init() {
    initTheme();
    loadFavorites();
    bindControls();
    // Cargar contenidos de inmediato sin esperar a la detección de IA local
    loadContent();
    detectGeminiNano();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
