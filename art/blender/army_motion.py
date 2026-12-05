"""Tick-domain poses. Use the lancer's world-space FK and two-link IK solver."""
from math import pi,sin,cos
from mathutils import Matrix,Vector
from hero_motion import Solver,rot,smooth,clamp
V=Vector
FWD=V((0,-1,0))
CONVERT=Matrix.Rotation(-pi/2,4,'X')
STRIDES={'walk':1.15,'formation':1.10,'retreat':-.98,'run':1.54,'scatter':1.41,'scramble':1.49,'rageRun':1.72}

def clips(kind,data):
    enemy=data['enemies'][kind];feel=data['feel'];ranged=data['ranged']
    durations={'idle':90,'walk':32,'run':24,'flinch':feel['lightStagger'],'push':feel['smashStagger'],
               'flight':30,'land':14,'deathA':38,'deathB':46}
    special={'shield':{'block':12,'broken':enemy['traits'][0].get('brokenTicks',120) if enemy['traits'] else 120},
             'pike':{'formation':40,'scatter':24},'powder':{'scramble':24},
             'berserker':{'roar':24,'rageRun':22},'charger':{'stun':enemy['attacks'][0]['charge']['stun']} if kind=='charger' else {},
             'drummer':{'drum':enemy['traits'][0]['beat'],'silenced':enemy['traits'][0]['silence']} if kind=='drummer' else {}}
    durations.update(special.get(kind,{}))
    if enemy.get('ranged'):durations.update(retreat=32,cower=54,recover=ranged['recoveryTicks'])
    attacks={}
    if enemy['attacks']:
        a=enemy['attacks'][0]
        attacks['attack']=(a['wind'],a['active'],ranged['recoveryTicks'] if enemy.get('ranged') else max(1,min(12,a['cool'])))
        if kind=='berserker':
            attacks['second']=(a['followUp'],a['active'],12)
            attacks['rageAttack']=(next(t['wind'] for t in enemy['traits'] if t['kind']=='enrage'),a['active'],12)
            attacks['rageSecond']=attacks['second']
    if enemy.get('ranged'):
        a=ranged['cowerAttack'];attacks['jab']=(a['wind'],a['active'],12)
    durations.update({n:sum(v) for n,v in attacks.items()})
    return durations,attacks

