# 창술사 키우기 · gp-sample-game

[지피짱 3D 모델](https://github.com/totokim222111/ai-character-sheets/tree/main/3d-models/chatjip)을 시험하려고 만든 브라우저 3D 액션 로그라이트입니다. 양날창을 든 지피짱이 무너진 국경 요새 안뜰에서 잿빛 군세 140명, 중간보스, 보스와 싸웁니다.

**▶ 플레이: <https://testlancegame.pages.dev>** (PC, 휴대폰 가로 화면)

| 시작 화면 (옷 고르기) | 휴대폰 전투 |
|---|---|
| ![시작 화면](docs/images/title.png) | ![휴대폰 전투](docs/images/battle-mobile.png) |

## 특징

- three.js · TypeScript · Vite. 전투는 60틱 고정 시뮬레이션이고, 같은 시드면 같은 결과가 나오는지 재현 해시로 시험합니다.
- 지피짱: 자켓 입음 / 자켓 벗음을 시작 화면과 준비 화면에서 고릅니다. 시점은 가까이 · 중간 · 멀리 3단계.
- 평타 4연타, 누르고 있으면 이어지는 스매시, 크리 뒤 퓨리(이동 입력 방향으로 돌진), 구르기, 달리며 쓰는 대시 스매시, 기물 들어 던지기, 물약(달리다 쓰면 걸으며 마심), 레벨로 열리는 기술(혈기 해방, 흑염 각성 등), 장비와 승천.
- 움직이면 늘 달리고(걷기·대시 구분 없음), 달리기는 스태미나를 쓰지 않습니다.
- 처치 수로 중간보스와 보스가 나옵니다(스테이지마다 50~100마리 → 중간보스 셋 → 마지막 50마리 → 보스).
- 휴대폰 가로 지원: 왼쪽은 떠다니는 이동 스틱(어느 만큼 밀어도 달리기), 오른쪽은 평타·스매시·구르기. 기물 들기와 기술 버튼은 쓸 수 있을 때만 나타납니다.
- 목소리·효과음·음악은 로컬에서 생성했습니다.

## 조작 (PC)

| 입력 | 동작 |
|---|---|
| WASD · 마우스 | 달리기 · 시점 |
| 좌클릭 / 우클릭 | 평타 / 스매시(누르고 있으면 지속, 달리는 중이면 대시 스매시), 크리 뒤 우클릭은 퓨리(WASD 방향으로) |
| 왼쪽 Ctrl 또는 Space | 구르기 |
| E | 기물 들기 · 놓기 |
| 1~4 | 물약 |
| R | 흑염 각성 (레벨 15) |
| 좌클릭 + 우클릭 | 혈기 해방 (레벨 8) |
| V | 시점 거리 |
| Esc / M | 일시정지 / 음소거 |

키는 설정에서 바꿀 수 있습니다. 자세한 규칙은 [`docs/DESIGN.md`](docs/DESIGN.md)에 있습니다.

## 실행

```bash
npm install
npm run dev        # 개발 서버
npm test           # 단위 테스트 (vitest)
npm run build      # 배포용 빌드 → dist/
npm run test:e2e   # 브라우저 테스트 (Playwright, 오래 걸림)
```

- `npm run deploy`는 Cloudflare Pages에 올립니다. `CLOUDFLARE_ACCOUNT_ID`(필수), `CF_PAGES_PROJECT`(선택)와 wrangler 인증이 필요합니다.
- 게임 실행에 필요한 모델·텍스처·소리는 모두 `public/assets/`에 들어 있습니다. `art/`의 제작 스크립트(`npm run art:*`)는 Blender와 로컬 ComfyUI(TRELLIS.2, MiniMax H3) 같은 외부 도구가 있어야 다시 돌릴 수 있습니다.

## 폴더

```
src/            게임 코드 (core 시뮬레이션, combat, render, ui, audio)
public/assets/  모델(GLB), 텍스처, 소리
tests/          단위 테스트와 브라우저 테스트
docs/           설계 문서 (DESIGN, GRAPHICS, STAGES, 검수 기록)
art/            에셋 제작 스크립트와 기록 (Blender, TRELLIS, 소리)
```

## 알려진 문제

- 실제 아이폰·안드로이드 기기에서는 충분히 시험하지 못했습니다(크롬 모바일 에뮬레이션으로 측정).
- 개발 PC의 GPU 성능 예산 테스트(`performance.spec.ts`, `boss-budget.spec.ts` 등) 일부가 지금 기준을 넘습니다.
- 걷는 동작에서 발이 조금 미끄러지고, 큰 동작에서 자켓·머리카락이 몸을 뚫는 곳이 있습니다.

## 이용 조건

만든 이가 권리를 가진 코드·그림·모델·소리는 [Unlicense](LICENSE)로 공개합니다. 누구나 어떤 용도로든 조건 없이 쓰고, 고치고, 다시 배포하고, 팔 수 있습니다.

- 지피짱 캐릭터의 원작자는 미상입니다. 원작자가 요청하면 그 요청을 따르겠습니다.
- 비공식 팬 게임이며, 캐릭터의 모티프가 된 서비스·회사와 관계나 후원이 없습니다. 로고와 상표는 그 주인의 것입니다.
- 외부 자료(CC0 텍스처·하늘·몸 기본형·동작)와 쓴 도구는 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)에 적었습니다.
- AI 도구와 함께 재미로 만들었습니다. 잘 돌아가길 바라지만 보장하지는 못합니다.

---

## English

**Lancer Rising (gp-sample-game)** is a browser 3D action roguelite made to test the [Chatjip 3D model](https://github.com/totokim222111/ai-character-sheets/tree/main/3d-models/chatjip). Play at <https://testlancegame.pages.dev> (desktop and mobile landscape). Built with three.js, TypeScript and Vite on a deterministic 60-tick simulation. Run `npm install`, then `npm run dev`; `npm test` runs the unit tests.

Released under the [Unlicense](LICENSE). The original character author is unknown; we will follow any request from the original author. Unofficial fan game, not affiliated with or endorsed by any company; logos and trademarks belong to their owners. Third-party CC0 materials and the tools used are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
