# AGI키우기

**[지금 플레이](https://testlancegame.pages.dev)** · PC와 모바일 브라우저에서 즐기는 3인칭 액션 로그라이트입니다. 모바일에서는 세로로 정비하고 가로로 싸웁니다.

| 지피와 젬 | 휴대폰 전투 |
|---|---|
| ![시작 화면](docs/images/title.png) | ![휴대폰 전투](docs/images/battle-mobile.png) |

## 첫 전투

준비 화면의 **연습장**에서는 잠긴 전장도 둘러보고 32가지 상대를 바로 만날 수 있습니다. 약화 또는 실전을 고르면 일반병 공세 없이 싸웁니다. 연습에서는 성장, 전리품, 해금 기록이 바뀌지 않습니다.

- **지피**는 창을 휘두릅니다. 적의 공격에 맞춰 구른 뒤 스매시로 추격 반격합니다. 스매시가 치명타로 적중하면 퓨리를 쓸 수 있습니다.
- **젬**은 대검을 씁니다. 어깨치기로 충격을 흡수하고 스매시를 한 번 누르면 올려베기와 내려찍기가 이어집니다. 다음 어깨치기로 다시 파고들 수 있습니다. 스태미나가 부족하면 부족분만 체력으로 내고, 4초 안에 적을 맞혀 회수합니다.
- 레벨, 성장, 기술, 장비와 첫 돌파 보상은 캐릭터별로 저장합니다. 전장 및 승천 해금과 최고 기록은 두 캐릭터가 공유합니다.
- **승천 0**에서 1막 요새, 2막 수로, 3막 고갯길, 4막 왕도는 각각 Lv.1, 3, 6, 10 장비를 줍니다. 각 막의 세 번째 보스전에서 이기면 즉시 정산합니다. 왕도를 돌파하면 승천 1이 열립니다.
- **승천 1부터** 장비는 Lv.11부터 시작합니다. 보스전 세 번을 이길 때마다 승천과 장비 레벨이 1씩 오르고 같은 전장에서 바로 이어집니다. 돌파 때마다 보상을 저장하고, 다음 판은 도달한 최고 승천에서 시작할 수 있습니다.
- 장비에는 희귀 1개, 영웅 2개, 전설 4개의 고유 효과가 붙습니다. 적 둘을 한 번에 쓰러뜨릴 때마다 돌파 +4, 강화 반격의 첫 유효타에는 돌파 +6을 얻습니다.

[캐릭터와 모델](docs/HEROES.md) · [전장과 승천](docs/STAGES.md) · [음악](docs/OST.md) · [편집용 악보](art/score)

## PC 조작

| 입력 | 동작 |
|---|---|
| WASD · 마우스 | 이동 · 시점 |
| 좌클릭 · 우클릭 | 평타 · 스매시 |
| 왼쪽 Ctrl 또는 Space | 구르기 또는 어깨치기 |
| Q | 중간보스와 보스 조준 · 해제 |
| E | 기물 들기 · 놓기 |
| 1~4 | 물약 |
| R | 흑염 각성 (레벨 15) |
| 좌클릭 + 우클릭 | 혈기 해방 (레벨 8) |
| V | 시점 거리 |
| Esc · M | 일시정지 · 음소거 |

키는 설정에서 바꿀 수 있습니다. 모바일에서는 왼쪽을 끌어 이동하고 오른쪽을 끌어 시점을 돌립니다. 목표 이름이나 보스 체력 막대를 누르면 그 적을 추적합니다.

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

**AGI키우기** is a third-person action roguelite for [desktop and mobile browsers](https://testlancegame.pages.dev). Choose between GP and Gem, build their equipment separately, and fight through four regions. Practice matches let you explore all four at any time. Built with three.js, TypeScript and Vite on a deterministic 60-tick simulation. Run `npm install`, then `npm run dev`. Use `npm test` for unit tests.

Released under the [Unlicense](LICENSE). The original character author is unknown; we will follow any request from the original author. Unofficial fan game, not affiliated with or endorsed by any company; logos and trademarks belong to their owners. Third-party CC0 materials and the tools used are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
