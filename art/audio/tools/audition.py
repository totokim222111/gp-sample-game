"""Build art/audio/audition/index.html (plain local page, relative paths, no build step).
python audition.py
"""
import html
import json
import re
import subprocess
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

import numpy as np

import audiolib as al
from a1_design import GROUPS, SFX, VOICES, registry_audio

AUDIO = Path(__file__).resolve().parents[1]
ROOT = AUDIO.parents[1]
PUB = ROOT / "public" / "assets" / "audio"
AUD = AUDIO / "audition"
CLIPS = AUD / "clips"
PUBREL = "../../../public/assets/audio/"

HERO_PICK = "hero-b"
CAND = {"hero-a": "후보 A — 낮고 단단한 중저음", "hero-b": "후보 B — 허스키하고 거친 메조 (임시 채택)", "hero-c": "후보 C — 차갑고 맑은 알토"}
ENEMY = [
    ("raider-1", "약탈병 1 — 거친 바리톤"), ("raider-2", "약탈병 2 — 날카로운 테너"), ("raider-3", "약탈병 3 — 쉰 베이스"),
    ("armored", "중간보스 · 철갑병"), ("mace", "중간보스 · 철퇴병"), ("houndmaster", "중간보스 · 사냥개 조련사"),
    ("tower", "중간보스 · 탑방패 대장"), ("gunner", "중간보스 · 포격 기술자"),
    ("breaker", "보스 · 성문 파쇄자 (후처리 −2반음)"), ("stalker", "보스 · 쌍검 추적자"),
]
CUE_KEY = {"armored": "mini-armored", "mace": "mini-mace", "houndmaster": "mini-houndmaster", "tower": "mini-tower",
           "gunner": "mini-gunner", "breaker": "boss-breaker", "stalker": "boss-stalker"}
CUE_KO = {
    "hero-light": "평타 기합", "hero-smash": "스매시 기합", "hero-whirl": "선풍 지속 함성", "hero-fury": "퓨리 돌진 함성",
    "hero-roll": "구르기 숨", "hero-hurt": "피격", "hero-down": "넘어짐", "hero-death": "사망", "hero-awaken": "흑염 각성",
    "hero-blood": "혈기 개방 으르렁", "hero-victory": "보스 처치·승리", "hero-pant": "기력 소진 헐떡임", "hero-line": "짧은 대사",
    "raider-attack": "공격 기합", "raider-hurt": "피격", "raider-death": "죽음", "raider-charge": "돌격 고함",
    "raider-warcry": "무리 함성", "raider-taunt": "도발·명령",
    "entrance": "등장", "attack": "공격", "hurt": "피격", "death": "죽음", "command": "명령 \"물어!\"", "whistle": "휘파람",
    "fire": "\"발사!\"", "phase": "2국면 포효", "stagger": "갑옷 깨짐", "roar": "포효", "charge": "돌진 울음",
}
MUSIC_KO = {"music-prepare": "준비 화면 (고요한 황혼)", "music-battle": "일반 전투", "music-mini": "중간보스 · 긴장 상승",
            "music-boss": "보스", "music-duel": "마지막 결투", "stinger-boss": "보스 등장 스팅어",
            "stinger-victory": "돌파·승리 스팅어", "stinger-defeat": "패배 스팅어"}


def clip(raw, name, kbps=96):
    CLIPS.mkdir(parents=True, exist_ok=True)
    out = CLIPS / (name + ".mp3")
    if not out.exists():
        subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(raw), "-ac", "1", "-b:a", f"{kbps}k", str(out)], check=True)
    return "clips/" + out.name


def seam_clip(mp3, ls, le, name):
    """Render 5 s before loopEnd followed by 5 s after loopStart: what the loop jump sounds like."""
    x, sr = al.decode(mp3)
    a = x[int((le - 5) * sr):int(le * sr)]
    b = x[int(ls * sr):int((ls + 5) * sr)]
    y = np.concatenate([a, b])
    wav = AUDIO / "work" / "music" / (name + "-seam.wav")
    al.write_wav(wav, y, sr)
    CLIPS.mkdir(parents=True, exist_ok=True)
    out = CLIPS / (name + "-seam.mp3")
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(wav), "-b:a", "128k", str(out)], check=True)
    return "clips/" + out.name


