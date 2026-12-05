# TRELLIS.2 부품 제작

## 공통

- 한 에셋은 같은 설정화에서 색, 재질, 조명을 가져온다. 투명 PNG 한 장에 부품 하나를 담고 그림자, 바닥, 글자를 뺀다.
- 약간 위에서 내려다본 3/4 시점으로, 몸통이나 조합 기준점에 닿는 쪽을 위에 둔다. 얼굴처럼 자세가 방향 판독에 중요한 부품은 자연스럽게 세우고 접점 방향을 기록한다. 움직이는 이음 양 끝은 속이 찬 둥근 접점으로 막고, 인접 부품과 겹쳐 틈을 가린다.
- 적은 체형과 장비별로, 기물과 지형은 완성형과 맞물리는 분할 면을 기준으로 그림을 통일한다. 변환 후 반대쪽에서 누락된 면과 얼룩을 보고, 축과 크기를 맞춘 뒤 목표 메시로 줄여 원본의 디테일을 탄젠트 공간 노멀맵에 굽는다.
- 공용 ComfyUI는 `../comfyui/trellis/TRELLIS.md`를 따른다. 프로젝트 이름은 `ccta`, 정밀도는 `--precision bf16`이다. 태스크마다 한 번 제출하고 출력 옆의 영수증으로 이어서 기다린다.

## 주인공 T1-B

- 중간형 [설정화](hero/images/concept-medium.png)를 사용한다. 큰 왼 견갑과 작은 오른 견갑을 따로 재구성하고 팔과 다리는 반사한다. [투명 입력과 프롬프트](hero/images/t1b/)에서 원본과 재시도 그림을 확인할 수 있다.
- 사용할 dense·BF16 원본 13종과 `.glb.comfy.json` 영수증은 [hero/raw](hero/raw/)에 둔다. 재시도에서 채택한 접미사는 [selection.json](hero/selection.json)에 기록한다. 전환이 끊기면 공용 스크립트에 `resume`과 같은 영수증 경로를 넘긴다.
- `npm run art:hero`는 Blender 조립, 내보내기, 1080p 게임 캡처 및 성능 비교를 실행한다. Blender 자동 검색 경로 밖에 설치했다면 `BLENDER_BIN`을 지정한다. `npm run art:build`도 동일한 조립 코드를 사용한다.
- 조립 파일은 `art/out/t1b/hero-assembly.blend`다. 이름별로 분리된 메시와 기존 액션을 여기서 검토한다. 반복 적용할 위치·색·재질 수정은 `art/blender/trellis_hero_touch.py`의 `apply(rig, parts, material, blade)`에 적고 `npm run art:hero`를 실행한다. `parts['shoulder_l']`처럼 이름으로 메시를 찾는다.
- Blender에서 원본을 축소 및 표면 보수하고, 밀집 표면에서 정점 색과 탄젠트 공간 노멀을 굽는다. 재질별 거칠기와 금속도는 색과 파트의 영역으로 분류한다. 바탕색·노멀·ORM은 각각 같은 2048 UV 레이아웃을 사용한다. 내보낼 때 본체와 창을 한 스킨으로 묶고 물약 메시를 따로 둔다.
- 관절 검사는 기존 액션의 모든 정수 틱에서 최대 굽힘을 찾는다. 좌우 극값, 국소 표면 간격과 교차, 부품별 면 수는 [measurements.json](hero/raw/measurements.json)의 `t1b`에 있다. 이음의 겹침도 관통 깊이에 포함된다. 허리 판과 견갑에 키를 추가하고, 기존 창 표지점과 클립 틱은 내보내기 검사에 사용한다.
- `public/assets/hero.glb`가 기본이다. `?hero=classic`은 기존 모델을 불러온다. 검수 이미지 네 장은 `art/previews/t1b/`, 압축·캡처·성능 수치는 `art/out/t1b/`에 저장된다.

## 성문 파쇄자 T4-A

