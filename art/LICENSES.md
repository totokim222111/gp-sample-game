# 변경 요새 외부 자료

아래 사진 재질과 하늘의 원본 및 변형본은 모두 CC0 1.0이다. 원본 파일별 다운로드 주소와 SHA-256은 `sources.json`에 있다.

| 이름 | 출처 | 이용 조건 | 사용 위치 |
| --- | --- | --- | --- |
| Old Stone Wall 02 | https://polyhaven.com/a/old_stone_wall_02 | CC0 1.0 | 성벽과 망루 |
| Rock Surface | https://polyhaven.com/a/rock_surface | CC0 1.0 | 다듬은 돌, 돌기둥, 기단과 잔해, 보수한 판석 면과 성 밖 능선 |
| Cobblestone Floor 04 | https://polyhaven.com/a/cobblestone_floor_04 | CC0 1.0 | 안뜰 판석 |
| Stony Dirt Path | https://polyhaven.com/a/stony_dirt_path | CC0 1.0 | 성문으로 난 흙길, 항아리 표면의 미세 요철 |
| Weathered Brown Planks | https://polyhaven.com/a/weathered_brown_planks | CC0 1.0 | 문짝, 비계, 수레, 울타리, 통, 상자 |
| Rusty Metal 02 | https://polyhaven.com/a/rusty_metal_02 | CC0 1.0 | 철제 띠, 횃불 바구니, 바퀴 테 |
| Fabric 026 | https://ambientcg.com/view?id=Fabric026 | CC0 1.0 | 깃발과 차양, 탈색한 천막과 포대 |
| Qwantani Dusk 2 (Pure Sky) | https://polyhaven.com/a/qwantani_dusk_2_puresky | CC0 1.0 | 하늘, Cycles 환경광과 안뜰 반사 지도 |

[Poly Haven 이용 조건](https://polyhaven.com/license) · [ambientCG 이용 조건](https://docs.ambientcg.com/license/)

G2 파괴 조각과 줍는 꾸러미는 위 표의 Rock Surface, Weathered Brown Planks, Rusty Metal 02, Stony Dirt Path, Fabric 026 재질을 공유한다. 조각 메시, 물약병과 꾸러미, 먼지 및 바닥 흔적 마스크는 프로젝트 스크립트로 생성한다.

### G3 주인공

| 이름 | 출처 | 이용 조건 | 사용 위치 |
| --- | --- | --- | --- |
| MPFB2 HM08 base.obj, asian-female-young.target | [MakeHuman Community MPFB2 원본](https://github.com/makehumancommunity/mpfb2/tree/650c5c53bd6989a8ac264f31fa1d11d4a0c7bd8a/src/mpfb/data) | [CC0 1.0](https://github.com/makehumancommunity/mpfb2/blob/650c5c53bd6989a8ac264f31fa1d11d4a0c7bd8a/LICENSE.md) | 얼굴·신체 기본형과 관절 기준점 |
| MPFB2 face, eyelids, lips | [공식 피부 영역 마스크](https://github.com/makehumancommunity/mpfb2/tree/650c5c53bd6989a8ac264f31fa1d11d4a0c7bd8a/src/mpfb/data/textures) | CC0 1.0 | 피부 채색용 마스크 |
| MPFB young_asian_female · young_lightskinned_female_diffuse3 | [MakeHuman Community 공식 MPFB 시스템 에셋 묶음](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html) | CC0 1.0 | G3-b 얼굴 아틀라스의 피부 바탕 |

고정 버전 다운로드 주소와 SHA-256은 `hero-sources.json`에 있다. 갑옷, 무기, 머리카락, 의상 표면, 뼈대와 모든 동작은 프로젝트 Blender 스크립트에서 생성한다.

첫 검수 렌더에는 [Castle Brick 07](https://polyhaven.com/a/castle_brick_07) (Poly Haven, CC0 1.0)을 사용했다. 붉은 줄눈이 강해 최종 성벽을 Old Stone Wall 02로 교체했다. 시안 원본은 `sources/trials/`에 보관한다.

### G4 잿빛 군세

병사 10종은 같은 [MPFB2 HM08 남성 기본형과 asian-male-young 체형](https://github.com/makehumancommunity/mpfb2/tree/650c5c53bd6989a8ac264f31fa1d11d4a0c7bd8a/src/mpfb/data/targets/macrodetails)을 공유한다. 데이터는 CC0이며 체형 파일 해시는 `army-sources.json`에 있다. 목재, 녹슨 철, 직물에는 위 표의 Weathered Brown Planks, Rusty Metal 02, Fabric 026을 사용했다. 나머지 장비와 동작은 Blender 스크립트로 제작했다.


### G5-a 요새 보스

파쇄자와 추적자는 G4에 기록한 CC0 MPFB2 HM08 남성 기본형을 변형했다. 세 보스의 아틀라스는 위 표의 CC0 철·나무·석재·직물 스캔과 절차적 표면을 사용한다. 거수의 몸과 세 보스의 갑주·무기·뼈대·동작은 프로젝트 Blender 스크립트에서 생성한다.

### G5-b 중간보스

중간보스 5종은 G4에 기록한 CC0 HM08 남성 기본형을 변형했다. 사냥개와 박격포, 장비와 동작은 프로젝트 Blender 스크립트에서 제작했다. 모든 중간보스는 G4의 재질 아틀라스를 공유한다.

### G6 전투 효과

기둥 파단면은 위 표의 Rock Surface를, 항아리 단면은 Stony Dirt Path를 재사용한다. `combat-fx.webp`의 연기·불꽃·불똥·섬광·그물·충격파와 데칼 마스크는 `blender/g6_atlas.py`에서 생성한다.
