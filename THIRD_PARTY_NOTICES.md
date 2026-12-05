# 제3자 자료와 만든 도구 (Third-party notices)

이 저장소의 코드·그림·모델·소리 중 만든 이가 권리를 가진 것은 [Unlicense](LICENSE)입니다. 아래 외부 자료는 각자의 이용 조건을 따릅니다. 모두 다시 배포해도 되는 조건(CC0 등)만 썼습니다.

## 게임에 들어간 외부 자료

| 자료 | 출처 | 조건 | 쓴 곳 |
|---|---|---|---|
| Old Stone Wall 02, Rock Surface, Cobblestone Floor 04, Stony Dirt Path, Weathered Brown Planks, Rusty Metal 02 | [Poly Haven](https://polyhaven.com) | CC0 1.0 | 성벽, 돌, 판석, 흙길, 목재, 철 재질 |
| Qwantani Dusk 2 (Pure Sky) | [Poly Haven](https://polyhaven.com/a/qwantani_dusk_2_puresky) | CC0 1.0 | 하늘과 환경광 |
| Fabric 026 | [ambientCG](https://ambientcg.com/view?id=Fabric026) | CC0 1.0 | 깃발, 천막, 포대 |
| MPFB2 HM08 기본형, 체형 타깃, 피부 마스크·텍스처 | [MakeHuman Community MPFB2](https://github.com/makehumancommunity/mpfb2) | CC0 1.0 | 병사·보스·예전 주인공의 몸 기본형 |
| Universal Animation Library 1·2 | [Quaternius](https://quaternius.com) | CC0 1.0 | 지피짱의 일반 동작(대기·이동 등) |

자료별 원본 주소와 해시는 [`art/LICENSES.md`](art/LICENSES.md)와 `art/*-sources.json`에 있습니다.

## 자료를 만드는 데 쓴 도구

아래 도구로 만든 결과물(모델·그림·소리)은 만든 이가 권리를 가지며 Unlicense로 공개합니다. 도구 자체는 이 저장소에 들어 있지 않습니다.

- 지피짱 3D 모델: 이미지 생성 모델로 뽑은 다각도 그림 → Tripo Studio(유료 플랜) 멀티뷰 생성과 TRELLIS.2 → Blender 조립·리깅. 모델 원본은 [ai-character-sheets](https://github.com/totokim222111/ai-character-sheets/tree/main/3d-models/chatjip)에 있습니다.
- 주인공(예전 창술사)·기물·중간보스·보스의 관절 부품: TRELLIS.2(로컬 ComfyUI) → Blender.
- 목소리·효과음·음악: MiniMax H3 계열 로컬 모델(ComfyUI).
- 코드와 문서: AI 코딩 도구와 함께 작성.

## npm 의존성

실행에 쓰는 `three`(MIT), `@dimforge/rapier3d-compat`(Apache-2.0), `lil-gui`(MIT)와 개발 도구(`vite`, `vitest`, `typescript`, `@playwright/test`, `@gltf-transform/*`, `meshoptimizer`, `sharp`, `wrangler` 등)는 저장소에 넣지 않았고 `npm install`로 받습니다. 각 패키지의 라이선스를 따릅니다.
