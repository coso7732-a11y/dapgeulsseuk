"""소개 페이지 폼 3개 저장 (사전 신청 / 문의 / 제휴 문의)

- 저장 위치: Supabase (폼마다 표 1개). 표 만드는 SQL 은 supabase/schema.sql 에 있어요.
- 비밀 키는 서버에서만 씁니다. 브라우저·코드·대화에 적지 않아요.
  · AI 키와 같은 방식: Vercel 의 Settings → Environment Variables 에
    SUPABASE_URL, SUPABASE_SECRET_KEY 두 이름으로 넣어요. (.env 파일은 읽지 않음)
- 키가 아직 없으면
  · 내 컴퓨터에서는 data/local_submissions.jsonl 파일에 임시로 저장해 시험할 수 있어요.
  · Vercel 에서는 저장하지 않고 "아직 연결되지 않았어요"라고 알려 줘요.
"""

import json
import os
import re
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
LOCAL_FILE = ROOT / "data" / "local_submissions.jsonl"
KST = timezone(timedelta(hours=9))

MAX_TEXT = 2000   # 문의 내용 최대 글자 수
MAX_SHORT = 100   # 회사 이름 등 짧은 칸 최대 글자 수
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

# 폼마다: Supabase 표 이름, 칸(입력 이름 → 표 칸 이름), 고를 수 있는 값, 필수 칸, 제출 뒤 문구
FORMS = {
    "presignup": {
        "table": "pre_signups",
        "fields": {"shopType": "shop_type", "scale": "scale", "email": "email"},
        "choices": {"shopType": ["자체몰", "스마트스토어", "기타"], "scale": ["혼자", "소수"]},
        "required": ["email"],
        "done": "신청됐어요. 월구독이 정해지면 입력하신 이메일로 먼저 안내드릴게요.",
    },
    "inquiry": {
        "table": "inquiries",
        "fields": {"inquiryType": "inquiry_type", "content": "content", "email": "email"},
        "choices": {"inquiryType": ["사용방법", "체험·가격·결제", "오류", "기능 제안", "기타"]},
        "required": ["email", "content"],
        "done": "접수됐어요. 입력하신 이메일로 24시간 안에 첫 답변을 드릴게요.",
    },
    "partner": {
        "table": "partner_inquiries",
        "fields": {"company": "company", "content": "content", "email": "email"},
        "choices": {},
        "required": ["email", "content"],
        "done": "접수됐어요. 입력하신 이메일로 24시간 안에 첫 답변을 드릴게요.",
    },
}

LABELS = {"email": "이메일", "content": "문의 내용"}


def env(name):
    return (os.environ.get(name) or "").strip().strip('"').strip("'")


def supabase_ready():
    return bool(env("SUPABASE_URL") and env("SUPABASE_SECRET_KEY"))


def clean(form, payload):
    """입력을 검사하고, 표에 넣을 값(dict)과 오류 문장 목록을 돌려줍니다."""
    spec = FORMS[form]
    errors, row = [], {}
    for name, column in spec["fields"].items():
        value = str(payload.get(name) or "").strip()
        limit = MAX_TEXT if name == "content" else MAX_SHORT
        if len(value) > limit:
            errors.append(f"{LABELS.get(name, name)}은(는) {limit}자까지 적을 수 있어요.")
        if name in spec["choices"] and value and value not in spec["choices"][name]:
            errors.append("보기에 없는 값을 골랐어요. 다시 골라 주세요.")
        row[column] = value or None
    for name in spec["required"]:
        if not row[spec["fields"][name]]:
            errors.append(f"{LABELS[name]}을(를) 적어 주세요.")
    if row.get("email") and not EMAIL_RE.match(row["email"]):
        errors.append("이메일 모양이 맞지 않아요. 예: shop@example.com")
    if payload.get("consent") is not True:
        errors.append("개인정보 수집·이용에 동의해야 제출할 수 있어요.")
    row["consent"] = True
    return row, errors


def save_supabase(table, row):
    url = env("SUPABASE_URL").rstrip("/") + "/rest/v1/" + table
    key = env("SUPABASE_SECRET_KEY")
    headers = {"apikey": key, "Content-Type": "application/json", "Prefer": "return=minimal"}
    if key.startswith("eyJ"):  # 예전 방식 service_role 키(JWT)는 Authorization 에도 넣어야 함
        headers["Authorization"] = "Bearer " + key
    req = urllib.request.Request(url, data=json.dumps(row).encode("utf-8"), headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=15) as res:
            return 200 <= res.status < 300
    except urllib.error.HTTPError as e:
        # 키 값은 남기지 않고, 상태 코드와 Supabase 가 준 짧은 설명만 서버 기록에 남김
        print(f"[폼 저장 실패] {table}: HTTP {e.code} {e.read()[:200]!r}")
        return False
    except urllib.error.URLError as e:
        print(f"[폼 저장 실패] {table}: 연결 안 됨 ({e.reason})")
        return False


def save_local(form, row):
    LOCAL_FILE.parent.mkdir(exist_ok=True)
    record = {"form": form, "created_at": datetime.now(KST).isoformat(timespec="seconds"), **row}
    with open(LOCAL_FILE, "a", encoding="utf-8") as f:
        f.write(json.dumps(record, ensure_ascii=False) + "\n")


def submit(payload):
    """POST /api/form — {form: presignup|inquiry|partner, ...칸들, consent: true}"""
    form = payload.get("form")
    if form not in FORMS:
        return 400, {"error": "어떤 폼인지 알 수 없어요. 새로고침 후 다시 시도해 주세요."}
    row, errors = clean(form, payload)
    if errors:
        return 400, {"error": " ".join(dict.fromkeys(errors))}

    if supabase_ready():
        if not save_supabase(FORMS[form]["table"], row):
            return 502, {"error": "저장하지 못했어요. 잠시 뒤 다시 시도해 주세요."}
        return 200, {"ok": True, "message": FORMS[form]["done"]}

    if os.environ.get("VERCEL"):  # 배포된 사이트인데 키가 없음
        return 503, {"error": "아직 접수 저장소가 연결되지 않았어요. 잠시 뒤 다시 시도해 주세요."}
    save_local(form, row)  # 내 컴퓨터 시험용
    return 200, {"ok": True, "message": FORMS[form]["done"], "local": True}
