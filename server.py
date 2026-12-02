"""답글쓱 MVP 서버 (1단계: 모의 모드)

하는 일
1. public 폴더의 웹페이지 파일과 data 폴더의 가상 데이터를 브라우저에 보여 줍니다.
2. /api/reply  : 답글 초안을 돌려줍니다. (kind: "review" 리뷰 답글 / "inquiry" 문의 답글)
3. /api/report : 리뷰 분류 결과와 할 일 3줄을 돌려줍니다.

MOCK=1 로 실행하면 AI 대신 data 폴더의 샘플 결과를 돌려줍니다.
MOCK 없이 실행하면 ai.py 를 통해 AI(Claude)에게 묻습니다. (2단계)
AI 키는 Vercel 환경변수(OPENAI_API_KEY)에만 두고, 화면이나 이 파일에 적지 않습니다.

실행: MOCK=1 python3 server.py  → 모의 모드
      python3 server.py         → AI 모드
브라우저에서 http://localhost:8123
"""

import json
import os
import re
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / "public"
DATA = ROOT / "data"
PORT = int(os.environ.get("PORT", "8123"))
MOCK = os.environ.get("MOCK", "0") == "1"

TONES = ("친근한", "정중한", "간결한")


def load_json(name):
    with open(DATA / name, encoding="utf-8") as f:
        return json.load(f)


def with_period(text):
    """문장 끝에 마침표가 없으면 붙여서 다음 문장과 자연스럽게 이어지게 합니다."""
    text = text.strip()
    if text and text[-1] not in ".!?。":
        text += "."
    return text


# ---------- 답글 초안 ----------

def fill(template, values):
    for key, val in values.items():
        template = template.replace("{" + key + "}", val)
    return re.sub(r"\s+", " ", template).strip()


def mock_reply(payload):
    """kind 가 "review" 면 리뷰 답글, "inquiry" 면 문의 답글을 만듭니다."""
    kind = payload.get("kind") or "review"
    text = (payload.get("text") or "").strip()
    rating = int(payload.get("rating") or 0)
    tone = payload.get("tone") if payload.get("tone") in TONES else "친근한"
    store = payload.get("store") or {}
    if not text:
        return 400, {"error": "내용이 비어 있어요."}

    sample = load_json("sample_reply.json")
    ph = sample["placeholders"]
    values = {
        "호칭": (store.get("customerCall") or "").strip() or ph["호칭"],
        "교환안내": with_period(store.get("exchangePolicy") or "") or ph["교환안내"],
        "배송안내": with_period(store.get("shippingPolicy") or "") or ph["배송안내"],
        "문의채널": (store.get("contactChannel") or "").strip() or ph["문의채널"],
        "인사말": (store.get("closing") or "").strip() or ph["인사말"],
    }

    if kind == "inquiry":
        inq = sample["inquiry"]
        # 모의 모드: 문의 내용에 든 낱말로 주제를 고릅니다. 맞는 게 없으면 '정책 없음'.
        topic = next((t for t, words in inq["keywords"].items()
                      if any(w in text for w in words)), "정책 없음")
        draft = fill(" ".join([inq["opening"][tone], inq["body"][topic], inq["closing"][tone]]), values)
        return 200, {
            "draft": draft, "topic": topic, "mock": True,
            "note": f"모의 모드: 문의 낱말로 '{topic}' 틀을 골랐어요. 2단계에서는 AI가 문의 내용을 읽고 씁니다.",
        }

    # 리뷰: 모의 모드에서는 별점으로만 불만/칭찬 틀을 고릅니다. (실제 판단은 2단계 AI가 리뷰 내용으로 함)
    tpl = "complaint" if rating <= 3 else "praise"
    return 200, {
        "draft": fill(sample[tpl][tone], values),
        "topic": "불만" if tpl == "complaint" else "칭찬",
        "mock": True,
        "note": "모의 모드: 별점으로 불만/칭찬 틀을 골랐어요. 2단계에서는 AI가 리뷰 내용을 읽고 씁니다.",
    }




