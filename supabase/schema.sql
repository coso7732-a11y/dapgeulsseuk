-- 답글쓱 소개 페이지 폼 3개를 저장할 표
-- 사용법: Supabase 화면 왼쪽 메뉴 SQL Editor → New query → 이 내용을 붙여 넣고 Run
-- created_at(신청·접수 시각)은 저장할 때 자동으로 들어갑니다.

-- 사전 신청
create table if not exists public.pre_signups (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  shop_type text,            -- 자체몰 / 스마트스토어 / 기타 (선택)
  scale text,                -- 혼자 / 소수 (선택)
  email text not null,
  consent boolean not null   -- 개인정보 동의 (필수)
);

-- 문의
create table if not exists public.inquiries (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  inquiry_type text,         -- 사용방법 / 체험·가격·결제 / 오류 / 기능 제안 / 기타 (선택)
  content text not null,
  email text not null,
  consent boolean not null
);

-- 제휴 문의
create table if not exists public.partner_inquiries (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  company text,              -- 회사 이름 (선택)
  content text not null,
  email text not null,
  consent boolean not null
);

-- 보안: 행 수준 보안(RLS)을 켜고 정책은 만들지 않습니다.
-- → 공개 키(publishable/anon)로는 아무도 읽거나 쓸 수 없고,
--   서버에 둔 비밀 키(secret)로만 저장됩니다. 저장된 내용은 Supabase 화면(Table Editor)에서 봅니다.
alter table public.pre_signups enable row level security;
alter table public.inquiries enable row level security;
alter table public.partner_inquiries enable row level security;
