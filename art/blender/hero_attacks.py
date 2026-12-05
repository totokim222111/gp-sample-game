"""Continuous action curves in actor space. Distances in metres, angles in radians."""
from math import sin, cos, pi, radians
from mathutils import Vector

V = Vector

def sat(x):
    return min(1., max(0., x))

def ease(u):
    u = sat(u)
    return u*u*(3-2*u)

def curve(x, keys):
    """Monotone cubic through unevenly spaced beats, with shared interior tangents."""
    if x <= keys[0][0]: return keys[0][1]
    if x >= keys[-1][0]: return keys[-1][1]
    def slope(i):
        if i == 0 or i == len(keys)-1: return 0.
        t0,y0=keys[i-1]; t1,y1=keys[i]; t2,y2=keys[i+1]
        a=(y1-y0)/(t1-t0); b=(y2-y1)/(t2-t1)
        return 2*a*b/(a+b) if a*b>0 else 0.
    for i,((a,v),(b,w)) in enumerate(zip(keys,keys[1:])):
        if x<=b:
            u=(x-a)/(b-a)
            return v+(w-v)*ease(u)+(b-a)*u*(1-u)*((1-u)*slope(i)-u*slope(i+1))

def attack(name, tick, m):
    wind=m['wind']; n=max(1,m['active']-1); end=wind+n
    total=end+m['recovery']+1
    def envelope(points,at=tick):return curve(at,points)
    def beats(rest,coil,opening,close,follow,settle,at=tick):
        return curve(at,[(0,rest),(.65*wind,coil),(wind,opening),(end,close),
                         (end+min(5,.28*m['recovery']),follow),(total,settle)])
    # One local yaw drives the blade, a phase-advanced yaw drives the hips.
    # The wrists and shoulders are solved separately, keeping the head quieter.
    pitch=0.; grip=.25; extension=.3; level=.30; side=0.; turn=0.; twist=0.
    rise=0.; lift=0.; dip=.09; shift=0.; advance=0.; bank=0.; step=.15; lean=.20
    pivot=None; tail=0.; tail_side=0.; hand_gap=.31
    if name in ('light1','light2','light4'):
        reverse=name=='light2'; jump=name=='light4'
        extent=radians(m['angle']/2-.85)
        finish=extent+(.077 if reverse else .10)
        sign=-1 if reverse else 1
        def yaw(at):
            return beats(.64,-extent-1.55,-extent,finish,finish+.37,.85,at)*sign
        angle=yaw(tick); turn=.58*yaw(min(total,tick+1.45))
        twist=.49*yaw(min(total,tick+.65))- .43*turn
        pitch=beats(.20,.97 if jump else .36,.48 if jump else .20,-.40 if jump else -.14,-.35 if jump else -.21,.20)
        grip=beats(.04,.25,.78,.79,.64,.03)
        extension=beats(.27,.20,.39,.45,.39,.27)
        level=beats(.25,.63 if jump else .36,.58 if jump else .39,.22,.19,.28)
        step=beats(.13,.10,.18,.34,.34,.14)
        advance=beats(0,-.12,-.055,.21,.24,.02)
        dip=beats(.07,.21,.08,.25 if jump else .16,.28 if jump else .19,.065)
        lean=beats(.13,-.19,-.22 if jump else .10,.56,.64,.14)
        bank=beats(0,-.14,-.19,.15,.21,0)*sign;shift=.065*sin(turn)
        if jump:
            plant=wind-7
            rise=envelope([(0,0),(plant,0),(wind-2,.34),(wind,.32),(end,0),(total,0)])
            lift=rise*.96+.11*sin(pi*sat((tick-plant)/(end-plant)))**2
            if tick<wind:
                dip=envelope([(0,.075),(plant,.29),(wind-3,.09),(wind,.08)])
                lean+=.33*sin(pi*sat(tick/(wind-3)))**2

            # A staggered catch and a second breath during the long recovery.
            if tick>end+5:
                breathing=sin(pi*sat((tick-end-5)/(total-end-5)))**2
                level+=.17*breathing;lean-=.18*breathing;step+=.05*breathing
        facing=-1 if reverse else 1
        direction=V((sin(angle)*cos(pitch),-cos(angle)*cos(pitch),sin(pitch)))
        hold=V((-.065+extension*sin(angle),-.04-extension*cos(angle),level))
        direction*=facing;grip*=facing;hand_gap=.25*facing
        tail=.33*abs(sin(turn));tail_side=-.25*sin(turn)
    elif name in ('heavy2','heavy2_2','heavy2_3','heavy4','spinFinish'):
        loop=name=='heavy4';jump=name=='heavy2_3'
        # Chain two brakes on the left foot. Chain three pushes off that same foot.
        sign=-1 if name=='heavy2_2' else 1
        start=-.85 if name!='heavy2_2' else .72
        if loop:
            period=2*m['interval']
            def orbit(at):
                if at<wind:return curve(at,[(0,.55),(.57*wind,start-.86),(wind,start)])
                return start+2*pi*(at-wind)/period
            blend=ease(tick/wind); ramp=blend
        else:
            def orbit(at):
                return sign*beats(.55*sign,start-1.15,start,start+2*pi,start+2*pi+.66,start+2*pi+.20,at)
            blend=beats(.10,.78,1,1,.91,.12);ramp=blend
        angle=orbit(tick)
        turn=(orbit(tick+1.25) if loop else orbit(min(tick+1.05,total)))-.63*blend
        twist=-.16*blend; pivot=turn
        pitch=(beats(.12,.81,.55,-.29,-.40,.14) if jump else .018+.032*cos(angle)*blend)
        direction=V((sin(angle)*cos(pitch),-cos(angle)*cos(pitch),sin(pitch)))
        grip=(.08+.70*blend if loop else beats(.10,.48,.82 if name!='spinFinish' else .835,.83,.74,.12))
        extension=.28+.19*blend;level=.28+.075*blend
        hold=V((extension*sin(angle),-extension*cos(angle),level))
        dip=.10+blend*(.145+.045*cos(2*angle)); lean=.11+.23*blend
        step=.08;shift=.088*sin(angle)*blend;advance=.070*cos(angle)*blend
        bank=.145*blend;tail=.78*blend;tail_side=-.42*sign*blend
        if name in ('heavy2_3','spinFinish'):hand_gap=.19
        if jump:
            rise=envelope([(0,0),(.57*wind,0),(wind,.32),(end,0),(total,0)])
            lift=rise*.82;dip+=.065*ease((tick-wind)/n)*blend
            level+=.28*rise/.32-.10*ease((tick-wind)/n)*blend
            lean+=.19*ease((tick-wind)/n)*blend
            hold.z=level
        if name=='heavy2_3':shift-=.06*(1-ease(tick/wind))
    elif name=='heavy3':
        blend=ease(tick/wind)
        phase=2*pi*max(0,tick-wind)/m['interval']
        lateral=.56*sin(2*phase); vertical=.84*sin(phase)
        direction=V((lateral,-1,vertical)).normalized()
        hold=V((.12*sin(2*phase),-.32-.09*cos(phase),.33+.14*sin(phase)))
        turn=.29*sin(2*phase+.56)*blend;twist=.20*sin(2*phase+.25)*blend
        grip=.18*blend;advance=.10*cos(phase)*blend;shift=.066*sin(phase)*blend
        dip=.13+.055*cos(phase)*blend;step=.24
        lean=.25+.17*cos(phase+.3)*blend;bank=.12*sin(2*phase)*blend
        tail=.19*blend;tail_side=.25*sin(2*phase-.8)*blend
        if tick<wind:
            hold.y+=.19*sin(pi*tick/wind);hold.z+=.21*sin(pi*tick/wind)
            direction.x-=.82*sin(pi*tick/wind)
    else:
        # Two distinct extensions in the double-ended third light.
        u=sat((tick-wind)/n)
        thrust=beats(.36,0,.12,.98,1,.36)
        if name=='light3':
            flip=pi*ease(u)
            direction=V((.22*sin(flip),-cos(flip),.98*sin(flip))).normalized()
            amp=abs(cos(flip));hold=V((-.055,-.17-.29*amp,.28+.37*(1-amp)))
            grip=.54*cos(flip)*thrust
            turn=-.32+.71*ease(u);twist=.29*cos(flip)
        else:
            direction=V((.10*(1-thrust),-1,.23*(1-thrust)-.045*thrust)).normalized()
            hold=V((-.16+.09*thrust,.11-.62*thrust,.28+.09*thrust))
            grip=(-.40+.99*thrust) if name!='fury' else .47
            turn=-.41+.78*thrust;twist=-.19+.41*thrust
        advance=-.12+.32*thrust;shift=.073*thrust;step=.11+.22*thrust
        dip=.13+.075*thrust;lean=-.16+.76*thrust
        if name=='fury':advance+=.14
        tail=.43*thrust;tail_side=.16*thrust
    pose=dict(direction=direction,hold=hold,turn=turn,twist=twist,lean=lean,bank=bank,
              dip=dip,advance=advance,rise=rise,lift=lift,shift=shift,step=step,
              grip=grip,hand_gap=hand_gap,pivot=pivot,tail=tail,tail_side=tail_side)
    if name=='fury':pose['thrust']=thrust
    # A buffered continuation starts on the first recovery tick of the second sweep.
    if name=='heavy2_3' and tick<wind*.62:
        source=attack('heavy2_2',wind+m['active'],m)
        weight=ease(tick/(wind*.62))
        for k in pose:
            a,b=source[k],pose[k]
            if k in ('pivot','turn'):a=b+(a-b+pi)%(2*pi)-pi
            pose[k]=a*(1-weight)+b*weight
    return pose

