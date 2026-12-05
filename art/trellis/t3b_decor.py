"""Extract the existing decorative pieces with their original random draws and placements."""
from math import tau
from pathlib import Path
import sys

from mathutils import Matrix, Vector

import fortress
import horizon
from geometry import Geometry


def source_lines(module):
    return Path(module.__file__).read_text(encoding="utf-8").splitlines()


def line_after(lines, marker):
    return next(i for i, line in enumerate(lines, 2) if marker in line)


def capture(data, mats):
    court = source_lines(fortress)
    marches = source_lines(horizon)
    stable_start = line_after(court, "Burned stable and collapsed") + 1  # keep the soil bed
    stable_end = line_after(court, "g.box((x,-55.9")
    scaffold_start = line_after(court, "for index in [4,13,39,64]")
    awning_start = line_after(court, "Pitched linen awning")
    awning_end = line_after(court, "g.surface(canvas")
    ruin_start = line_after(marches, "for x,y,height in")
    found = {kind: {} for kind in ("scaffold", "awning", "stable", "ruin")}

    def select(frame):
        line = frame.f_lineno
        loc = frame.f_locals
        if frame.f_code is horizon.horizon.__code__ and line >= ruin_start:
            x, y = loc["x"], loc["y"]
            return "ruin", (x,y), 0.
        if frame.f_code is not fortress.build_court.__code__:
            return None
        if stable_start <= line < stable_end:
            return "stable", (0,-56), 0.
        if scaffold_start <= line < awning_start:
            return "scaffold", loc["index"], loc["index"] * tau / 72
        if awning_start <= line < awning_end:
            return "awning", loc["index"], loc["index"] * tau / 72
        return None

    class DiscardedColors:
        def __len__(self):
            return 0

        def __setitem__(self, index, value):
            pass

    class Capture:
        def __init__(self, name):
            self.name = name
            self.colors = DiscardedColors()

        def box(self, *args, **kwargs):
            self.record("box", args, kwargs)

        def lathe(self, *args, **kwargs):
            self.record("lathe", args, kwargs)

        def beam(self, *args, **kwargs):
            self.record("beam", args, kwargs)

        def surface(self, *args, **kwargs):
            self.record("surface", args, kwargs)

        def finish(self):
            return None

        def record(self, operation, args, kwargs):
            selection = select(sys._getframe(2))
            if selection is None:
                return
            kind, key, angle = selection
            if key not in found[kind]:
                found[kind][key] = (Geometry(f"{kind}-{len(found[kind])}"), angle)
            geom, _ = found[kind][key]
            getattr(geom, operation)(*args, **kwargs)

    try:
        fortress.Geometry = Capture
        fortress.build_court(data, mats)
    finally:
        fortress.Geometry = Geometry
    result = {}
    for kind, groups in found.items():
        result[kind] = []
        for geometry, angle in groups.values():
            obj = geometry.finish()
            # +X along frontage and +Y out of the courtyard.
            rotation = Matrix.Rotation(angle - tau/4 if kind in ("scaffold", "awning") else 0., 4, "Z")
            obj.data.transform(rotation.inverted())
            points = [v.co for v in obj.data.vertices]
            lo = Vector(tuple(min(p[i] for p in points) for i in range(3)))
            hi = Vector(tuple(max(p[i] for p in points) for i in range(3)))
            pivot = Vector((*((lo + hi) * .5)[:2], lo.z))
            obj.data.transform(Matrix.Translation(-pivot))
            result[kind].append((obj, rotation @ Matrix.Translation(pivot)))
    assert {name: len(items) for name, items in result.items()} == {
        "scaffold": 4, "awning": 4, "stable": 1, "ruin": 2}
    return result