def player(src, label, note=""):
    n = f'<span class="note">{html.escape(note)}</span>' if note else ""
    label = html.escape(label)
    return f'<div class="row"><span class="lbl">{label}</span><audio controls preload="none" aria-label="{label}" src="{html.escape(src)}"></audio>{n}</div>'


def a1_data(name):
    path = AUDIO / 'qa' / f'a1-{name}.json'
    return json.loads(path.read_text(encoding='utf8')) if path.exists() else {}


def chatjip_section(man):
    report = a1_data('voice')
    coach = clip(registry_audio('representativeSample'), 'a1-chatjip-coach')
    examples = [player(coach, '기존 등록 목소리 (VR GYM 코치)')]
    for cue in ('hero-light', 'hero-smash', 'hero-hurt', 'hero-victory'):
        if cue in man and man[cue]['files']:
            examples.append(player(PUBREL + man[cue]['files'][0], CUE_KO[cue]))
    headers = ''.join(f'<th scope="col"><strong>{letter}</strong><span>{html.escape(summary)}</span></th>'
                      for letter, (_, summary) in VOICES.items())
    rows = []
    for group, (label, texts, _, _) in GROUPS.items():
        cells = []
        for letter in VOICES:
            items = report.get(letter, {}).get(group, {}).get('items', [])
            cell = []
            for i, text in enumerate(texts):
                item = items[i] if i < len(items) else {}
                if item.get('file'):
                    status = dict(conditional='감탄사 확인 필요', fail='검수 미달').get(item['status'], '')
                    pitch = f"{item['f0Hz']:.1f} Hz" if item.get('f0Hz') else ''
                    note = ' · '.join(part for part in (status, pitch) if part)
                    cell.append(player(item['file'], text, note))
                else:
                    cell.append(f'<p class="missing">{html.escape(text)} · 사용 가능한 클립 없음</p>')
            cells.append('<td>' + ''.join(cell) + '</td>')
        rows.append(f'<tr><th scope="row">{label}</th>{"".join(cells)}</tr>')
    return (f'<section id="chatjip"><h2>지피짱 전투 목소리 후보</h2>'
            f'<h3>비교용 샘플</h3><div class="reference"><div>{examples[0]}</div>'
            f'<div><strong>현재 게임 주인공</strong>{"".join(examples[1:])}</div></div>'
            '<div class="table-scroll" role="region" aria-label="지피짱 후보 비교표" tabindex="0">'
            f'<table class="voice-table"><thead><tr><th scope="col">종류</th>{headers}</tr></thead>'
            f'<tbody>{"".join(rows)}</tbody></table></div></section>')


def effect_section(man):
    report = a1_data('sfx')
    rows = []
    for name in SFX:
        files = man.get('sfx-' + name, {}).get('files', [])
        variants = ''.join(player(PUBREL + f, f'변형 {i}') for i, f in enumerate(files, 1))
        if not variants:
            status = '검수 탈락 · 대체 적용' if report.get(name, {}).get('takes') else '검수 대기'
            variants = f'<span class="missing">{status}</span>'
        rows.append(f'<tr><th scope="row"><code>{name}</code></th><td>{variants}</td>'
                    f'<td><button type="button" class="synth-play" data-effect="{name}" '
                    f'aria-label="{name} 지금 합성음 재생">재생</button></td></tr>')
    return ('<section id="effects"><h2>효과음 비교</h2><div class="table-scroll" role="region" '
            'aria-label="효과음 비교표" tabindex="0"><table class="effects-table">'
            '<thead><tr><th scope="col">효과음</th><th scope="col">MiniMax H3</th>'
            f'<th scope="col">지금 합성음</th></tr></thead><tbody>{"".join(rows)}</tbody></table></div></section>')