- Codex 내장 ImageGen의 [설정화](breaker/images/concept.png), [프롬프트](breaker/images/prompts.json), [투명 입력](breaker/images/)을 사용한다. 몸통 4종, 편측 팔다리 7종, 둔기 머리 1종을 BF16 dense로 재구성했다. 위팔·아래팔·허벅지·정강이는 첫 결과에 몸통이 생겨 입력을 시계 방향으로 90° 돌려 각각 한 번 다시 제출했다. [채택본](breaker/selection.json)과 [작업 영수증](breaker/raw/)을 보관한다.
- 기존 GLB의 41개 뼈와 15개 클립을 기준으로 조립한다. [조립 스크립트](../blender/trellis_breaker.py)가 둥근 관절 중심을 회전점에 맞추고 허리 판 4개를 허벅지 움직임에 맞춰 굽는다. 양쪽 팔다리는 한 쪽 소스와 아틀라스 UV를 공유한다. 주먹은 기존 손목·도구 기준점에 붙이고, Blender로 만든 자루는 기존 `toolr`에서 시작하는 축에 맞춘다. `tipr`과 `pillar`의 기존 변환을 그대로 사용한다.
- Blender에서 dense 표면을 닫고 축소한 뒤 기본 색과 탄젠트 노멀을 굽고, 색 영역에서 ORM을 만든다. 세 맵은 같은 2048 UV 레이아웃을 공유한다. 패키징에서 기존 채널의 시간과 값이 바이트 단위로 일치하는지, 버텍스마다 단일 뼈에 100% 가중치가 있는지 검사한다.
- 게임 기본값은 `public/assets/breaker.glb`다. `?boss=classic`으로 비교할 수 있다. 기존 보스 제작 명령은 파쇄자의 기존 버전을 `public/assets/breaker-classic.glb`에 만든다.

### 다시 빌드하고 검수하기

`art/sources/`의 기존 MPFB 소스와 [채택된 dense GLB](breaker/raw/)를 준비한다. 조립은 Blender 4.5.14에서 확인했다. 자동 검색 범위 밖의 설치는 `BLENDER_BIN`에 실행 파일 경로를 지정한다. Python에 Pillow가 있으면 검수표를 합성할 수 있다.

```powershell
npm run art:breaker
npm run art:breaker -- --studio
```

`npm run art:breaker`는 부품을 줄이고 굽고, 기존 뼈대에 조립한 후 게임용 GLB를 내보낸다. 조립 파일은 `art/out/t4a/breaker-assembly.blend`다. 반복 적용할 메시·재질 손질은 비워 둔 [손질 스크립트](../blender/trellis_breaker_touch.py)에 `apply(rig, parts, material, signal)`을 정의한다. `parts['shoulder_l']`, `parts['tasset_front']`처럼 이름으로 부품을 찾는다. 이 함수는 조립과 검사 사이에 실행된다.

`--studio`는 [턴어라운드](../previews/t4a/turnaround.png), [관절 굽힘](../previews/t4a/joints.png), [1080p 게임 3컷](../previews/t4a/game.png)을 다시 만든다. 클립별 극값과 국소 이음 검사는 `art/out/t4a/measurements.json`, GLB 크기와 클립 검증은 `model.json`, 전투 해시와 성능은 `browser.json`에 저장한다.

원본 회수가 끊겼으면 새로 제출하기 전에 기존 영수증으로 이어받는다.

```powershell
python -B -u '../comfyui/trellis/trellis_queue.py' resume 'art/trellis/breaker/raw/t4a-forearm-r1-dense.glb.comfy.json'
```

## 쌍검 추적자 T4-B

- 내장 ImageGen [설정화](stalker/images/concept.png)에서 BF16 dense 부품 12종을 만들었다. [입력과 프롬프트](stalker/images/), [채택본](stalker/selection.json), [작업 영수증](stalker/raw/)을 함께 둔다. 허벅지는 접점이 닫힌 그림으로 한 번 다시 만들었다.
- `npm run art:stalker`는 파쇄자와 같은 표면 축소·굽기, 아틀라스, 관절 검사와 GLB 패키징을 사용한다. 기존 리그에 곡도 한 자루를 반사해 붙이고, 두 칼의 손잡이·끝점과 원본 클립 샘플을 보존한다. 허리 꼬리와 망토는 원본 메시와 기존 리그를 사용한다. 덧댐 재질만 바꾼다.
- `public/assets/stalker.glb`가 기본이다. `?boss=classic`은 기존 추적자와 파쇄자를 쓴다. 반복 손질은 [손질 스크립트](../blender/trellis_stalker_touch.py)에 `apply(rig, parts, material, signal)`을 정의한다.
- `npm run art:stalker -- --studio`로 [턴어라운드](../previews/t4b/turnaround.png), [관절 굽힘](../previews/t4b/joints.png), [1080p 게임 3컷](../previews/t4b/game.png)을 다시 만든다. 조립 파일과 면 수, 검사, 전투 해시 및 프레임 측정은 `art/out/t4b/`에 저장된다.

