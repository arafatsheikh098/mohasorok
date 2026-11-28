// People: one instanced mesh draws every figure (passengers at the counters, people walking to the bus door).
// A figure is a shaped body (shoulders, chest, neck, head with a nose and hair, arms, legs, feet) built once; the
// vertex shader colours each part from per-person colours (shirt, trousers / lungi / sari, skin, hair) and swings
// the arms and legs while the person walks. Three looks: a man in trousers, a man in a lungi, a woman in a sari
// (with a long plait or bun and the sari's end over the shoulder).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// part (colour slot): 0 shirt, 1 lower (trousers / lungi / sari), 2 skin, 3 hair, 4 shoes
// look (which people have the part): 0 all, 1 trousers, 2 lungi + sari, 3 men's hair, 4 women only
const SHIRT = 0, LOWER = 1, SKIN = 2, HAIR = 3, SHOE = 4;
const ALL = 0, TROUSERS = 1, WRAP = 2, MENS = 3, WOMEN = 4;

const SHIRTS = [0xf2f2ee, 0x3d6fb6, 0xc23b3b, 0x2f7d4a, 0xe0b43a, 0x7a4a9e, 0x23303c, 0xd98c4a, 0x9fc4de, 0x8b8f94, 0xe9e2cf];
const TROUSER = [0x1f2633, 0x2b2f36, 0x4d4d55, 0x3b3226, 0x26364f, 0x6b6253];
const LUNGI = [0x2b5aa0, 0x3c8a5a, 0x5b3a2e, 0x7d2f3a, 0x31415e, 0x4f6b3a];
const SARI = [0x8a2f5c, 0xc94f7c, 0xe0a030, 0xb22d2d, 0x2e7d6b, 0x6a3d9a, 0xd8572a, 0x1f5fa8];
const SKINS = [0x8d5a3b, 0x6e4329, 0xa36a45, 0x5c3a23, 0x7b4b2e, 0x9a6440];
const HAIRS = [0x111111, 0x161210, 0x1c1714, 0x2a2420, 0x6f6a66];

function part(geo, slot, look, swing = 0, pivotY = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const n of Object.keys(g.attributes)) if (!['position', 'normal'].includes(n)) g.deleteAttribute(n);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) a.set([slot, look, swing, pivotY], i * 4);
  g.setAttribute('pinfo', new THREE.BufferAttribute(a, 4));
  return g;
}
const at = (g, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) => {
  g.scale(sx, sy, sz);
  if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); if (rz) g.rotateZ(rz);
  return g.translate(x, y, z);
};