def synth_script():
    # Inline the production synth and its dependencies to allow playback directly from file://.
    math = (ROOT / 'src/core/math.ts').read_text(encoding='utf8')
    synth = (ROOT / 'src/audio/synth.ts').read_text(encoding='utf8')
    tuning_src = (ROOT / 'src/data/tuning.ts').read_text(encoding='utf8')
    feel = {key: float(re.search(rf'^    {key}: ([\d.]+),', tuning_src, re.M)[1])
            for key in ('soundGain', 'voiceLimit', 'pitchSpread')}
    src = 'const tuning = ' + json.dumps({'feel': feel}) + ';\n' + math
    src += '\n' + re.sub(r'^import .*\n', '', synth, flags=re.M)
    src = re.sub(r'^export ', '', src, flags=re.M)
    javascript = subprocess.run(['node', '--no-warnings', '--input-type=commonjs', '-e',
        "const fs=require('node:fs'); const {stripTypeScriptTypes}=require('node:module');"
        "process.stdout.write(stripTypeScriptTypes(fs.readFileSync(0,'utf8'), {mode:'transform'}))"],
        cwd=ROOT, input=src, text=True, encoding='utf8', stdout=subprocess.PIPE, check=True).stdout
    return javascript + '''
const comparison = new Synth(7);
const audioPlayers = document.querySelectorAll('audio');
for (const audio of audioPlayers) {
  audio.addEventListener('play', () => {
    for (const other of audioPlayers) if (other !== audio) other.pause();
  });
}
for (const button of document.querySelectorAll('.synth-play')) {
  button.addEventListener('click', async () => {
    for (const audio of audioPlayers) audio.pause();
    comparison.unlock();
    if (comparison.ctx?.state === 'suspended') await comparison.ctx.resume();
    comparison.reset();
    comparison.play(button.dataset.effect);
  });
}
'''


class AudioPaths(HTMLParser):
    def __init__(self):
        super().__init__()
        self.paths = []

    def handle_starttag(self, tag, attrs):
        if tag == 'audio':
            self.paths.append(dict(attrs).get('src', ''))


def verify_audio_paths(page):
    parser = AudioPaths()
    parser.feed(page)
    missing = [src for src in parser.paths if not src or urlsplit(src).scheme or
               not (AUD / unquote(urlsplit(src).path)).is_file()]
    if missing:
        raise ValueError(f'Missing audition audio ({len(missing)}): {missing}')
    print(f'{len(parser.paths)} <audio> paths verified ({len(set(parser.paths))} distinct)')