## 주인공 T1-A 시험

- 몸통 4종은 `head`(머리카락·머리띠 또는 투구·목가리개), `chest`, `abdomen`, `pelvis`(겹친 허리 판)다.
- 한쪽 7종은 `shoulder`(쇄골·견갑), `upperarm`, `forearm`(팔꿈치 가리개), `hand`(창대 지름의 구멍이 있는 주먹), `thigh`, `shin`(무릎 가리개), `foot`(신발·발끝)다. Blender에서 반사해 11종을 18개로 조립한다. 비대칭 견갑은 좌우 거울 작업 후 작은 쪽 판을 조정한다.
- 기존 `braid`와 `scarf`는 따로 보존한다. 창은 T1-A 시험 대상에서 제외한다. 땋은 머리·목도리·창에 기존 기준으로 3,497삼각형을 잡으면 머리 1,300개와 나머지 17개 부품에 각각 600개를 배정할 수 있다.
- 비교용 좌표는 Blender에서 높이 1, 위쪽 +Z, 정면 −Y로 정리한다. 머리 시험 PNG는 얼굴을 바로 세워 목 접점이 아래에 있다. 팔뚝은 팔꿈치 접점이 위에 있다.
- T1-A 중량형은 부품 시험에 사용했다. [입력과 프롬프트](hero/images/), [원본 GLB·작업 영수증·측정값](hero/raw/), [예산 GLB](hero/budget/).
- 시험에서는 갈라진 원본 표면을 복제본에서 복셀 메시로 정리한 뒤 축소했다. 원본에서 베이크한 노멀의 역방향 샘플을 걸렀으며, 남은 실루엣 손실과 색 얼룩은 검수 이미지에 드러나도록 두었다.

## 뿔 달린 거수 T4-C

- [설정화](behemoth/images/concept.png)와 [부품 프롬프트](behemoth/images/prompts.json)는 Codex 내장 ImageGen을 사용했다. 머리, 목, 앞몸통, 등허리, 엉덩이, 꼬리 뿌리와 편측 다리 여섯 마디·뿔을 각각 dense BF16 GLB로 재구성했다. 앞다리 위쪽의 갈색 면을 없애기 위해 입력을 바꿔 한 번 다시 제출했다. [채택본](behemoth/selection.json)과 [원본·제출 영수증](behemoth/raw/)을 사용하며 다리와 뿔은 조립 시 반사한다.
- `npm run art:behemoth`는 원본을 축소·베이크하고 기존 뼈대에 조립한다. `--studio`를 붙이면 [검수 PNG 세 장](../previews/t4c/)도 다시 만든다. Blender 실행 경로는 `BLENDER_BIN`으로 지정할 수 있다.
- [손질 스크립트](../blender/trellis_behemoth_touch.py)에 `apply(rig, parts, material, signal)`을 정의하면 관절 검사 전 조립본에 적용된다. 분리된 부품은 `art/out/t4c/behemoth-assembly.blend`에서 검토한다. 클립별 이음과 볼 중심은 `measurements.json`, GLB와 클립 비교는 `model.json`, 전투와 성능 비교는 `browser.json`에 기록한다.
- 게임 기본 거수는 `public/assets/behemoth.glb`다. `?boss=classic`은 기존 거수를 불러오며 기존 보스 제작 명령이 `public/assets/behemoth-classic.glb`를 만든다.

## T3-B 기물과 장식물

