"""Measure evaluated FK landmarks in actor space before the glTF is packed."""
import json
from math import atan2, degrees, dist, hypot, pi, radians
from pathlib import Path
import bpy

DEST=Path(__file__).resolve().parents[1]/'previews'/'g3b'

def measure(rig,durations,data):
    scene=bpy.context.scene
    results={};errors=[]
    for name,total in durations.items():
        move=data['moves'].get('heavy2' if name.startswith('heavy2') else name)
        if not move or name in ('slam','toss'):continue  # These hits are made by the carried prop.
        shape=move['shape'];w=move['wind']
        end=total if move['interval'] else w+move['active']-1
        r=move['reach']
        if name.startswith('heavy2_'):r=data['skills']['sweeps'][int(name[-1])-2]['reach']
        rig.animation_data.action=bpy.data.actions[name]
        path=[];poses=[]
        for t in range(w,end+1):
            scene.frame_set(t)
            if rig.pose.bones['spear'].location.length>.851:errors.append(f'{name} t{t}: rear hand beyond shaft')
            tips=[(p.x,-p.y,p.z) for p in [rig.pose.bones[k].head for k in ('tipFront','tipBack')]]
            def inside(p):
                x,z=p[:2]
                if name=='fury':return abs(x)<=move['width']/2 and -move['distance']/move['active']<=z<=0
                if shape=='box':return abs(x)<=move['width']/2 and 0<=z<=r
                return hypot(x,z)<=r and (shape=='circle' or abs(degrees(atan2(x,z)))<=move['angle']/2)
            valid=[inside(p) for p in tips]
            if not any(valid):errors.append(f'{name} t{t}: no blade in footprint {tips}')
            primary=tips[1 if name in ('fury','light2') else 0]
            if shape=='sector' and not inside(primary):errors.append(f'{name} t{t}: cutting edge outside sector')
            path.append(primary)
            poses.append({'tick':t,'tips':tips,'inside':valid})
        if shape in ('sector','circle'):
            basis=r*(2*pi if shape=='circle' else radians(move['angle']))
            lengths=[dist(a[:2],b[:2]) for a,b in zip(path,path[1:])]
            threshold=.5 if shape=='circle' else .6
            angles=[atan2(x,z) for x,z,_ in path]
            sweep=sum((b-a+pi)%(2*pi)-pi for a,b in zip(angles,angles[1:]))
            requestedAngle=move['angle'] if shape=='sector' else 360
            if abs(degrees(sweep))<.92*requestedAngle:errors.append(f'{name}: angular coverage {degrees(sweep):.1f} degrees')
            units='planar path / outer arc'
        elif name=='fury':
            basis=r
            lengths=[b[1]-a[1]+move['distance']/move['active'] for a,b in zip(path,path[1:])]
            units='world forward travel / charge length';threshold=.80
        elif name=='heavy3':
            basis=move['width'];lengths=[dist((a[0],a[2]),(b[0],b[2])) for a,b in zip(path,path[1:])]
            units='front-view path / box width';threshold=1.
        else:
            basis=r
            z=[max(q[1] for q in p['tips']) if name=='light3' else p[1] for p in (poses if name=='light3' else path)]
            lengths=[abs(b-a) for a,b in zip(z,z[1:])]
            units='forward travel / box length';threshold=.30
        ratio=sum(lengths)/basis
        if ratio<threshold or min(lengths)<.004:errors.append(f'{name}: travel {ratio:.3f}, smallest step {min(lengths):.4f}')
        results[name]={'distanceMeters':sum(lengths),'referenceMeters':basis,'ratio':ratio,'minimumRatio':threshold,
                       'metric':units,'minStepMeters':min(lengths),'poses':poses}
        if shape in ('sector','circle'):results[name]['signedAngleDegrees']=degrees(sweep)
        print(f'{name}: travel {sum(lengths):.3f} m / {basis:.3f} m = {ratio:.3f}',flush=True)
    (DEST/'blade-travel.json').write_text(json.dumps(results,indent=2)+'\n')
    rig.animation_data.action=bpy.data.actions['idle'];scene.frame_set(0)
    if errors:raise ValueError('\n'.join(errors))