def main():
    man = json.loads((PUB / "manifest.json").read_text(encoding="utf8"))["cues"]
    s1 = json.loads((AUDIO / "qa" / "stage1-analysis.json").read_text(encoding="utf8"))
    parts = [chatjip_section(man), effect_section(man)]
    parts.append('<section><h2>1. 주인공 목소리 후보 (새 캐릭터 · 승인 필요)</h2>'
                 '<p>세 후보에게 같은 대사 "아직 안 쓰러져. 한 놈도 이 문은 못 지나간다. 길을 열어라!"를 두 번씩 읽히고, 기합 네 번을 따로 뽑았습니다. '
                 '게임에 들어간 주인공 음성은 모두 <b>후보 B 두 번째 테이크</b>를 참조로 만든 임시본입니다. 다른 후보를 고르시면 그 후보로 전부 다시 뽑습니다.</p><div class="grid3">')
    for c, label in CAND.items():
        rows = []
        for suffix, ko in (("ref-1", "대사 1"), ("ref-2", "대사 2"), ("efforts", "기합 4회")):
            jid = f"s1-{c}-{suffix}"
            raw = AUDIO / "raw" / (jid + ".flac")
            if raw.exists():
                st = s1.get(jid, {}).get("stt", "")
                rows.append(player(clip(raw, jid), ko, f"받아쓰기: {st}" if st else ""))
        cls = ' class="pick"' if c == HERO_PICK else ""
        parts.append(f'<div{cls}><h3>{html.escape(label)}</h3>{"".join(rows)}</div>')
    parts.append("</div></section>")

    # hero shipped
    parts.append('<section><h2>2. 주인공 적용본 (후보 B 기반 임시본)</h2>')
    for cue in [k for k in man if k.startswith("hero-")]:
        e = man[cue]
        rows = [player(PUBREL + f, f"{i + 1}", (e["text"][i] or "") + (" ⚠ 의심" if e.get("suspect", [False] * 99)[i] else ""))
                for i, f in enumerate(e["files"])]
        parts.append(f'<h3>{CUE_KO.get(cue, cue)} <code>{cue}</code></h3>{"".join(rows)}')
    parts.append("</section>")

    # enemies
    parts.append('<section><h2>3. 적 · 중간보스 · 보스 목소리 (새 캐릭터 · 승인 필요)</h2>')
    for sp, label in ENEMY:
        jid = f"s1-{sp}-ref-1"
        raw = AUDIO / "raw" / (jid + ".flac")
        rows = []
        if raw.exists():
            rows.append(player(clip(raw, jid), "기준 대사", "받아쓰기: " + s1.get(jid, {}).get("stt", "")))
        key = CUE_KEY.get(sp)
        if key:
            for cue in [k for k in man if k.startswith(key + "-")]:
                e = man[cue]
                for i, f in enumerate(e["files"]):
                    t = CUE_KO.get(cue.split("-")[-1], cue)
                    rows.append(player(PUBREL + f, f"{t} {i + 1}" if len(e["files"]) > 1 else t,
                                       (e["text"][i] or "") + (" ⚠ 의심" if e.get("suspect", [False] * 99)[i] else "")))
        parts.append(f'<h3>{html.escape(label)}</h3>{"".join(rows)}')
    parts.append('<h3>약탈병 적용본 (세 목소리 섞임)</h3>')
    for cue in [k for k in man if k.startswith("raider-")]:
        e = man[cue]
        rows = [player(PUBREL + f, f"{i + 1}", (e["text"][i] or "") + (" ⚠ 의심" if e.get("suspect", [False] * 99)[i] else ""))
                for i, f in enumerate(e["files"])]
        parts.append(f'<h4>{CUE_KO.get(cue, cue)} <code>{cue}</code></h4>{"".join(rows)}')
    parts.append('<h3>보스 · 뿔 달린 거수 (사람 목소리 없음, 짐승 소리 생성 + −3반음)</h3>')
    for cue in [k for k in man if k.startswith("boss-behemoth-")]:
        e = man[cue]
        for i, f in enumerate(e["files"]):
            rows = player(PUBREL + f, f"{CUE_KO.get(cue.split('-')[-1], cue)} {i + 1}", " ⚠ 의심" if e.get("suspect", [False] * 99)[i] else "")
            parts.append(rows)
    parts.append("</section>")

    # music
    parts.append('<section><h2>4. 배경 음악 후보</h2><p>"이음새"는 반복 지점을 넘어가는 10초(끝 5초 → 처음 5초)를 미리 붙여 둔 확인용입니다. '
                 '두 후보가 있는 곡은 위쪽이 현재 게임 기본값입니다.</p>')
    for cue in [k for k in man if man[k]["category"] in ("music", "stinger")]:
        e = man[cue]
        rows = []
        for i, f in enumerate(e["files"]):
            tag = "후보 " + "AB"[int(Path(f).stem.endswith("-b"))] if e["category"] == "music" else ""
            lab = f"{tag} ({e['duration'][i]:.0f}초)" if tag else f"{e['duration'][i]:.1f}초"
            rows.append(player(PUBREL + f, lab, "기본값" if i == 0 and len(e["files"]) > 1 else ""))
            if e["category"] == "music":
                ls, le = e["loops"][i]
                rows.append(player(seam_clip(PUB / f, ls, le, Path(f).stem), "이음새", f"loop {ls:.2f}–{le:.2f}초"))
        parts.append(f'<h3>{MUSIC_KO.get(cue, cue)} <code>{cue}</code></h3>{"".join(rows)}')
    parts.append("</section>")

    page = f"""<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>창술사 키우기 오디오 오디션</title>
<style>
:root{{--bg:#f4f2ee;--fg:#1b1a18;--mute:#6b665e;--line:#cfc9bf;--mark:#7a1f1f}}
@media (prefers-color-scheme:dark){{:root{{--bg:#151413;--fg:#ebe7df;--mute:#9b958b;--line:#3a3733;--mark:#d0605a}}}}
*{{box-sizing:border-box}} body{{margin:0;background:var(--bg);color:var(--fg);font:15px/1.55 system-ui,"Malgun Gothic",sans-serif}}
main{{max-width:1180px;margin:0 auto;padding:24px 16px 80px}}
h1{{font-size:26px;margin:0 0 4px}} h2{{font-size:19px;border-top:2px solid var(--fg);padding-top:10px;margin-top:40px}}
h3{{font-size:15px;margin:22px 0 6px}} h4{{font-size:14px;margin:14px 0 4px;color:var(--mute)}}
code{{font-size:12px;color:var(--mute)}} p{{color:var(--mute);max-width:760px}}
.grid3{{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(300px,100%),1fr));gap:0;border-top:1px solid var(--line)}}
.grid3>div{{padding:8px 14px 14px;border-right:1px solid var(--line);border-bottom:1px solid var(--line)}}
.grid3>div.pick{{border-left:4px solid var(--mark)}}
.row{{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:3px 0;border-bottom:1px solid var(--line)}}
.lbl{{min-width:88px;font-variant-numeric:tabular-nums}} audio{{height:32px;max-width:100%}}
.note{{font-size:13px;color:var(--mute)}}
html{{color-scheme:light dark}} body{{word-break:keep-all;overflow-wrap:anywhere}}
a{{color:inherit;text-underline-offset:.2em}} nav{{display:flex;gap:16px;flex-wrap:wrap;margin-top:12px}}
button{{font:inherit;color:inherit;background:transparent;border:1px solid var(--mute);padding:4px 12px;cursor:pointer}}
button:hover{{background:var(--line)}} :focus-visible{{outline:2px solid var(--mark);outline-offset:2px}}
.reference{{display:grid;grid-template-columns:1fr 2fr;gap:20px;margin-bottom:16px}}
.reference>div{{min-width:0}}
.table-scroll{{overflow-x:auto}} table{{border-collapse:collapse;width:100%;text-align:left}}
th,td{{border-bottom:1px solid var(--line);padding:8px;vertical-align:top}}
thead{{border-top:1px solid var(--line)}} thead span{{display:block;color:var(--mute);font-weight:400}}
.voice-table th:first-child{{min-width:92px}} .voice-table td{{width:20%;min-width:168px}}
.voice-table .row,.effects-table .row{{border:0;gap:3px;padding:3px 0 9px}}
.voice-table .row{{display:grid}} .voice-table audio{{width:100%;min-width:148px}}
.effects-table{{min-width:420px}} .effects-table th:first-child{{width:130px}}
.effects-table th:last-child{{width:116px}} .effects-table .row{{display:inline-grid;margin-right:10px}}
.effects-table audio{{width:174px}} .missing{{font-size:13px;color:var(--mark);margin:4px 0}}
@media(max-width:600px){{.reference{{grid-template-columns:1fr}}}}
</style></head><body><main>
<h1>창술사 키우기 오디오 오디션</h1>
<nav aria-label="비교 항목"><a href="#chatjip">지피짱 후보</a><a href="#effects">효과음</a></nav>
{''.join(parts)}
</main><script>{synth_script()}</script></body></html>"""
    AUD.mkdir(parents=True, exist_ok=True)
    verify_audio_paths(page)
    (AUD / "index.html").write_text(page, encoding="utf8")
    print("wrote", AUD / "index.html")


if __name__ == "__main__":
    main()
