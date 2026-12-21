// Scales a skinned rest-pose glb about the ground point (0,-0.614,0): mesh, joint translations, inverse binds.
const {NodeIO}=require('@gltf-transform/core');(async()=>{const [src,out,k]=process.argv.slice(2);const K=+k;const io=new NodeIO();const d=await io.read(src);
const g=-0.614;const tf=(x,y,z)=>[x*K,(y-g)*K+g,z*K];
for(const m of d.getRoot().listMeshes())for(const p of m.listPrimitives()){const a=p.getAttribute('POSITION');const r=a.getArray().slice();for(let i=0;i<r.length;i+=3){const v=tf(r[i],r[i+1],r[i+2]);r[i]=v[0];r[i+1]=v[1];r[i+2]=v[2]}a.setArray(r)}
for(const s of d.getRoot().listSkins()){const root=s.listJoints()[0];for(const j of s.listJoints()){const t=j.getTranslation();j.setTranslation(j===root?tf(...t):[t[0]*K,t[1]*K,t[2]*K])}
 const ib=s.getInverseBindMatrices();const r=ib.getArray().slice();for(let i=0;i<r.length;i+=16){const h=tf(-r[i+12],-r[i+13],-r[i+14]);r[i+12]=-h[0];r[i+13]=-h[1];r[i+14]=-h[2]}ib.setArray(r)}
await io.write(out,d);console.log('scaled',K)})()
