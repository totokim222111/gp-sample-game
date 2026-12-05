# 창술사 키우기 — 음성·음악 제작 기록

모든 음성과 음악은 로컬 ComfyUI(`http://127.0.0.1:8188`)의 MiniMax H3(`DasiwaMinimaxH3_dasiwaHybridV4Turbo_int8`)로 이 기계에서 만들었다. 외부 자료나 실존 인물·성우의 목소리는 쓰지 않았다.

**상태:** 모든 목소리가 새 캐릭터라서 임시본이다. 공용 음성 등록부(`../voice/voices.json`)에는 넣지 않았다. 주인 승인 뒤에만 등록부 규칙(`the shared MiniMax H3 voice rules`의 "새 캐릭터를 등록할 때")대로 올린다.

## 폴더

| 경로 | 내용 |
| --- | --- |
| `tools/design.py` | **원본.** 화자 묘사, 기준 대사, 큐별 대사·연기 지시, 음악 프롬프트. 실행하면 `voice-design.json`과 `jobs/*.json`을 쓴다 |
| `tools/h3.py` | ComfyUI 제출·대기·회수. 공용 큐 규칙을 지킨다(아래) |
| `tools/analyze.py` | 원본 테이크 측정(길이, 소리 구간, 음높이, 로컬 Whisper 받아쓰기) |
| `tools/process_voice.py` | 자르기·잡음 정리·음량 맞춤(−18 LUFS, 트루피크 ≤ −1.5 dBTP)·받아쓰기 검사 → `work/voice/`, `qa/voice-candidates.json` |
| `tools/musicloop.py`, `tools/make_music.py` | 음악 반복 지점 찾기·교차 페이드·MP3·반복 지점 측정 → `public/assets/audio/music/`, `qa/music.json` |
| `tools/build.py` | 변형 고르기·MP3 인코딩·측정 → `public/assets/audio/voice/`, `public/assets/audio/manifest.json`, `qa/qa-table.json` |
| `tools/audition.py` | 듣기 페이지 `audition/index.html` 생성 |
| `refs/<화자>.wav` | 각 화자의 임시 참조 음성(1단계 테이크에서 잘라 냄). 2단계 큐는 모두 이것을 H3 `ref_audio_0`으로 넣었다 |
| `jobs/stage1.json`, `stage2.json`, `music.json` | 제출한 작업 정의(프롬프트, 프레임 수, 시드, 참조) |
| `jobs/receipts/<id>.json` | 작업별 `prompt_id`, 출력 접두사, 원본 해시 |
| `raw/<id>.flac` | ComfyUI가 낸 원본(32 kHz) |
| `qa/` | 측정 결과 |

## 공용 큐 규칙

- 작업은 `front`·`number` 없이 큐 끝에 **한 번만** 제출한다. `h3.py`는 POST 전에 영수증을 먼저 쓰므로, 응답이 사라져도 같은 작업을 다시 넣지 않는다. 영수증이 있는 작업은 절대 다시 제출하지 않는다.
- 기다릴 때는 자기 `prompt_id`만 `/history/<id>`로 확인한다. 다른 작업의 그래프나 파일명은 출력하지 않는다. 순서 변경, 취소, 큐 정리, 서버 재시작을 하지 않는다.
- 출력 접두사는 `ccta/audio/<작업 id>-<uuid 8자리>`.

## 한 큐만 다시 만들기 (예: `hero-smash`)

```powershell
cd art/audio/tools
# 1) design.py에서 HERO 목록의 "hero-smash" 대사·연기 지시를 고친다. 다시 뽑을 땐 작업 id가 바뀌어야 한다:
#    takes에 테이크를 추가하거나(→ hero-smash-t3), 기존 영수증 jobs/receipts/hero-smash-t1.json 과 raw/hero-smash-t1.flac 을
#    old/ 폴더로 옮긴다(영수증이 남아 있으면 h3.py는 제출하지 않는다).
python design.py hero-b                          # 주인공 후보를 바꾸려면 hero-a / hero-c, refs/hero.wav도 그 후보 테이크로 바꾼다
python h3.py submit ../jobs/stage2.json --only hero-smash-t1,hero-smash-t2
python h3.py wait   ../jobs/stage2.json --only hero-smash-t1,hero-smash-t2
$env:PYTHONIOENCODING='utf-8'; python process_voice.py --cue hero-smash    # 이 큐만 다시 자르고 측정
python build.py                                  # 모든 MP3와 manifest를 다시 쓴다(voice 폴더는 매번 새로 만든다)
python audition.py
```

