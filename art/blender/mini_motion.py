"""Sample field animations at the same contact ticks used by combat."""
from math import sin, cos, pi, tau
import bpy
from boss_motion import V, F, Solver, rot, phases, smooth, clamp


def person(s, kind, name, c, t):
    b=s.bones;root=b['pelvis'][0];h=c['height']
    u=t/c['ticks'];draw,hit,rest=phases(t,c)
    lean=.07;twist=0;dip=.012;roll=0;stride=0;lunge=0
    r=V((-.18,-.16,.09));l=V((.18,-.17,.10))
    ar=V((.0,-.84,.54));al=V((.11,-.93,.31))
    flail=kind=='mace';flex=flail or kind=='houndmaster'
    if flex:
        ar=V((-.10,-.95,-.25))
    if kind=='tower':
        l=V((.075,-.29,-.035))
        ar=V((-.09,-.68,.71))
    if kind=='gunner':
        r=V((-.16,-.23,-.05));l=V((.16,-.23,-.05))
    if name in ('walk','run','charge','retreat'):
        stride=(.12 if name in ('walk','retreat') else .19)*sin(tau*u)
        lean+=.15;twist+=.13*sin(tau*u);dip+=.014*(1-cos(2*tau*u))
    if name=='charge':
        lean+=.57;dip+=.106;l+=V((0,-.09,-.09))
    if name=='idle':
        dip+=.009*(1-cos(tau*u));lean+=.025*sin(tau*u)
    if name=='flinch':
        a=sin(pi*u)
        lean-=.47*a;roll+=.20*a;twist-=.32*a
    if name=='flight':
        lean-=.82;roll+=.44*sin(tau*u);r.z+=.12;l.z+=.19
    if name in ('groggy','death','panic'):
        a=smooth(u*7)*(1 if name=='death' else 1-smooth((u-.80)*5))
        lean+=(1.22 if name=='death' else .57)*a
        dip+=(.39 if name=='death' else .18)*a
        roll+=.93*a if name=='death' else .16*a*sin(u*18)
        twist+=.29*a
        if name=='panic':
            r+=V((-.025,.08,.21))*a;l+=V((.025,.08,.21))*a
            ar=V((-.12,-.57,.81));al=V((.18,-.57,.81))
        else:
            r+=V((0,-.02,-.18))*a;l+=V((0,-.02,-.18))*a
    if name in ('slam','lodge','shieldSlam'):
        lean+=-.41*draw+.72*hit;dip+=.026*draw+.14*hit
        r+=V((.01,.12,.25))*draw+V((.04,-.16,-.07))*hit
        l+=V((-.015,.095,.24))*draw+V((-.075,-.10,-.07))*hit
        ar=ar.lerp(V((0,.45,.89)),draw).lerp(V((0,-.84,-.54)),hit)
        al=al.lerp(V((0,.0,1)),draw).lerp(F,hit)
        if name=='shieldSlam':l.z+=.14*draw-.10*hit
    if name=='swing':
        lean+=.21*hit;twist+=-.98*draw+.67*hit
        a=clamp((t-c['wind'])/max(1,c['active']-1))
        ar=ar.lerp(V((-.90,.39,.31)),draw).lerp(V((a*1.60-.73,-.96,-.08)),hit)
        r+=V((-.11,.15,.07))*draw+V((.09,-.21,-.04))*hit
    if name=='spins':
        angle=spin_angle(c,t)
        a=clamp(t/c['wind'])
        lean+=.10*sin(angle);twist+=.75*sin(angle)*a;dip+=.048*a
        r+=V((.04,-.01,.29))*a*(1-rest)
        ar=ar.lerp(V((sin(angle),-cos(angle),.19)),a*(1-rest))
        l.x+=.13*a
    if name=='pull':
        lean-=.30*draw-.30*hit;twist-=.55*draw-.48*hit
        r+=V((-.13,.20,.065))*draw+V((.08,-.18,.02))*hit
        ar=ar.lerp(V((-.77,.61,.11)),draw).lerp(F,hit)
    if name in ('whip','rageWhip'):
        twist+=-.88*draw+.84*hit;lean+=.35*hit;dip+=.09*hit
        r+=V((-.12,.19,.085))*draw+V((.085,-.24,.01))*hit
        ar=ar.lerp(V((-.77,.57,.30)),draw).lerp(F,hit)
    if name=='whistle':
        a=smooth(u*8)*(1-smooth((u-.50)*2))
        r=r.lerp(V((-.025,-.20,.31)),a);ar=ar.lerp(V((-.88,-.22,-.31)),a)
        lean-=.19*a;l+=V((.17,-.11,.085))*draw
    if name in ('shieldWind','push'):
        lean+=.25*draw+.49*hit;dip+=.075*draw+.105*hit
        l+=V((.0,.055,-.07))*draw+V((-.065,-.28,-.055))*hit
        r+=V((-.055,.087,-.035))*draw
    if name=='thrust':
        lean+=.65*hit;twist+=-.67*draw+.43*hit;lunge=.64*hit
        dip+=.115*hit;r+=V((-.04,.14,.03))*draw+V((.095,-.29,-.025))*hit
        ar=ar.lerp(V((-.2,.97,.04)),draw).lerp(F,hit)
    if name in ('setup','reinstall','barrel'):
        a=(1-smooth((u-.83)*6))*smooth(u*9) if name!='barrel' else max(draw,hit)
        dip+=.22*a;lean+=.67*a;twist+=.44*a
        r+=V((.20,-.04,-.16))*a;l+=V((.21,-.04,-.13))*a
        if name=='barrel':
            r+=V((-.03,-.23,-.12))*hit;lean+=.24*hit;ar=F
    if name=='salvo':
        interval=c['interval']
        shot=c['rounds']*interval
        kick=(1-smooth((t%interval)/12))**2 if t<shot else 0
        lean+=.30-.25*kick;dip+=.078-.018*kick
        l+=V((.01,.055,.19))*kick;r+=V((-.035,.061,.15))*kick
    if name=='jab':
        twist+=-.59*draw+.32*hit;lean+=.36*hit
        r+=V((.02,.11,.05))*draw+V((.025,-.30,.018))*hit
        ar=ar.lerp(V((.0,-1,.2)),hit)
    if name=='cower':
        lean+=.55;dip+=.14;r+=V((.0,-.01,.12));l+=V((0,0,.13))

    hip=root+V((.064*sin(tau*u) if stride else 0,-lunge,-dip*h))
    s.bone('pelvis',rot(lean*.29,roll*.61,twist*.30),hip)
    s.bone('spine',rot(lean*.73,roll*.83,twist*.70))
    s.bone('chest',rot(lean,roll,twist))
    s.bone('neck',rot(lean*.61,roll*.78,twist*.66))
    s.bone('head',rot(lean*.51,roll*.76,twist*.46))
    for side,sign,target,direction in [('r',-1,r,ar),('l',1,l,al)]:
        goal=b['foot'+side][0]+V((sign*.035,-stride*sign-lunge*(1 if sign<0 else .18),
                                 max(0,stride*sign)*.60))
        s.limb('leg'+side,'shin'+side,'foot'+side,goal,V((sign*.19,-1,.02)),rot(stride*sign))
        s.bone('collar'+side)
        q=F.rotation_difference(direction.normalized())
        offset=q@(b['tool'+side][0]-b['hand'+side][0])
        s.limb('arm'+side,'fore'+side,'hand'+side,hip+target*h-offset,V((sign,.46,-.48)),q)
        s.bone('tool'+side,q)
        fingers=(.24 if name in ('panic','cower') else .11) if (
            kind=='gunner' and name!='barrel' or side=='l' and kind!='tower') else .025
        if name=='whistle' and side=='r':fingers=.13
        for i in range(4):
            s.bone('finger'+str(i)+side,q@rot(fingers*(1.15-.10*i),sign*.04*fingers*(i-1.5)))
        s.bone('thumb'+side,q@rot(-.83*fingers,0,sign*.15*fingers))
    for i in range(4):
        s.bone('skirt'+str(i),rot(-.11+.44*stride*(-1 if i<2 else 1)-.38*hit,.08*sin(i+u*tau),twist*.27))
        s.bone('mantle'+str(i),rot(-.10-abs(stride)*1.9-.23*hit,.07*sin(u*tau+i),twist*.42))
    if 'shield' in b:
        if name=='broken':
            a=smooth(u)
            p=s.head['tooll']+V((.75*a,-.28*a,-.90*a))
            s.bone('shield',rot(-pi*.48*a,.63*a,.45*a),p)
        else:
            # Breastwork remains square to facing even when the left wrist tilts.
            s.bone('shield',rot(-.32*draw+.34*hit,.08*sin(tau*u),.06),s.head['tooll'])
    if 'powder' in b:
        s.bone('powder',rot(-.13*draw+.83*hit,0,0))
    if flex:
        lash(s,kind,name,c,t,draw,hit,rest)
    if 'contact' in b:
        s.bone('contact')