- [기물 GLB](props/t3b/)와 [장식물 GLB](terrain/t3b/)는 Blender 좌표의 Z-up에서 glTF의 Y-up으로 내보냈다. 기물은 바닥 중심이 원점이다. 장식물은 기존 위치에 바로 놓을 수 있도록 비계 4개, 차양 4개, 마구간 1개, 폐가 2개의 월드 변환을 각 GLB에 넣었다. 검수표는 종류마다 대표 배치를 비교한다.
- [기물 입력 PNG](props/images/), [기물 dense GLB와 영수증](props/raw/), [장식물 입력 PNG](terrain/images/), [장식물 dense GLB와 영수증](terrain/raw/). 내장 ImageGen의 [T3-B 프롬프트](t3b-prompts.json)로 9장을 만들었다. [TRELLIS 신규 작업 9건의 서버 기록](t3b-trellis-runs.json)에는 제출·실행·완료 시간이 있다. 상자·통·기둥에는 [T3-A 입력](props/images/prompts.json)과 원본을 재사용했다. `raw/*.glb`는 저장소 무시 규칙 때문에 로컬 원본이나 영수증의 서버 결과에서 가져온다.
- 통은 높이·색으로 마스킹한 네 쇠띠의 밑색을 어둡게 하고 금속도를 올렸다. 상자는 모서리 못과 쇠 장식의 밝기·금속도를 올렸다. 기둥은 생성된 띠의 돌출과 색을 주변 돌로 메우고 윗면의 큰 암부를 눌렀다. G2의 볼트 쇠띠와 휜 쇠띠를 조립했다. 차양은 기존 네 개 사각면의 피치와 외곽에 천을 베이크했다.
- `pillar.glb`는 완성 기둥이고 `pillar-course.glb`는 돌 마디다. `pillar-stages.glb`는 금 간 기둥, 파손 기둥, 밑동, 덩어리 4개와 들어 쓰는 토막 2개를 담는다. `*-fracture.glb`는 G2 수량과 이름을 따른다. 각 조각의 위치는 파괴 전 모델에서의 중심이다. 절단면에는 갓 깨진 돌, 목섬유, 흙의 재질이 들어 있다. 통에는 안쪽 내벽과 결을 따라 굽이치는 절단 경계도 넣었다.
- [삼각형·내장 텍스처 실측](t3b-summary.json)은 종류당 1개, 장식물 배치 수를 반영한 GLB 합계, 파괴 및 기둥 단계, 돌 마디의 삼각형을 따로 센다. 텍스처 용량은 GLB 안의 이미지 바이트를 합하며, 동일 이미지의 SHA-256으로 중복을 제외한 합계도 기록한다.

### 원본 GLB에서 다시 만들기

프로젝트 루트에서 Blender 5.2.4와 Python 3.11 + Pillow를 사용한다. 기존 `art/sources/` 스캔이 필요하다. 이 PC의 Blender는 `blender`에 있다. 다른 설치는 `--blender`로 지정한다.

```powershell
python -B art/trellis/t3b_build.py
python -B art/trellis/t3b_build.py --asset barrel --asset pillar
python -B art/trellis/t3b_verify.py
python -B art/trellis/t3b_sheets.py
```

전체 빌드는 12종 GLB와 JSON을 만들고 검증 후 검수 PNG 3장을 합성한다. `--no-preview`로 렌더를 생략할 수 있다. 새 제출이나 대기열 변경 없이 로컬 원본을 사용한다. 원본 회수가 끊어진 경우 공용 스크립트에 저장된 작업 영수증을 넘겨 같은 ID부터 이어서 받는다.

```powershell
python -u '../comfyui/trellis/trellis_queue.py' resume 'art/trellis/props/raw/jar.glb.comfy.json'
```

### 게임 적용 방법

T1-B가 끝난 뒤 다음 패키지 경로에 연결한다.

