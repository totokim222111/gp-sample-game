"""Check authored strike anchors against the horizontal combat footprint at release."""
import bpy
import json
from math import atan2, degrees, hypot


def verify(scene,rig,kind,data,destination):
    records=[]
    for name,c in data['clips'].items():
        mode=c.get('mode')
        if mode not in ('sweep','slam','triple','cuts','feint','leap','horn','kick','stomp'):
            continue
        if mode=='kick':names=['hoofrearl','hoofrearr']
        elif mode=='stomp':names=['hooffrontl','hooffrontr']
        elif mode=='horn':names=['hornl','hornr']
        elif mode in ('cuts','feint') and c['combo']%2:names=['tipl']
        else:names=['tipr']
        rig.animation_data.action=bpy.data.actions[name]
        scene.frame_set(c['wind'])
        area=c['area']
        for joint in names:
            p=rig.pose.bones[joint].head
            forward=-p.y-(data['halfSpine'] if mode=='stomp' else 0)
            if mode=='kick':forward=-forward
            distance=hypot(p.x,forward)
            angle=abs(degrees(atan2(p.x,forward)))
            inside=distance<=area['reach'] and (area['shape']=='circle' or angle<=area['angle']/2)
            records.append({'clip':name,'tick':c['wind'],'joint':joint,'reach':area['reach'],
                            'distance':round(distance,4),'height':round(p.z,4),'inside':inside})
            if not inside:raise ValueError(f'{kind} {name} {joint} missed release: {records[-1]}')
            if mode=='stomp' and abs(p.z-rig.data.bones[joint].head_local.z)>.10:
                raise ValueError(f'{kind} {name} hoof missed ground: {records[-1]}')
    (destination/(kind+'-strikes.json')).write_text(json.dumps(records,indent=2))