def spin_angle(c,t):
    elapsed=t-c['wind'];active=c['strike'];gap=c['gap']
    if elapsed<0:
        return -tau*2+tau*2*smooth(t/c['wind'])
    if elapsed<active:
        return tau*elapsed/max(1,active-1)
    if elapsed<active+gap:
        return tau*(1+.42*sin(pi*(elapsed-active)/gap))
    return tau*(2+min(1,(elapsed-active-gap)/max(1,active-1)))-tau


def lash(s,kind,name,c,t,draw,hit,rest):
    flail=kind=='mace';count=12 if flail else 10
    start=s.head['toolr']+s.q['toolr']@V((0,-.23,0))
    end=start+V((-.24,-.54,-1.05 if flail else -.73))
    bulge=.58 if flail else 1.04
    if name=='spins':
        a=spin_angle(c,t);reach=c['area']['reach']-.12
        spread=smooth(t/c['wind'])*(1-rest)
        end=end.lerp(V((sin(a)*reach,-cos(a)*reach,1.78+.70*draw)),spread)
        bulge*=1-.71*spread
    if name in ('lodge','pull','whip','rageWhip'):
        reach=c['area']['reach']
        height=.29 if name=='lodge' else 1.0
        final=V((0,-reach+(.18 if flail else .025),height))
        end=end.lerp(start+V((-.77,.42,.75)),draw*.87).lerp(final,hit)
        if name=='lodge' and t>=c['wind'] and rest<.79:
            end=final;hit=1
        bulge*=1-.96*hit
    if name=='death':
        end.z=.12
    def point(t):
        return start.lerp(end,t)+V(((-.49+.35*sin(tau*t)) if flail else -.56,
                                   .27*sin(pi*t),-1))*sin(pi*t)*bulge
    for i in range(count):
        n='lash'+str(i);a=point(i/count);b=point((i+1)/count)
        if flail:
            # Give the last metal link room to overlap the socket inside the ball.
            b=b.lerp(a,.03)
        d=b-a
        s.bone(n,F.rotation_difference(d.normalized()),a)
        s.rig.pose.bones[n].scale.y=d.length/(s.bones[n][1]-s.bones[n][0]).length
    if flail:
        d=(end-point(.92)).normalized()
        s.bone('ball',F.rotation_difference(d),end)