# ---------- 리포트 ----------

# 가상 데이터 2종: 주간 15행, 월간 40행. 이름 → (리뷰 CSV, 리포트·개선·홍보 샘플 결과 파일)
SAMPLE_SETS = {
    "weekly": {"csv": "sample_reviews.csv", "report": "sample_report.json",
               "improve": "sample_improve.json", "promo": "sample_promo.json"},
    "monthly": {"csv": "sample_reviews_monthly.csv", "report": "sample_report_monthly.json",
                "improve": "sample_improve_monthly.json", "promo": "sample_promo_monthly.json"},
    # '지난 기간과 비교' 시연용 10월 데이터 (리포트만 있음)
    "prev_monthly": {"csv": "sample_reviews_prev_month.csv", "report": "sample_report_prev_month.json"},
    # '지난주보다 이렇게 변했어요' 시연용 지난주(11월 9일~15일) 데이터 (리포트만 있음)
    "prev_weekly": {"csv": "sample_reviews_prev_week.csv", "report": "sample_report_prev_week.json"},
}


def read_sample_csv(name):
    out = {}
    with open(DATA / name, encoding="utf-8") as f:
        for line in f.read().strip().splitlines()[1:]:
            parts = line.split(",", 4)
            out[parts[0]] = parts[4].strip()
    return out


def which_sample(rows):
    """넣은 리뷰가 어느 가상 데이터에서 왔는지 (번호와 내용이 모두 맞아야 함). 아니면 None"""
    if not rows:
        return None
    for name, files in SAMPLE_SETS.items():
        sample = read_sample_csv(files["csv"])
        if all(sample.get(r.get("review_id")) == (r.get("리뷰내용") or "").strip() for r in rows):
            return name
    return None


def not_sample(rows):
    """가상 데이터에 없는 리뷰 번호 목록 (예전 이름 그대로 둠)"""
    if which_sample(rows):
        return []
    return [r.get("review_id", "") for r in rows]


SAMPLE_ONLY = ("모의 모드의 샘플 결과는 '가상 데이터 불러오기'로 넣은 리뷰(주간 15행, 월간 40행)에만 있어요. "
               "다른 리뷰는 AI 모드에서 만들어집니다.")

def mock_report(payload):
    rows = payload.get("rows") or []
    if not rows:
        return 400, {"error": "리뷰가 없어요."}

    which = which_sample(rows)
    unknown = [] if which else [r.get("review_id", "") for r in rows]
    if unknown:
        return 422, {
            "error": SAMPLE_ONLY,
            "unmatched": unknown[:10],
        }

    sample = load_json(SAMPLE_SETS[which]["report"])
    by_id = {c["review_id"]: c for c in sample["classifications"]}
    return 200, {
        "classifications": [by_id[r["review_id"]] for r in rows],
        "todos": sample["todos"],
        "mock": True,
    }




# ---------- 차별화 기능: 상세페이지 개선 문구 / 칭찬 리뷰 홍보 문구 ----------

def mock_improve(payload):
    rows = payload.get("rows") or []
    which = which_sample(rows)
    if not which or "improve" not in SAMPLE_SETS[which]:
        return 422, {"error": SAMPLE_ONLY}
    # 근거 번호는 지금 넣은 리뷰와 불러온 문의에 있는 것만 남깁니다.
    valid = {r.get("review_id") for r in rows} | {str(q.get("id")) for q in payload.get("inquiries") or []}
    out = []
    for s in load_json(SAMPLE_SETS[which]["improve"])["suggestions"]:
        ids = [x for x in s["evidence_ids"] if x in valid]
        if ids:
            out.append({**s, "evidence_ids": ids})
    return 200, {"suggestions": out, "mock": True}


def mock_promo(payload):
    rows = payload.get("rows") or []
    which = which_sample(rows)
    if not which or "promo" not in SAMPLE_SETS[which]:
        return 422, {"error": SAMPLE_ONLY}
    sample = load_json(SAMPLE_SETS[which]["promo"])
    sample.pop("_설명", None)
    return 200, {**sample, "mock": True}


