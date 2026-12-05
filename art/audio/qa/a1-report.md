# A1 오디오 검수

| 효과음 | 테이크 | 검사 구간 | 통과 | 적용 | 길이 s / 레벨 LUFS 또는 dBFS | 탈락 사유별 수 |
|---|---:|---:|---:|---:|---|---|
| swing | 3 | 14 | 3 | 3 | 0.277 / -3.7 dBFS, 0.287 / -3.7 dBFS, 0.307 / -3.3 dBFS | source clipping 6, duration outside range 5, onset has no quiet margin 3 |
| hit | 3 | 10 | 2 | 2 | 0.267 / -3.4 dBFS, 0.237 / -3.5 dBFS | source clipping 7, duration outside range 2, onset has no quiet margin 1 |
| crit | 4 | 14 | 3 | 3 | 0.487 / -16.4 LUFS, 0.597 / -16.4 LUFS, 0.597 / -16.4 LUFS | source clipping 7, duration outside range 4, onset has no quiet margin 2 |
| furyWind | 2 | 16 | 9 | 3 | 0.647 / -16.6 LUFS, 0.627 / -16.6 LUFS, 0.617 / -16.6 LUFS | source clipping 5, duration outside range 2, onset has no quiet margin 1 |
| fury | 5 | 10 | 0 | 0 · 합성음 | — | duration outside range 9, onset has no quiet margin 2 |
| roll | 2 | 12 | 8 | 3 | 0.437 / -17.5 LUFS, 0.297 / -3.4 dBFS, 0.447 / -17.4 LUFS | duration outside range 4, onset has no quiet margin 1 |
| hurt | 2 | 11 | 7 | 3 | 0.267 / -3.4 dBFS, 0.267 / -3.4 dBFS, 0.267 / -3.4 dBFS | source clipping 4 |
| break | 2 | 7 | 3 | 3 | 0.587 / -16.4 LUFS, 0.557 / -16.6 LUFS, 0.497 / -16.9 LUFS | duration outside range 4, onset has no quiet margin 1, source clipping 2 |
| pulse | 3 | 13 | 3 | 3 | 0.477 / -16.3 LUFS, 0.487 / -17.4 LUFS, 0.500 / -17.0 LUFS | duration outside range 8, source clipping 4, onset has no quiet margin 5 |
| chargeStep | 2 | 13 | 12 | 3 | 0.257 / -3.4 dBFS, 0.257 / -3.4 dBFS, 0.267 / -3.4 dBFS | duration outside range 1 |
| fuse | 4 | 6 | 4 | 3 | 1.250 / -17.7 LUFS, 1.250 / -16.4 LUFS, 1.250 / -16.3 LUFS | encoded tail fade incomplete 2, encoded first 10 ms not quiet 1 |
| explode | 4 | 16 | 2 | 2 | 1.397 / -16.7 LUFS, 1.847 / -16.4 LUFS | duration outside range 11, onset has no quiet margin 10 |
| drum | 3 | 9 | 3 | 3 | 0.667 / -16.5 LUFS, 0.697 / -16.5 LUFS, 0.747 / -16.6 LUFS | duration outside range 5, onset has no quiet margin 2 |
| shieldBlock | 2 | 10 | 3 | 3 | 0.527 / -16.5 LUFS, 0.567 / -16.5 LUFS, 0.578 / -16.5 LUFS | duration outside range 3, source clipping 7 |
| blades | 5 | 16 | 1 | 1 | 0.477 / -16.3 LUFS | duration outside range 15, source clipping 2 |
| bladeReady | 2 | 12 | 2 | 2 | 0.357 / -3.6 dBFS, 0.307 / -3.7 dBFS | source clipping 5, duration outside range 4, onset has no quiet margin 3 |
| parry | 3 | 20 | 3 | 3 | 0.507 / -17.5 LUFS, 0.617 / -17.3 LUFS, 0.377 / -3.5 dBFS | duration outside range 4, source clipping 11, onset has no quiet margin 3, encoded level off target 2 |
| hoof | 3 | 12 | 5 | 3 | 0.307 / -3.5 dBFS, 0.327 / -3.5 dBFS, 0.337 / -3.4 dBFS | duration outside range 7 |
| beastRoar | 4 | 12 | 9 | 3 | 1.700 / -16.4 LUFS, 1.700 / -16.4 LUFS, 1.700 / -16.4 LUFS | duration outside range 3, onset has no quiet margin 1 |
| beastCrash | 4 | 14 | 1 | 1 | 1.192 / -16.5 LUFS | duration outside range 13, source clipping 1 |
| shieldBreak | 2 | 7 | 3 | 3 | 0.697 / -16.5 LUFS, 0.737 / -16.7 LUFS, 0.747 / -16.4 LUFS | source clipping 3, duration outside range 3, onset has no quiet margin 1 |
| mortarBreak | 3 | 22 | 3 | 3 | 0.607 / -17.1 LUFS, 0.497 / -17.2 LUFS, 0.417 / -17.6 LUFS | duration outside range 10, onset has no quiet margin 6, source clipping 11, encoded level off target 1 |
| mortarFire | 4 | 12 | 3 | 3 | 0.597 / -17.1 LUFS, 0.597 / -16.9 LUFS, 0.800 / -17.6 LUFS | source clipping 6, duration outside range 5 |
| houndWhistle | 2 | 14 | 4 | 3 | 0.317 / -3.5 dBFS, 0.537 / -16.4 LUFS, 0.537 / -16.4 LUFS | duration outside range 8, whistle lacks two high-band tones 2 |
| houndLeap | 3 | 12 | 2 | 2 | 0.477 / -17.5 LUFS, 0.500 / -16.5 LUFS | duration outside range 7, onset has no quiet margin 4, source clipping 3 |
| blood | 2 | 14 | 11 | 3 | 0.607 / -16.4 LUFS, 0.637 / -18.9 LUFS, 0.647 / -16.7 LUFS | duration outside range 3, onset has no quiet margin 1 |
| insight | 2 | 6 | 3 | 3 | 0.487 / -16.4 LUFS, 0.597 / -18.9 LUFS, 0.677 / -18.8 LUFS | onset has no quiet margin 2, encoded level off target 1 |
| awaken | 4 | 6 | 5 | 3 | 1.200 / -16.4 LUFS, 1.200 / -16.4 LUFS, 1.200 / -16.5 LUFS | encoded tail fade incomplete 1 |
| loot | 2 | 12 | 5 | 3 | 0.307 / -3.6 dBFS, 0.427 / -18.5 LUFS, 0.402 / -18.5 LUFS | source clipping 1, duration outside range 4, onset has no quiet margin 2, encoded level off target 1 |

