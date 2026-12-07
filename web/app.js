(() => {
  const STORE_KEY = "pbd_web_state_v1";
  let issues = [];
  let allArticles = [];
  let allJokes = [];
  let state = {
    tab: "feed",
    issueNo: null,
    bookmarks: [],
    notes: {},
    likedJokes: [],
    expanded: [],
    jokeCat: "all",
    tier: "all",
    track: "all",
    journal: "all",
    q: "",
    activeId: null
  };

  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
    if (Array.isArray(saved.bookmarks)) state.bookmarks = saved.bookmarks;
    if (saved.notes) state.notes = saved.notes;
    if (Array.isArray(saved.likedJokes)) state.likedJokes = saved.likedJokes;
    if (saved.theme) document.documentElement.dataset.theme = saved.theme;
  } catch (_) {}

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

  const toMarkdown = (a, prefix) => [
    `## ${prefix} | ${a.title_zh}`,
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

  const appTypeClass = (t) => (t === "biotech_combo" || t === "cross_discipline" || t === "new_tech" ? t : "new_tech");

  const deepReadInlineHtml = (a, showBgAndProspect = false) => {
    const results = getKeyResults(a);
    return `
      <div class="deep-panel">
        ${showBgAndProspect && a.background ? `
          <div class="deep-sec">
            <div class="deep-sec-title">🔬 研究背景与痛点</div>
            <p class="deep-para">${esc(a.background)}</p>
          </div>` : ""}
        ${a.research_design ? `
          <div class="deep-sec deep-sec--design">
            <div class="deep-sec-title">🧭 研究思路</div>
            <p class="deep-para">${esc(a.research_design)}</p>
          </div>` : ""}
        ${a.methods?.length ? `
          <div class="deep-sec">
            <div class="deep-sec-title">🧪 研究方法与技术路线</div>
            <ul class="deep-list deep-list--method">
              ${a.methods.map((m, i) => `<li><span class="step-tag">M${i + 1}</span><span>${esc(m)}</span></li>`).join("")}
            </ul>
          </div>` : ""}
        ${results.length ? `
          <div class="deep-sec">
            <div class="deep-sec-title">📊 关键结果与核心数据</div>
            <ul class="deep-list deep-list--result">
              ${results.map((r, i) => `<li><span class="step-tag step-tag--result">R${i + 1}</span><span>${esc(r)}</span></li>`).join("")}
            </ul>
          </div>` : ""}
        ${a.discussion?.length ? `
          <div class="deep-sec deep-sec--discuss">
            <div class="deep-sec-title">💬 讨论重点与研究边界</div>
            <ul class="deep-list deep-list--discuss">
              ${a.discussion.map((d) => `<li>${esc(d)}</li>`).join("")}
            </ul>
          </div>` : ""}
        ${showBgAndProspect && a.prospect ? `
          <div class="deep-sec">
            <div class="deep-sec-title">🌱 育种与产业前景</div>
            <p class="deep-para">${esc(a.prospect)}</p>
          </div>` : ""}
      </div>
    `;
  };

  const subCompactDigestHtml = (a) => {
    const results = getKeyResults(a);
    const rows = [
      a.research_design ? { tag: "🧭 研究思路", cls: "digest-tag--design", text: a.research_design } : null,
      a.methods?.length ? { tag: "🧪 研究方法", cls: "digest-tag--method", text: a.methods.join("；") } : null,
      results.length ? { tag: "📊 关键结果", cls: "digest-tag--result", text: results[0] + (results[1] ? " " + results[1] : "") } : null,
      a.discussion?.length ? { tag: "💬 讨论重点", cls: "digest-tag--discuss", text: a.discussion[0] } : null
    ].filter(Boolean);
    if (!rows.length) return "";
    return `
      <div class="sub-digest">
        ${rows.map((r) => `
          <div class="sub-digest-row">
            <span class="digest-tag ${r.cls}">${r.tag}</span>
            <span class="sub-digest-text">${esc(r.text)}</span>
          </div>
        `).join("")}
      </div>
    `;
  };

  const leadAppsHtml = (a) => {
    if (!a.applications?.length) return "";
    return `
      <div class="app-preview" data-open-apps="${esc(a.id)}">
        <div class="app-preview-head">
          <strong>💡 应用方向与跨界新技术衍生</strong>
          <span class="muted-small">弹窗精读 ↗</span>
        </div>
        <ul class="app-preview-list">
          ${a.applications.map((x) => `
            <li>
              <span class="app-badge app-badge--${appTypeClass(x.type)}">${esc(x.badge)}</span>
              <div class="app-preview-copy">
                <strong>${esc(x.title)}</strong>
                <span>${esc(x.detail)}</span>
              </div>
            </li>
          `).join("")}
        </ul>
      </div>
    `;
  };

  const subAppsHtml = (a, expanded = false) => {
    if (!a.applications?.length) return "";
    if (expanded) {
      return `
        <div class="app-preview" data-open-apps="${esc(a.id)}">
          <div class="app-preview-head">
            <strong>💡 应用方向与跨界新技术衍生</strong>
            <span class="muted-small">弹窗精读 ↗</span>
          </div>
          <ul class="app-preview-list">
            ${a.applications.map((x) => `
              <li>
                <span class="app-badge app-badge--${appTypeClass(x.type)}">${esc(x.badge)}</span>
                <div class="app-preview-copy">
                  <strong>${esc(x.title)}</strong>
                  <span style="-webkit-line-clamp:unset;display:block;">${esc(x.detail)}</span>
                </div>
              </li>
            `).join("")}
          </ul>
        </div>
      `;
    }
    return `
      <div class="sub-apps" data-open-apps="${esc(a.id)}">
        <div class="sub-apps-head">
          <span>💡 跨界应用与新技术衍生</span>
          <span class="muted-small">查看细则 →</span>
        </div>
        <ul class="sub-apps-list">
          ${a.applications.map((x) => `
            <li>
              <span class="app-badge app-badge--${appTypeClass(x.type)}">${esc(x.badge)}</span>
              <span class="sub-app-title">${esc(x.title)}</span>
            </li>
          `).join("")}
        </ul>
      </div>
    `;
  };

  const modalAppsHtml = (a) => {
    if (!a.applications?.length) return "";
    return `
      <h3 id="modal-applications">💡 应用方向与跨界新技术衍生</h3>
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
    `;
  };

  const jokeCardHtml = (j) => {
    const liked = state.likedJokes.includes(j.id);
    return `
      <article class="joke-card">
        <div class="chip-wrap" style="justify-content:space-between;">
          <span class="badge-pill">${esc(j.category_label)} · 第 ${j.issue_no} 期</span>
          <span class="muted-small">${esc(j.mechanism)}</span>
        </div>
        <h3>${esc(j.title)}</h3>
        <p>${esc(j.body)}</p>
        <div class="joke-punchline"><strong>🧊 冷结：</strong>${esc(j.punchline)}</div>
        <div class="joke-foot">
          <button class="btn btn-ghost" style="padding:4px 10px;" data-open="${esc(j.article_id)}" type="button">🔬 追溯原论文</button>
          <div style="display:flex;gap:6px;">
            <button class="btn ${liked ? "btn-primary" : "btn-ghost"}" style="padding:4px 10px;" data-laugh="${esc(j.id)}" type="button">${liked ? "😂 已笑裂" : "😂 笑裂了"}</button>
            <button class="btn btn-ghost" style="padding:4px 10px;" data-copy-joke="${esc(j.id)}" type="button">复制段子</button>
          </div>
        </div>
      </article>
    `;
  };

  const getActiveIssue = () => issues.find((i) => i.issue_no === state.issueNo) || issues[0];

  function renderNav() {
    document.querySelectorAll(".tab").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === state.tab);
    });
    ["feed", "jokes", "archive", "saved"].forEach((t) => {
      document.getElementById("panel-" + t).classList.toggle("hidden", state.tab !== t);
    });
    document.getElementById("saved-count").textContent = state.bookmarks.length ? `(${state.bookmarks.length})` : "";
    document.getElementById("nav-stats").textContent = `共 ${issues.length} 期 · ${allArticles.length} 篇顶刊 · ${allJokes.length} 条冷笑话`;
    const isDark = document.documentElement.dataset.theme === "dark";
    document.getElementById("theme-toggle").textContent = isDark ? "浅色模式" : "深色模式";
  }

  function renderFeed() {
    const issue = getActiveIssue();
    if (!issue) return;

    document.getElementById("issue-switcher").innerHTML = issues.map((i) =>
      `<button class="pill ${i.issue_no === issue.issue_no ? "active" : ""}" data-issue="${i.issue_no}" type="button">第 ${i.issue_no} 期 · ${esc(i.date)}</button>`
    ).join("");
    document.getElementById("issue-date-meta").textContent = `推送日期 ${issue.date} · 本期 ${issue.articles.length} 篇深度精读`;

    const lead = issue.articles[0];
    const subs = issue.articles.slice(1);
    const leadSaved = state.bookmarks.includes(lead.id);

    const leadHtml = `
      <div class="lead-hero" data-open="${lead.id}">
        <div class="chip-wrap">
          <span class="j-badge ${lead.tier === "core" ? "core" : ""}">${esc(lead.journal_abbr)}</span>
          <span class="tag-chip">今日头条 · ${esc(lead.track_label)}</span>
        </div>
        <h2>${esc(lead.title_zh)}</h2>
        <div class="muted-small">${esc(lead.institution)} · ${esc(lead.pub_date)} · 深度精读约 ${lead.read_min || 6} 分钟</div>
      </div>
      <div class="lead-body">
        <p class="one-liner"><strong>📌 一句话看懂：</strong>${esc(lead.one_liner)}</p>
        <div class="chip-wrap">${(lead.metrics || []).map((m) => `<span class="tag-chip">✦ ${esc(m)}</span>`).join("")}</div>
        ${deepReadInlineHtml(lead, false)}
        ${leadAppsHtml(lead)}
        <div class="lead-foot">
          <span class="muted-small">DOI: ${esc(lead.doi)}</span>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-ghost" data-save="${lead.id}" type="button">${leadSaved ? "★ 已收藏" : "☆ 收藏"}</button>
            <button class="btn btn-primary" data-open="${lead.id}" type="button">沉浸精读全文 ↗</button>
          </div>
        </div>
      </div>
    `;

    const subsHtml = subs.map((a, idx) => {
      const isExpanded = state.expanded.includes(a.id);
      const isSaved = state.bookmarks.includes(a.id);
      return `
      <article class="sub-item ${isExpanded ? "sub-item--expanded" : ""}">
        <div class="sub-item-main">
          <div class="sub-item-top" data-open="${a.id}">
            <div style="min-width:0;flex:1;">
              <div class="chip-wrap">
                <span class="muted-small">次条 ${idx + 2}</span>
                <span class="j-badge ${a.tier === "core" ? "core" : ""}">${esc(a.journal_abbr)}</span>
                <span class="muted-small">${esc(a.track_label)} · 约 ${a.read_min || 5} 分钟</span>
              </div>
              <h3>${esc(a.title_zh)}</h3>
              <p>${esc(a.one_liner)}</p>
              <div class="muted-small">${esc(a.pub_date)} · ${esc((a.metrics || []).slice(0, 3).join(" / "))}</div>
            </div>
            <div class="mini-thumb">
              <strong>${esc(a.journal_abbr === "Nature Plants" ? "NP" : a.journal_abbr === "Molecular Plant" ? "MP" : a.journal_abbr === "The Plant Cell" ? "PC" : a.journal_abbr === "New Phytologist" ? "NPh" : a.journal_abbr === "Plant Physiology" ? "PP" : a.journal_abbr)}</strong>
              <span>${a.tier === "core" ? "核心主刊" : "植物顶刊"}</span>
            </div>
          </div>
          ${isExpanded ? deepReadInlineHtml(a, true) : subCompactDigestHtml(a)}
          ${subAppsHtml(a, isExpanded)}
          <div class="sub-item-foot">
            <span class="muted-small">DOI: ${esc(a.doi)}</span>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <button class="btn btn-ghost btn-sm" data-toggle-expand="${a.id}" type="button">${isExpanded ? "收起详情 ▴" : "原地展开全篇 ▾"}</button>
              <button class="btn btn-ghost btn-sm" data-save="${a.id}" type="button">${isSaved ? "★ 已收藏" : "☆ 收藏"}</button>
              <button class="btn btn-primary btn-sm" data-open="${a.id}" type="button">沉浸精读 ↗</button>
            </div>
          </div>
        </div>
      </article>
      `;
    }).join("");

    document.getElementById("wechat-card").innerHTML = leadHtml + subsHtml;

    const issueJokes = (issue.jokes || []).map((j) => ({ ...j, issue_no: issue.issue_no }));
    document.getElementById("feed-jokes").innerHTML = `
      <div class="side-head">
        <h2>🧊 文末彩蛋 · 科研人间清醒（本期 ${issueJokes.length} 条冷笑话）</h2>
        <button class="btn btn-ghost" style="padding:4px 10px;" data-goto-jokes="1" type="button">全部 ${allJokes.length} 条 →</button>
      </div>
      ${issueJokes.map(jokeCardHtml).join("")}
    `;

    document.getElementById("side-issue-no").textContent = `No.${issue.issue_no}`;
    document.getElementById("side-theme").textContent = issue.theme;
    document.getElementById("side-journals").innerHTML = [...new Set(issue.articles.map((a) => a.journal_abbr))]
      .map((j) => `<span class="tag-chip">${esc(j)}</span>`).join("");
    document.getElementById("side-tags").innerHTML = [...new Set(issue.articles.flatMap((a) => a.tags || []))].slice(0, 10)
      .map((t) => `<span class="tag-chip">#${esc(t)}</span>`).join("");
  }

  function renderJokesTab() {
    const cats = [
      { id: "all", label: `全部 (${allJokes.length})` },
      { id: "love", label: "💘 爱情篇" },
      { id: "life", label: "🧭 人生篇" },
      { id: "daily", label: "☕ 生活篇" }
    ];
    document.getElementById("joke-cat-bar").innerHTML = cats.map((c) =>
      `<button class="pill ${state.jokeCat === c.id ? "active" : ""}" data-jcat="${c.id}" type="button">${esc(c.label)}</button>`
    ).join("");
    const list = state.jokeCat === "all" ? allJokes : allJokes.filter((j) => j.category === state.jokeCat);
    document.getElementById("jokes-archive-grid").innerHTML = list.map(jokeCardHtml).join("");
  }

  function renderArchive() {
    const journals = ["all", ...new Set(allArticles.map((a) => a.journal_abbr))];
    document.getElementById("journal-filter-pills").innerHTML = journals.map((j) =>
      `<button class="pill ${state.journal === j ? "active" : ""}" data-jfilter="${esc(j)}" type="button">${j === "all" ? "全部期刊" : esc(j)}</button>`
    ).join("");

    const q = state.q.trim().toLowerCase();
    const list = allArticles.filter((a) => {
      if (state.tier !== "all" && a.tier !== state.tier) return false;
      if (state.track !== "all" && a.track_id !== state.track) return false;
      if (state.journal !== "all" && a.journal_abbr !== state.journal) return false;
      if (q) {
        const hay = [
          a.title_zh,
          a.title_en,
          a.one_liner,
          a.background,
          a.research_design,
          ...(a.methods || []),
          ...getKeyResults(a),
          ...(a.discussion || []),
          a.journal_abbr,
          a.doi,
          ...(a.tags || []),
          ...(a.applications || []).flatMap((x) => [x.title, x.detail])
        ].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => b.pub_date.localeCompare(a.pub_date));

    document.getElementById("archive-count").textContent = `共匹配 ${list.length} / ${allArticles.length} 篇论文`;
    document.getElementById("archive-grid").innerHTML = list.map((a) => `
      <article class="archive-card" data-open="${a.id}">
        <div>
          <div class="chip-wrap" style="justify-content:space-between;">
            <span class="j-badge ${a.tier === "core" ? "core" : ""}">${esc(a.journal_abbr)}</span>
            <span class="mono-muted">${esc(a.pub_date)}</span>
          </div>
          <h3>${esc(a.title_zh)}</h3>
          <p>${esc(a.one_liner)}</p>
          ${a.research_design ? `<div class="archive-app-hint">🧭 ${esc(a.research_design)}</div>` : ""}
          ${a.applications?.length ? `<div class="archive-app-hint">💡 ${esc(a.applications[0].title)}</div>` : ""}
        </div>
        <div class="muted-small">第 ${a.issue_no} 期 · ${esc(a.track_label)} · 约 ${a.read_min || 5} 分钟</div>
      </article>
    `).join("");
  }

  function renderSaved() {
    const saved = allArticles.filter((a) => state.bookmarks.includes(a.id));
    document.getElementById("saved-badge").textContent = `${saved.length} 篇`;
    document.getElementById("saved-list").innerHTML = saved.length
      ? saved.map((a) => `
          <div class="saved-row">
            <div style="display:flex;justify-content:space-between;gap:8px;">
              <strong style="cursor:pointer;" data-open="${a.id}">[${esc(a.journal_abbr)}] ${esc(a.title_zh)}</strong>
              <button class="btn btn-ghost" style="padding:2px 8px;" data-save="${a.id}" type="button">移除</button>
            </div>
            ${state.notes[a.id] ? `<div class="muted-small" style="margin-top:6px;">📝 ${esc(state.notes[a.id])}</div>` : ""}
          </div>`).join("")
      : `<p class="side-desc">暂未收藏论文。点击任意文章中的「☆ 收藏」即可保存到这里。</p>`;

    const issue = getActiveIssue();
    const exportList = saved.length ? saved : (issue?.articles || []);
    const title = saved.length ? `# 植生前沿 · 我的收藏合集` : `# 植生前沿 · 第 ${issue?.issue_no} 期推文`;
    const jokesMd = !saved.length && issue?.jokes?.length
      ? "\n---\n\n## 🧊 文末彩蛋 · 科研人间清醒（冷笑话 3 则）\n\n" +
        issue.jokes.map((j, i) => `### ${i + 1}. ${j.category_label} | ${j.title}\n*关联机理：${j.mechanism}*\n\n${j.body}\n\n> **一句话冷结**：${j.punchline}\n`).join("\n")
      : "";
    document.getElementById("md-output").value =
      `${title}\n\n---\n\n` + exportList.map((a, idx) => toMarkdown(a, idx === 0 ? "🔥 头条" : `📌 精选 ${idx + 1}`)).join("\n---\n\n") + jokesMd;
  }

  function openModal(id, scrollToApps = false) {
    const a = allArticles.find((x) => x.id === id);
    if (!a) return;
    state.activeId = id;
    const results = getKeyResults(a);
    document.getElementById("modal-badges").innerHTML = `
      <span class="j-badge ${a.tier === "core" ? "core" : ""}">${esc(a.journal_abbr)}</span>
      <span class="muted-small">${esc(a.track_label)} · ${esc(a.pub_date)} · 约 ${a.read_min || 5} 分钟</span>
    `;
    document.getElementById("modal-save-btn").textContent = state.bookmarks.includes(id) ? "★ 已收藏" : "☆ 收藏";
    const modalBody = document.getElementById("modal-body");
    modalBody.innerHTML = `
      <h2 id="reader-title">${esc(a.title_zh)}</h2>
      <div class="muted-small">${esc(a.institution)} · ${esc(a.authors)}</div>
      <div class="callout"><strong>📌 一句话看懂：</strong>${esc(a.one_liner)}</div>
      <nav class="reader-toc" aria-label="章节导航">
        <button class="toc-chip" data-jump="sec-bg" type="button">🔬 背景</button>
        ${a.research_design ? `<button class="toc-chip" data-jump="sec-design" type="button">🧭 思路</button>` : ""}
        ${a.methods?.length ? `<button class="toc-chip" data-jump="sec-methods" type="button">🧪 方法</button>` : ""}
        ${results.length ? `<button class="toc-chip" data-jump="sec-results" type="button">📊 关键结果</button>` : ""}
        ${a.discussion?.length ? `<button class="toc-chip" data-jump="sec-discussion" type="button">💬 讨论重点</button>` : ""}
        <button class="toc-chip" data-jump="sec-prospect" type="button">🌱 前景</button>
        ${a.applications?.length ? `<button class="toc-chip" data-jump="modal-applications" type="button">💡 跨界应用</button>` : ""}
      </nav>
      <h3 id="sec-bg">🔬 研究背景与痛点</h3>
      <p>${esc(a.background)}</p>
      ${a.research_design ? `
        <h3 id="sec-design">🧭 研究思路</h3>
        <div class="design-box">${esc(a.research_design)}</div>
      ` : ""}
      ${a.methods?.length ? `
        <h3 id="sec-methods">🧪 研究方法与技术路线</h3>
        <ul class="method-list">${a.methods.map((m, i) => `<li><span class="step-tag">M${i + 1}</span><span>${esc(m)}</span></li>`).join("")}</ul>
      ` : ""}
      <h3 id="sec-results">📊 关键结果与核心数据</h3>
      <ul class="finding-list">${results.map((r, i) => `<li><span class="step-tag step-tag--result">R${i + 1}</span><span>${esc(r)}</span></li>`).join("")}</ul>
      ${a.discussion?.length ? `
        <h3 id="sec-discussion">💬 讨论重点与研究边界</h3>
        <ul class="discussion-list">${a.discussion.map((d) => `<li>${esc(d)}</li>`).join("")}</ul>
      ` : ""}
      <h3 id="sec-prospect">🌱 育种与产业前景</h3>
      <p>${esc(a.prospect)}</p>
      ${modalAppsHtml(a)}
      <div class="meta-card">
        <div><strong>原文：</strong><em>${esc(a.title_en)}</em></div>
        <div class="muted-small" style="margin:6px 0 10px;">${esc(a.journal_name)} · DOI: ${esc(a.doi)}</div>
        <a class="btn btn-primary" href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">阅读原文 (DOI) ↗</a>
      </div>
      <h3>📝 我的精读批注</h3>
      <textarea id="modal-note" class="note-area" rows="3" placeholder="记录实验灵感与组会讨论要点…">${esc(state.notes[id] || "")}</textarea>
    `;
    document.getElementById("modal-note").addEventListener("input", (e) => {
      const v = e.target.value.trim();
      if (v) state.notes[id] = v; else delete state.notes[id];
      saveState();
    });
    document.getElementById("modal-backdrop").classList.remove("hidden");
    modalBody.scrollTop = 0;
    if (scrollToApps) {
      const target = document.getElementById("modal-applications");
      if (target) requestAnimationFrame(() => target.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
  }

  function closeModal() {
    document.getElementById("modal-backdrop").classList.add("hidden");
    state.activeId = null;
  }

  function toggleBookmark(id) {
    const i = state.bookmarks.indexOf(id);
    if (i >= 0) { state.bookmarks.splice(i, 1); toast("已取消收藏"); }
    else { state.bookmarks.push(id); toast("已加入收藏夹 ★"); }
    saveState();
    renderNav();
    renderFeed();
    if (state.tab === "saved") renderSaved();
    if (state.activeId === id) {
      document.getElementById("modal-save-btn").textContent = state.bookmarks.includes(id) ? "★ 已收藏" : "☆ 收藏";
    }
  }

  document.addEventListener("click", (e) => {
    const tab = e.target.closest(".tab");
    if (tab) {
      state.tab = tab.dataset.tab;
      renderNav();
      if (state.tab === "feed") renderFeed();
      if (state.tab === "jokes") renderJokesTab();
      if (state.tab === "archive") renderArchive();
      if (state.tab === "saved") renderSaved();
      return;
    }
    if (e.target.closest("[data-goto-jokes]")) {
      state.tab = "jokes";
      renderNav();
      renderJokesTab();
      return;
    }
    const jcat = e.target.closest("[data-jcat]");
    if (jcat) { state.jokeCat = jcat.dataset.jcat; renderJokesTab(); return; }
    const laugh = e.target.closest("[data-laugh]");
    if (laugh) {
      const id = laugh.dataset.laugh;
      const idx = state.likedJokes.indexOf(id);
      if (idx >= 0) { state.likedJokes.splice(idx, 1); toast("已取消笑裂标记"); }
      else { state.likedJokes.push(id); toast("😂 笑裂了 +1！"); }
      saveState();
      if (state.tab === "feed") renderFeed();
      if (state.tab === "jokes") renderJokesTab();
      return;
    }
    const cj = e.target.closest("[data-copy-joke]");
    if (cj) {
      const j = allJokes.find((x) => x.id === cj.dataset.copyJoke);
      if (j) copyText(`${j.category_label}｜${j.title}\n（${j.mechanism}）\n\n${j.body}\n\n🧊 冷结：${j.punchline}`, "已复制冷笑话！");
      return;
    }
    const jumpBtn = e.target.closest("[data-jump]");
    if (jumpBtn) {
      const target = document.getElementById(jumpBtn.dataset.jump);
      if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    const toggleBtn = e.target.closest("[data-toggle-expand]");
    if (toggleBtn) {
      e.stopPropagation();
      const id = toggleBtn.dataset.toggleExpand;
      const idx = state.expanded.indexOf(id);
      if (idx >= 0) state.expanded.splice(idx, 1);
      else state.expanded.push(id);
      renderFeed();
      return;
    }
    const issueBtn = e.target.closest("[data-issue]");
    if (issueBtn) { state.issueNo = Number(issueBtn.dataset.issue); renderFeed(); return; }
    const saveBtn = e.target.closest("[data-save]");
    if (saveBtn) { e.stopPropagation(); toggleBookmark(saveBtn.dataset.save); return; }
    const openAppsEl = e.target.closest("[data-open-apps]");
    if (openAppsEl) { e.stopPropagation(); openModal(openAppsEl.dataset.openApps, true); return; }
    const openEl = e.target.closest("[data-open]");
    if (openEl) { openModal(openEl.dataset.open); return; }
    const jf = e.target.closest("[data-jfilter]");
    if (jf) { state.journal = jf.dataset.jfilter; renderArchive(); return; }
    if (e.target.id === "modal-backdrop") closeModal();
  });

  document.getElementById("theme-toggle").addEventListener("click", () => {
    document.documentElement.dataset.theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    saveState();
    renderNav();
  });
  document.getElementById("export-issue-btn").addEventListener("click", () => {
    state.tab = "saved";
    renderNav();
    renderSaved();
  });
  document.getElementById("search-box").addEventListener("input", (e) => { state.q = e.target.value; renderArchive(); });
  document.getElementById("tier-select").addEventListener("change", (e) => { state.tier = e.target.value; renderArchive(); });
  document.getElementById("track-select").addEventListener("change", (e) => { state.track = e.target.value; renderArchive(); });
  document.getElementById("clear-filter").addEventListener("click", () => {
    state.q = ""; state.tier = "all"; state.track = "all"; state.journal = "all";
    document.getElementById("search-box").value = "";
    document.getElementById("tier-select").value = "all";
    document.getElementById("track-select").value = "all";
    renderArchive();
  });
  document.getElementById("copy-md-btn").addEventListener("click", () => {
    copyText(document.getElementById("md-output").value, "已复制公众号 Markdown 推文");
  });
  document.getElementById("modal-close-btn").addEventListener("click", closeModal);
  document.getElementById("modal-save-btn").addEventListener("click", () => { if (state.activeId) toggleBookmark(state.activeId); });
  document.getElementById("modal-copy-btn").addEventListener("click", () => {
    const a = allArticles.find((x) => x.id === state.activeId);
    if (a) copyText(toMarkdown(a, "🌿 植生前沿精读"), "已复制单篇推文 Markdown");
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); });

  fetch("./data/issues.json")
    .then((r) => r.json())
    .then((data) => {
      issues = data.issues || [];
      allArticles = issues.flatMap((i) => i.articles.map((a) => ({ ...a, issue_no: i.issue_no })));
      allJokes = issues.flatMap((i) => (i.jokes || []).map((j) => ({ ...j, issue_no: i.issue_no })));
      state.issueNo = issues[0]?.issue_no || null;
      renderNav();
      renderFeed();
    })
    .catch((err) => {
      document.getElementById("wechat-card").innerHTML = `<div style="padding:24px;">数据加载失败：${esc(err.message)}（请通过 HTTP 服务器访问，例如 python3 -m http.server）</div>`;
    });
})();
