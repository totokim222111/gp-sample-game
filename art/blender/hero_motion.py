"""Bake two-link limb solves and authored weapon directions into ordinary FK keys."""
import bpy
import math
from math import sin,cos,pi
from hero_attacks import attack
from mathutils import Vector,Quaternion,Euler
V=Vector
UP=V((0,0,1)); F=V((0,-1,0))
Q=Quaternion
def clamp(x,a=0,b=1):return min(b,max(a,x))
def smooth(x):
    x=clamp(x);return x*x*(3-2*x)
def rot(x=0,y=0,z=0):return Euler((x,y,z)).to_quaternion()


def clips(data):
    p=data['player'];prop=data['props']
    durations={'idle':96,'walk':22,'dash':16,'exhaust':29,'carry':32,'carryIdle':80,'roll':p['rollTicks'],
        'flinch':p['flinch'],'down':p['down']*.6,'getUp':p['down']*.4,'airborne':36,'death':48,
        'lift':prop['liftTicks'],'drink':prop['drinkTicks'],'blood':28,'awaken':data['skills']['awakenImmune'],
        'recover':p['exhaustRecovery']}
    for name,m in data['moves'].items():
        durations[name]=m['wind']+(m['interval'] if m['interval'] else m['active']+m['recovery'])
    durations['heavy4']+=data['moves']['heavy4']['interval']
    durations.update(heavy2_2=durations['heavy2'],heavy2_3=durations['heavy2'])
    return {n:int(v) for n,v in durations.items()}


class Solver:
    def __init__(self,rig,bones):
        self.rig=rig;self.bones=bones
        self.rest={n:rig.data.bones[n].matrix_local.to_quaternion() for n in bones}
        self.q={};self.head={}

    def bone(self,n,rotation=None,location=None):
        a,b,parent=self.bones[n];pq=self.q[parent] if parent else Q()
        self.head[n]=(self.head[parent]+pq@(a-self.bones[parent][0])) if parent else a.copy()
        world=rotation if rotation is not None else pq
        local=self.rest[n].inverted() @ pq.inverted() @ world @ self.rest[n]
        pb=self.rig.pose.bones[n];pb.rotation_quaternion=local
        if location is not None:
            pb.location=self.rest[n].inverted() @ pq.inverted() @ (location-self.head[n])
            self.head[n]=location
        self.q[n]=world
        return self.head[n]

    def two_hand_grip(self,desired,direction,gap,handq,grip):
        # Both palms lie on one rigid shaft. Project its rear grip into the
        # intersection of the two arm reach spheres before solving either elbow.
        limits=[]
        for side in ('r','l'):
            clav='clavicle_'+side; upper='upperarm_'+side; fore='forearm_'+side
            self.bone(clav);shoulder=self.bone(upper)
            offset=grip-self.bones['hand_r'][0]
            if side=='l':offset.x=-offset.x
            center=shoulder+handq@offset
            if side=='l':center-=gap*direction
            radius=sum((self.bones[n][1]-self.bones[n][0]).length for n in (upper,fore))-.001
            limits.append((center,radius))
        palm=desired.copy()
        for iteration in range(6):
            for center,radius in limits:
                delta=palm-center
                if delta.length>radius:palm=center+delta.normalized()*radius
        return palm

    def limb(self,a,b,end,goal,pole,endrot):
        self.bone(a);start=self.head[a];va=self.bones[a][1]-self.bones[a][0];vb=self.bones[b][1]-self.bones[b][0]
        direction=goal-start;dist=clamp(direction.length,abs(va.length-vb.length)+.001,va.length+vb.length-.0001)
        direction.normalize();perp=pole-direction*pole.dot(direction);perp.normalize()
        along=(va.length_squared-vb.length_squared+dist*dist)/(2*dist)
        elbow=start+direction*along+perp*math.sqrt(max(0,va.length_squared-along*along))
        parent=self.q[self.bones[a][2]]
        def aim(vec,target,q):
            return (q@vec).rotation_difference(target) @ q
        self.bone(a,aim(va,elbow-start,parent))
        self.bone(b,aim(vb,start+direction*dist-elbow,self.q[a]))
        self.bone(end,endrot)