// the figure faces +z, feet on y = 0, about 1.63 m tall
function personGeometry() {
  const P = [];
  const HIP = 0.9, SHO = 1.38;
  // torso: a lathe profile (waist -> chest -> shoulders), flattened front to back; the shirt hangs over the hips
  const torso = new THREE.LatheGeometry([
    new THREE.Vector2(0.0, 0.8), new THREE.Vector2(0.165, 0.8), new THREE.Vector2(0.16, 0.95), new THREE.Vector2(0.168, 1.12),
    new THREE.Vector2(0.18, 1.26), new THREE.Vector2(0.175, 1.36), new THREE.Vector2(0.12, 1.43), new THREE.Vector2(0.05, 1.46), new THREE.Vector2(0, 1.46),
  ], 14);
  P.push(part(at(torso, 0, 0, 0, 1.18, 1, 0.72), SHIRT, ALL));
  // collar
  P.push(part(at(new THREE.TorusGeometry(0.055, 0.016, 5, 12), 0, 1.44, 0.005, 1, 1, 1, Math.PI / 2), SHIRT, ALL));
  // neck, head (a slightly long sphere), nose, ears
  P.push(part(at(new THREE.CylinderGeometry(0.045, 0.05, 0.1, 8), 0, 1.48, 0.0), SKIN, ALL));
  P.push(part(at(new THREE.SphereGeometry(0.1, 14, 10), 0, 1.6, 0.01, 0.9, 1.14, 1.0), SKIN, ALL));
  P.push(part(at(new THREE.ConeGeometry(0.018, 0.05, 5), 0, 1.585, 0.112, 1, 1, 1, Math.PI / 2), SKIN, ALL));
  for (const sx of [-1, 1]) P.push(part(at(new THREE.SphereGeometry(0.022, 6, 5), sx * 0.09, 1.6, 0.0, 0.5, 1, 1), SKIN, ALL));
  // hair: short (men) — a cap over the crown and the back of the head
  P.push(part(at(new THREE.SphereGeometry(0.106, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.52), 0, 1.625, -0.012, 0.95, 1.12, 1.04, -0.32), HAIR, MENS));
  // women: hair parted in the middle and pulled back into a bun / plait, the sari's end over the left shoulder
  P.push(part(at(new THREE.SphereGeometry(0.108, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), 0, 1.62, -0.012, 0.96, 1.14, 1.05, -0.36), HAIR, WOMEN));
  P.push(part(at(new THREE.SphereGeometry(0.06, 8, 6), 0, 1.56, -0.12), HAIR, WOMEN));
  P.push(part(at(new THREE.CylinderGeometry(0.03, 0.018, 0.32, 6), 0, 1.4, -0.13, 1, 1, 1, 0.12), HAIR, WOMEN));
  P.push(part(at(new THREE.BoxGeometry(0.13, 0.56, 0.014), 0.03, 1.13, 0.128, 1, 1, 1, -0.04, 0, 0.55), LOWER, WOMEN));
  P.push(part(at(new THREE.BoxGeometry(0.12, 0.42, 0.014), 0.08, 1.2, -0.124, 1, 1, 1, 0.04, 0, -0.15), LOWER, WOMEN));
  // arms: short sleeve (shirt) + forearm and hand (skin), hanging from the shoulder, swinging opposite the legs
  for (const sx of [-1, 1]) {
    const sw = -sx;
    P.push(part(at(new THREE.SphereGeometry(0.06, 8, 6), sx * 0.2, SHO - 0.02, 0, 1, 1, 1), SHIRT, ALL, sw, SHO));
    P.push(part(at(new THREE.CylinderGeometry(0.058, 0.05, 0.25, 8), sx * 0.212, SHO - 0.14, 0, 1, 1, 1, 0, 0, sx * 0.06), SHIRT, ALL, sw, SHO));
    P.push(part(at(new THREE.CylinderGeometry(0.04, 0.032, 0.27, 8), sx * 0.225, SHO - 0.39, 0.012, 1, 1, 1, -0.06, 0, sx * 0.04), SKIN, ALL, sw, SHO));
    P.push(part(at(new THREE.SphereGeometry(0.042, 8, 6), sx * 0.23, SHO - 0.56, 0.022, 0.8, 1.25, 0.95), SKIN, ALL, sw, SHO));
  }
  // legs: trousers (two legs that swing), or a lungi / sari (a wrap to the ankles) with the feet swinging under it
  for (const sx of [-1, 1]) {
    const sw = sx;
    P.push(part(at(new THREE.CylinderGeometry(0.08, 0.058, 0.86, 9), sx * 0.09, HIP - 0.43, 0, 1, 1, 1, 0, 0, sx * -0.02), LOWER, TROUSERS, sw, HIP));
    const foot = new THREE.BoxGeometry(0.09, 0.06, 0.22);
    P.push(part(at(foot, sx * 0.095, 0.03, 0.04), SHOE, ALL, sw, HIP));
  }
  P.push(part(at(new THREE.CylinderGeometry(0.17, 0.2, 0.86, 14), 0, 0.5, 0, 1.08, 1, 0.82), LOWER, WRAP));
  P.push(part(at(new THREE.CylinderGeometry(0.168, 0.17, 0.08, 14), 0, 0.89, 0, 1.08, 1, 0.82), LOWER, WRAP));
  for (const sx of [-1, 1]) P.push(part(at(new THREE.CylinderGeometry(0.035, 0.035, 0.12, 6), sx * 0.09, 0.1, 0), SKIN, WRAP, sx, HIP));
  const g = mergeGeometries(P);
  g.computeBoundingSphere();
  return g;
}

const VERT_HEAD = /* glsl */`
attribute vec4 pinfo;
attribute vec3 iShirt;
attribute vec3 iLower;
attribute vec3 iSkin;
attribute vec3 iHair;
attribute vec4 iWalk;     // phase, stride (0 standing … 1 walking), look (0 trousers, 1 lungi, 2 sari), height
uniform float uTime;
float pplAngle() { return pinfo.z * sin(uTime * 6.2 + iWalk.x) * 0.42 * iWalk.y; }
bool pplHidden() {
  float lk = pinfo.y, s = iWalk.z;
  return (lk == 1.0 && s > 0.5) || (lk == 2.0 && s < 0.5) || (lk == 3.0 && s > 1.5) || (lk == 4.0 && s < 1.5);
}
vec3 pplSwing(vec3 p, float a) {
  float c = cos(a), s = sin(a), y = p.y - pinfo.w;
  return vec3(p.x, pinfo.w + y * c - p.z * s, y * s + p.z * c);
}
`;

