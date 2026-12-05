// Limit a loose weapon's pitch about its grip against the courtyard floor after Rapier's rotation.
// The two shaft lengths and enclosing radius are measured from both exported LODs.
mat4 settleTool(mat4 joint,mat4 instanceMatrix,vec3 restGrip,vec3 bounds) {
  mat4 world=instanceMatrix*joint;
  vec3 grip=(world*vec4(restGrip,1.)).xyz;
  float scaleZ=length(world[2].xyz);
  if(scaleZ<.00001)return joint;
  vec3 dir=world[2].xyz/scaleZ;
  vec3 u=world[0].xyz,v=world[1].xyz;
  float a=dot(u,u),b=dot(u,v),c=dot(v,v);
  // Largest stretch of the circular cross section under the nonuniform body scale.
  float radius=bounds.z*sqrt(.5*(a+c+length(vec2(a-c,2.*b))));
  float clearance=max(0.,grip.y-.012-radius);
  float targetY=clamp(dir.y,-clearance/(bounds.x*scaleZ),clearance/(bounds.y*scaleZ));
  if(abs(dir.y-targetY)<.00001 && grip.y>=radius+.012)return joint;
  vec2 heading=length(dir.xz)>.00001?normalize(dir.xz):vec2(0.,1.);
  vec3 horizontal=vec3(heading.x,0.,heading.y);
  vec3 aim=horizontal*sqrt(max(0.,1.-targetY*targetY))+vec3(0.,targetY,0.);
  vec3 crossAxis=cross(dir,aim);
  mat3 skew=mat3(0.,crossAxis.z,-crossAxis.y,-crossAxis.z,0.,crossAxis.x,crossAxis.y,-crossAxis.x,0.);
  mat3 rotation=mat3(1.)+skew+skew*skew/(1.+dot(dir,aim));
  mat4 correction=mat4(rotation);
  correction[3].xyz=grip-rotation*grip+vec3(0.,max(0.,radius+.012-grip.y),0.);
  return inverse(instanceMatrix)*correction*world;
}