게임 적용 28/29종, 76개, 550,904 B.

| 후보 | 묶음 | 통과 | 조건부 | 실패 | 중앙 F0 Hz | 받아쓰기 및 실패 사유 |
|---|---|---:|---:|---:|---:|---|
| A | 평타 기합 | 2 | 0 | 2 | 302.7 | 핫! → 핫! (outside registered pitch range) · 얍! → 얍! · 하앗! → 핫 (outside registered pitch range) · 에잇! → 에잇! |
| A | 강공·퓨리 | 1 | 2 | 0 | 249.9 | 하아앗! → ∅ · 끝이다! → 끝이다 · 에에잇! → 에이트 |
| A | 피격·비명 | 0 | 1 | 4 | 313.3 | 윽! → ∅ (no clean matched segment) · 큿! → 킷. (outside registered pitch range) · 아악! → 아하크. (outside registered pitch range) · 꺄아악! → 까악. (outside registered pitch range) · 으윽… 여기까지… → 으크. 여기까지. |
| A | 대사 | 0 | 0 | 2 | 356.6 | 창끝에 맡겨! → 창 끝에 맡겨 (outside registered pitch range) · 해냈다! → 해냈다. (outside registered pitch range) |
| B | 평타 기합 | 0 | 4 | 0 | 341.4 | 핫! → 하트 · 얍! → 야 · 하앗! → 하트 · 에잇! → ∅ |
| B | 강공·퓨리 | 1 | 2 | 0 | 346.4 | 하아앗! → 하트... · 끝이다! → 끝이다... · 에에잇! → 에이드! |
| B | 피격·비명 | 0 | 3 | 2 | 477.2 | 윽! → ∅ (no clean matched segment) · 큿! → ∅ · 아악! → 아아크... · 꺄아악! → 껴아아... · 으윽… 여기까지… → ∅ (no clean matched segment) |
| B | 대사 | 1 | 0 | 1 | 332.6 | 창끝에 맡겨! → ∅ (no clean matched segment) · 해냈다! → 해냈다. |
| C | 평타 기합 | 0 | 1 | 3 | 345.3 | 핫! → ∅ (no clean matched segment) · 얍! → 야 · 하앗! → ∅ (no clean matched segment) · 에잇! → ∅ (no clean matched segment) |
| C | 강공·퓨리 | 1 | 2 | 0 | 417.9 | 하아앗! → 하아트 · 끝이다! → 끝이다 · 에에잇! → 에이트 |
| C | 피격·비명 | 0 | 3 | 2 | 349.4 | 윽! → ∅ (no clean matched segment) · 큿! → ∅ · 아악! → ∅ · 꺄아악! → ∅ · 으윽… 여기까지… → ∅ (no clean matched segment) |
| C | 대사 | 2 | 0 | 0 | 381.2 | 창끝에 맡겨! → 창끝에 맡겨 · 해냈다! → 해냈다 |
| D | 평타 기합 | 2 | 2 | 0 | 182.4 | 핫! → 핫 · 얍! → 얍 · 하앗! → 핫 · 에잇! → 〈エイト〉 |
| D | 강공·퓨리 | 1 | 2 | 0 | 204.2 | 하아앗! → 하트. · 끝이다! → 끝이다 · 에에잇! → 에이드 |
| D | 피격·비명 | 0 | 3 | 2 | 184.0 | 윽! → ∅ (no clean matched segment) · 큿! → ∅ (no clean matched segment) · 아악! → ∅ · 꺄아악! → 카아아그. · 으윽… 여기까지… → 여기까지. |
| D | 대사 | 2 | 0 | 0 | 222.4 | 창끝에 맡겨! → 창끝에 맡겨 · 해냈다! → 해냈다. |
| E | 평타 기합 | 0 | 2 | 2 | 197.5 | 핫! → ∅ (no clean matched segment) · 얍! → 야 · 하앗! → ∅ (no clean matched segment) · 에잇! → ∅ |
| E | 강공·퓨리 | 1 | 2 | 0 | 179.8 | 하아앗! → 하트 · 끝이다! → 끝이다 · 에에잇! → 에이트 |
| E | 피격·비명 | 0 | 4 | 1 | 326.9 | 윽! → ∅ (no clean matched segment) · 큿! → 키트... · 아악! → 아야악... · 꺄아악! → 쾌야악... · 으윽… 여기까지… → 으흐... 여기까지... |
| E | 대사 | 2 | 0 | 0 | 208.4 | 창끝에 맡겨! → 창끝에 맡겨 · 해냈다! → 해냈다 |

ComfyUI 영수증 126개, 실행 완료 시간 기록 126개, 실행 합계 1617.948초. 큐 대기 시간은 제외했고 서버 실행 시간에는 모델 로드와 저장이 포함된다.
