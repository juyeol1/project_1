# 우리의 기념일 캘린더

기념일을 달력에 기록하고 사진·글을 남기는 정적 웹사이트(GitHub Pages).
관리자가 웹에서 추가·수정한 내용은 GitHub API로 이 저장소에 **직접 커밋**되어 실제 소스(`data/events.json`, `images/`)에 반영됩니다.

## 구조
- `index.html`, `style.css`, `app.js` — 사이트
- `config.js` — 저장소/브랜치/제목 설정
- `data/events.json` — 기념일 데이터
- `images/` — 업로드된 사진 (자동 축소된 JPG)

## 배포 (최초 1회)
1. 이 코드가 `main` 브랜치에 있어야 합니다.
2. 저장소 **Settings → Pages → Build and deployment**: Source `Deploy from a branch`, Branch `main` / `(root)` 저장.
3. 1~2분 후 `https://juyeol1.github.io/project_1/` 에서 열립니다.

## 관리자 권한 (편집)
편집은 **이 저장소에 쓰기 권한이 있는 GitHub 토큰**으로만 가능합니다. 방문자는 보기만 할 수 있습니다.
1. GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token
2. Repository access: **Only select repositories → project_1**
3. Permissions → Repository permissions → **Contents: Read and write**
4. 사이트에서 `관리자` 버튼 → 토큰 입력

토큰은 소스에 저장되지 않고 본인 브라우저에만 보관됩니다. 공용 PC에서는 "로그인 유지"를 체크하지 마세요.

## 반영 시간
저장하면 즉시 커밋되고, GitHub Pages 재배포 후(보통 1~2분) 모든 방문자에게 보입니다.
