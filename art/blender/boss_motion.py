"""Bake joint-space keys with the same two-link solver as the lancer."""
import bpy
from math import sin, cos, pi, tau
from mathutils import Vector, Quaternion
from hero_motion import Solver, rot, smooth, clamp
V=Vector
F=V((0,-1,0))


def phases(t,clip):
    wind,active,rest=clip['wind'],clip['active'],clip['rest']
    if not wind:return 0,0,0
    snap=min(6,max(2,wind*.16))
    draw=smooth(t/(wind*.78))
    impact=smooth((t-wind+snap)/snap)
    recovery=smooth((t-wind-active)/max(1,rest))
    return draw*(1-impact),impact*(1-recovery),recovery


def human_pose(s,kind,name,c,t):
    bones=s.bones;giant=kind=='breaker'
    H=4.5 if giant else 2.3
    root=bones['pelvis'][0]
    draw,hit,recover=phases(t,c)
    u=t/c['ticks'];wave=sin(u*tau)
    lean=.09;twist=-.10;dip=.018;side=0;roll=0;shift=0
    walk=0;step=0;shaft_slide=0
    grip=V((-.17,-.16,.11));other=V((.15,-.13,.10))
    aim=V((-.50,-.43,.78));aim2=V((.60,-.55,.55))
    mode=c.get('mode',name);combo=c.get('combo',0)
    if name in ('idle','intro','walk','run'):
        dip+=.007*(1-cos(tau*u))
        if name=='intro':
            a=sin(pi*u)**1.4
            twist+=a*.48;lean-=a*.16
            grip+=V((-.02,.03,.18))*a;aim=aim.lerp(V((-.2,.26,.96)),a)
            other.z+=.11*a
        if name in ('walk','run'):
            walk=wave;step=.12 if name=='run' else .076
            lean+=step;dip+=.022*(1-cos(u*tau*2));twist+=.15*wave
    elif name=='breath':
        a=sin(pi*u)**2
        dip+=.047*a;lean+=.16*a;twist+=.14*sin(tau*u)*a
        grip+=V((-.05,.07,-.07))*a;other+=V((.04,.06,-.06))*a
    elif name in ('groggy','crash','death','phase'):
        if name=='phase':
            a=sin(pi*u);dip+=.10*a;lean-=.42*a;twist+=.27*a
            grip+=V((-.12,.11,.17))*a;other+=V((.10,.12,.20))*a
            aim=aim.lerp(V((-.87,0,.48)),a);aim2=aim2.lerp(V((.9,0,.43)),a)
        else:
            a=smooth(u/.17)*(1 if name=='death' else 1-smooth((u-.80)/.2))
            dip+=(.39 if name=='death' else .265)*a
            lean+=(1.32 if name=='death' else .74)*a+.037*sin(10*pi*u)*a
            if name=='crash':lean-=.51*sin(pi*clamp(u/.12))
            roll+=(.98 if name=='death' else .18)*a
            shift+=.18*a;twist+=.23*a
            grip+=V((-.03,-.13,-.16))*a;other+=V((.02,-.09,-.12))*a
            aim=aim.lerp(V((-.73,-.68,.01)),a)
            aim2=aim2.lerp(V((.72,-.68,.01)),a)
    elif mode in ('sweep','cuts','feint','triple') and not (mode=='triple' and combo==2):
        reverse=combo%2
        sign=-1 if reverse else 1
        late=sin(pi*clamp((t-14)/max(1,c['wind']-17))) if mode=='feint' and combo==2 and t<c['wind']*.67 else 0
        twist+=sign*(-.95*draw+.65*hit);dip+=.07*draw+.055*hit
        tangent=min(1,max(0,(t-c['wind'])/max(1,c['active']-1)))
        back=V((-sign*.94,.24,.17+.65*late))
        through=V((sign*(.10+.88*tangent),-.99+.51*tangent,-.24 if giant else .02))
        swing=aim.lerp(back,draw).lerp(through,hit)
        motion=V((-sign*.08,.14,.07+.11*late))*draw+V((.09*sign,-.18,-.045))*hit
        if giant:
            shift+=.155*hit;motion.y-=.07*hit;shaft_slide=.54*hit
        if giant or not reverse:aim=swing;grip+=motion
        else:aim2=swing;other+=motion
    elif mode in ('slam','triple','leap'):
        dip+=.045*draw+.142*hit;lean+=-.30*draw+.77*hit
        aim=aim.lerp(V((-.09,.40,.91)),draw).lerp(V((.09,-.89,-.46)),hit)
        grip+=V((.10,.09,.27))*draw+V((.09,-.16,-.04))*hit
        aim2=aim2.lerp(V((.16,.36,.92)),draw).lerp(V((-.14,-.91,-.40)),hit)
        other+=V((-.05,.04,.26))*draw+V((-.06,-.13,-.06))*hit
        if giant:
            aim=aim.lerp(V((.01,-.665,-.747)),hit)
            dip-=.10*hit;lean-=.45*hit
            grip+=V((.015,.14,.102))*hit
    elif mode in ('charge','pass'):
        lean+=.61*draw+.68*hit;dip+=.11*draw+.13*hit
        twist+=-.55*draw+.34*hit
        grip+=V((-.025,.085,.015))*draw+V((-.08,-.08,-.04))*hit
        aim=aim.lerp(V((-.64,.71,.08)),draw).lerp(V((-.92,-.35,.10)),hit)
        aim2=aim2.lerp(V((.65,.73,.11)),draw).lerp(V((.84,.47,.12)),hit)
        if t>=c['wind']:walk=sin((t-c['wind'])*.38)*hit;step=.13
    elif mode=='parry':
        a=smooth(t/6)*(1-recover)
        dip+=.12*a;lean-=.28*a;other+=V((-.13,-.1,.10))*a;grip+=V((.08,-.12,.10))*a
        aim=aim.lerp(V((.70,-.14,.70)),a);aim2=aim2.lerp(V((-.70,-.14,.70)),a)
    elif mode=='knives':
        twist+=-.61*draw+.65*hit;other+=V((-.12,-.06,.17))*draw+V((.16,-.22,.01))*hit
        aim2=aim2.lerp(V((-.83,.18,.46)),draw).lerp(V((.85,-.52,.04)),hit)
    elif mode=='pillar':
        bend=sin(pi*clamp(t/c['wind']))*(1-hit)
        dip+=.17*bend;lean+=.82*bend-.27*draw+.68*hit
        other+=V((-.045,-.14,-.16))*bend+V((-.09,.11,.30))*draw+V((-.10,-.21,.15))*hit
    body=rot(lean,roll,twist)
    hip=root+V((side,-shift,-dip))*H
    s.bone('pelvis',rot(.22*lean,roll*.62,.32*twist),hip)
    s.bone('spine',rot(lean*.66,roll*.87,twist*.68));s.bone('chest',body)
    s.bone('neck',rot(lean*.76,roll,twist*.70));s.bone('head',rot(lean*.65,roll,twist*.5))
    for i in range(6):
        wake=0 if giant or not c['wind'] else (
            sin((t-c['wind']-i*.75)*.19)*smooth((t-c['wind']-i*.75)/5)*
            (1-smooth((t-c['wind']-10)/28)))
        s.bone('coat'+str(i),rot(-.12-abs(walk)*.23-.22*hit-.23*abs(wake),
                                .035*sin(i+u*tau)+.14*wake,twist*.23-.38*wake))
    # Keep soles planted through high torso twist and hammer recoil.
    for suf,sign in [('r',-1),('l',1)]:
        p=bones['foot'+suf][0]+V((sign*.021,-sign*walk*step,max(0,sign*walk)*step*.63))*H
        s.limb('leg'+suf,'shin'+suf,'foot'+suf,p,V((sign*.18,-1,0)),rot(walk*.14*sign))
        s.bone('collar'+suf)
    targets=[hip+grip*H,hip+other*H]
    dirs=[aim.normalized(),aim2.normalized()]
    qs=[F.rotation_difference(d) for d in dirs]
    if giant:
        # Project a single rigid shaft into both arm reach balls.
        gap=.57
        if mode!='pillar':
            for _ in range(5):
                for i,suf in enumerate(('r','l')):
                    a=bones['arm'+suf];b=bones['fore'+suf]
                    shoulder=s.head['collar'+suf]+s.q['collar'+suf]@(a[0]-bones['collar'+suf][0])
                    center=shoulder+qs[0]@(bones['tool'+suf][0]-bones['hand'+suf][0])-dirs[0]*gap*i
                    d=targets[0]-center;radius=(a[1]-a[0]).length+(b[1]-b[0]).length-.004
                    if d.length>radius:targets[0]=center+d.normalized()*radius
            targets[1]=targets[0]+dirs[0]*gap;qs[1]=qs[0]
    for i,(suf,sign) in enumerate([('r',-1),('l',1)]):
        q=qs[i];offset=q@(bones['tool'+suf][0]-bones['hand'+suf][0])
        s.limb('arm'+suf,'fore'+suf,'hand'+suf,targets[i]-offset,V((sign,.40,-.36)),q)
        palm=s.head['hand'+suf]+offset
        s.bone('tool'+suf,q,palm+dirs[0]*shaft_slide if giant and suf=='r' else None)
        for d in range(1,6):s.bone('digit'+str(d)+suf,q@rot(.39 if d>1 else -.15,sign*.14,0))
    if giant:
        s.bone('pillar',rot(-.52*draw+.9*hit))
        p=s.rig.pose.bones['pillar'];p.scale=(1,1,1) if mode=='pillar' and t<c['wind']*.67 else (.0001,)*3