function patch(shader, uniforms, withColor) {
  shader.uniforms.uTime = uniforms.uTime;
  shader.vertexShader = VERT_HEAD + shader.vertexShader;
  if (shader.vertexShader.includes('#include <beginnormal_vertex>')) {
    shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
      if (pinfo.z != 0.0) { float a_ = pplAngle(); float c_ = cos(a_), s_ = sin(a_); objectNormal = vec3(objectNormal.x, objectNormal.y * c_ - objectNormal.z * s_, objectNormal.y * s_ + objectNormal.z * c_); }`);
  }
  shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
    if (pinfo.z != 0.0) transformed = pplSwing(transformed, pplAngle());
    if (pplHidden()) transformed = vec3(0.0);`);
  if (withColor) {
    shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
      float sl_ = pinfo.x;
      vColor.rgb = sl_ < 0.5 ? iShirt : sl_ < 1.5 ? iLower : sl_ < 2.5 ? iSkin : sl_ < 3.5 ? iHair : vec3(0.09, 0.08, 0.07);`);
  }
}

export class People {
  constructor(scene, max) {
    this.max = max;
    const geo = personGeometry();
    const inst = (k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(max * k), k); a.setUsage(THREE.DynamicDrawUsage); return a; };
    this.cols = { iShirt: inst(3), iLower: inst(3), iSkin: inst(3), iHair: inst(3) };
    this.walk = inst(4);
    for (const [k, a] of Object.entries(this.cols)) geo.setAttribute(k, a);
    geo.setAttribute('iWalk', this.walk);
    this.uniforms = { uTime: { value: 0 } };
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.82, vertexColors: true });
    mat.onBeforeCompile = (sh) => patch(sh, this.uniforms, true);
    mat.customProgramCacheKey = () => 'people';
    // (a 'color' attribute must exist for vertexColors: white, so the per-part colours come through unchanged)
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 3).fill(1), 3));
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    depth.onBeforeCompile = (sh) => patch(sh, this.uniforms, false);
    depth.customProgramCacheKey = () => 'people-depth';
    this.mesh.customDepthMaterial = depth;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < max; i++) { this.mesh.setMatrixAt(i, zero); this.dress(i, i * 7919 + 13); }
    scene.add(this.mesh);
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._v = new THREE.Vector3(); this._s = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
  }
  // choose a look and colours for person i (deterministic from seed)
  dress(i, seed) {
    let x = seed >>> 0;
    const r = () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; };
    const pick = (a) => a[Math.floor(r() * a.length)];
    const u = r(), look = u < 0.5 ? 0 : u < 0.72 ? 1 : 2;
    const c = new THREE.Color();
    const set = (a, hex, jitter = 0.06) => { c.setHex(hex); c.offsetHSL(0, 0, (r() - 0.5) * jitter); a.setXYZ(i, c.r, c.g, c.b); };
    set(this.cols.iShirt, look === 2 ? pick(SARI.concat(SHIRTS)) : pick(SHIRTS));
    const lower = look === 0 ? pick(TROUSER) : look === 1 ? pick(LUNGI) : pick(SARI);
    set(this.cols.iLower, lower);
    set(this.cols.iSkin, pick(SKINS), 0.04);
    set(this.cols.iHair, r() < 0.12 && look < 2 ? HAIRS[4] : pick(HAIRS.slice(0, 4)), 0.02);
    const h = 0.92 + r() * 0.1 - (look === 2 ? 0.05 : 0);        // height (the model is 1.72 m)
    this.walk.setXYZW(i, r() * 6.28, 0, look, h);
    for (const a of Object.values(this.cols)) a.needsUpdate = true;
    this.walk.needsUpdate = true;
  }
  place(i, x, y, z, yaw, walking) {
    const h = this.walk.getW(i);
    this._q.setFromAxisAngle(this._up, yaw);
    this._m.compose(this._v.set(x, y, z), this._q, this._s.set(h, h, h));
    this.mesh.setMatrixAt(i, this._m);
    if ((this.walk.getY(i) > 0) !== !!walking) { this.walk.setY(i, walking ? 1 : 0); this.walk.needsUpdate = true; }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  hide(i) {
    this._m.makeScale(0, 0, 0);
    this.mesh.setMatrixAt(i, this._m);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  tick(t) { this.uniforms.uTime.value = t; }
}
