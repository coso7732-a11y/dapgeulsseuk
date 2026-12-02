/* 답글쓱 화면 동작: 버튼, 입력, 결과 표시를 연결합니다. 계산은 logic.js 가 합니다. */
(function () {
  "use strict";
  const L = window.Logic;
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => [...document.querySelectorAll(sel)];

  // 사용자가 넣은 글을 화면에 넣을 때 HTML로 해석되지 않게 바꿉니다.
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // 브라우저 저장 (실패해도 화면은 그대로 동작)
  const store = {
    get(key, fallback) {
      try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
    },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 무시 */ } },
  };

  function toast(text) {
    const t = $("#toast");
    t.textContent = text;
    t.classList.add("show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => t.classList.remove("show"), 1800);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text; document.body.appendChild(ta); ta.select();
      document.execCommand("copy"); ta.remove();
    }
  }

  async function postJSON(url, body) {
    const res = await fetch(url, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({ error: "서버 응답을 읽지 못했어요." }));
    if (!res.ok) throw Object.assign(new Error(data.error || "요청이 실패했어요."), { data });
    return data;
  }

  /* ---------------- 탭 이동 ---------------- */
  function showView(name) {
    $$(".tab").forEach((b) => b.classList.toggle("active", b.dataset.view === name));
    $$(".view").forEach((v) => v.classList.toggle("active", v.id === "view-" + name));
    window.scrollTo(0, 0);
    if (name === "home") renderHome();
  }
  $$(".tab").forEach((b) => b.addEventListener("click", () => showView(b.dataset.view)));
  $$("[data-goto]").forEach((b) => b.addEventListener("click", () => showView(b.dataset.goto)));

  /* ---------------- ③ 내 쇼핑몰 설정 (1-1) ---------------- */
  const SETTINGS_KEY = "dapgeul.settings";
  const FIELDS = ["storeName", "customerCall", "exchangePolicy", "shippingPolicy", "contactChannel", "closing", "bannedWords"];
  let settings = store.get(SETTINGS_KEY, { tone: "친근한" });

  function selectChip(container, tone) {
    container.querySelectorAll(".chip").forEach((c) => c.classList.toggle("active", c.dataset.tone === tone));
  }

  function fillSettingsForm() {
    const form = $("#settings-form");
    FIELDS.forEach((f) => { form.elements[f].value = settings[f] || ""; });
    selectChip($("#s-tone"), settings.tone || "친근한");
    renderPreview();
  }

  function readSettingsForm() {
    const form = $("#settings-form");
    const s = { tone: $("#s-tone .chip.active")?.dataset.tone || "친근한" };
    FIELDS.forEach((f) => { s[f] = form.elements[f].value.trim(); });
    return s;
  }

  function endDot(t) { return t && !/[.!?]$/.test(t) ? t + "." : t; }

  function renderPreview() {
    const s = readSettingsForm();
    const b = (v, ph) => v ? esc(v) : `<b>[${ph}]</b>`;
    $("#s-preview").innerHTML =
      `${b(s.customerCall, "고객 호칭")}, 사이즈가 맞지 않아 불편을 드려 죄송합니다. ` +
      `교환·환불은 ${s.exchangePolicy ? esc(endDot(s.exchangePolicy)) : "<b>[교환·환불 안내]</b>"} ` +
      `문의는 ${b(s.contactChannel, "문의 채널")}로 남겨 주세요. ${b(s.closing, "마지막 인사말")}`;
  }

  $("#s-tone").addEventListener("click", (e) => {
    const chip = e.target.closest(".chip"); if (!chip) return;
    selectChip($("#s-tone"), chip.dataset.tone);
  });
  $("#settings-form").addEventListener("input", renderPreview);
  $("#settings-form").addEventListener("submit", (e) => {
    e.preventDefault();
    settings = readSettingsForm();
    store.set(SETTINGS_KEY, settings);
    const msg = $("#settings-msg");
    msg.className = "msg ok";
    msg.textContent = "저장했어요. 이 브라우저에 남아 있어요.";
    toast("설정을 저장했어요");
    replyViews.forEach((v) => v.render());
  });

  /* ---------------- ① 리뷰 답글 / 문의 답글 (파일로 한 번에 넣기) ---------------- */
  // 두 화면은 모양이 같고, 아래 설정값만 다릅니다.
  const REPLY_CONFIG = {
    review: {
      title: "리뷰 답글, 쓱 대신 써드려요",
      sub: "리뷰 파일을 올리고 리뷰를 고르면 쇼핑몰 말투에 맞는 답글 초안을 만들어 드려요. 마지막 확인은 사장님이 해요.",
      fileTitle: "리뷰 파일 넣기",
      columns: L.REQUIRED_COLUMNS,
      textCol: "리뷰내용",
      sampleUrl: "/data/sample_reviews.csv",
      sampleLabel: "가상 리뷰 불러오기 (15행)",
      listTitle: "받은 리뷰",
      empty: "아직 받은 리뷰가 없어요. 위에서 리뷰 CSV 파일을 올려 주세요.",
      panelEmpty: "왼쪽에서 리뷰를 고르면 여기에 답글 초안이 나와요.",
      originalLabel: "고객 리뷰",
      notice: "AI가 만든 초안이에요. 환불·교환 같은 약속이 들어간 답글은 올리기 전에 꼭 직접 확인해 주세요.",
      copyHelp: "복사하면 이 리뷰는 '답글 완료'로 바뀌어요. 스마트스토어 리뷰 관리 화면에 붙여 넣어 올리세요.",
      unit: "리뷰",
    },
    inquiry: {
      title: "문의 답글, 쓱 대신 써드려요",
      sub: "문의 파일을 올리고 문의를 고르면 내 쇼핑몰 정책에 맞춘 답글 초안을 만들어 드려요. 정책에 없는 질문은 추측하지 않고 비워 둬요.",
      fileTitle: "문의 파일 넣기",
      columns: L.INQUIRY_COLUMNS,
      textCol: "문의내용",
      sampleUrl: "/data/sample_inquiries.csv",
      sampleLabel: "가상 문의 불러오기 (8행)",
      listTitle: "받은 문의",
      empty: "아직 받은 문의가 없어요. 위에서 문의 CSV 파일을 올려 주세요.",
      panelEmpty: "왼쪽에서 문의를 고르면 여기에 답글 초안이 나와요.",
      originalLabel: "고객 문의",
      notice: "AI가 만든 초안이에요. 배송 상황·재고처럼 주문 정보가 필요한 내용은 [대괄호]로 남겨 뒀어요. 직접 확인해 채워 주세요.",
      copyHelp: "복사하면 이 문의는 '답글 완료'로 바뀌어요. 스마트스토어 문의 관리 화면에 붙여 넣어 올리세요.",
      unit: "문의",
    },
  };

  function settingsEmpty() {
    return !settings.exchangePolicy && !settings.contactChannel && !settings.customerCall;
  }

  function setupReplyView(kind) {
    const cfg = REPLY_CONFIG[kind];
    const root = document.getElementById("view-" + kind);
    root.appendChild($("#reply-template").content.cloneNode(true));
    const el = (name) => root.querySelector(`[data-r="${name}"]`);

    el("title").textContent = cfg.title;
    el("sub").textContent = cfg.sub;
    el("file-title").textContent = cfg.fileTitle;
    el("file-cols").textContent = `열 ${cfg.columns.length}개가 있어야 해요: ${cfg.columns.join(", ")}`;
    el("load-sample").textContent = cfg.sampleLabel;
    el("list-title").textContent = cfg.listTitle;
    el("panel-empty").textContent = cfg.panelEmpty;
    el("original-label").textContent = cfg.originalLabel;
    el("notice").textContent = cfg.notice;
    el("copy-help").textContent = cfg.copyHelp;

    const KEY = "dapgeul.list." + kind;
    let items = store.get(KEY, []);   // [{id, date, group, rating, text, draft, status}]
    let selectedId = null;
    let tone = settings.tone || "친근한";
    const save = () => store.set(KEY, items);
    const selected = () => items.find((x) => x.id === selectedId);

    function showErrors(list) { el("errors").innerHTML = list.map((e) => `<li>${esc(e)}</li>`).join(""); }

    // CSV 글 → 검사 → 목록으로
    function loadCSV(text, sourceName) {
      const { rows, errors } = L.validateCSV(text, cfg.columns);
      if (errors.length) {
        showErrors(errors.slice(0, 10).concat(errors.length > 10 ? [`그 밖에 ${errors.length - 10}개 문제가 더 있어요.`] : []));
        return;
      }
      const hasWork = items.some((x) => x.draft);
      if (hasWork && !confirm(`지금 목록에 만들어 둔 답글 초안이 있어요. 새 파일로 바꾸면 지금 목록은 사라져요. 바꿀까요?`)) return;
      showErrors([]);
      const idCol = cfg.columns[0];
      items = rows.map((r) => ({
        id: r[idCol], date: r.작성일, group: r.상품군, rating: r.별점 ? Number(r.별점) : null,
        text: r[cfg.textCol], draft: "", status: "wait",
      }));
      selectedId = items[0]?.id || null;
      save(); render();
      toast(`${sourceName}에서 ${cfg.unit} ${items.length}개를 불러왔어요`);
    }

    el("file").addEventListener("change", (e) => {
      const file = e.target.files[0]; if (!file) return;
      const reader = new FileReader();
      reader.onload = () => loadCSV(String(reader.result), file.name);
      reader.onerror = () => showErrors(["파일을 읽지 못했어요."]);
      reader.readAsText(file, "utf-8");
      e.target.value = "";
    });

    async function loadSample() {
      try {
        const res = await fetch(cfg.sampleUrl);
        if (!res.ok) throw new Error();
        loadCSV(await res.text(), "가상 데이터");
      } catch {
        showErrors(["가상 데이터를 불러오지 못했어요. 서버가 켜져 있는지 확인해 주세요."]);
      }
    }
    el("load-sample").addEventListener("click", loadSample);

    el("clear").addEventListener("click", () => {
      if (!confirm(`받은 ${cfg.unit} 목록과 만들어 둔 초안을 모두 지울까요?`)) return;
      items = []; selectedId = null; save(); render();
    });

    function renderStats() {
      el("stat-wait").textContent = items.filter((x) => x.status !== "done").length + "개";
      el("stat-done").textContent = items.filter((x) => x.status === "done").length + "개";
      el("stat-fill").textContent = items.filter((x) => L.hasBlank(x.draft)).length + "개";
    }

    // ② 초안이 없는 대기 건을 차례로 만들기 (도중에 멈출 수 있음)
    let batch = null;  // 진행 중이면 { done, total, stop }
    const todo = () => items.filter((x) => !x.draft && x.status !== "done");

    function renderMakeAll() {
      const b = el("make-all");
      if (batch) {
        b.hidden = false; b.classList.add("running");
        b.textContent = `■ 멈추기 ${batch.done}/${batch.total}`;
        b.title = "누르면 지금 만드는 것까지만 만들고 멈춰요";
        return;
      }
      const n = todo().length;
      b.hidden = n < 2;  // 2건 이상일 때만 보여 줌
      b.classList.remove("running");
      b.textContent = `✨ ${n}개 한 번에 초안`;
      b.title = `아직 초안이 없는 ${cfg.unit} ${n}개의 답글 초안을 차례로 만들어요. 도중에 멈출 수 있어요.`;
    }

    el("make-all").addEventListener("click", async () => {
      if (batch) { batch.stop = true; el("make-all").textContent = "멈추는 중…"; return; }
      const list = todo();
      if (!list.length) return;
      batch = { done: 0, total: list.length, stop: false };
      showErrors([]);
      renderMakeAll();
      let failed = null;
      for (const x of list) {
        if (batch.stop) break;
        try { await makeDraft(x); } catch (err) { failed = err; break; }
        batch.done += 1;
        if (!selectedId) selectedId = x.id;
        render();
      }
      const { done, total, stop } = batch;
      batch = null;
      render();
      if (failed) { showErrors([`${done}개까지 만들고 멈췄어요: ${failed.message}`]); toast("중간에 멈췄어요"); }
      else toast(stop ? `${done}개 만들고 멈췄어요` : `${total}개 초안을 모두 만들었어요`);
    });

    function renderList() {
      el("clear").hidden = !items.length;
      renderMakeAll();
      el("list").innerHTML = !items.length ? `<p class="empty">${esc(cfg.empty)}</p>` :
        items.map((x) => `
        <button class="review-item ${x.id === selectedId ? "selected" : ""}" data-id="${esc(x.id)}">
          <div class="meta">
            <b>${x.rating ? `별점 ${x.rating}점` : esc(x.group)}<span class="id">${esc(x.id)} · ${esc(x.date)}</span></b>
            <span>
              ${L.findRiskyPromises(x.draft, settings).length && x.status !== "done" ? '<span class="pill risky">약속 확인</span>' : ""}
              ${L.hasBlank(x.draft) && x.status !== "done" ? '<span class="pill fill">채울 곳 있음</span>' : ""}
              <span class="pill ${x.status === "done" ? "done" : ""}">${x.status === "done" ? "답글 완료" : "답글 대기"}</span>
            </span>
          </div>
          <div class="text">${esc(x.text)}</div>
        </button>`).join("");
      renderStats();
    }

    function updateDraftChecks() {
      const text = el("draft").value;
      el("count").textContent = text.length + "자";
      const banned = L.findBanned(text, settings.bannedWords);
      el("banned").hidden = !banned.length;
      el("banned").textContent = banned.length ? `쓰고 싶지 않은 표현이 들어 있어요: ${banned.join(", ")}` : "";
      el("fill").hidden = !L.hasBlank(text);
      const risky = L.findRiskyPromises(text, settings);
      el("risky").hidden = !risky.length;
      el("risky").textContent = risky.length
        ? `⚠ 가게 규정에 없는 약속일 수 있어요: ${risky.map((w) => `‘${w.replace(/\s?드$/, "")}’`).join(", ")} — 올리기 전에 규정과 맞는지 꼭 확인해 주세요.` : "";
    }

    function renderPanel() {
      const x = selected();
      el("panel-empty").hidden = !!x;
      el("panel").hidden = !x;
      if (!x) return;
      el("original").textContent = `${x.id} · ${x.group}${x.rating ? ` · 별점 ${x.rating}점` : ""} · ${x.text}`;
      selectChip(el("tones"), tone);
      el("store-warn").hidden = !settingsEmpty();
      el("draft-area").hidden = !x.draft;
      el("draft").value = x.draft || "";
      el("note").textContent = x.note || "";
      updateDraftChecks();
    }

    function render() { renderList(); renderPanel(); }

    el("list").addEventListener("click", (e) => {
      const item = e.target.closest(".review-item"); if (!item) return;
      selectedId = item.dataset.id; render();
    });

    el("tones").addEventListener("click", (e) => {
      const chip = e.target.closest(".chip"); if (!chip) return;
      tone = chip.dataset.tone; selectChip(el("tones"), tone);
    });

    // 리뷰·문의 한 건의 초안 만들기 (한 건 버튼과 '한 번에 만들기'가 같이 씀)
    async function makeDraft(x) {
      const data = await postJSON("/api/reply", { kind, text: x.text, rating: x.rating, tone, store: settings });
      x.draft = data.draft; x.note = data.note || (data.topic ? `AI가 본 주제: ${data.topic}` : ""); x.status = "wait";
      save();
    }

    el("make").addEventListener("click", async () => {
      const x = selected(); if (!x) return;
      const btn = el("make");
      btn.disabled = true; btn.textContent = isMock ? "만드는 중…" : "AI가 쓰는 중… (10초 안팎)";
      try {
        await makeDraft(x);
        showErrors([]);
        render();
      } catch (err) {
        showErrors([err.message]); toast(err.message);
      } finally {
        btn.disabled = false; btn.textContent = "답글 초안 만들기";
      }
    });

    el("draft").addEventListener("input", () => {
      const x = selected(); if (!x) return;
      x.draft = el("draft").value; save();
      updateDraftChecks(); renderStats();
    });

    el("copy").addEventListener("click", async () => {
      const x = selected(); if (!x || !x.draft) return;
      await copyText(x.draft);
      x.status = "done"; save(); renderList();
      toast(L.hasBlank(x.draft) ? "복사했어요. [대괄호] 자리를 꼭 채워 주세요" : "복사했어요");
    });

    el("next").addEventListener("click", () => {
      const i = items.findIndex((x) => x.id === selectedId);
      const next = items.slice(i + 1).concat(items.slice(0, i)).find((x) => x.status !== "done");
      if (!next) return toast(`대기 중인 ${cfg.unit}가 없어요`);
      selectedId = next.id; render();
    });

    // ④ 리포트 표에서 리뷰 번호를 누르면: 목록에 없으면 추가하고, 골라서 보여 줌
    function focus(row) {
      const id = row[cfg.columns[0]];
      if (!items.some((x) => x.id === id)) {
        items.push({ id, date: row.작성일, group: row.상품군, rating: row.별점 ? Number(row.별점) : null,
          text: row[cfg.textCol], draft: "", status: "wait" });
        save();
      }
      selectedId = id;
      render();
    }

    // 홈 화면에서 고른 리뷰·문의를 바로 열기
    function open(id) {
      if (!items.some((x) => x.id === id)) return;
      selectedId = id;
      render();
    }

    return { render, focus, loadSample, open };
  }

  const replyViews = [setupReplyView("review"), setupReplyView("inquiry")];

  /* ---------------- ② 리포트 (1-3 ~ 1-11) ---------------- */
  let period = "주간";
  let report = null; // { rows, classifications, todos }

  // 기간별 시연용 가상 데이터: 주간은 일주일치 15행, 월간은 한 달치 40행
  const SAMPLE_BY_PERIOD = {
    주간: { url: "/data/sample_reviews.csv", label: "가상 데이터 불러오기 (15행 · 일주일)", count: 15 },
    월간: { url: "/data/sample_reviews_monthly.csv", label: "가상 데이터 불러오기 (40행 · 한 달)", count: 40 },
  };

  function setPeriod(p) {
    period = p;
    $$(".period-btn").forEach((b) => b.classList.toggle("active", b.dataset.period === p));
    $("#report-title").textContent = `${p} 리뷰 리포트`;
    $("#load-sample").textContent = SAMPLE_BY_PERIOD[p].label;
  }
  $$(".period-btn").forEach((b) => b.addEventListener("click", () => {
    setPeriod(b.dataset.period);
    collapseInput(false);  // 기간을 바꾸면 새 데이터를 넣을 수 있게 펼침
    if (report) { renderReport(); resetCompare(); }
  }));

  // 리포트를 만들면 'CSV 넣기' 카드를 한 줄로 접어서 결과가 바로 보이게 함
  function collapseInput(on) {
    $("#input-card").classList.toggle("collapsed", on);
    if (on && report) {
      const range = L.dateRange(report.rows);
      $("#input-summary").innerHTML = `<b>리뷰 ${report.rows.length}건</b>으로 만든 ${esc(period)} 리포트` +
        (range ? ` · ${esc(fmtDate(range.from))} ~ ${esc(fmtDate(range.to))}` : "");
    }
  }
  $("#input-open").addEventListener("click", () => collapseInput(false));

  function showErrors(list) {
    $("#csv-errors").innerHTML = list.map((e) => `<li>${esc(e)}</li>`).join("");
  }

  // 지금 고른 기간(주간·월간)의 가상 리뷰를 CSV 칸에 채움 (홈 화면의 '한 번에 채우기'도 씀)
  async function loadReportSample() {
    try {
      const sample = SAMPLE_BY_PERIOD[period];
      const res = await fetch(sample.url);
      if (!res.ok) throw new Error();
      $("#csv-input").value = (await res.text()).trim();
      showErrors([]);
      toast(`${period} 가상 리뷰 ${sample.count}행을 불러왔어요`);
      return true;
    } catch {
      showErrors(["가상 데이터를 불러오지 못했어요. 서버가 켜져 있는지 확인해 주세요."]);
      return false;
    }
  }
  $("#load-sample").addEventListener("click", loadReportSample);

  $("#csv-file").addEventListener("change", (e) => {
    const file = e.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = () => { $("#csv-input").value = String(reader.result).trim(); showErrors([]); toast(`${file.name}을 올렸어요`); };
    reader.onerror = () => showErrors(["파일을 읽지 못했어요."]);
    reader.readAsText(file, "utf-8");
    e.target.value = "";
  });

  // 리포트 만들기 (홈 화면의 '한 번에 채우기'도 씀). 성공하면 true
  async function makeReport({ scroll = true } = {}) {
    const { rows, errors } = L.validateCSV($("#csv-input").value);
    if (errors.length) {
      showErrors(errors.slice(0, 10).concat(errors.length > 10 ? [`그 밖에 ${errors.length - 10}개 문제가 더 있어요.`] : []));
      $("#report-result").hidden = true;
      return false;
    }
    showErrors([]);
    const btn = $("#make-report");
    btn.disabled = true;
    btn.textContent = isMock ? "만드는 중…" : `AI가 분석하는 중… (리뷰 ${rows.length}개, 1분 안팎)`;
    try {
      const data = await postJSON("/api/report", { rows, period });
      report = { rows, classifications: data.classifications, todos: data.todos || [], mock: data.mock, fallback: data.fallback, missing: data.missing || [], done: [] };
      renderReport();
      resetNextSteps();
      saveReportHistory();
      resetCompare();
      $("#report-result").hidden = false;
      fitTableRows();
      tableBox.scrollTop = 0;
      collapseInput(true);
      if (scroll) $("#report-result").scrollIntoView({ behavior: "smooth", block: "start" });
      return true;
    } catch (err) {
      showErrors([err.message]);
      $("#report-result").hidden = true;
      return false;
    } finally {
      btn.disabled = false; btn.textContent = "리포트 만들기";
    }
  }
  $("#make-report").addEventListener("click", () => makeReport());

  function fmtDate(d) { const [, m, day] = d.split("-"); return `${Number(m)}월 ${Number(day)}일`; }

  function renderReport() {
    const { rows, classifications, todos } = report;
    const byId = Object.fromEntries(rows.map((r) => [r.review_id, r]));
    const summary = L.aggregate(classifications);            // 원인별 요약 (직접 셈)
    const complaints = L.complaintsOnly(summary);
    const check = L.checkTotals(rows, classifications);       // 합계 검산
    const range = L.dateRange(rows);
    const rangeText = range ? `${fmtDate(range.from)} ~ ${fmtDate(range.to)}` : "";
    const needCheck = classifications.filter(L.needsCheck);
    const complaintReviews = classifications.filter((c) => c.categories.some((x) => !L.NON_COMPLAINT.includes(x)));

    $("#report-title").textContent = `${period} 리뷰 리포트`;
    $("#report-range").textContent = rangeText ? `(${rangeText})` : "";
    $("#r-count").textContent = rows.length + "건";
    $("#r-avg").textContent = L.averageRating(rows) + "점";
    $("#r-check").textContent = needCheck.length + "건";

    // 한눈에 보기
    let sentence = `${rangeText} 동안 받은 리뷰 ${rows.length}건 중 ${complaintReviews.length}건에 불만이 있었어요.`;
    if (complaints[0]) sentence += ` 가장 많은 원인은 '${complaints[0].category}'(${complaints[0].count}건)이고`;
    if (complaints[1]) sentence += `, '${complaints[1].category}'(${complaints[1].count}건)이 뒤를 이어요.`;
    else if (complaints[0]) sentence += "예요.";
    $("#r-summary").textContent = sentence;

    // 불만 원인 순위 (= 원인별 요약: 원인, 개수, 해당 리뷰 번호)
    const max = complaints[0]?.count || 1;
    $("#r-bars").innerHTML = complaints.map((x, i) => `
      <div class="bar-item" title="해당 리뷰: ${esc(x.ids.join(", "))}">
        <div class="bar-head"><span>${i + 1}위 ${esc(x.category)}</span><span>${x.count}건</span></div>
        <div class="bar"><i style="width:${(x.count / max) * 100}%"></i></div>
      </div>`).join("") || '<p class="empty">불만 원인이 없어요.</p>';
    const others = summary.filter((x) => L.NON_COMPLAINT.includes(x.category));
    $("#r-others").textContent = others.map((x) => `${x.category} ${x.count}건 (${x.ids.join(", ")})`).join(" · ");

    // 해 볼 일 3가지 — 근거 개수는 위 집계에서 가져옴
    const countOf = (cat) => (summary.find((x) => x.category === cat) || { count: 0 }).count;
    $("#r-todos").innerHTML = todos.slice(0, 3).map((t, i) => `
      <div class="todo ${report.done.includes(i) ? "done" : ""}" data-i="${i}">
        <b>${esc(t.title)} <span class="muted small">(근거 ${countOf(t.category)}건 · ${esc(t.category)})</span></b>
        <p>${esc(t.detail)}</p>
        <button class="btn ghost todo-done">${report.done.includes(i) ? "완료 취소" : "완료로 표시"}</button>
      </div>`).join("");

    // 리뷰별 분류표: 분류별 보기 선택칸 (전체 / 사람 확인 필요 / 불만 원인 많은 순 / 칭찬·판단불가)
    $("#r-filter").innerHTML =
      `<option value="">전체 (${classifications.length}건)</option>` +
      (needCheck.length ? `<option value="__check">사람 확인 필요 (${needCheck.length}건)</option>` : "") +
      complaints.concat(summary.filter((x) => L.NON_COMPLAINT.includes(x.category))).map((x) => `<option value="${esc(x.category)}">${esc(x.category)} (${x.count}건)</option>`).join("");
    renderTable();

    // 검수용 한 줄
    $("#r-checkline").innerHTML =
      `검수: 리뷰 ${check.reviewCount}개 · 분류 합계 ${check.total}개 ` +
      `(= ${check.reviewCount} + 복합 추가분 ${check.extra}) · ` +
      `복합 ${check.complexIds.join(", ") || "없음"} · 판단불가 ${check.unknownIds.join(", ") || "없음"} → ` +
      (check.pass ? '<span class="pass">합계 통과</span>' : '<span class="fail">합계 불일치, 직접 확인 필요</span>');

    $("#r-mock-note").textContent = report.fallback
      ? "AI 연결이 지금 안 돼서, 미리 만든 샘플 결과를 보여 드려요. 개수·합계·평균은 화면이 직접 셌어요."
      : report.mock
      ? "1단계 모의 모드: 분류·근거·할 일은 미리 만든 샘플이에요. 개수·합계·평균은 화면이 직접 셌어요."
      : "분류·근거·할 일은 AI가 만들었어요. 개수·합계·평균은 화면이 직접 셌어요." +
        (report.missing.length ? ` AI가 빠뜨린 리뷰 ${report.missing.join(", ")}는 '판단불가'로 두었어요. 직접 확인해 주세요.` : "");
    updateBoostSource();
  }

  function needCheck(c) {
    return L.isComplex(c) ? "복합" : c.categories.includes("판단불가") ? "판단불가" : "";
  }

  // 리뷰별 분류표 (복합·판단불가 강조). 선택한 분류에 해당하는 리뷰만 보여 줌
  function renderTable() {
    const pick = $("#r-filter").value;
    const byId = Object.fromEntries(report.rows.map((r) => [r.review_id, r]));
    const list = report.classifications.filter((c) =>
      !pick ? true : pick === "__check" ? L.needsCheck(c) : c.categories.includes(pick));
    $("#r-table").innerHTML = list.map((c) => {
      const r = byId[c.review_id] || {};
      const flag = needCheck(c);
      return `<tr class="${flag ? "need-check" : ""}">
        <td><button class="link-btn id-link" data-goto-review="${esc(c.review_id)}" title="이 리뷰의 답글 쓰러 가기">${esc(c.review_id)}</button></td><td>${esc(r.상품군)}</td><td>${esc(r.별점)}</td>
        <td>${c.categories.map(esc).join(", ")}</td><td>${esc(c.reason)}</td>
        <td>${flag ? `<span class="check-flag">⚠ ${flag}</span>` : "-"}</td></tr>`;
    }).join("") || '<tr><td colspan="6" class="empty">이 분류에 해당하는 리뷰가 없어요.</td></tr>';
    tableBox.scrollTop = 0;
    fitTableRows();
  }
  $("#r-filter").addEventListener("change", () => { if (report) renderTable(); });

  $("#r-todos").addEventListener("click", (e) => {
    const btn = e.target.closest(".todo-done"); if (!btn) return;
    const box = btn.closest(".todo");
    box.classList.toggle("done");
    btn.textContent = box.classList.contains("done") ? "완료 취소" : "완료로 표시";
    // 완료 상태를 기억 (홈 화면의 '해 볼 일 진행률'에 씀)
    const i = Number(box.dataset.i);
    report.done = box.classList.contains("done") ? [...new Set([...report.done, i])] : report.done.filter((x) => x !== i);
  });

  function reportText() {
    const { rows, classifications, todos } = report;
    const summary = L.aggregate(classifications);
    const check = L.checkTotals(rows, classifications);
    const byId = Object.fromEntries(rows.map((r) => [r.review_id, r]));
    const countOf = (cat) => (summary.find((x) => x.category === cat) || { count: 0 }).count;
    const lines = [];
    lines.push(`[${$("#report-title").textContent}] ${$("#report-range").textContent}`, "");
    lines.push("① 리뷰별 분류표", "번호 | 상품군 | 별점 | 분류 | 한 줄 근거 | 사람 확인");
    classifications.forEach((c) => {
      const r = byId[c.review_id] || {};
      const flag = L.isComplex(c) ? "복합" : c.categories.includes("판단불가") ? "판단불가" : "-";
      lines.push(`${c.review_id} | ${r.상품군} | ${r.별점} | ${c.categories.join(", ")} | ${c.reason} | ${flag}`);
    });
    lines.push("", "② 원인별 요약", "원인 | 개수 | 해당 리뷰");
    summary.forEach((x) => lines.push(`${x.category} | ${x.count} | ${x.ids.join(", ")}`));
    lines.push("", "③ 할 일 3줄");
    todos.slice(0, 3).forEach((t, i) => lines.push(`${i + 1}. ${t.title} (근거 ${countOf(t.category)}건)`));
    lines.push("", "④ 검수",
      `리뷰 ${check.reviewCount}개, 분류 합계 ${check.total}개, 복합 ${check.complexIds.join(", ") || "없음"}, ` +
      `판단불가 ${check.unknownIds.join(", ") || "없음"}, ${check.pass ? "합계 통과" : "합계 불일치"}`);
    if (lastCompare) {
      lines.push("", `⑤ 지난번과 비교 (${lastCompare.from} → ${lastCompare.to})`, lastCompare.sentence, "원인 | 지난번 | 이번 | 변화");
      lastCompare.rows.forEach((r) => lines.push(`${r.category} | ${r.prev} | ${r.cur} | ${r.diff > 0 ? "+" : ""}${r.diff}`));
    }
    return lines.join("\n");
  }

  // 리포트를 글 파일(.txt)로 내려받기 (이 브라우저 안에서 만들어서 저장, 서버로 보내지 않음)
  $("#download-report").addEventListener("click", () => {
    if (!report) return;
    const range = L.dateRange(report.rows);
    const when = range ? `_${fmtDate(range.from)}-${fmtDate(range.to)}` : "";
    const name = `답글쓱_${period}리포트${when}.txt`.replace(/\s+/g, "");
    const blob = new Blob(["\ufeff" + reportText()], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast("리포트를 내려받았어요");
  });

  /* ---------------- 검증: 지난 기간과 비교 ---------------- */
  // 리포트를 만들 때마다 원인별 건수만 이 브라우저에 기록해 두고(최근 10개), 나중에 비교할 때 씀
  const HISTORY_KEY = "dapgeul.reportHistory";

  function currentReportInfo() {
    const range = L.dateRange(report.rows);
    return {
      period,
      label: range ? `${fmtDate(range.from)} ~ ${fmtDate(range.to)}` : "기간 모름",
      total: report.rows.length,
      counts: L.countByCategory(report.classifications),
    };
  }

  function saveReportHistory() {
    const info = currentReportInfo();
    const key = `${info.period}|${info.label}|${info.total}`;
    const list = store.get(HISTORY_KEY, []).filter((h) => `${h.period}|${h.label}|${h.total}` !== key);
    list.unshift({ ...info, savedAt: new Date().toISOString() });
    store.set(HISTORY_KEY, list.slice(0, 10));
  }

  // 리포트를 만들면 지난 리포트와 달라진 점을 바로 보여 줌
  // - 가상 데이터(주간 15행·월간 40행)면: 시연용 지난주·지난달 가상 데이터와 비교
  // - 그 밖에는: 이 브라우저에 저장된 같은 종류(주간↔주간, 월간↔월간)의 가장 최근 지난 리포트와 비교
  let compareRun = 0;  // 리포트를 여러 번 만들어도 마지막 결과만 보이게 하는 번호

  const PREV_SAMPLE = {
    주간: { url: "/data/sample_reviews_prev_week.csv", count: 15, id: /^R\d+$/, name: "지난주", loading: "지난주 리포트를 불러오는 중…" },
    월간: { url: "/data/sample_reviews_prev_month.csv", count: 40, id: /^M\d+$/, name: "지난달(10월)", loading: "지난달 리포트를 불러오는 중…" },
  };

  function prevSampleFor() {
    const p = PREV_SAMPLE[period];
    return p && report.rows.length === p.count && report.rows.every((r) => p.id.test(r.review_id)) ? p : null;
  }

  async function resetCompare() {
    const run = ++compareRun;
    lastCompare = null;
    $("#compare-result").innerHTML = "";
    $("#compare-errors").innerHTML = "";
    const cur = currentReportInfo();
    $("#compare-title").textContent = period === "월간" ? "지난달보다 이렇게 변했어요" : "지난주보다 이렇게 변했어요";

    const sample = prevSampleFor();
    if (sample) {
      $("#compare-result").innerHTML = `<p class="muted small">${isMock ? sample.loading : `${sample.name} 리뷰를 분석하는 중… (1분 안팎)`}</p>`;
      try {
        const res = await fetch(sample.url);
        if (!res.ok) throw new Error(`${sample.name} 가상 데이터를 불러오지 못했어요.`);
        const { rows, errors } = L.validateCSV(await res.text());
        if (errors.length) throw new Error(errors[0]);
        const data = await postJSON("/api/report", { rows, period });
        if (run !== compareRun) return;
        const range = L.dateRange(rows);
        renderCompare({
          label: `${fmtDate(range.from)} ~ ${fmtDate(range.to)}`, total: rows.length,
          counts: L.countByCategory(data.classifications), sample: true,
        });
      } catch (err) {
        if (run !== compareRun) return;
        $("#compare-result").innerHTML = "";
        $("#compare-errors").innerHTML = `<li>${esc(err.message)}</li>`;
      }
      return;
    }

    const prev = store.get(HISTORY_KEY, [])
      .find((h) => h.period === cur.period && !(h.label === cur.label && h.total === cur.total));
    if (prev) renderCompare(prev);
    else $("#compare-result").innerHTML = `<p class="muted small">아직 비교할 지난 ${esc(period)} 리포트가 없어요. 다음에 리포트를 만들면 이번 리포트와 달라진 점이 여기 바로 보여요.</p>`;
  }

  function changeText(r) {
    if (!r.diff) return '<span class="same">변화 없음</span>';
    // 불만은 줄면 좋고(▼ 초록), 칭찬은 늘면 좋음
    const good = L.NON_COMPLAINT.includes(r.category) ? r.diff > 0 : r.diff < 0;
    const cls = r.category === "판단불가" ? "same" : good ? "good" : "bad";
    return `<span class="${cls}">${r.diff > 0 ? "▲" : "▼"} ${Math.abs(r.diff)}건</span>`;
  }

  let lastCompare = null;  // 다운받기 파일에 넣을 비교 결과

  function renderCompare(prev) {
    const cur = currentReportInfo();
    const rows = L.comparePeriods(prev.counts, cur.counts);
    const complaints = rows.filter((r) => !L.NON_COMPLAINT.includes(r.category));
    const down = complaints.filter((r) => r.diff < 0).sort((a, b) => a.diff - b.diff);
    const up = complaints.filter((r) => r.diff > 0).sort((a, b) => b.diff - a.diff);
    const name = (r) => `‘${r.category}’(${r.diff > 0 ? "▲" : "▼"}${Math.abs(r.diff)})`;
    let sentence = "";
    if (down.length) sentence += `${down.slice(0, 2).map(name).join(", ")} 불만은 줄었`;
    if (down.length && up.length) sentence += "지만, ";
    else if (down.length) sentence += "어요.";
    if (up.length) sentence += `${up.slice(0, 2).map(name).join(", ")}은(는) 늘었어요.`;
    if (!down.length && !up.length) sentence = "불만 원인별 건수가 지난 리포트와 같아요.";

    lastCompare = { from: prev.label, to: cur.label, sentence, rows };
    if ($("#view-home").classList.contains("active")) setTimeout(renderHome);  // 홈을 보고 있으면 비교 결과 반영
    $("#compare-result").innerHTML = `
      <div class="summary-box compare-summary">
        <b>${esc(prev.label)} → ${esc(cur.label)}</b>
        <p>${esc(sentence)}</p>
      </div>
      <div class="table-wrap"><table class="compare-table">
        <thead><tr><th>원인</th><th>지난번</th><th>이번</th><th>변화</th></tr></thead>
        <tbody>${rows.map((r) => `<tr><td>${esc(r.category)}</td><td>${r.prev}건</td><td>${r.cur}건</td><td>${changeText(r)}</td></tr>`).join("")}</tbody>
      </table></div>
      <p class="muted small">리뷰 수: 지난 ${prev.total}건 · 이번 ${cur.total}건${prev.total !== cur.total ? " (리뷰 수가 달라서 건수만으로 비교하면 정확하지 않을 수 있어요)" : ""}. 줄어든 이유가 개선 때문인지는 직접 확인이 필요해요.${prev.sample ? " 지난 리포트는 시연용 가상 데이터예요." : ""}</p>`;
  }

  // 리뷰별 분류표: 제목 줄 + 5줄 높이만큼만 보이고 나머지는 세로 스크롤 (화면 폭이 바뀌어도 다시 맞춤)
  const SHOW_ROWS = 5;
  const tableBox = $(".table-wrap.scroll-rows");
  function fitTableRows() {
    const all = [...tableBox.querySelectorAll("tbody tr")];
    if (all.length <= SHOW_ROWS) { tableBox.style.maxHeight = "none"; return; }  // 5줄 이하면 스크롤 없이 다 보여 줌
    const rows = all.slice(0, SHOW_ROWS);
    if (!rows[0].offsetHeight) return;
    const bar = tableBox.offsetHeight - tableBox.clientHeight;  // 가로 스크롤바·테두리 높이
    const h = tableBox.querySelector("thead").offsetHeight + rows.reduce((s, r) => s + r.offsetHeight, 0);
    tableBox.style.maxHeight = `${h + bar}px`;
  }
  new ResizeObserver(fitTableRows).observe(tableBox.querySelector("table"));

  // ④ 리포트 분류표의 리뷰 번호 → 리뷰 답글 화면
  $("#r-table").addEventListener("click", (e) => {
    const b = e.target.closest("[data-goto-review]"); if (!b || !report) return;
    const row = report.rows.find((r) => r.review_id === b.dataset.gotoReview); if (!row) return;
    replyViews[0].focus(row);
    showView("review");
    toast(`${row.review_id} 리뷰의 답글 화면이에요`);
  });

  /* ---------------- 리포트 다음 단계: 상세페이지 개선 문구(예방) · 칭찬 리뷰 홍보 문구(홍보) ---------------- */
  const copyBank = { improve: [], promo: [] };  // 복사 버튼이 가리키는 글

  // 문의 탭에서 불러온 문의 (있으면 상세페이지 개선의 근거로 함께 씀)
  function loadedInquiries() {
    return store.get("dapgeul.list.inquiry", []).map((q) => ({ id: q.id, group: q.group, text: q.text }));
  }

  // 근거 번호 → 원문 (리뷰 또는 문의)
  function evidenceText(id) {
    const r = report?.rows.find((x) => x.review_id === id);
    if (r) return `${id} · 별점 ${r.별점} · ${r.리뷰내용}`;
    const q = loadedInquiries().find((x) => x.id === id);
    return q ? `${id} · 문의 · ${q.text}` : id;
  }

  function copyBtn(kind, text, label = "복사") {
    copyBank[kind].push(text);
    return `<button class="btn ghost small-btn" data-copy="${kind}:${copyBank[kind].length - 1}">${label}</button>`;
  }

  // 개선·홍보 탭: 리포트가 있으면 본문을, 없으면 "리포트를 먼저 만들어 주세요"를 보여 줌
  function updateBoostSource() {
    $("#boost-empty").hidden = !!report;
    $("#boost-body").hidden = !report;
    if (!report) return;
    const cls = report.classifications;
    const praise = cls.filter((c) => c.categories.includes("칭찬")).length;
    const complaint = cls.filter((c) => c.categories.some((x) => !L.NON_COMPLAINT.includes(x))).length;
    $("#boost-source").innerHTML =
      `<b>기준 리포트</b> ${esc($("#report-title").textContent)} ${esc($("#report-range").textContent)} · ` +
      `리뷰 ${cls.length}건 (불만 ${complaint}건 · 칭찬 ${praise}건) ` +
      `<button class="link-btn" data-goto-inline="report">리포트 보기</button>`;
  }
  $("#boost-source").addEventListener("click", (e) => {
    if (e.target.closest("[data-goto-inline]")) showView("report");
  });

  function resetNextSteps() {
    ["improve", "promo"].forEach((k) => {
      $(`#${k}-result`).innerHTML = ""; $(`#${k}-errors`).innerHTML = ""; copyBank[k] = [];
    });
    const n = loadedInquiries().length;
    $("#improve-inq").textContent = n
      ? `문의 답글 탭에서 불러온 문의 ${n}개도 근거로 함께 써요.`
      : "문의 답글 탭에서 문의를 불러오면 문의도 함께 반영돼요.";
  }

  async function runStep(kind, url, body, waitText, render) {
    const btn = $(`#make-${kind}`);
    const label = btn.textContent;
    btn.disabled = true; btn.textContent = isMock ? "만드는 중…" : waitText;
    $(`#${kind}-errors`).innerHTML = "";
    try {
      const data = await postJSON(url, body);
      copyBank[kind] = [];
      $(`#${kind}-result`).innerHTML = render(data);
    } catch (err) {
      $(`#${kind}-errors`).innerHTML = `<li>${esc(err.message)}</li>`;
    } finally {
      btn.disabled = false; btn.textContent = label;
    }
  }

  $("#make-improve").addEventListener("click", () => {
    if (!report) return;
    runStep("improve", "/api/improve",
      { rows: report.rows, classifications: report.classifications, inquiries: loadedInquiries(), store: settings },
      "AI가 개선점을 찾는 중… (30초 안팎)", renderImprove);
  });

  $("#make-promo").addEventListener("click", () => {
    if (!report) return;
    runStep("promo", "/api/promo",
      { rows: report.rows, classifications: report.classifications, store: settings },
      "AI가 장점을 찾는 중… (20초 안팎)", renderPromo);
  });

  // 근거 리뷰 번호는 접어 두고 "근거 N건 보기"를 누르면 펼침 (번호에 마우스를 올리면 원문)
  function evidenceFold(ids) {
    return `<details class="ev-fold"><summary>근거 ${ids.length}건 보기</summary>${ids.map((id) =>
      `<span class="ev" title="${esc(evidenceText(id))}">${esc(id)}</span>`).join("")}</details>`;
  }

  function renderImprove(data) {
    const list = data.suggestions || [];
    if (!list.length) return '<p class="empty">근거가 충분한 개선점을 찾지 못했어요.</p>';
    const all = list.map((s, i) => `${i + 1}. [${s.place}] ${s.problem}\n${s.copy}\n(근거: ${s.evidence_ids.join(", ")})`).join("\n\n");
    return list.map((s, i) => `
      <div class="suggest">
        <div class="suggest-head"><span class="tag">${esc(s.place)}</span><b>${i + 1}. ${esc(s.problem)}</b>${copyBtn("improve", s.copy)}</div>
        <div class="quote">${esc(s.copy)}</div>
        <div class="suggest-foot">${evidenceFold(s.evidence_ids)}
          ${s.tip ? `<span class="tip" title="${esc(s.tip)}">💡 ${esc(s.tip)}</span>` : ""}
          ${L.hasBlank(s.copy) ? '<span class="blank-warn">[대괄호]는 실제 정보로 채워 주세요</span>' : ""}</div>
      </div>`).join("") + `
      <div class="boost-foot">
        <p class="muted small">⚠ AI 제안이에요. 실제 상품 정보와 맞는지 확인하고 올려 주세요.${data.fallback ? " " + esc(data.note) : data.mock ? " (모의 모드 샘플)" : ""}</p>
        ${copyBtn("improve", all, "전체 복사")}
      </div>`;
  }

  function renderPromo(data) {
    const strengths = data.strengths || [];
    if (!strengths.length) return '<p class="empty">칭찬 리뷰에서 장점을 찾지 못했어요.</p>';
    const block = (title, text) => text ? `
      <div class="promo-block"><div class="label-row"><b>${title}</b>${copyBtn("promo", text)}</div>
      <div class="quote">${esc(text)}</div></div>` : "";
    const all = [`[상단 문구] ${data.headline}`, `[고객이 꼽은 장점] ${data.detail_copy}`, `[SNS] ${data.sns}`,
      "장점: " + strengths.map((s) => `${s.keyword}(${s.evidence_ids.join(", ")})`).join(", ")].join("\n");
    return `
      <ul class="strengths">${strengths.map((s) => `
        <li><span class="kw">${esc(s.keyword)}</span><span class="sum">${esc(s.summary)}</span>
          <span class="ev-count" title="근거: ${esc(s.evidence_ids.map((id) => `${id} ${evidenceText(id)}`).join(" / "))}">${s.evidence_ids.length}건</span></li>`).join("")}</ul>
      ${block("상세페이지 상단 문구", data.headline)}
      ${block("고객이 꼽은 장점", data.detail_copy)}
      ${block("SNS 문구", data.sns)}
      <div class="boost-foot">
        <p class="muted small">⚠ 사실과 맞는지 확인하고, 리뷰를 광고에 쓸 때의 규정도 확인해 주세요.${data.fallback ? " " + esc(data.note) : data.mock ? " (모의 모드 샘플)" : ""}</p>
        ${copyBtn("promo", all, "전체 복사")}
      </div>`;
  }

  // 복사 버튼 (두 카드 공용)
  $(".next-steps").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-copy]"); if (!b) return;
    const [kind, i] = b.dataset.copy.split(":");
    await copyText(copyBank[kind][Number(i)]);
    toast("복사했어요");
  });

  /* ---------------- ⓪ 홈: 오늘 할 일 한눈에 ---------------- */
  const HOME_URGENT_MAX = 5;  // '먼저 답하면 좋은 리뷰·문의'에 보여 줄 개수
  const KIND_NAME = { review: "리뷰", inquiry: "문의" };

  function renderHome() {
    // 답글 목록은 각 화면이 이 브라우저에 저장해 둔 것을 읽음
    const lists = { review: store.get("dapgeul.list.review", []), inquiry: store.get("dapgeul.list.inquiry", []) };
    const waiting = (k) => lists[k].filter((x) => x.status !== "done").map((x) => ({ ...x, kind: k }));

    ["review", "inquiry"].forEach((k) => {
      const w = waiting(k);
      $(`#h-${k}`).textContent = w.length + "개";
      $(`#h-${k}-sub`).textContent = lists[k].length
        ? `그중 급한 ${w.filter((x) => L.urgentReasons(x).length).length}개`
        : `아직 불러온 ${KIND_NAME[k]}가 없어요`;
    });
    $("#h-fill").textContent = [...waiting("review"), ...waiting("inquiry")].filter((x) => L.hasBlank(x.draft)).length + "개";

    // 먼저 답하면 좋은 리뷰·문의 (급한 순서)
    const all = [...waiting("review"), ...waiting("inquiry")];
    const urgent = L.sortByUrgency(all).filter((x) => x.reasons.length).slice(0, HOME_URGENT_MAX);
    $("#h-urgent").innerHTML = !lists.review.length && !lists.inquiry.length
      ? '<p class="empty">리뷰·문의를 불러오면 급한 것부터 여기 보여요.</p>'
      : !urgent.length
      ? `<p class="empty">급한 건이 없어요. 기다리는 ${all.length}개는 순서대로 답하면 돼요.</p>`
      : urgent.map((x) => `
        <button class="urgent-item" data-kind="${x.kind}" data-id="${esc(x.id)}">
          <span class="pill ${x.kind}">${KIND_NAME[x.kind]}</span>
          <span class="u-text"><b>${esc(x.id)}${x.rating ? ` · 별점 ${x.rating}점` : ""}</b> ${esc(x.text)}</span>
          <span class="u-why">${x.reasons.filter((r) => !r.startsWith("별점")).slice(0, 3).map((r) => `<i>${esc(r)}</i>`).join("")}</span>
          <span class="u-go">답글 쓰기 →</span>
        </button>`).join("") +
        (all.filter((x) => L.urgentReasons(x).length).length > HOME_URGENT_MAX
          ? `<p class="muted small">급한 건이 더 있어요. 리뷰·문의 답글 화면에서 확인해 주세요.</p>` : "");

    // 이번 리포트 요약
    if (!report) {
      $("#h-top").textContent = "-";
      $("#h-top-sub").textContent = "리포트를 만들면 보여요";
      $("#h-report-title").textContent = "이번 리포트";
      $("#h-report").innerHTML = `<p class="empty">아직 만든 리포트가 없어요. 리포트를 만들면 불만 원인, 해 볼 일, 지난번과 달라진 점이 여기 보여요.</p>
        <button class="btn primary small-btn" data-goto-view="report">리포트 만들러 가기</button>`;
      return;
    }
    const complaints = L.complaintsOnly(L.aggregate(report.classifications));
    const top = complaints[0];
    $("#h-top").textContent = top ? top.category : "없음";
    $("#h-top-sub").textContent = top ? `${top.count}건 · 리뷰 ${report.rows.length}건 중` : "불만 리뷰가 없어요";
    const range = L.dateRange(report.rows);
    $("#h-report-title").textContent = `이번 ${period} 리포트` + (range ? ` · ${fmtDate(range.from)} ~ ${fmtDate(range.to)}` : "");

    const max = top?.count || 1;
    const todos = report.todos.slice(0, 3);
    const doneN = todos.filter((_, i) => report.done.includes(i)).length;
    $("#h-report").innerHTML = `
      <div class="h-block">
        <b class="h-label">불만 원인 TOP 3</b>
        ${complaints.slice(0, 3).map((x, i) => `
          <div class="h-bar"><span>${i + 1}위 ${esc(x.category)}</span><i><em style="width:${(x.count / max) * 100}%"></em></i><span>${x.count}건</span></div>`).join("")
          || '<p class="muted small">불만 원인이 없어요.</p>'}
      </div>
      <div class="h-block">
        <b class="h-label">해 볼 일 ${doneN}/${todos.length} 완료</b>
        <div class="h-progress"><em style="width:${todos.length ? (doneN / todos.length) * 100 : 0}%"></em></div>
        <ul class="h-todos">${todos.map((t, i) => `<li class="${report.done.includes(i) ? "done" : ""}">${report.done.includes(i) ? "✓" : "○"} ${esc(t.title)}</li>`).join("")}</ul>
      </div>
      <div class="h-block">
        <b class="h-label">지난번과 비교</b>
        <p class="h-compare">${lastCompare ? esc(lastCompare.sentence) : $("#compare-result").textContent.trim() ? esc($("#compare-result").textContent.trim().slice(0, 80)) : "지난번과 비교하는 중…"}</p>
      </div>`;
  }

  // 홈 안의 버튼: 화면 이동, 급한 리뷰·문의 열기
  $("#view-home").addEventListener("click", (e) => {
    const go = e.target.closest("[data-goto-view]");
    if (go) return showView(go.dataset.gotoView);
    const item = e.target.closest(".urgent-item");
    if (item) {
      showView(item.dataset.kind);
      replyViews[item.dataset.kind === "review" ? 0 : 1].open(item.dataset.id);
    }
  });

  // 시연용: 리뷰·문의 가상 데이터와 월간 리포트를 한 번에 채움
  $("#home-fill").addEventListener("click", async () => {
    const btn = $("#home-fill");
    btn.disabled = true; btn.textContent = "채우는 중…";
    try {
      await replyViews[0].loadSample();
      await replyViews[1].loadSample();
      setPeriod("월간");
      collapseInput(false);
      if (await loadReportSample()) {
        btn.textContent = isMock ? "리포트 만드는 중…" : "AI가 리포트를 만드는 중… (1분 안팎)";
        await makeReport({ scroll: false });
      }
    } finally {
      btn.disabled = false; btn.textContent = "가상 데이터로 한 번에 채우기";
      renderHome();
    }
  });

  /* ---------------- 모드 표시 (모의 / AI) ---------------- */
  let isMock = true;
  async function loadStatus() {
    const badge = document.querySelector(".badge-mock");
    try {
      const st = await (await fetch("/api/status")).json();
      isMock = st.mode === "mock";
      if (isMock) {
        badge.textContent = "모의 모드 · 샘플 결과";
      } else {
        badge.textContent = st.hasKey ? `AI 모드 · ${st.model}` : "AI 모드 · 키 없음";
        badge.classList.toggle("off", !st.hasKey);
        badge.title = st.hasKey ? "" : "Vercel 의 Settings › Environment Variables 에 OPENAI_API_KEY 를 넣고 Redeploy 해 주세요.";
      }
    } catch {
      badge.textContent = "서버 연결 안 됨";
      badge.classList.add("off");
    }
  }

  /* ---------------- 시작 ---------------- */
  updateBoostSource();
  loadStatus();
  fillSettingsForm();
  setPeriod("주간");
  replyViews.forEach((v) => v.render());  // 저장해 둔 리뷰·문의 목록을 처음부터 보여 줌
  renderHome();
})();