def animal_pose(s,name,c,t):
    u=t/c['ticks'];draw,hit,recover=phases(t,c);mode=c.get('mode',name)
    lift=0;dip=0;pitch=0;neck=0;head=0;jaw=0;roll=0;bank=0
    front=0;back=0;stride=0;gait=u*tau;stamp=0
    if name in ('walk','run'):stride=.42 if name=='walk' else .71
    if name in ('idle','walk','run'):dip=.028*(1-cos(2*gait));head=.055*sin(gait)
    if name=='breath':
        a=sin(pi*u)**2
        dip=.13*a;neck=.26*a;head=-.13*a;jaw=.10*a
    elif name=='intro' or name=='phase':
        a=sin(pi*u);neck=-.45*a;head=-.48*a;pitch=-.17*a;jaw=.51*a;stamp=.43*a
    elif name in ('groggy','crash','death'):
        a=smooth(u/.16)*(1 if name=='death' else 1-smooth((u-.80)/.2))
        dip=(1.22 if name=='death' else .93)*a;roll=(1.19 if name=='death' else .47)*a
        recoil=.45*sin(pi*clamp(u/.13)) if name=='crash' else 0
        pitch=.16*a-recoil;neck=.41*a+.047*sin(12*pi*u)*a-recoil;head=.24*a;jaw=.23*a;front=-.84*a;back=.79*a
    elif name.startswith('slide'):
        brace=1-smooth(u)
        pitch=.25*brace;roll=.26*brace;neck=.32*brace;head=-.16*brace
        front=-.63*brace;back=.71*brace;dip=.22*brace
    elif mode=='rush':
        pitch=.15*draw+.18*hit;neck=.36*draw+.24*hit;head=-.12*hit
        stamp=draw*(.4+.49*sin(t*.35));stride=.75*hit;gait=(t-c['wind'])*.35
        if name.endswith('Turn'):bank=.28*sin(pi*clamp((t-c['wind']-c['active']*.44)/(c['active']*.32)))*hit

    elif mode=='horn':
        # The horn passes chest height on the single damage frame, then carries upward.
        follow=sin(pi*clamp((t-c['wind'])/(c['rest']*.62))) * hit
        neck=.53*draw+.27*hit-.70*follow
        head=.38*draw+.07*hit-.42*follow
        pitch=.11*draw+.08*hit-.18*follow
    elif mode=='kick':pitch=.19*draw+.41*hit;back=-.62*draw+1.28*hit;lift=.16*hit
    elif mode=='stomp':pitch=-.43*draw+.28*hit;front=-.93*draw+.29*hit;lift=.21*draw;dip=.22*hit
    elif mode=='bellow':neck=-.46*draw-.64*hit;head=-.38*draw-.44*hit;jaw=.32*draw+.65*hit
    s.bone('pelvis',rot(pitch*.53,roll,bank*.33),s.bones['pelvis'][0]+V((0,0,lift-dip)))
    s.bone('spine',rot(pitch*.83,roll,bank*.7));s.bone('chest',rot(pitch,roll,bank))
    s.bone('neck',rot(neck+pitch,roll,bank));s.bone('head',rot(neck+head+pitch,roll,bank));s.bone('jaw',s.q['head']@rot(jaw))
    for i in range(2):s.bone('standard'+str(i),s.q['spine']@rot(.045*sin(gait+i)-.19*hit,bank*.7,0))
    for i in range(4):s.bone('tail'+str(i),rot(.08*sin(gait-i*.47),.21*sin(gait-i*.35),0))
    for sfx,sign in [('r',-1),('l',1)]:
        s.bone('ear'+sfx,s.q['head']@rot(0,.09*sin(gait+sign)-.28*draw*sign,0))
        for i in range(2):s.bone('ruff'+sfx+str(i),s.q['neck']@rot(.07*sin(gait+i)-.28*hit,0,0))
        for end,coeff in [('front',1),('rear',-1)]:
            n=end+sfx;a=stride*sin(gait+(.62 if end=='rear' else 0))*sign*coeff
            bend=(front if end=='front' else back)+a-(stamp if n=='frontl' else 0)
            planted=mode in ('stomp','horn','bellow') or (mode=='kick' and end=='front')
            if planted:
                foot=s.bones['hoof'+n][0].copy()
                if mode=='stomp' and end=='front':
                    lead=.5+.5*sign*(-1 if c['combo']%2 else 1)
                    foot+=V((0,-.25*hit+.10*draw,(.66+.39*lead)*draw))
                ankle=s.bones['ankle'+n]
                footrot=rot(-.30*draw if mode=='stomp' and end=='front' else 0)
                ankle_goal=foot-footrot@(ankle[1]-ankle[0])
                pole=V((sign*.07,.92 if end=='front' else -1,.08))
                s.limb('upper'+n,'lower'+n,'ankle'+n,ankle_goal,pole,footrot)
                s.bone('hoof'+n,footrot)
                continue
            s.bone('upper'+n,rot(bend,roll*.43,0))
            s.bone('lower'+n,rot(bend*.68+max(0,-a)*.56+(stamp*.72 if n=='frontl' else 0),roll*.28,0))
            s.bone('ankle'+n,rot(bend*.70,roll*.27,0));s.bone('hoof'+n,rot(bend*.50,roll*.22,0))


def animate(rig,bones,kind,clips):
    rig.animation_data_create();solver=Solver(rig,bones)
    for name,c in clips.items():
        action=bpy.data.actions.new(name);action.use_fake_user=True;rig.animation_data.action=action
        last={}
        special={0,c['ticks'],c['wind'],max(0,c['wind']-1),c['wind']+c['active']}
        for t in sorted({*range(0,c['ticks']+1,3),*(v for v in special if v<=c['ticks'])}):
            if kind=='behemoth':animal_pose(solver,name,c,t)
            else:human_pose(solver,kind,name,c,t)
            for n in solver.q:
                p=rig.pose.bones[n];q=p.rotation_quaternion.copy()
                if n in last:q.make_compatible(last[n])
                p.rotation_quaternion=q;last[n]=q
                p.keyframe_insert('rotation_quaternion',frame=t,group=n)
            rig.pose.bones['pelvis'].keyframe_insert('location',frame=t,group='pelvis')
            if kind=='breaker':
                rig.pose.bones['toolr'].keyframe_insert('location',frame=t,group='toolr')
                rig.pose.bones['pillar'].keyframe_insert('scale',frame=t,group='pillar')
    rig.animation_data.action=bpy.data.actions['idle']
    bpy.context.scene.frame_set(0)