- 특정 잘린 조각을 빼려면 `qa/exclude.json`(조각 id 목록, 예: `["hero-light-t1-3"]`)에 넣고 `process_voice.py` → `build.py`를 다시 돌린다.
- 주인공 후보를 바꿀 때: `s1-hero-<후보>-ref-N` 원본에서 `refs/hero.wav`를 다시 자르고(`README` 위 표의 refs 규칙: 모노, 5~7초, −3 dBFS), `python design.py hero-<후보>` 뒤 주인공 큐 영수증과 원본을 옮기고 전부 다시 제출한다.

## 음악 한 곡 다시 만들기

`design.py`의 `MUSIC`/`STINGERS` 문구를 고친 뒤 `music.json`에 새 id(예: `music-battle-c`)가 생기도록 `music_stage()`의 후보 목록을 늘린다. 80초 곡 하나가 GPU에서 약 6분 걸린다(문맥 창 362프레임, 겹침 107프레임). `python h3.py submit ../jobs/music.json --only music-battle-c` → `wait` → `make_music.py`의 `LOOPS`에 추가 → `make_music.py` → `build.py` → `audition.py`.

## 음악 반복 지점

`musicloop.py`가 박자 위치 중에서 앞뒤 1.5초의 멜·크로마 특징이 가장 비슷한 두 점을 골라, 끝 0.45초를 시작점 직전 소리와 교차 페이드로 구워 넣는다. 파일 구조는 `[앞 여유 1초][반복 구간][뒤 여유 1초]`이고 `loopStart`/`loopEnd`는 ffmpeg로 MP3를 다시 풀어 원본과 상호상관으로 맞춘 값이다(측정된 인코더 지연 보정 0). 두 지점 모두 파일 안쪽에 있으므로, 브라우저가 MP3 인코더 지연을 다르게 처리해 전체가 몇십 ms 밀려도 두 지점이 함께 밀려 이음새는 그대로 이어진다.

## 제작 단계와 알게 된 점

| 단계 | 작업 파일 | 내용 |
| --- | --- | --- |
| 1 | `jobs/stage1.json` | 주인공 후보 3명 × (대사 2테이크 + 기합 1테이크), 적·보스 10명 기준 대사, 짐승·음악 시험. 참조 없이(텍스트만) 생성 |
| 2 | `jobs/stage2.json` | 각 화자 참조(`refs/`)로 모든 큐 생성. 기합 묶음 테이크는 잘 나왔지만, **짧은 한 줄짜리 테이크는 H3 최소 길이 5.05초를 참조 대사 흉내의 지어낸 말로 채웠다** → 그런 큐는 버리고 3단계로 다시 |
| 3 | `jobs/stage3.json` | 한 테이크에 같은 종류 여러 개를 1.5초 간격으로 묶어 다시 생성. 중간보스·보스는 "대사+신음+죽음"을 한 테이크에 묶었는데 한 항목이 빠지면 순서 대응이 어긋나서, 대사(받아쓰기로 확인되는 것)만 쓰고 나머지는 4단계로 |
| 4 | `jobs/stage4.json` | 남은 신음·죽음·명령("물어!", "발사!")을 종류별 묶음 테이크로 생성 |

잘라 쓰기(`process_voice.py`의 `plan`)는 테이크 전체를 로컬 Whisper(large-v3-turbo, CPU)로 한 번 받아쓴 단어 시각(`qa/take-stt.json`)을 쓴다. 대사는 받아쓰기가 가장 잘 맞는 단어 구간을, 기합은 앞에 붙은 지어낸 말(5음절 이상의 말, 영어로 받아써진 소리, 참조 대사 낱말)을 건너뛰고 소리가 가장 큰 구간을 고른다. 판정 결과와 의심 사유는 `qa/voice-candidates.json`(후보 전체), `qa/qa-table.json`(배포 파일)에 있다. `python qa_report.py`가 요약을 찍는다.

