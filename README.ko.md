# OpenIDEA용 Git Graph

[Sourcetree](https://www.sourcetreeapp.com/)와 VS Code Git Graph 스타일의 커밋 그래프를 [OpenIDEA](https://github.com/l0ng-ai/openidea) 하단 패널에 붙이는 플러그인입니다.

![하단 패널의 Git Graph](docs/screenshot.png)

## 기능

- **커밋 그래프** — 고대비 브랜치 레인(어두운 배경에서 WCAG AA), 머지·HEAD 표시, 토폴로지/날짜 정렬, 불러올 커밋 수 선택.
- **저장소 사이드바** — Working Copy, History, 브랜치(원격 추적 상태 `↑2`, `↓1`, `↑3 ↓1`, 원격 삭제 시 `×`), 원격, 태그, 스태시를 접었다 펼 수 있습니다.
- **Working Copy 화면** — 충돌·스테이징·변경 파일 목록, 파일별 스테이징/해제/되돌리기, 모두 스테이징, 커밋, Amend, `--no-verify`, 커밋 후 Push, 스태시 저장.
- **커밋 상세** — 전체 메시지, 부모, 변경 파일과 증감 줄 수. 파일을 더블클릭하면(또는 선택 후 `Enter`) 이전 리비전과의 변경점을 IDE의 Diff 뷰어로 엽니다.
- **두 커밋 비교** — `Ctrl/Cmd`+클릭으로 두 커밋을 골라 파일별 차이를 봅니다.
- **우클릭 Git 작업** — 체크아웃, 브랜치·태그 생성, 병합, 리베이스, 체리픽, 리버트, 리셋, push/fetch/pull, 스태시 apply/pop/drop/branch, 브랜치 이름 변경·삭제, 원격 브랜치 삭제, 태그 삭제·push.
- **키보드** — `↑`/`↓`(또는 `k`/`j`) 커밋 이동, `/` 검색 포커스, `R` 새로고침, `Esc` 해제.
- **한국어·영어 UI** — 툴바에서 바꾸거나 IDE 언어를 따릅니다.

## 설치

1. [Releases](https://github.com/gimso2x/openidea-git-graph/releases)에서 `gimso2x.git-graph-<버전>.oiplugin`을 내려받습니다.
2. OpenIDEA에서 **Settings > Plugins**를 열고 톱니바퀴 메뉴의 **Install Plugin from Package File...**을 선택합니다.
3. 요청하는 권한을 확인하고 설치하면 하단 패널에 Git Graph 탭이 나타납니다.

OpenIDEA 1.19 이상이 필요합니다(`engines.openidea = "^1.19"`).

## 권한

| 권한 | 이유 |
| --- | --- |
| `project.read` | 열린 프로젝트 루트를 찾아 Git을 올바른 디렉터리에서 실행합니다. |
| `events` | VCS 변경 이벤트를 받아 저장소가 바뀌면 그래프를 새로 읽습니다. |
| `process:git` | `git log`, `branch`, `status`, `diff`와 화면에서 실행한 Git 작업(체크아웃, 병합, 리베이스, push, 리셋 등)을 실행합니다. 그 밖의 명령은 실행하지 않습니다. |
| `clipboard`(선택) | 우클릭 메뉴에서 요청할 때 커밋 해시·메시지·경로를 복사합니다. |

네트워크 권한은 없습니다. 직접 실행한 `fetch`/`pull`/`push`를 통하지 않고는 원격에 접속하지 않습니다.

## 소스에서 빌드

`wasm32-wasip2` 타깃이 있는 Rust와 OpenIDEA 릴리스에 포함된 `openidea-plugin` 도구가 필요합니다.

```sh
rustup target add wasm32-wasip2
cargo build --release --target wasm32-wasip2
cp target/wasm32-wasip2/release/openidea_plugin_git_graph.wasm dist/plugin.wasm
openidea-plugin check
openidea-plugin link .          # 패키징 없이 이 폴더를 IDE에 연결
```

`link` 후 OpenIDEA에서 **Settings > Plugins > Reload**를 누르면 새 빌드가 반영됩니다.

`web/` 아래 웹 뷰는 빌드 단계가 없습니다. `index.html`, `styles.css`, `i18n.js`, `graph.js`, `app.js`를 그대로 읽습니다.

### 테스트

```sh
cargo test
node --check web/app.js && node --check web/graph.js && node --check web/i18n.js
node scripts/check-graph.cjs     # 레인 배치: 두 레인이 같은 열을 쓰지 않는지
```

## 구성

| 경로 | 내용 |
| --- | --- |
| `plugin.toml` | 매니페스트: 하단 패널 뷰, 커맨드, 권한. |
| `src/lib.rs` | WASM 컴포넌트: Git 프로세스 호출, 파싱, 뷰 메시지. |
| `web/index.html` | 뷰 마크업(`data-i18n` 키 포함). |
| `web/styles.css` | 테마 토큰 기반 스타일과 좁은 사이드바 레이아웃. |
| `web/i18n.js` | 영어·한국어 문구. |
| `web/graph.js` | 레인 배치와 SVG 렌더링. |
| `web/app.js` | 상태, 렌더링, 컨텍스트 메뉴, 모달, Git 작업. |
| `locales/ko.json` | 매니페스트 문구의 한국어 번역. |
| `icons/` | 사이드바 아이콘과 플러그인 목록 아이콘. |

## 라이선스

MIT. [LICENSE](LICENSE)를 참고하세요.