def dog(s,name,c,t):
    u=t/c['ticks'];a=tau*u
    draw,hit,rest=phases(t,c)
    stretch=sin(pi*u) if name=='bite' else 0
    bend=sin(pi*u) if name=='crouch' else 0
    run=1 if name in ('run','flee') else .53 if name=='walk' else 0
    pant=(.5+.5*sin(a*5)) if name=='pant' else .04*sin(a)
    fall=smooth(u*3) if name=='death' else 0
    flight=1 if name=='flight' else 0
    pitch=.14*stretch+.26*bend-.40*flight
    roll=1.51*fall+.24*flight*sin(a)
    lift=.055*run*cos(a*2)-.21*bend-.40*fall
    s.bone('pelvis',rot(pitch*.55,roll),s.bones['pelvis'][0]+V((0,0,lift)))
    s.bone('chest',rot(pitch,roll))
    s.bone('neck',rot(-.31*stretch+.14*bend,roll))
    s.bone('head',rot(.19*stretch-.19*bend,roll,.21*fall))
    s.bone('jaw',s.q['head']@rot(.42*stretch+.23*pant+.09*fall))
    for i in range(2):
        s.bone('ear'+str(i),s.q['head']@rot(.09*sin(a*2+i)+.46*stretch,0,0))
        for rear in (False,True):
            n=('rear' if rear else 'front')+str(i)
            wave=sin(a+(1 if rear else 0)*.89+i*2.8)*run
            leg=.76*wave+(.78 if rear else -.97)*stretch+(1 if rear else -.64)*bend
            s.bone(n+'0',rot(leg,roll,.26*flight))
            s.bone(n+'1',rot(leg*.39+max(0,-wave)*.92+.57*bend,roll,.37*flight))
            s.bone(n+'2',rot(.39*leg,roll))
    for i in range(3):
        s.bone('tail'+str(i),rot(.24*sin(a-i*.49)-.42*bend-.43*(name=='flee'),roll,.35*sin(a-i*.54)))


def animate(rig,bones,kind,clips,height):
    rig.animation_data_create()
    s=Solver(rig,bones)
    for name,c in clips.items():
        c={**c,'height':height}
        action=bpy.data.actions.new(name);action.use_fake_user=True;rig.animation_data.action=action
        special={0,c['ticks'],c['wind'],c['wind']+c['active'],max(0,c['wind']-1)}
        if name=='spins':
            special.update(c['wind']+i for i in range(c['active']+1))
        frames=sorted({*range(0,c['ticks']+1,3),*(t for t in special if t<=c['ticks'])})
        previous={}
        for t in frames:
            if kind=='mortar':
                kick=(1-smooth(t/c['ticks']))**2 if name=='recoil' else 0
                s.bone('pelvis');s.bone('tube',rot(-.195*kick),bones['tube'][0]+V((0,.204*kick,-.094*kick)))
            elif kind=='hound':dog(s,name,c,t)
            else:person(s,kind,name,c,t)
            for n in s.q:
                p=rig.pose.bones[n];q=p.rotation_quaternion.copy()
                if n in previous:q.make_compatible(previous[n])
                p.rotation_quaternion=q;previous[n]=q
                p.keyframe_insert('rotation_quaternion',frame=t,group=n)
                if n in ('pelvis','tube','shield','ball') or n.startswith('lash'):
                    p.keyframe_insert('location',frame=t,group=n)
                if n.startswith('lash'):
                    p.keyframe_insert('scale',frame=t,group=n)
    rig.animation_data.action=bpy.data.actions['idle']
    bpy.context.scene.frame_set(0)