1. **기물.** `art/blender/scene.py`의 `task=='props'` 분기에서 `props/t3b/{crate,barrel,jar,rock,fragment,pillar,fence,cart}.glb`의 같은 이름 노드를 `build_props()` 결과에 대입한다. `standard`와 `firecup`은 기존 생성 결과를 함께 내보낸다. `art/build.mjs`의 props 입력 해시에 GLB들을 추가해 `public/assets/props.glb`로 패키징한다. `src/render/fortress.ts`의 `FortressAssets.debris()`는 범용 목재·석재 재질을 참조하도록 연결한다. 상자와 바위의 개별 아틀라스 UV는 범용 파편 UV에 대응하지 않는다.
2. **파괴.** `art/blender/g2.py`의 `pieces = build_fractures(...)`와 `states, chunks, carry = pillars(...)` 출력 자리에 6개 `props/t3b/*-fracture.glb`와 `props/t3b/pillar-stages.glb`의 같은 이름 노드를 가져온다. `pickups()` 결과를 함께 넣고 `art/g2-build.mjs`의 입력 해시와 텍스처 허용 검사에 내장 PBR을 반영한다. 출력은 `public/assets/destruction.glb.gz`다. `src/render/destruction-assets.ts`에서 내장 PBR 재질의 우선순위를 유지하고 `clay-cut`과 `pillar-core`의 대체 맵은 내장 맵이 없는 경우에만 연결한다. `fragment` 파괴는 기존처럼 `shard-pillar-0…3`을 참조한다.
3. **장식물.** `art/blender/fortress.py`의 마구간 구조물, 비계·차양 블록과 `art/blender/horizon.py`의 폐가 블록을 `terrain/t3b/{stable,scaffold,awning,ruin}.glb`로 교체한다. GLB의 월드 변환을 그대로 사용한다. 성문 앞 흙 바닥과 깃발 호출, 후속 지형이 사용하는 난수열은 기존대로 유지한다. `art/blender/scene.py`에서 이 노드를 `court.glb`에 추가하고 태양 깊이 베이크에 포함시킨다. `src/render/fortress.ts`의 환경 순회에서 `t3b-*-pbr` 재질에는 PBR과 그림자를 연결하는 분기를 `uv1` 검사 앞에 둔다. `art/build.mjs`의 court 입력 해시에도 네 GLB를 추가한다.
4. **용량 확인.** `art/build.mjs`와 `art/g2-build.mjs`의 기존 25 MB 한도에 맞춰 색과 노멀을 패키징 단계에서 압축한다. 기물과 파괴용 외피의 중복 이미지, 돌 마디와 기둥의 중복 이미지는 패키지 안에서 한 번씩만 넣는다. 조각 이름, 충돌 치수와 바닥 피벗은 유지한다.

검수 이미지 [기물](../previews/t3b/props.png) · [기둥 단계](../previews/t3b/pillar-stages.png) · [장식물](../previews/t3b/decor.png).

## 철갑병 T5-A

- 내장 ImageGen [설정화](armored/images/concept.png)에서 BF16 dense 부품 10종을 만들었다. 장갑은 첫 결과의 살색을 없애기 위해 무채색 철제 주먹으로 다시 그려 한 번 변환했다. [프롬프트](armored/images/prompts.json), [채택본](armored/selection.json), [원본과 영수증](armored/raw/)을 함께 둔다.
- `npm run art:armored`는 편측 부품을 반사해 기존 철갑병 뼈대에 조립하고, 1024 색상·노멀·ORM 아틀라스를 굽는다. 기존 클립 채널과 8천 삼각형 예산을 검사한 뒤 `public/assets/armored.glb`로 내보낸다. `?mini=classic`은 `minis.glb`의 기존 철갑병을 불러온다.
- 반복 손질은 [손질 스크립트](../blender/trellis_armored_touch.py)에 `apply(rig, parts, material, signal)`을 정의한다. `art/out/t5a/armored-assembly.blend`에서 이름별 부품을 확인할 수 있다.
- `npm run art:armored -- --studio`는 [거리·각도 비교](../previews/t5a/compare.png)와 [1080p 전투 장면](../previews/t5a/game.png)을 다시 만든다. 이음, 패키지, 전투·성능 수치는 `art/out/t5a/`에 저장한다.

## 중간보스 T5-B

- 철퇴병·조련사·탑방패 대장·포격 기술자와 사냥개·박격포의 설정화 및 투명 부품 입력은 종류별 `images/`에 있다. 채택한 BF16 dense GLB와 작업 영수증은 각 `raw/`, 채택한 재시도는 `selection.json`에 둔다. 회수가 끊기면 해당 영수증으로 공용 스크립트의 `resume`을 실행한다.
- `npm run art:mace`, `npm run art:houndmaster`, `npm run art:tower`, `npm run art:gunner`로 다시 조립한다. 조련사는 사냥개를, 기술자는 박격포를 함께 빌드한다. 기존 뼈대와 재생 샘플, 사슬·채찍의 가동부를 사용하고 각 GLB에 1024 색상·노멀·ORM 아틀라스를 넣는다. 탑방패에는 내구도 세 단계, 박격포에는 G2로 자른 파편 6개가 있다.
- `art/out/t5b/<종류>/`에 Blender 조립본과 이음·예산·클립 검사 결과가 있다. `node art/trellis-mini-review.mjs`는 3/4 비교와 게임 4컷, 전투 해시와 1080p 성능 측정을 다시 만든다. `?mini=classic`은 기존 합본을 사용한다.
