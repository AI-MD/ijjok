# 이쪽 — 운영 셋업 (비공개, 커밋만·GitHub 공개 레포엔 이 파일 올리지 말 것)

## 구조
- 프론트: 단일 `index.html` (바닐라 JS) → GitHub Pages
- 데이터·인증·사진: **별도 Supabase 프로젝트** `gayworld` (ref `atfeiupmujpzhgpgprms`) — 주락과 완전 분리
- 엣지 함수: `feed`(둘러보기·매칭·거리·서명URL), `moderate`(프로필 심사)
- 심사 콘솔: `/mgr-x9k2/` (은닉 경로, 서버 인가)

## 보안 원칙 (민감정보 = 성적지향 → 최고 등급)
- 사진 버킷 **비공개** — feed 함수가 5분 서명 URL만 발급, 원본 URL 노출 없음
- 위치 좌표는 `profile_loc`(owner 전용 RLS)에만 — **누구도 타인 좌표를 못 읽음**, feed 함수가 거리(km/m)만 반환
- 프로필은 **심사(pending)→승인(approved)**만 노출, status 위변조는 트리거로 차단(운영자만 승인)
- 차단은 양방향 비노출, 신고는 운영자만 조회, 열람자 워터마크

## 첫 배포 (사장님)
1. **GitHub 새 레포** 생성(예: `ijjok`) → 이 폴더를 push:
   ```
   cd ~/Documents/files/ijjok-web
   git remote add origin https://github.com/<계정>/<레포>.git
   git branch -M main && git push -u origin main
   ```
   레포 Settings → Pages → Source: main / root → 배포 URL 확인
2. **Supabase auth 허용목록**에 실제 배포 도메인 추가:
   대시보드 → Authentication → URL Configuration → Site URL + Redirect URLs에 `https://<계정>.github.io` (또는 커스텀 도메인)
3. **운영자(심사) 지정**: 본인이 index.html에서 이메일 가입 → `/mgr-x9k2/`에서 로그인 → 뜨는 **내 UID** 복사 →
   ```
   supabase secrets set ADMIN_UIDS=<내UID> --project-ref atfeiupmujpzhgpgprms
   supabase functions deploy moderate --project-ref atfeiupmujpzhgpgprms
   ```
   이후 `/mgr-x9k2/`에서 대기 프로필을 승인/거부

## 이메일 인증
- 현재 `mailer_autoconfirm=true`(가입 즉시 사용). 스팸 우려 시 대시보드에서 이메일 인증 켜기.

## 다음(로드맵)
- 1:1 채팅(Supabase Realtime, 매칭된 사이만) · 신고 누적 자동 숨김 · 프로필 사진 여러 장 · 관심사 기반 추천 가중치
