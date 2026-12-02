/* 답글쓱 계산 부분 (AI 없음)
 * - CSV 읽기, 입력 검사, 원인별 집계, 합계 검산
 * - 화면과 상관없이 계산만 하므로, 나중에 테스트하기 쉽습니다.
 */
(function (root) {
  "use strict";

  // 리뷰 CSV에 꼭 있어야 하는 열 5개 (PRD 9장)
  const REQUIRED_COLUMNS = ["review_id", "작성일", "상품군", "별점", "리뷰내용"];
  // 문의 CSV 열 4개 (별점 없음)
  const INQUIRY_COLUMNS = ["inquiry_id", "작성일", "상품군", "문의내용"];

  // 분류 8개 (PRD 8장). 순서는 개수가 같을 때의 표시 순서로도 씁니다.
  const CATEGORIES = [
    "배송", "포장", "상품 품질", "사이즈·상품정보 불일치",
    "응대·교환·환불", "안내 부족", "칭찬", "판단불가",
  ];
  const NON_COMPLAINT = ["칭찬", "판단불가"];

  /** CSV 글을 줄과 칸으로 나눕니다. 따옴표("...") 안의 쉼표·줄바꿈도 처리합니다. */
  function parseCSV(text) {
    const rows = [];
    let row = [], cell = "", inQuotes = false;
    const s = text.replace(/^﻿/, ""); // 엑셀이 붙이는 BOM 제거
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (inQuotes) {
        if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') inQuotes = false;
        else cell += ch;
      } else if (ch === '"') inQuotes = true;
      else if (ch === ",") { row.push(cell); cell = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && s[i + 1] === "\n") i++;
        row.push(cell); rows.push(row); row = []; cell = "";
      } else cell += ch;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    // 완전히 빈 줄은 버림
    return rows.filter((r) => r.some((c) => c.trim() !== ""));
  }

  /**
   * CSV를 검사합니다 (PRD 1-4).
   * columns: 꼭 있어야 하는 열 목록 (기본은 리뷰 5개 열)
   * 돌려주는 값: { rows: [{review_id, 작성일, 상품군, 별점, 리뷰내용}], errors: ["쉬운 문장", ...] }
   */
  function validateCSV(text, columns) {
    const COLS = columns || REQUIRED_COLUMNS;
    const idCol = COLS[0];
    const errors = [];
    if (!text || !text.trim()) {
      return { rows: [], errors: ["CSV 칸이 비어 있어요. 붙여 넣거나 파일을 올려 주세요."] };
    }
    const table = parseCSV(text);
    const header = table[0].map((h) => h.trim());
    const missing = COLS.filter((c) => !header.includes(c));
    const extra = header.filter((h) => !COLS.includes(h));
    if (missing.length) {
      errors.push(`열 이름이 맞지 않아요. 없는 열: ${missing.join(", ")}` +
        (extra.length ? ` / 모르는 열: ${extra.join(", ")}` : "") +
        ` (필요한 열: ${COLS.join(", ")})`);
      return { rows: [], errors };
    }
    if (table.length < 2) {
      return { rows: [], errors: ["열 이름 줄만 있고 리뷰가 없어요."] };
    }

    const idx = Object.fromEntries(COLS.map((c) => [c, header.indexOf(c)]));
    const rows = [];
    const seen = new Set();
    table.slice(1).forEach((cells, i) => {
      const line = i + 2; // 사람이 보는 줄 번호 (첫 줄이 열 이름)
      if (cells.length !== header.length) {
        errors.push(`${line}번째 줄: 칸 수가 ${cells.length}개예요. ${header.length}개여야 해요. (리뷰에 쉼표가 있으면 리뷰 내용을 "큰따옴표"로 감싸 주세요.)`);
        return;
      }
      const r = {};
      COLS.forEach((c) => { r[c] = (cells[idx[c]] || "").trim(); });
      const empties = COLS.filter((c) => !r[c]);
      if (empties.length) errors.push(`${line}번째 줄: 빈 칸이 있어요 (${empties.join(", ")}).`);
      if (COLS.includes("별점") && r.별점 && !/^[1-5]$/.test(r.별점)) errors.push(`${line}번째 줄: 별점은 1~5 사이 숫자여야 해요 (지금: ${r.별점}).`);
      if (r.작성일 && !/^\d{4}-\d{2}-\d{2}$/.test(r.작성일)) errors.push(`${line}번째 줄: 작성일은 2026-11-16 모양으로 적어 주세요 (지금: ${r.작성일}).`);
      if (r[idCol]) {
        if (seen.has(r[idCol])) errors.push(`${line}번째 줄: ${idCol} ${r[idCol]}가 겹쳐요.`);
        seen.add(r[idCol]);
      }
      rows.push(r);
    });
    return { rows: errors.length ? [] : rows, errors };
  }

  /**
   * 원인별 집계 (PRD 1-8, 출력 ② 원인별 요약)
   * classifications: [{review_id, categories: [...]}]
   * 돌려주는 값: [{category, count, ids: [...]}] — 개수 많은 순, 같으면 CATEGORIES 순
   */
  function aggregate(classifications) {
    const map = new Map(CATEGORIES.map((c) => [c, []]));
    classifications.forEach((c) => {
      c.categories.forEach((cat) => {
        if (!map.has(cat)) map.set(cat, []);
        map.get(cat).push(c.review_id);
      });
    });
    return [...map.entries()]
      .map(([category, ids]) => ({ category, count: ids.length, ids }))
      .filter((x) => x.count > 0)
      .sort((a, b) => b.count - a.count ||
        CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category));
  }

  /** 불만 원인만 (칭찬·판단불가 제외) */
  function complaintsOnly(summary) {
    return summary.filter((x) => !NON_COMPLAINT.includes(x.category));
  }

  /** 복합 리뷰 = 분류가 2개 이상인 리뷰 */
  function isComplex(c) { return c.categories.length >= 2; }
  function needsCheck(c) { return isComplex(c) || c.categories.includes("판단불가"); }

  /**
   * 합계 검산 (PRD 11장 1번)
   * 분류 합계 = 리뷰 수 + 복합 리뷰의 추가 분류 수 인지 계산합니다.
   */
  function checkTotals(rows, classifications) {
    const reviewCount = rows.length;
    const total = classifications.reduce((n, c) => n + c.categories.length, 0);
    const complex = classifications.filter(isComplex);
    const extra = complex.reduce((n, c) => n + (c.categories.length - 1), 0);
    const unknown = classifications.filter((c) => c.categories.includes("판단불가")).map((c) => c.review_id);
    const rowIds = rows.map((r) => r.review_id).sort().join(",");
    const clsIds = classifications.map((c) => c.review_id).sort().join(",");
    const invalid = classifications.filter((c) => !c.categories.length ||
      c.categories.some((cat) => !CATEGORIES.includes(cat))).map((c) => c.review_id);
    return {
      reviewCount, total, extra,
      complexIds: complex.map((c) => c.review_id),
      unknownIds: unknown,
      sameReviews: rowIds === clsIds,   // 모든 리뷰가 빠짐없이 분류됐는지
      invalidIds: invalid,              // 분류가 비었거나 8개 밖인 리뷰
      pass: total === reviewCount + extra && rowIds === clsIds && !invalid.length,
    };
  }

  /** 평균 별점 (소수 첫째 자리) */
  function averageRating(rows) {
    if (!rows.length) return 0;
    const sum = rows.reduce((n, r) => n + Number(r.별점), 0);
    return Math.round((sum / rows.length) * 10) / 10;
  }

  /** 작성일 처음~끝 */
  function dateRange(rows) {
    const ds = rows.map((r) => r.작성일).filter(Boolean).sort();
    return ds.length ? { from: ds[0], to: ds[ds.length - 1] } : null;
  }

  /** 쓰고 싶지 않은 표현이 초안에 있는지 찾기 */
  function findBanned(text, bannedCsv) {
    return (bannedCsv || "").split(",").map((w) => w.trim()).filter((w) => w && text.includes(w));
  }

  /** 분류 결과 → 원인별 건수 { "배송": 9, ... } (지난 기간과 비교할 때 씀) */
  function countByCategory(classifications) {
    const m = {};
    (classifications || []).forEach((c) => c.categories.forEach((x) => { m[x] = (m[x] || 0) + 1; }));
    return m;
  }

  /**
   * 지난 기간과 이번 기간의 원인별 건수를 비교합니다. (검증)
   * 돌려주는 값: [{category, prev, cur, diff}] — 불만 원인 먼저(이번 건수 많은 순), 칭찬·판단불가는 뒤에
   */
  function comparePeriods(prevCounts, curCounts) {
    return CATEGORIES
      .map((cat) => {
        const prev = prevCounts[cat] || 0, cur = curCounts[cat] || 0;
        return { category: cat, prev, cur, diff: cur - prev };
      })
      .filter((r) => r.prev || r.cur)
      .sort((x, y) =>
        NON_COMPLAINT.includes(x.category) - NON_COMPLAINT.includes(y.category) ||
        y.cur - x.cur || CATEGORIES.indexOf(x.category) - CATEGORIES.indexOf(y.category));
  }

  // 가게 규정에 없으면 함부로 쓰면 안 되는 '약속' 표현 (③ 위험한 약속 경고)
  const RISKY_PHRASES = [
    "환불해 드", "환불해드", "환불 처리해 드", "전액 환불", "보상해 드", "보상해드", "보상", "배상",
    "무료로", "무상", "쿠폰", "적립금", "포인트", "할인해 드", "새 상품으로", "다시 보내 드", "재발송",
    "100%", "무조건", "책임지",
  ];

  /**
   * 초안에 있는 약속 표현 중, 가게 규정(교환·환불 안내 + 배송 안내)에 없는 것을 찾습니다.
   * 예: 규정에 '쿠폰' 이야기가 없는데 초안에 "쿠폰을 드릴게요"가 있으면 → ["쿠폰"]
   */
  function findRiskyPromises(text, settings) {
    const policy = [(settings || {}).exchangePolicy, (settings || {}).shippingPolicy].join(" ");
    return RISKY_PHRASES.filter((w) => (text || "").includes(w) && !policy.includes(w));
  }

  /** [대괄호] 빈자리가 있는지 */
  function hasBlank(text) { return /\[[^\]]+\]/.test(text || ""); }

  /* ---------- 홈: 먼저 답할 급한 리뷰·문의 ---------- */
  // 돈·불량·파손·답변 지연처럼 늦게 답하면 더 화나는 말들
  // 찾을 낱말 → 화면에 보일 이름
  const URGENT_WORDS = {
    "환불": "환불", "불량": "불량",
    "파손": "파손", "깨져": "파손", "깨짐": "파손", "금이": "파손", "찢어": "파손",
    "누락": "누락", "잘못 배송": "오배송", "다른 주소": "오배송",
    "답변이 없": "답변 지연", "답변 없": "답변 지연", "연락이 없": "답변 지연",
    "미뤄": "처리 지연", "안 와": "미도착", "안 왔": "미도착", "오지 않": "미도착",
  };

  /**
   * 급한 이유 목록. 별점 1~2점이거나 위 낱말이 있으면 급함. 없으면 빈 목록
   * 예: { rating: 1, text: "환불 처리가 미뤄져요" } → ["별점 1점", "환불", "처리 지연"]
   */
  function urgentReasons(item) {
    const out = [];
    if (item.rating && item.rating <= 2) out.push(`별점 ${item.rating}점`);
    Object.entries(URGENT_WORDS).forEach(([w, label]) => {
      if ((item.text || "").includes(w) && !out.includes(label)) out.push(label);
    });
    return out;
  }

  /** 답글 대기 중인 건을 급한 순서로: 급한 이유가 많은 것 → 별점 낮은 것 → 오래된 것 */
  function sortByUrgency(items) {
    return items
      .map((x) => ({ ...x, reasons: urgentReasons(x) }))
      .sort((a, b) => b.reasons.length - a.reasons.length
        || (a.rating || 6) - (b.rating || 6)
        || String(a.date).localeCompare(String(b.date)));
  }

  const api = {
    REQUIRED_COLUMNS, INQUIRY_COLUMNS, CATEGORIES, NON_COMPLAINT,
    parseCSV, validateCSV, aggregate, complaintsOnly, isComplex, needsCheck,
    checkTotals, averageRating, dateRange, findBanned, hasBlank, findRiskyPromises, countByCategory, comparePeriods,
    URGENT_WORDS, urgentReasons, sortByUrgency,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Logic = api;
})(typeof window !== "undefined" ? window : globalThis);
