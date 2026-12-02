/* 소개 페이지: 폼 탭 전환과 제출 (저장은 서버의 /api/form → forms.py 가 함) */
(function () {
  "use strict";
  const card = document.querySelector(".form-card");
  if (!card) return;

  const forms = [...card.querySelectorAll(".lp-form")];
  const tabs = [...card.querySelectorAll(".form-tab")];
  const msg = document.getElementById("form-msg");
  const submit = document.getElementById("form-submit");
  const consent = document.getElementById("consent");
  const SUBMIT_LABEL = { presignup: "사전 신청하기", inquiry: "문의 보내기", partner: "제휴 문의 보내기" };
  let current = "presignup";

  function setMsg(text, kind) {
    msg.textContent = text || "";
    msg.className = "form-msg" + (kind ? " " + kind : "");
  }

  function showForm(name) {
    current = name;
    tabs.forEach((t) => t.classList.toggle("active", t.dataset.formTab === name));
    forms.forEach((f) => { f.hidden = f.dataset.form !== name; });
    submit.textContent = SUBMIT_LABEL[name];
    submit.disabled = false;
    setMsg("");
  }

  tabs.forEach((t) => t.addEventListener("click", () => showForm(t.dataset.formTab)));

  // '사전 신청하기'처럼 다른 구역에서 특정 폼으로 바로 가는 링크
  document.querySelectorAll('a[data-form-tab]').forEach((a) =>
    a.addEventListener("click", () => showForm(a.dataset.formTab)));

  submit.addEventListener("click", async () => {
    const form = forms.find((f) => f.dataset.form === current);
    const body = { form: current, consent: consent.checked };
    new FormData(form).forEach((v, k) => { body[k] = String(v).trim(); });

    // 화면에서 먼저 간단히 확인 (서버도 한 번 더 확인함)
    if (!body.email) return setMsg("이메일을 적어 주세요.", "error");
    if ("content" in body && !body.content) return setMsg("문의 내용을 적어 주세요.", "error");
    if (!consent.checked) return setMsg("개인정보 수집·이용에 동의해야 제출할 수 있어요.", "error");

    submit.disabled = true;
    submit.textContent = "보내는 중…";
    try {
      const res = await fetch("/api/form", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "보내지 못했어요. 잠시 뒤 다시 시도해 주세요.");
      form.reset();
      consent.checked = false;
      setMsg(data.message, "ok");
      submit.textContent = "제출 완료";
    } catch (err) {
      setMsg(err.message === "Failed to fetch" ? "서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요." : err.message, "error");
      submit.disabled = false;
      submit.textContent = SUBMIT_LABEL[current];
    }
  });

  // 제출 완료 뒤 다시 입력하면 새로 보낼 수 있게
  card.addEventListener("input", () => {
    if (submit.textContent === "제출 완료") { submit.disabled = false; submit.textContent = SUBMIT_LABEL[current]; }
  });
})();