# 2단계: 모의 모드가 아니면 ai.py 의 AI 연결을 씁니다.
if MOCK:
    ROUTES = {"/api/reply": mock_reply, "/api/report": mock_report,
              "/api/improve": mock_improve, "/api/promo": mock_promo}
else:
    import ai

    # 시연 안전장치: AI가 키·결제·사용량·연결 문제로 실패하면 미리 만든 샘플 결과로 대신 답합니다.
    # (입력 내용이 잘못된 경우나 AI가 거절한 경우는 그대로 오류를 보여 줌)
    FALLBACK_STATUSES = {401, 403, 429, 500, 502, 503}
    FALLBACK_NOTE = "AI 연결이 지금 안 돼서, 미리 만든 샘플 결과를 보여 드려요."

    def with_fallback(ai_fn, mock_fn):
        def run(payload):
            status, body = ai_fn(payload)
            if status not in FALLBACK_STATUSES:
                return status, body
            m_status, m_body = mock_fn(payload)
            if m_status != 200:
                return status, body  # 샘플로도 못 만들면 원래 AI 오류를 보여 줌
            print(f"[시연 안전장치] AI 오류 {status} → 샘플 결과로 대신함")
            return 200, {**m_body, "mock": True, "fallback": True, "note": FALLBACK_NOTE,
                         "aiError": body.get("error", "")}
        return run

    ROUTES = {"/api/reply": with_fallback(ai.ai_reply, mock_reply),
              "/api/report": with_fallback(ai.ai_report, mock_report),
              "/api/improve": with_fallback(ai.ai_improve, mock_improve),
              "/api/promo": with_fallback(ai.ai_promo, mock_promo)}

# 소개 페이지 폼 3개 (모의 모드·AI 모드 모두 같은 저장 기능을 씀)
import forms  # noqa: E402
ROUTES["/api/form"] = forms.submit


def mode_status():
    if MOCK:
        return {"mode": "mock"}
    return {"mode": "ai", **ai.status()}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PUBLIC), **kwargs)

    def translate_path(self, path):
        # /data/... 주소는 data 폴더의 가상 데이터를 보여 줌
        clean = path.split("?", 1)[0].split("#", 1)[0]
        if clean.startswith("/data/"):
            name = Path(clean).name
            target = DATA / name
            if name.endswith((".csv",)) and target.is_file():
                return str(target)
            return str(DATA / "__없음__")
        return super().translate_path(path)

    def do_GET(self):
        if self.path == "/api/status":
            return self.send_json(200, mode_status())
        return super().do_GET()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_json(self, status, body):
        data = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        handler = ROUTES.get(self.path)
        if not handler:
            return self.send_json(404, {"error": "없는 주소예요."})
        try:
            length = int(self.headers.get("Content-Length") or 0)
            if length > 2_000_000:
                return self.send_json(413, {"error": "입력이 너무 커요."})
            payload = json.loads(self.rfile.read(length) or b"{}")
        except (ValueError, json.JSONDecodeError):
            return self.send_json(400, {"error": "보낸 내용을 읽지 못했어요."})
        try:
            status, body = handler(payload)
        except Exception as e:  # 예상 못 한 오류도 화면에는 쉬운 말로 알려 줌
            print(f"[오류] {self.path}: {type(e).__name__}: {e}")
            status, body = 500, {"error": "서버에서 예상 못 한 오류가 났어요. 서버 창의 [오류] 줄을 확인해 주세요."}
        self.send_json(status, body)


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    if MOCK:
        mode = "모의 모드(샘플 결과)"
    else:
        st = ai.status()
        mode = f"AI 모드 · 모델 {st['model']} · 키 {'있음' if st['hasKey'] else '없음 (OPENAI_API_KEY 환경변수 필요)'}"
    print(f"답글쓱 서버 시작: http://localhost:{PORT}  [{mode}]")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