- 휘파람(`mini-houndmaster-whistle`)은 H3가 약 580 Hz의 여러 번 끊긴 소리를 내서, `process_voice.py`의 `synth_whistle()`로 만든 두 음 손가락 휘파람(1.9→2.7 kHz, 2.3→2.6 kHz)을 배포한다.
- 성문 파쇄자는 −2반음, 뿔 달린 거수는 −5반음으로 낮췄다(`PITCH`). 거수는 사람 없이 "짐승 울음"만 묘사한 H3 테이크다.
- 중간 파일 `work/`(약 40 MB)와 원본 `raw/`(약 90 MB)는 다시 만들 수 있으므로 저장소에 넣지 않는 편이 낫다.

## A1 지피짱 오디션과 효과음

- `tools/a1_design.py initial`은 A의 등록 참조로 만드는 전투 음성, B–E의 기준 음성, 효과음 두 테이크씩을 정의한다. 기준 음성을 회수하고 `a1_process.py refs`로 검사한 뒤 `a1_design.py voices`로 검사를 통과한 참조의 전투 묶음을 만든다. `retry --take N`은 지정한 항목에 새 ID를 할당한다. 제출과 회수는 기존 `h3.py`를 쓴다.
- `a1_process.py voice`와 `a1_process.py sfx`는 받아쓰기, 구간과 무음, 피크를 기록한다. `--watch`를 쓰면 이미 제출한 테이크가 다운로드되는 대로 검사한다. `a1_build.py --publish`는 검사된 효과음만 인코딩해 `public/assets/audio/sfx/`와 매니페스트의 `sfx-*`를 갱신한다. 지피짱 컷은 `audition/clips/`에 저장한다.
- `qa/a1-report.md`와 `qa/a1-*.json`에서 판정, 파일별 계측값과 원본 테이크를 확인할 수 있다. `audition.py`는 상대 경로를 검사한 뒤 `audition/index.html`을 만든다. `node art/audio/tools/check_audition.mjs`는 격리 브라우저에서 파일 재생과 합성음 버튼을 확인한다.

## 지피짱 목소리·효과음 고르기 (2026-12-05~)

- **고르기 페이지:** `audition/pick.html` (데이터 `audition/pick-data.js`는 `python tools/pick_data.py`가 `qa/a1~a3-*.json`에서 만든다). 들으면서 ✓로 고르고 "선택 복사"로 붙여 넣는 방식. 고른 것은 브라우저 `localStorage['ccta.pick.v1']`에 남는다.
- **적용:** 붙여 넣은 선택을 `qa/picks-<날짜>.json`으로 옮긴 뒤 `python tools/apply_picks.py qa/picks-<날짜>.json`. 효과음은 고른 변형만 남기고(`synth`는 큐 삭제 → 합성음, `redo`는 그대로), 주인공 목소리 큐는 고른 테이크로 다시 만든다(−18 LUFS, 64 kbps).
- **회차:** A1(첫 후보 A~E, 효과음 1차), A2(효과음 2차 "3D 액션 게임" 스타일. 목소리는 참조 받아쓰기 문제로 생성 안 됨), A3(사용자가 고른 B·C 톤: A1 참조 그대로 B3·C3, 더 높은 B2·C2, 기술·숨 묶음 추가).
- **사용자 판단:** 목소리는 B와 C 톤만 쓴다(나머지 A·D·E·F~I는 제외). 적용 내용은 `qa/picks-2026-12-05.json`(1차), `qa/picks-2026-12-05b.json`(2차, 지금 게임). 구르기 기합은 후보가 전부 탈락해 고른 평타 기합 중 짧은 두 개(C3 핫!, B2 얍!)를 같이 쓴다. 적용 전 게임 오디오 백업은 `.cache/audio-backup-2026-12-05`(저장소 밖).
- **배운 점:** 차분한 기준 대사로 참조를 만들면 기합까지 낮게 끌려간다(A1 B·D·E 참조 166~219 Hz). 애니 톤은 밝고 높은 기준 대사로 참조를 뽑는다(A2 기준 대사 349~574 Hz). 참조는 음색만 옮기므로 받아쓰기로 거르지 않는다.
