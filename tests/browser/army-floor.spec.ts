import { expect, test } from '@playwright/test'
import { NodeIO } from '@gltf-transform/core'
import { EXTMeshoptCompression, KHRTextureBasisu, KHRMeshQuantization } from '@gltf-transform/extensions'
import { MeshoptDecoder } from 'meshoptimizer'
import { DataUtils, Euler, Matrix4, Quaternion, Vector3 } from 'three'
import { readFileSync, writeFileSync } from 'node:fs'
import type { ArmyManifest } from '../../src/render/army-motion'

test('시체 장비의 실제 정점이 회전 중에도 지면 위에 남는다', async ({ page }) => {
  const meta:ArmyManifest=JSON.parse(readFileSync('public/assets/army.json','utf8'))
  const palette=readFileSync('public/assets/army.f16')
  const source=readFileSync('src/render/army-floor.glsl','utf8')
  await MeshoptDecoder.ready
  const io=new NodeIO().registerExtensions([EXTMeshoptCompression,KHRTextureBasisu,KHRMeshQuantization])
    .registerDependencies({'meshopt.decoder':MeshoptDecoder})
  const root=(await io.read('public/assets/army.glb')).getRoot()
  const cases=[]
  for(const node of root.listNodes()){
    const mesh=node.getMesh(),skin=node.getSkin()
    if(!mesh||!skin)continue
    const [kind]=mesh.getName().split('_'),model=meta.models[kind]
    const primitive=mesh.listPrimitives()[0],xyz=primitive.getAttribute('POSITION')!
    const joints=primitive.getAttribute('JOINTS_0')!,weights=primitive.getAttribute('WEIGHTS_0')!
    for(const [joint,bounds] of Object.entries(model.tools)){
      const index=skin.listJoints().findIndex(n=>n.getName()===joint)
      const vertices:number[]=[]
      for(let i=0;i<xyz.getCount();i++){
        if(joints.getElement(i,[])[0]===index && weights.getElement(i,[])[0]>.99)vertices.push(...xyz.getElement(i,[]))
      }
      expect(vertices.length).toBeGreaterThan(0)
      const poses=[]
      for(const [rotation,name] of ['flight','land','deathA','deathB'].entries()){
        const clip=model.clips[name],row=(clip.rigidRow??clip.row)+Math.floor(clip.samples*.75)
        const offset=(row*meta.width+meta.bones.indexOf(joint)*3)*8
        const affine=Array.from({length:12},(_,i)=>DataUtils.fromHalfFloat(palette.readUInt16LE(offset+i*2)))
        const bone=new Matrix4().fromArray([...affine,0,0,0,1]).transpose()
        for(let t=0;t<6;t++){
          const orientation=new Quaternion().setFromEuler(new Euler(rotation*.7+t,1.02*t,1.63+t*.54))
          const scale=new Vector3(model.scale[0],model.scale[1],model.scale[0]).multiplyScalar(t===5?.28:1)
          const origin=new Vector3(0,-.82*scale.y,0).applyQuaternion(orientation)
          origin.y+=t===0?2.1:.24
          poses.push({bone:bone.toArray(),world:new Matrix4().compose(origin,orientation,scale).toArray()})
        }
      }
      cases.push({name:mesh.getName()+'/'+joint,vertices,bounds:bounds!,grip:meta.grips[joint==='toolr'?0:1],poses})
    }
  }
  const results=await page.evaluate(({cases,source})=>{
    const gl=document.createElement('canvas').getContext('webgl2')!
    const program=gl.createProgram()!
    for(const [type,body] of [[gl.VERTEX_SHADER,'in vec3 pos; uniform mat4 bone,world; uniform vec3 grip,bounds; out vec3 actual;\n'+source+
      '\nvoid main(){actual=(world*settleTool(bone,world,grip,bounds)*vec4(pos,1.)).xyz;gl_Position=vec4(actual,1.); }'],
      [gl.FRAGMENT_SHADER,'out vec4 color; void main(){color=vec4(1.); }']] as const){
      const shader=gl.createShader(type)!
      gl.shaderSource(shader,'#version 300 es\nprecision highp float;\n'+body);gl.compileShader(shader)
      if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader)!)
      gl.attachShader(program,shader)
    }
    gl.transformFeedbackVaryings(program,['actual'],gl.INTERLEAVED_ATTRIBS);gl.linkProgram(program)
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program)!)
    gl.useProgram(program);gl.enable(gl.RASTERIZER_DISCARD)
    const loc=(n:string)=>gl.getUniformLocation(program,n)
    const attr=gl.getAttribLocation(program,'pos'),input=gl.createBuffer(),output=gl.createBuffer()
    return cases.map(c=>{
      const values=new Float32Array(c.vertices),sample=new Float32Array(values.length)
      gl.bindBuffer(gl.ARRAY_BUFFER,input);gl.bufferData(gl.ARRAY_BUFFER,values,gl.STATIC_DRAW)
      gl.enableVertexAttribArray(attr);gl.vertexAttribPointer(attr,3,gl.FLOAT,false,0,0)
      gl.uniform3fv(loc('grip'),c.grip);gl.uniform3fv(loc('bounds'),c.bounds)
      gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,output);gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER,sample.byteLength,gl.STREAM_READ)
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,output)
      let minimum=Infinity
      for(const pose of c.poses){
        gl.uniformMatrix4fv(loc('bone'),false,pose.bone);gl.uniformMatrix4fv(loc('world'),false,pose.world)
        gl.beginTransformFeedback(gl.POINTS);gl.drawArrays(gl.POINTS,0,values.length/3);gl.endTransformFeedback()
        gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER,0,sample)
        for(let i=1;i<sample.length;i+=3)minimum=Math.min(minimum,sample[i])
      }
      if(gl.getError()!==gl.NO_ERROR)throw Error('Weapon transform feedback failed')
      return {mesh:c.name,poses:c.poses.length,vertices:values.length/3,minimumY:minimum}
    })
  },{cases,source})
  expect(results.length).toBe(12)
  for(const r of results)expect(r.minimumY,r.mesh).toBeGreaterThanOrEqual(.01)
  writeFileSync('art/previews/g4b/weapon-clearance.json',JSON.stringify(results,null,2)+'\n')
})
