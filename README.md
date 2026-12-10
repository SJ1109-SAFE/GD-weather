# 강원개발공사 기상안전 모니터링 시스템

2026년 12월 10일 운영 배포본인 버전 15(소스 커밋 `0251242`)를 기준으로 구성했습니다. 화면, 사업소 17곳의 기본 이름·주소·좌표, 강원 지도 및 기상·안전보고 기능을 유지했습니다.

## GitHub에서 Vercel로 배포

1. ZIP을 풀고 GitHub에 새 저장소를 만듭니다. 압축을 푼 폴더 **안의** `api`, `lib`, `public`, `scripts` 폴더와 설정 파일을 저장소 최상위에 올립니다. GitHub의 **Add file → Upload files**를 사용할 수 있습니다.
2. [Vercel 새 프로젝트](https://vercel.com/new/import)에서 GitHub 저장소를 선택한 후 **Import**를 누릅니다. **Root Directory**는 `vercel.json`이 놓인 폴더이며 **Framework Preset**은 **Other**입니다.
3. **Deploy**를 누릅니다. 빌드 명령과 출력 폴더는 `vercel.json`의 `npm run build` 및 `dist` 설정을 사용합니다. 별도 환경변수나 API 키 입력이 필요하지 않습니다.
4. 배포가 끝나면 새 주소에서 지도와 기상 정보가 표시되는지 확인합니다. 사이트 주소는 Vercel 프로젝트의 **Settings → Domains**에서 관리할 수 있습니다.

[GitHub 공식 업로드 안내](https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository) · [Vercel GitHub 공식 안내](https://vercel.com/docs/git/vercel-for-github)

## 파일 구성

| 경로 | 내용 |
| --- | --- |
| `public/` | HTML, 스타일, 화면 로직, 사업소·관측소·지도 데이터, 로고와 계절 배경 |
| `api/` | 관측, 특보·적설 현황, 기간별 적설 변화, 현장별 상세기상 함수 |
| `lib/` | 기상청 날씨누리 응답 해석과 API 공통 처리 |
| `scripts/build.mjs` | 정적 배포 파일 생성과 캐시용 파일명 부여 |
| `package.json`, `package-lock.json`, `vercel.json` | Node.js 및 Vercel 배포 설정 |

기상 자료는 Vercel 함수가 기상청 날씨누리에서 직접 조회합니다. 함수 실행 리전은 서울(`icn1`)이며, 변경되지 않은 JS·CSS·이미지는 브라우저가 다시 사용할 수 있습니다. 지역별 자료와 예보는 기존 조회 방식을 유지합니다. 기존 ChatGPT Sites와 Cloudflare의 별도 사이트에 호출을 보내지 않습니다.

기존 주소의 브라우저에 저장한 상황·피해보고와 수동 입력 좌표는 새 주소에 자동으로 옮겨지지 않습니다. 보고 내역은 기존 사이트에서 **CSV 내려받기**로 보관할 수 있고, 수동 입력 좌표는 새 사이트에서 다시 설정할 수 있습니다.

## 기존 사이트 변경사항 자동 반영

동기화 방향은 **기존 ChatGPT 사이트 → GitHub 기본 브랜치 → Vercel 운영 주소**입니다. GitHub Actions가 매시간 17분과 47분에 공개 배포본을 확인합니다. 변경된 화면 파일과 사업소 정보가 있을 때 GitHub에 기록하고 Vercel에 배포합니다. GitHub 실행 대기와 Vercel 빌드에 따라 실제 반영 시간은 달라질 수 있습니다.

### 한 번만 설정

1. 위의 배포 절차로 ZIP의 전체 내용물을 GitHub에 올리고 Vercel 프로젝트를 생성합니다. 업로드 후 GitHub 저장소에 `.github/workflows/sync-weather-site.yml` 파일이 보이는지 확인합니다.
2. 프로젝트 폴더에서 `npx vercel link`를 실행하고 방금 만든 **Vercel 프로젝트를 선택**합니다. 그다음 생긴 `.vercel/project.json`의 `orgId`와 `projectId`를 확인합니다. 이 파일은 GitHub에 올리지 않습니다.
3. [Vercel 액세스 토큰](https://vercel.com/account/tokens)을 만들고 아래 값을 GitHub의 **Settings → Secrets and variables → Actions → New repository secret**에 각각 저장합니다.

   | GitHub Secret | 넣을 값 |
   | --- | --- |
   | `VERCEL_TOKEN` | Vercel 액세스 토큰 |
   | `VERCEL_ORG_ID` | `.vercel/project.json`의 `orgId` |
   | `VERCEL_PROJECT_ID` | `.vercel/project.json`의 `projectId` |

4. GitHub **Actions → Sync weather site to Vercel → Run workflow**로 첫 실행을 확인합니다. 이후에는 설정한 예약 주기에 실행됩니다. Actions가 기본 브랜치에 변경사항을 커밋할 수 있어야 하므로, 조직 정책이나 브랜치 규칙으로 차단할 경우 해당 저장소 관리자에게 설정을 확인해 달라고 요청합니다.

### 반영 범위

- 기존 사이트에 **배포된** HTML, 연결된 JS·CSS, 이미지·글꼴과 사업소 데이터가 동기화 대상입니다. 앞으로 화면과 사업소를 수정할 때 기존 사이트를 기준으로 관리합니다.
- 기상청 연동 서버 함수는 ZIP에 포함된 독립 Vercel 코드가 실행합니다. 원본 플랫폼의 비공개 서버 코드나 새로운 API는 공개 화면에서 가져올 수 없으므로, 서버 로직 변경이 필요하면 GitHub의 `api/` 또는 `lib/`에도 해당 변경을 적용합니다.
- 브라우저에 저장된 안전보고와 수동 입력 좌표는 주소별로 저장됩니다.
- 원본 접속, 필수 파일 다운로드, 빌드 중 오류가 나면 새 운영 배포를 진행하지 않습니다. Vercel 배포만 실패한 경우 다음 실행에서 해당 변경의 배포를 다시 시도합니다.

[GitHub 예약 실행 안내](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) · [Vercel GitHub Actions 공식 안내](https://vercel.com/kb/guide/how-can-i-use-github-actions-with-vercel)