class Poses:
    def __init__(self,rig,bones,data):
        self.s=Solver(rig,bones);self.b=bones;self.data=data

    def sample(self,kind,name,k,total,attacks):
        if name=='recover':
            wind,active,rest=attacks['attack']
            return self.sample(kind,'attack',wind+active+k*rest/total,wind+active+rest,attacks)
        s=self.s;b=self.b
        t=k/total;phase=t*2*pi
        dip=.055;lean=.10;twist=-.09;advance=0;bank=0
        swing=sin(phase);rise=.007*swing;front=.11;spread=.138
        hold={'r':V((-.244,-.236,1.06)),'l':V((.246,-.177,1.085))}
        aim={'r':rot(-.24,0,-.16),'l':rot(.08,0,.12)}
        if kind in ('grunt','pike'):
            aim['r']=rot(-.26,0,.90 if kind=='grunt' else .46);hold['l']=V((.14,-.29,1.10))
            if kind=='pike' and name=='formation':aim['r']=rot(-.04,0,.045)
        if kind=='shield':hold['l']=V((.058,-.284,1.13));aim['l']=rot()
        if kind=='powder':lean=.27;hold['r'].z+=.10
        if kind=='net':hold['l']=V((.236,-.135,1.42))
        if kind=='oil':hold['r']=V((-.265,-.15,1.16))
        if kind=='charger':dip=.115;lean=.34
        if kind=='berserker':
            hold['r']=V((-.30,-.20,.96));hold['l']=V((.29,-.11,1.28))
            aim={'r':rot(.32,.57,-.70),'l':rot(-.99,-.28,.44)}
        feet=[(-front,0),(front,0)]
        gait=name in ('walk','run','formation','scatter','scramble','rageRun','retreat')
        charge=kind=='charger' and name=='attack' and attacks[name][0]<=k<sum(attacks[name][:2])
        stride=STRIDES.get(name,STRIDES['run'])
        if gait or charge:
            if charge:t=(k-attacks[name][0])/6.8;phase=t*2*pi
            running=name not in ('walk','formation','retreat')
            contact=.36 if running else .48
            for i in range(2):
                f=(t+i*.5)%1
                if f<contact:d=stride*(contact*.5-f);h=0
                else:
                    u=(f-contact)/(1-contact);d=stride*contact*(smooth(u)-.5);h=(.18 if running else .095)*sin(pi*u)**1.35
                feet[i]=(d,h)
            dip+=.068 if running else .032;rise+=.021*cos(phase*2)
            lean+=.16 if running else .045;twist+=.14*sin(phase)
            for side,sign in [('r',1),('l',-1)]:
                hold[side].y+=sign*(.11 if running else .055)*sin(phase)
                hold[side].z+=.039*cos(phase)
            if name in ('scramble','rageRun'):bank=.091*sin(phase);lean+=.14
        if name in ('cower','jab'):dip+=.19;lean+=.19;hold['l'].z+=.17
        if name in ('drum','silenced'):
            for side,off in [('r',0),('l',pi)]:
                hit=(.5+.5*cos(phase*2+off))**1.45 if name=='drum' else 0
                hold[side]=V((-.24 if side=='r' else .24,-.19,1.32-.13*hit))
                aim[side]=rot(-.90+1.16*hit,0,.25 if side=='r' else -.25)
            if name=='silenced':lean+=.32;dip+=.10
        if name in ('flinch','push','stun','block','land','flight','roar','broken') or name.startswith('death'):
            pulse=sin(pi*(.1+.9*t)) if name in ('flinch','push','land','block') else 1.
            if name=='block':hold['l'].y-=.15*pulse;lean-=.17*pulse
            elif name=='roar':
                lean-=.32*sin(pi*t);spread=.23
                for side in hold:hold[side].z+=.46*sin(pi*t);hold[side].x*=1.3
            elif name=='broken':
                drop=smooth(k/min(18,total))
                hold['l'].z-=.16*drop;lean-=.20*(1-drop)
            elif name=='stun':dip+=.21;lean+=.42;bank=.12*sin(phase*2)
            else:
                lean-=pulse*(.42 if name!='land' else -.46);dip+=pulse*.13
                twist+=.31*pulse;hold['r'].z+=.22*pulse;hold['l'].y-=.13*pulse
                if name=='flight':feet=[(-.23,.20),(.20,.14)]
                if name.startswith('death'):
                    fold=smooth(t);sgn=1 if name=='deathA' else -1
                    twist+=sgn*.47*fold;bank+=sgn*.28*fold
                    feet=[(-.16,.28*fold),(.22,.06*fold)] if sgn==1 else [(-.10,.05*fold),(.25,.25*fold)]
                    hold['r']+=V((-.13*fold,sgn*.14*fold,.24*fold))
                    hold['l']+=V((.10*fold,-sgn*.14*fold,-.16*fold))
        if name in attacks:
            wind,active,recovery=attacks[name]
            draw=smooth(k/max(1,wind-3))
            # Begin the release in the last three anticipation frames so the FIRST active sample makes contact.
            hit=smooth((k-wind+3)/3)
            release=smooth((k-wind-active)/recovery)
            prep=draw*(1-hit);strike=hit*(1-release)
            side='l' if name in ('second','rageSecond') or (kind=='net' and name!='jab') else 'r'
            sign=-1 if side=='r' else 1
            if name=='jab' or kind in ('pike','grunt','shield'):
                dip+=.12*prep+.09*strike;advance=.27*strike-.11*prep
                lean+=.48*strike-.20*prep;twist+=-.39*prep+.29*strike
                hand='l' if kind=='shield' and name!='jab' else 'r'
                hold[hand]+=V((0,.25*prep-.43*strike,.11*prep+.05*strike))
                aim[hand]=aim[hand].slerp(rot(-.45*prep,0,.26*prep),clamp(prep+strike))
                if kind in ('pike','grunt'):
                    hold['l']=V((-.03,-.29-.32*strike,1.12));feet[1]=(.18+.26*strike,0)
            elif kind in ('thrower','oil','net'):
                twist+=sign*(.63*prep-.52*strike);dip+=.11*prep
                advance=.20*strike;lean+=.52*strike-.17*prep
                hold[side]=V((sign*(.29+.09*prep),-.18+.39*prep-.45*strike,1.16+.59*prep+.16*strike))
                aim[side]=rot(-.40*prep+.12*strike,0,-.36*sign*prep)
                if kind=='thrower':aim[side]=rot(-.40*prep,0,.36*prep+.31*strike)
                if kind=='net':
                    hold[side].y+=.13*sin(phase*3)*prep;aim[side]=rot(.65*prep,0,k*.20*prep)
                hold['l' if side=='r' else 'r'].y-=.22*prep
            elif kind=='berserker':
                # Lead axe cuts across the body, then the opposite shoulder takes the follow-up.
                sweep=clamp((k-wind)/max(1,active-1))
                twist+=sign*(.82*prep+(.58-1.37*sweep)*strike)
                dip+=.12*prep+.14*strike;lean+=.43*strike;advance=.19*strike
                hold[side]+=V((sign*(.16*prep-.26*sweep*strike),.22*prep-.29*strike,.55*prep+.19*(1-sweep)*strike))
                aim[side]=rot(-1.0*prep+.10*strike,0,sign*(1.4*prep+(.68-1.36*sweep)*strike))
                if name.startswith('rage'):bank+=sign*.23*(prep-strike)
            elif kind=='charger':
                lean+=.56*draw*(1-release);dip+=.14*prep
                if k<wind:feet[1]=(.10+.19*sin(phase*4)*prep,.09*abs(sin(phase*4))*prep)
            elif kind=='powder':
                dip+=.18*draw;lean+=.28*draw;twist+=.26*draw
                hold['r']=V((-.23+.05*sin(k*1.3)*draw,.08*draw,1.15+.35*draw))
                hold['l'].z+=.22*draw+.033*cos(k)*draw
        hip=b['hips'][0]+V((0,-advance,rise-dip))
        s.bone('hips',rot(.22*lean,bank*.35,twist*.36),hip)
        s.bone('chest',rot(lean,bank,twist));s.bone('neck',rot(lean*.53,bank*.7,twist*.4))
        s.bone('head',rot(lean*.32,bank*.54,twist*.26));s.bone('mantle',rot(lean-.09*cos(phase),bank,twist*.65))
        for i,(side,sgn) in enumerate([('r',-1),('l',1)]):
            s.bone('collar'+side)
            grip=b['tool'+side][0]-b['hand'+side][0]
            palm=hold[side]+V((0,-advance,rise-dip))
            q=aim[side]
            if side=='l' and kind in ('grunt','pike'):
                palm=s.head['toolr']+s.q['toolr']@V((0,-.33 if kind=='grunt' else -.28,0))
                q=s.q['toolr']
            s.limb('arm'+side,'fore'+side,'hand'+side,palm-q@grip,V((sgn,-.06,-.53)),q)
            s.bone('tool'+side,q)
            if name=='broken' and side=='l':
                fall=smooth(k/min(total,18))
                center=s.head['tool'+side].lerp(V((.64,-.23,.13)),fall)
                s.bone('tool'+side,rot(-1.52*fall,0,.49*fall),center)
            d,h=feet[i];ankle=b['foot'+side][0]
            s.limb('leg'+side,'shin'+side,'foot'+side,V((sgn*spread,ankle.y-d,ankle.z+h)),V((sgn*.16,-1,0)),rot())
        # Additional rigid fall about the soles, common to all skin matrices.
        fall=Matrix.Identity(4)
        if name.startswith('death'):
            f=smooth(t);a=(1.47 if name=='deathA' else -1.48)*f
            fall=Matrix.Translation((0,.31*f,.12*f))@rot(a,.27*f if name=='deathA' else -.35*f,.16*f).to_matrix().to_4x4()
        self.rigid_fall=fall
        matrices={n:fall@Matrix.Translation(s.head[n])@s.q[n].to_matrix().to_4x4()@Matrix.Translation(-a)
                  for n,(a,_,_) in b.items()}
        if name.startswith('death') and kind in ('grunt','thrower','pike','berserker'):
            for joint in (('toolr','tooll') if kind=='berserker' else ('toolr',)):
                m=matrices[joint];grip=m@b[joint][0]
                axis=(m.to_3x3()@FWD).normalized()
                # A falling soldier loosens the wrist. The shaft settles across the floor.
                flat=V((.47 if name=='deathA' else -.56,-1,0)).normalized()
                q=rot().slerp(axis.rotation_difference(flat),smooth((t-.12)/.66))
                matrices[joint]=Matrix.Translation(grip)@q.to_matrix().to_4x4()@Matrix.Translation(-grip)@m
        if kind in ('thrower','oil','net') and name=='attack' and k>attacks[name][0]:
            joint='tooll' if kind=='net' else 'toolr'
            progress=(k-sum(attacks[name][:2]))/attacks[name][2]
            scale=max(.001,smooth((progress-.76)/.24))
            pivot=b[joint][0]
            matrices[joint]=matrices[joint]@Matrix.Translation(pivot)@Matrix.Scale(scale,4)@Matrix.Translation(-pivot)
        return matrices