def animate(rig,bones,grip,data):
    durations=clips(data);solver=Solver(rig,bones);rig.animation_data_create()
    for name,total in durations.items():
        action=bpy.data.actions.new(name);rig.animation_data.action=action;action.use_fake_user=True
        m=data['moves'].get('heavy2' if name.startswith('heavy2') else name)
        last={}
        for tick in range(total+1):
            t=tick/total;phase=t*2*pi
            # Coordinates are relative to the pelvis. Positive forward distances go toward -Y.
            base=bones['pelvis'][0];dip=.052;advance=0;rise=0;lean=.09;twist=-.12;turn=0;roll=0;bank=0
            stroke=None;shift=0;lift=0;step=.10;aim=V((.87,-.39,.27)).normalized()
            hold=V((-.21,-.24,.24));other=None;leftfoot=rightfoot=None
            motion=name in ('walk','dash','exhaust','carry')
            idle=name in ('idle','carryIdle')
            if motion:
                speed={'walk':data['player']['speed'],'dash':data['player']['dashSpeed'],'carry':data['player']['speed']*data['props']['carrySpeed'],'exhaust':data['player']['speed']*.5}[name]
                contact=.36 if name in ('walk','dash') else .49
                travel=speed*total/60*contact
                feet=[]
                for offset in [0,.5]:
                    f=(t+offset)%1
                    if f<contact: d=travel*(.5-f/contact);h=0
                    else:
                        u=(f-contact)/(1-contact);d=travel*(smooth(u)-.5);h=(.23 if name=='dash' else .15)*sin(u*pi)**1.3
                    feet.append((d,h))
                leftfoot,rightfoot=feet
                rise=.039*cos(phase*2);dip=.13 if name=='dash' else .095
                lean={'dash':.50,'walk':.27,'exhaust':.32,'carry':.10}[name]
                twist=.12*sin(phase);step=0
                if name=='dash':aim=V((-.46,.86,.17));hold=V((-.22,-.08,.16))
                hold.y+=.063*sin(phase);hold.z+=.032*cos(phase);aim.z+=.072*sin(phase)
                if name=='exhaust':hold.z-=.10;aim.z-=.19
            if idle or motion:
                rise+=.009*sin(phase);hold.z+=.010*cos(phase)
            if m and name not in ('slam','toss'):
                stroke=attack(name,tick,m)
                turn,twist,lean,bank=[stroke[k] for k in ('turn','twist','lean','bank')]
                dip,advance,rise,lift,shift,step=[stroke[k] for k in ('dip','advance','rise','lift','shift','step')]
            elif m:
                wind=smooth(tick/m['wind']); entry=smooth((tick-m['wind']+3)/3)
                release=smooth((tick-m['wind']-m['active'])/m['recovery'])
                hit=entry*(1-release);reach=wind*(1-release)
                hold=V((-.20,-.18-.27*hit,.16+.72*reach-.68*hit))
                other=V((.20,hold.y,hold.z));aim=V((0,.36,1))
                dip+=.12*reach;lean+=.35*hit;advance=.075*hit
            if name in ('lift','carry','carryIdle'):
                up=smooth((t-.25)/.72) if name=='lift' else 1
                if name=='lift':dip=.32*(1-up);lean=.80*(1-up)
                hold=V((-.21,-.19+.12*up,-.08+.94*up));other=V((.21,hold.y,hold.z));aim=V((.17,.30,1))
            if name in ('roll','down','getUp','airborne','flinch','death','recover'):
                if name=='roll':
                    tuck=sin(pi*t)**.75;roll=2*pi*smooth((t-.06)/.89);dip=.31*tuck
                    rise=.075*tuck*tuck;lean=.25+.94*tuck;lift=.37*tuck
                    hold=V((-.15,-.17,.18));aim=V((.98,-.12,.10))
                elif name in ('down','getUp','death','airborne'):
                    fallen=(1-smooth(t) if name=='getUp' else smooth(t*2.8))
                    if name=='airborne':fallen=.58+.39*sin(pi*t)
                    roll=-1.48*fallen;dip=.71*fallen;bank=.15*fallen
                    lean=.20;lift=(.04 if name=='death' else .18)*fallen;aim=V((.94,-.24,.035))
                    if name=='death':
                        hold=V((-.25-.14*fallen,-.11,.19-.11*fallen))
                        other=V((.22+.18*fallen,-.09,.14))
                    if name=='getUp':
                        brace=sin(pi*t);lean+=.68*brace;step+=.18*brace
                        other=V((.25+.08*brace,.12*brace,.14-.40*brace))
                else:
                    flinch=sin(pi*t)**.6 if name=='flinch' else 1-smooth(t)
                    lean=-.48*flinch;twist=.44*flinch;dip+=.14*flinch
            if name in ('drink','blood','awaken'):
                u=smooth(t/.27)*(1-smooth((t-.70)/.3))
                if name in ('drink','blood'):
                    other=V((.20-.16*u,-.18-.002*u,.24+(.44 if name=='drink' else .18)*u))
                    lean=(-.14 if name=='drink' else -.20)*u;twist=.16*u
                else:
                    stab=smooth((t-.32)/.14);hold=V((-.24,-.17,.30+.34*u-.22*stab))
                    aim=V((.07,-.18,-1));dip+=.13*stab*(1-t);lean=.28*u
            hip=base+V((.021*sin(phase) if motion else shift,-advance,rise-dip))
            if motion:
                for side,sign,(d,h) in [('l',1,leftfoot),('r',-1,rightfoot)]:
                    start=bones['thigh_'+side][0];offset=start-base
                    reach=sum((bones[n+'_'+side][1]-bones[n+'_'+side][0]).length for n in ['thigh','shin'])-.001
                    dx=sign*.147-hip.x-offset.x;dy=-.043-d-hip.y-offset.y
                    hip.z=min(hip.z,.079+h+math.sqrt(max(0,reach*reach-dx*dx-dy*dy))-offset.z)
            body=rot(roll,bank,turn);solver.bone('pelvis',body,hip)
            for n,k in [('spine1',.30),('spine2',.66),('chest',1)]:
                solver.bone(n,body@rot(lean*k,0,twist*k))
            solver.bone('neck',body@rot(lean*.58,0,twist*.45));solver.bone('head',body@rot(lean*.24,0,twist*.22))
            for side,sign,foot in [('l',1,leftfoot),('r',-1,rightfoot)]:
                s='_'+side
                d,h=foot if foot is not None else (sign*step,lift*(.85 if sign==1 else 1))
                ankle=bones['foot'+s][0];target=V((sign*(.147 if motion else .19),-.043-d,.079+h))
                if name=='roll':
                    target=hip+body@((target-base)*(1-.39*tuck)+V((0,0,dip)))
                elif name in ('down','getUp','death','airborne'):
                    target=hip+body@(target-base+V((0,0,.07)))
                elif stroke and stroke['pivot'] is not None:
                    # One shoe carries the turn while the other steps around it.
                    cyc=stroke['pivot']/pi+(.5 if sign<0 else 0)
                    index=math.floor(cyc); frac=cyc-index; swing=clamp((frac-.40)/.60)
                    yaw=(index+smooth(swing)-(.5 if sign<0 else 0))*pi
                    target=rot(z=yaw)@V((sign*.265,-sign*.15,0))+V((0,-.043,.079+h+.145*sin(pi*swing)))
                elif turn and not stroke:target=base+rot(z=turn)@(target-base)
                solver.limb('thigh'+s,'shin'+s,'foot'+s,target,body@V((sign*.10,-1,.04)),body@rot(-h*1.25))
                solver.bone('toe'+s)
            aim.normalize()
            handq=body@rot(.12,0,-.28)
            desired=hip+body@hold
            direction=body@aim
            if stroke:
                desired=hip+stroke['hold'];direction=stroke['direction'].normalized()
                aim=body.inverted()@direction
                desired=solver.two_hand_grip(desired,direction,stroke['hand_gap'],handq,grip)
            for side,sign in [('r',-1),('l',1)]:
                s='_'+side;solver.bone('clavicle'+s)
                palm=desired if side=='r' else hip+body@other if other is not None else desired+direction*(stroke['hand_gap'] if stroke else .31)
                wrist=bones['hand'+s][0];gripoffset=grip-bones['hand_r'][0]
                if sign==1:gripoffset=V((-gripoffset.x,gripoffset.y,gripoffset.z))
                wristgoal=palm-handq@gripoffset
                solver.limb('upperarm'+s,'forearm'+s,'hand'+s,wristgoal,body@V((sign*.9,.52,-.63)),handq)
                for finger in ['thumb','index','fingers']:
                    for i in [1,2]:
                        n=finger+str(i)+s;parent=bones[n][2]
                        solver.bone(n,solver.q[parent]@rot(0,(-.76 if finger!='thumb' else .24)*sign,-.10*sign))
            if name in ('lift','carry','carryIdle','slam','toss'):
                stow=smooth(t/.38) if name=='lift' else 1
                palm=solver.head['hand_r']+handq@(grip-bones['hand_r'][0])
                mount=hip+body@V((-.045,.19,.20))
                stowed=V((.69,.055,.72)).normalized()
                solver.bone('spear',body@F.rotation_difference(aim.lerp(stowed,stow).normalized()),palm.lerp(mount,stow))
            elif stroke:
                palm=solver.head['hand_r']+handq@(grip-bones['hand_r'][0])
                slide=stroke['grip']
                if name=='fury':
                    # The rear blade crosses the swept segment behind the moving actor.
                    rear=-.57+.50*stroke['thrust']
                    slide=1.3+(rear+palm.y)/(-direction.y)
                solver.bone('spear',body@F.rotation_difference(aim),palm+direction*slide)
            else:
                solver.bone('spear',body@F.rotation_difference(aim))
                rig.pose.bones['spear'].location=(0,0,0)
            for n in ['tipFront','tipBack']:solver.bone(n)
            for chain in ['braid','scarf']:
                for i in range(4):
                    flutter=(.023+.022*motion)*sin(phase-i*.48) if motion or idle else .03*sin(i*.5)
                    lag=stroke['tail'] if stroke else 0
                    sweep=stroke['tail_side'] if stroke else 0
                    bend=(.11 if chain=='braid' else .17)+flutter+lag*(.61+i*.16)
                    solver.bone(chain+str(i),body@rot(bend,sweep*(.55+i*.17),.05*sin(i)))
            for n,pb in rig.pose.bones.items():
                q=pb.rotation_quaternion.copy()
                if n in last:q.make_compatible(last[n])
                pb.rotation_quaternion=q;last[n]=q
                pb.keyframe_insert('rotation_quaternion',frame=tick,group=n)
            for n in ('pelvis','spear'):
                rig.pose.bones[n].keyframe_insert('location',frame=tick,group=n)
        action['ticks']=total
    rig.animation_data.action=bpy.data.actions['idle'];bpy.context.scene.frame_set(0)
    return durations
