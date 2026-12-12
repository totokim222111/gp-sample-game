/** Etched bronze and a shattered slate rosette in the old court's irradiance space.
 * The inlay is part of the ground surface, so feet, shadows and combat warnings always cover it.
 */
export const inlay = `
  float radial=length(courtXZ);
  float polar=atan(courtXZ.y,courtXZ.x+.00001);
  vec3 slab=texture2D(gateStone,courtXZ*.138).rgb;
  vec3 cracked=texture2D(gateStone,vec2(.033*courtXZ.x+.062*courtXZ.y,.062*courtXZ.x-.033*courtXZ.y)).rgb;
  float gap=abs(fract(polar*3.819719+.5)-.5);
  float segment=abs(fract(polar*1.27324+.5)-.5);
  float mindist=min(abs(radial-2.22),abs(radial-5.69));
  float rim=min(min(mindist,abs(radial-5.91)),abs(radial-3.15));
  float arc=1.-smoothstep(.018,.03,rim);
  float lace=(1.-smoothstep(.015,.025,abs(radial-2.7-(gap-.25)*1.2)));
  float cuts=1.-smoothstep(.009,.018,abs(radial-4.54));
  float ray=1.-smoothstep(.026,.056,abs(segment*4.25+.33*abs(radial-3.19)-.67));
  float arrow=step(.98,radial)*step(radial,5.57)*ray;
  float sun=max(max(arc,lace),max(arrow,cuts*.69));
  float road = 1.-smoothstep(1.82,2.16,min(abs(courtXZ.x),abs(courtXZ.y)));
  float period=1.-smoothstep(.01,.04,abs(min(abs(courtXZ.x),abs(courtXZ.y))-1.94));
  float board = 1.-smoothstep(5.90,6.02,radial);
  vec3 stone=mix(slab,cracked,.27)*vec3(.86,.92,1.06);
  float worn=clamp(dot(slab,vec3(.8,1.,.7))*1.7+.23,.24,1.);
  float rays=(1.-smoothstep(.0,.018,gap))*step(2.3,radial);
  diffuseColor.rgb=mix(diffuseColor.rgb,stone*(1.-.57*rays),max(board*.94,road*.56));
  vec3 gold=vec3(.94,.54,.145)*(.58+.63*cracked.r);
  float edging=max(sun*board,period*(1.-board)*.58);
  diffuseColor.rgb=mix(diffuseColor.rgb,gold,worn*edging);
`
