(() => {
  const STORE_KEY = "pbd_web_state_v1";
  let state = { bookmarks: [], notes: {}, likedJokes: [] };
  let activeArticle = null;
  let activeIssue = null;

  const loadState = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
      state.bookmarks = Array.isArray(saved.bookmarks) ? saved.bookmarks : [];
      state.notes = saved.notes || {};
      state.likedJokes = Array.isArray(saved.likedJokes) ? saved.likedJokes : [];
      if (saved.theme) document.documentElement.dataset.theme = saved.theme;
    } catch (_) {}
  };

  const saveState = () => {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        bookmarks: state.bookmarks,
        notes: state.notes,
        likedJokes: state.likedJokes,
        theme: document.documentElement.dataset.theme
      }));
    } catch (_) {}
  };

  loadState();

  const esc = (s) => String(s || "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const toast = (msg) => {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.add("hidden"), 2200);
  };

  const copyText = (text, msg) => {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => toast(msg));
    }
  };

  const getKeyResults = (a) => (a.key_results?.length ? a.key_results : (a.findings || []));
  const appTypeClass = (t) => (t === "biotech_combo" || t === "cross_discipline" || t === "new_tech" ? t : "new_tech");

  const toMarkdown = (a) => [
    `## 🌿 植生前沿精读 | ${a.title_zh}`,
    `**期刊**：${a.journal_abbr}（${a.journal_name}） | **赛道**：${a.track_label} | **发表日期**：${a.pub_date}`,
    "",
    `> **一句话看懂**：${a.one_liner}`,
    "",
    `**🔬 研究背景**：${a.background}`,
    ...(a.research_design ? ["", `**🧭 研究思路**：${a.research_design}`] : []),
    ...(a.methods?.length ? ["", "**🧪 研究方法与技术路线**：", ...a.methods.map((m) => `- ${m}`)] : []),
    ...(getKeyResults(a).length ? ["", "**📊 关键结果与核心数据**：", ...getKeyResults(a).map((r) => `- ${r}`)] : []),
    ...(a.discussion?.length ? ["", "**💬 讨论重点与研究边界**：", ...a.discussion.map((d) => `- ${d}`)] : []),
    "",
    `**🌱 育种与应用前景**：${a.prospect}`,
    ...(a.applications?.length
      ? [
          "",
          "**💡 应用方向与跨界新技术衍生**：",
          ...a.applications.map((x) => `- **${x.badge || "💡 应用方向"}｜${x.title}**：${x.detail}`)
        ]
      : []),
    state.notes[a.id] ? `\n**📝 我的批注**：${state.notes[a.id]}` : "",
    `**原文标题**：*${a.title_en}*`,
    `**原文链接**：${a.url}`,
    ""
  ].filter(Boolean).join("\n");

  const updateTopButtons = () => {
    const isDark = document.documentElement.dataset.theme === "dark";
    document.getElementById("art-theme-toggle").textContent = isDark ? "浅色模式" : "深色模式";
    if (activeArticle) {
      const saved = state.bookmarks.includes(activeArticle.id);
      const saveBtn = document.getElementById("art-save-btn");
      saveBtn.textContent = saved ? "★ 已收藏" : "☆ 收藏";
      saveBtn.className = `btn btn-sm ${saved ? "btn-primary" : "btn-ghost"}`;
    }
  };

  function renderArticle(a, issue) {
    activeArticle = a;
    activeIssue = issue;
    const results = getKeyResults(a);
    const linkedJoke = (issue.jokes || []).find((j) => j.article_id === a.id);

    document.title = `${a.title_zh} · 植生前沿 PlantBiotech Daily`;
    document.getElementById("top-issue-meta").textContent = `第 ${issue.issue_no} 期 · ${issue.date}`;
    const doiTop = document.getElementById("art-doi-top");
    doiTop.href = a.url || "#";

    const sections = [
      { id: "sec-bg", label: "🔬 研究背景与痛点" },
      a.research_design ? { id: "sec-design", label: "🧭 研究思路" } : null,
      a.methods?.length ? { id: "sec-methods", label: "🧪 研究方法与技术路线" } : null,
      results.length ? { id: "sec-results", label: "📊 关键结果与核心数据" } : null,
      a.discussion?.length ? { id: "sec-discussion", label: "💬 讨论重点与研究边界" } : null,
      { id: "sec-prospect", label: "🌱 育种与产业前景" },
      a.applications?.length ? { id: "sec-applications", label: "💡 跨界应用与新技术" } : null,
      linkedJoke ? { id: "sec-joke", label: "🧊 关联科研冷笑话" } : null,
      { id: "sec-source", label: "🔗 原文信息与批注" }
    ].filter(Boolean);

    document.getElementById("outline-nav").innerHTML = sections
      .map((s, idx) => `<button class="outline-link ${idx === 0 ? "active" : ""}" data-jump="${s.id}" type="button">${s.label}</button>`)
      .join("");

    document.getElementById("outline-metrics").innerHTML = (a.metrics || [])
      .map((m) => `<span class="tag-chip">✦ ${esc(m)}</span>`).join("");
    document.getElementById("outline-tags").innerHTML = (a.tags || [])
      .map((t) => `<span class="tag-chip">#${esc(t)}</span>`).join("");

    document.getElementById("outline-siblings").innerHTML = (issue.articles || []).map((item, idx) => `
      <a class="sibling-item ${item.id === a.id ? "active" : ""}" href="./article.html?id=${encodeURIComponent(item.id)}">
        <span class="sibling-meta">${idx === 0 ? "头条" : `次条 ${idx + 1}`} · ${esc(item.journal_abbr)}</span>
        <span class="sibling-title">${esc(item.title_zh)}</span>
      </a>
    `).join("");

    const idxInIssue = (issue.articles || []).findIndex((x) => x.id === a.id);
    const prevArt = idxInIssue > 0 ? issue.articles[idxInIssue - 1] : null;
    const nextArt = idxInIssue >= 0 && idxInIssue < issue.articles.length - 1 ? issue.articles[idxInIssue + 1] : null;

    document.getElementById("article-canvas").innerHTML = `
      <header class="article-hero">
        <div class="chip-wrap" style="margin-bottom:12px;">
          <span class="j-badge ${a.tier === "core" ? "core" : ""}">${esc(a.journal_abbr)}</span>
          <span class="tag-chip">${esc(a.track_label)}</span>
          <span class="tag-chip">第 ${issue.issue_no} 期 · ${esc(a.pub_date)}</span>
          <span class="tag-chip">深度精读约 ${a.read_min || 6} 分钟</span>
        </div>
        <h1>${esc(a.title_zh)}</h1>
        <div class="article-byline">
          <div><strong>机构：</strong>${esc(a.institution)}</div>
          <div><strong>作者：</strong>${esc(a.authors)}</div>
        </div>
        <div class="callout article-callout">
          <strong>📌 一句话看懂：</strong>${esc(a.one_liner)}
        </div>
        <nav class="reader-toc article-mobile-toc" aria-label="快捷导航">
          ${sections.map((s) => `<button class="toc-chip" data-jump="${s.id}" type="button">${s.label}</button>`).join("")}
        </nav>
      </header>

      <article class="article-body">
        <section class="article-sec" id="sec-bg">
          <h2>🔬 研究背景与痛点</h2>
          <p>${esc(a.background)}</p>
        </section>

        ${a.research_design ? `
          <section class="article-sec" id="sec-design">
            <h2>🧭 研究思路</h2>
            <div class="design-box">${esc(a.research_design)}</div>
          </section>
        ` : ""}

        ${a.methods?.length ? `
          <section class="article-sec" id="sec-methods">
            <h2>🧪 研究方法与技术路线</h2>
            <ul class="method-list">
              ${a.methods.map((m, i) => `<li><span class="step-tag">M${i + 1}</span><span>${esc(m)}</span></li>`).join("")}
            </ul>
          </section>
        ` : ""}

        <section class="article-sec" id="sec-results">
          <h2>📊 关键结果与核心数据</h2>
          <ul class="finding-list">
            ${results.map((r, i) => `<li><span class="step-tag step-tag--result">R${i + 1}</span><span>${esc(r)}</span></li>`).join("")}
          </ul>
        </section>

        ${a.discussion?.length ? `
          <section class="article-sec" id="sec-discussion">
            <h2>💬 讨论重点与研究边界</h2>
            <ul class="discussion-list">
              ${a.discussion.map((d) => `<li>${esc(d)}</li>`).join("")}
            </ul>
          </section>
        ` : ""}

        <section class="article-sec" id="sec-prospect">
          <h2>🌱 育种与产业前景</h2>
          <p>${esc(a.prospect)}</p>
        </section>

        ${a.applications?.length ? `
          <section class="article-sec" id="sec-applications">
            <h2>💡 应用方向与跨界新技术衍生</h2>
            <div class="app-cards">
              ${a.applications.map((x) => `
                <div class="app-card app-card--${appTypeClass(x.type)}">
                  <div class="app-card-head">
                    <span class="app-badge app-badge--${appTypeClass(x.type)}">${esc(x.badge)}</span>
                    <h4>${esc(x.title)}</h4>
                  </div>
                  <p>${esc(x.detail)}</p>
                </div>
              `).join("")}
            </div>
          </section>
        ` : ""}

        ${linkedJoke ? `
          <section class="article-sec" id="sec-joke">
            <h2>🧊 本篇关联 · 科研人间清醒</h2>
            <div class="joke-card">
              <div class="chip-wrap" style="justify-content:space-between;">
                <span class="badge-pill">${esc(linkedJoke.category_label)}</span>
                <span class="muted-small">${esc(linkedJoke.mechanism)}</span>
              </div>
              <h3>${esc(linkedJoke.title)}</h3>
              <p>${esc(linkedJoke.body)}</p>
              <div class="joke-punchline"><strong>🧊 冷结：</strong>${esc(linkedJoke.punchline)}</div>
            </div>
          </section>
        ` : ""}

        <section class="article-sec" id="sec-source">
          <h2>🔗 原文信息与个人批注</h2>
          <div class="meta-card" style="margin-top:0;">
            <div><strong>原文标题：</strong><em>${esc(a.title_en)}</em></div>
            <div class="muted-small" style="margin:6px 0 12px;">${esc(a.journal_name)} · 发表日期 ${esc(a.pub_date)} · DOI: ${esc(a.doi)}${a.pmid ? ` · PMID: ${esc(a.pmid)}` : ""}</div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <a class="btn btn-primary" href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">阅读原文 (DOI) ↗</a>
              <button id="art-copy-cite" class="btn btn-ghost" type="button">复制英文题录</button>
              <button id="art-copy-link" class="btn btn-ghost" type="button">复制本精读页链接</button>
            </div>
          </div>

          <div class="note-block">
            <label for="art-note" class="note-label">📝 我的精读批注（自动保存并与首页同步）</label>
            <textarea id="art-note" class="note-area" rows="4" placeholder="记录实验灵感、可迁移基因靶点与组会讨论要点…">${esc(state.notes[a.id] || "")}</textarea>
          </div>
        </section>

        <nav class="article-pager" aria-label="同刊上下篇">
          ${prevArt
            ? `<a class="pager-card" href="./article.html?id=${encodeURIComponent(prevArt.id)}">
                 <span class="muted-small">← 上一篇</span>
                 <strong>[${esc(prevArt.journal_abbr)}] ${esc(prevArt.title_zh)}</strong>
               </a>`
            : `<a class="pager-card" href="./index.html"><span class="muted-small">← 返回</span><strong>植生前沿 · 每日推送首页</strong></a>`}
          ${nextArt
            ? `<a class="pager-card pager-card--next" href="./article.html?id=${encodeURIComponent(nextArt.id)}">
                 <span class="muted-small">下一篇 →</span>
                 <strong>[${esc(nextArt.journal_abbr)}] ${esc(nextArt.title_zh)}</strong>
               </a>`
            : `<a class="pager-card pager-card--next" href="./index.html"><span class="muted-small">本期已读完</span><strong>返回浏览更多期号 →</strong></a>`}
        </nav>
      </article>
    `;

    updateTopButtons();

    document.getElementById("art-note").addEventListener("input", (e) => {
      const v = e.target.value.trim();
      if (v) state.notes[a.id] = v;
      else delete state.notes[a.id];
      saveState();
    });

    document.getElementById("art-copy-cite").addEventListener("click", () => {
      copyText(`${a.authors}. ${a.title_en}. ${a.journal_name} (${a.pub_date}). https://doi.org/${a.doi}`, "已复制英文题录");
    });

    document.getElementById("art-copy-link").addEventListener("click", () => {
      copyText(window.location.href, "已复制本精读页链接");
    });

    // Scroll spy for left outline
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((en) => en.isIntersecting).sort((x, y) => x.boundingClientRect.top - y.boundingClientRect.top);
        if (!visible.length) return;
        const activeId = visible[0].target.id;
        document.querySelectorAll(".outline-link").forEach((b) => {
          b.classList.toggle("active", b.dataset.jump === activeId);
        });
      },
      { rootMargin: "-90px 0px -65% 0px", threshold: 0.01 }
    );
    sections.forEach((s) => {
      const el = document.getElementById(s.id);
      if (el) observer.observe(el);
    });

    // Honor hash jump (e.g. #sec-applications)
    const hash = window.location.hash.replace(/^#/, "");
    if (hash) {
      const target = document.getElementById(hash);
      if (target) requestAnimationFrame(() => target.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
  }

  document.addEventListener("click", (e) => {
    const jump = e.target.closest("[data-jump]");
    if (jump) {
      const target = document.getElementById(jump.dataset.jump);
      if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
  });

  document.getElementById("art-save-btn").addEventListener("click", () => {
    if (!activeArticle) return;
    const id = activeArticle.id;
    const i = state.bookmarks.indexOf(id);
    if (i >= 0) { state.bookmarks.splice(i, 1); toast("已取消收藏"); }
    else { state.bookmarks.push(id); toast("已加入收藏夹 ★"); }
    saveState();
    updateTopButtons();
  });

  document.getElementById("art-copy-btn").addEventListener("click", () => {
    if (activeArticle) copyText(toMarkdown(activeArticle), "已复制完整推文 Markdown");
  });

  document.getElementById("art-theme-toggle").addEventListener("click", () => {
    document.documentElement.dataset.theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    saveState();
    updateTopButtons();
  });

  window.addEventListener("storage", (e) => {
    if (e.key === STORE_KEY) {
      loadState();
      updateTopButtons();
      const noteEl = document.getElementById("art-note");
      if (noteEl && activeArticle && document.activeElement !== noteEl) {
        noteEl.value = state.notes[activeArticle.id] || "";
      }
    }
  });

  const params = new URLSearchParams(window.location.search);
  const requestedId = params.get("id");

  fetch("./data/issues.json")
    .then((r) => r.json())
    .then((data) => {
      const issues = data.issues || [];
      let foundArt = null;
      let foundIssue = null;
      for (const issue of issues) {
        for (const art of issue.articles || []) {
          if (art.id === requestedId) {
            foundArt = art;
            foundIssue = issue;
            break;
          }
        }
        if (foundArt) break;
      }
      if (!foundArt && issues[0]?.articles?.[0]) {
        foundIssue = issues[0];
        foundArt = issues[0].articles[0];
      }
      if (!foundArt) {
        document.getElementById("article-canvas").innerHTML = `<div style="padding:32px;">未找到指定推文，请<a href="./index.html">返回首页</a>浏览。</div>`;
        return;
      }
      renderArticle(foundArt, foundIssue);
    })
    .catch((err) => {
      document.getElementById("article-canvas").innerHTML = `<div style="padding:32px;">数据加载失败：${esc(err.message)}</div>`;
    });
})();
