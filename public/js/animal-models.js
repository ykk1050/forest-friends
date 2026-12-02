// 3D 모델(GLB) 동물 — Tripo로 만든 모델에 코드로 눈·목도리(·학사모)를 붙인다.
// makeAnimal()은 animals.js의 코드 동물과 같은 모양({ root, setMood, animate })을 돌려주므로 게임 쪽 코드는 그대로다.
// 모델이 아직 안 불러와졌거나 불러오기에 실패하면 코드 동물(animals.js)로 대신 보여 준다.
// 앞쪽 = +x (모델은 +z를 보고 있어서 안쪽 묶음을 90도 돌려 맞춘다)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { makeAnimal as makeCodeAnimal } from './animals.js';

const KINDS = ['bear', 'rabbit', 'fox', 'panda', 'penguin', 'owl'];
const TARGET_H = 1.4;   // 코드 동물과 같은 키

// 눈·목도리 위치. 모든 값은 모델 키(H)에 대한 비율이고, 머리뼈 기준 모델 방향(앞=+z, 위=+y)으로 잰다.
//  eye: 눈 가운데 높이(y)·앞으로 튀어나온 정도(z)·눈 사이 절반(x)·눈 크기(r)
//  scarf: 목도리 높이(y)·고리 반지름(r)·굵기(t)
//  hole: 구멍으로 안쪽 면이 보일 때 칠할 털 색(출력 색)
export const LOOK = {
  bear:    { eye: { x: 0.118, y: 0.186, z: 0.25, r: 0.038 }, scarf: { y: -0.03, r: 0.2, t: 0.045 }, hole: [0xa8, 0x5f, 0x30], face: { ny: -0.085, nr: 0.04, nc: 0x2b1a14 } },
  rabbit:  { eye: { x: 0.09, y: 0.17, z: 0.19, r: 0.034 }, scarf: { y: -0.02, r: 0.17, t: 0.04 }, hole: [0xf2, 0xee, 0xe8], face: { ny: -0.07, nr: 0.028, nc: 0xe9758f } },
  fox:     { eye: { x: 0.13, y: 0.29, z: 0.27, r: 0.045 }, scarf: { y: 0.02, r: 0.2, t: 0.05 }, hole: [0xe0, 0x8a, 0x3a], face: { ny: -0.115, nr: 0.034, nc: 0x1f1512, muzzle: { w: 0.07, h: 0.05, l: 0.09, c: 0xf6d2a8 } } },
  panda:   { eye: { x: 0.12, y: 0.17, z: 0.25, r: 0.046 }, scarf: { y: -0.07, r: 0.2, t: 0.05 }, hole: [0xf2, 0xf2, 0xf2], whiteSmile: true, face: { ny: -0.08, nr: 0.04, nc: 0x1f1f1f } },
  penguin: { eye: { x: 0.118, y: 0.186, z: 0.25, r: 0.038 }, scarf: { y: -0.03, r: 0.2, t: 0.045 }, hole: [0x2a, 0x35, 0x60], face: { ny: -0.07, nr: 0.05, nc: 0xff9a1f, beak: true } },
  owl:     { eye: { x: 0.135, y: 0.27, z: 0.27, r: 0.046 }, scarf: { y: 0.0, r: 0.2, t: 0.045 },   hole: [0x6a, 0x3f, 0x2e], cap: { y: 0.46 }, face: { ny: -0.07, nr: 0.05, nc: 0xffb02e, beak: true } }
};

const cache = new Map();   // kind → { scene, clip, H, minY }
let loading = null;

// 모델 6개를 미리 불러온다(한 번만). 실패한 동물은 코드 동물로 대신한다.
export function loadAnimalModels(base = '/models/') {
  if (loading) return loading;
  const loader = new GLTFLoader();
  loading = Promise.all(KINDS.map((k) => new Promise((resolve) => {
    loader.load(`${base}${k}.glb`, (gltf) => {
      try {
        const box = new THREE.Box3().setFromObject(gltf.scene);
        cache.set(k, { scene: gltf.scene, clip: gltf.animations[0] || null, H: box.getSize(new THREE.Vector3()).y, minY: box.min.y });
      } catch (e) { console.warn('모델 준비 실패', k, e); }
      resolve();
    }, undefined, (e) => { console.warn('모델 불러오기 실패', k, e); resolve(); });
  }))).then(() => cache.size);
  return loading;
}
export const modelsReady = () => cache.size === KINDS.length;

const flat = (c) => new THREE.MeshBasicMaterial({ color: c });
const toon = (c) => new THREE.MeshToonMaterial({ color: c });
const _q = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _mq = new THREE.Quaternion(), _t = new THREE.Quaternion();
const _axis = new THREE.Vector3(), X_AXIS = new THREE.Vector3(1, 0, 0);

// 뼈를 '모델 기준' 축으로 돌린다 (뼈마다 축 방향이 달라도 같은 방향으로 움직이게)
function rotateBone(bone, modelObj, axis, angle) {
  if (!bone || !bone.parent) return;
  bone.parent.getWorldQuaternion(_pq);
  modelObj.getWorldQuaternion(_mq);
  _axis.copy(axis).applyQuaternion(_mq);
  _q.setFromAxisAngle(_axis, angle);
  _t.copy(_pq).invert().multiply(_q).multiply(_pq);
  bone.quaternion.premultiply(_t);
}

export function makeAnimal(kind, scarf = '#29b6f6') {
  const m = cache.get(kind);
  if (!m || !m.clip) return makeCodeAnimal(kind, scarf);
  const look = LOOK[kind] || LOOK.bear;

  const root = new THREE.Group();        // 위치·방향 (게임이 돌린다)
  const body = new THREE.Group();        // 깡충 높이
  const spinner = new THREE.Group();     // 앞(+x)에 맞춘 방향 + 어지러울 때 빙글
  root.add(body); body.add(spinner);
  const s = TARGET_H / m.H;
  const model = cloneSkinned(m.scene);
  model.scale.setScalar(s);
  model.position.y = -m.minY * s;
  spinner.rotation.y = Math.PI / 2;
  spinner.add(model);

  // 그림자·구멍 가림(안쪽 면은 털 색 한 가지로)
  const hole = new THREE.Vector3(look.hole[0] / 255, look.hole[1] / 255, look.hole[2] / 255);
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.frustumCulled = false;   // 뼈로 움직이는 몸이 화면 끝에서 사라져 보이지 않게
    const mat = o.material.clone();
    mat.side = THREE.DoubleSide;
    // 조명이 어두워 흰 털이 누렇고 칙칙해 보이지 않게: 색 그림을 살짝 스스로 빛나게 해서 밝게 (그림자 쪽도 덜 어두워짐)
    if (mat.map) { mat.emissiveMap = mat.map; mat.emissive = new THREE.Color(0xffffff); mat.emissiveIntensity = 0.33; }
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uHole = { value: hole };
      sh.fragmentShader = 'uniform vec3 uHole;\n' + sh.fragmentShader.replace('#include <dithering_fragment>', 'if (!gl_FrontFacing) gl_FragColor.rgb = uHole;\n#include <dithering_fragment>');
    };
    o.material = mat;
  });

  // 뼈 찾기
  const bones = {};
  model.traverse((o) => { if (o.isBone) bones[o.name.replace(/^mixamorig[:_]?/, '')] = o; });
  const head = bones.Head;
  const H = m.H;

  // 머리뼈에 붙는 묶음: 처음 자세에서 모델 방향과 나란하게 맞춰 둔다
  const rig = new THREE.Group();
  model.updateMatrixWorld(true);
  model.getWorldQuaternion(_mq);
  head.getWorldQuaternion(_pq);
  rig.quaternion.copy(_mq.clone().invert().multiply(_pq).invert());
  head.add(rig);

  // 눈
  const eyes = [], shines = [], smiles = [];
  const e = { ...look.eye };
  let surfZ = null;
  // 눈이 얼굴 앞에 떠 보이지 않게: 처음 자세에서 눈 자리 앞쪽에서 얼굴 표면까지 광선을 쏴서 표면에 붙인다
  try {
    model.updateMatrixWorld(true);
    const meshes = []; model.traverse((o) => { if (o.isMesh) meshes.push(o); });
    const ray = new THREE.Raycaster();
    const wz = new THREE.Vector3(0, 0, 1).transformDirection(rig.matrixWorld);
    surfZ = (x, y) => {   // 머리뼈 기준 (x,y) 자리의 얼굴 표면 앞쪽 z (없으면 null)
      const from = rig.localToWorld(new THREE.Vector3(x, y, H));
      ray.set(from, wz.clone().negate());
      ray.far = H * 1.5;
      const hit = ray.intersectObjects(meshes, false)[0];
      return hit ? rig.worldToLocal(hit.point.clone()).z : null;
    };
    const zs = [-1, 1].map((side) => surfZ(side * e.x * H, e.y * H)).filter((z) => z !== null);
    if (zs.length) {
      const surf = Math.min(...zs) / H;                 // 두 눈 중 더 들어간 쪽 기준
      const want = surf - e.r * 0.05;                   // 눈을 표면 안쪽으로 묻어 얇은 막처럼 보이게
      if (Math.abs(want - e.z) < 0.15) e.z = want;
    }
  } catch (err) { console.warn('눈 붙이기 실패', kind, err); }
  const smileMat = flat(look.whiteSmile ? 0xffffff : 0x1b1b1b);
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), flat(0x1b1b1b));
    eye.position.set(side * e.x * H, e.y * H, e.z * H);
    eye.userData.r = e.r * H;
    eyes.push(eye); rig.add(eye);
    const shine = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), flat(0xffffff));
    shine.scale.setScalar(e.r * H * 0.28);
    shine.position.set(side * e.x * H - e.r * H * 0.25, e.y * H + e.r * H * 0.35, e.z * H + e.r * H * 0.55);
    shines.push(shine); rig.add(shine);
    const smile = new THREE.Mesh(new THREE.TorusGeometry(1, 0.28, 8, 16, Math.PI), smileMat);
    smile.scale.setScalar(e.r * H * 0.8);
    smile.position.set(side * e.x * H, e.y * H - e.r * H * 0.1, e.z * H + e.r * H * 0.4);
    smile.visible = false;
    smiles.push(smile); rig.add(smile);
  }

  // 코(또는 부리)와 입: 참고 그림에는 눈·코·입이 없어서 코드로 붙인다
  const fc = look.face || { ny: -0.08, nr: 0.04, nc: 0x2b1a14 };
  const fy = (e.y + fc.ny) * H, fr = fc.nr * H;
  const fz = surfZ ? surfZ(0, fy) : null;
  const faceZ = fz !== null ? fz : e.z * H;
  if (fc.beak) {
    const beak = new THREE.Mesh(new THREE.ConeGeometry(fr * 0.8, fr * 1.5, 4), toon(fc.nc));
    beak.rotation.x = Math.PI / 2; beak.rotation.z = Math.PI / 4;     // 앞(+z)을 향하게
    beak.position.set(0, fy, faceZ + fr * 0.4);
    rig.add(beak);
  } else {
    // 주둥이(여우처럼 앞으로 튀어나온 입): 타원 덩어리를 얼굴 앞에 붙이고 코·입은 그 끝에 붙인다
    let push = 0;
    if (fc.muzzle) {
      const mz = fc.muzzle;
      const mm = new THREE.MeshLambertMaterial({ color: mz.c, emissive: mz.c, emissiveIntensity: 0.45 });
      const snout = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), mm);
      snout.scale.set(mz.w * H, mz.h * H, mz.l * H);
      push = mz.l * H * 0.8;                                  // 얼굴 표면에서 튀어나오는 길이
      snout.position.set(0, fy + fr * 0.2, faceZ - mz.l * H * 0.2 + 0);
      rig.add(snout);
    }
    const nose = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), flat(fc.nc));
    nose.scale.set(fr * 1.15, fr * 0.8, fr * 0.7);
    nose.position.set(0, fy + fr * 0.2, faceZ - fr * 0.55 + push);
    rig.add(nose);
    const mouth = new THREE.Mesh(new THREE.TorusGeometry(1, 0.16, 6, 14, Math.PI), flat(0x3a2418));
    mouth.scale.setScalar(fr * 0.9);
    mouth.rotation.z = Math.PI;                                          // 아래로 휜 웃는 입
    const mz = surfZ ? surfZ(0, fy - fr * 1.6) : null;
    mouth.position.set(0, fy - fr * 1.3, (mz !== null ? mz : faceZ) + fr * 0.1 + push * 0.55);
    rig.add(mouth);
  }

  // 목도리 (자리 색)
  const scarfMat = toon(new THREE.Color(scarf));
  const sc = look.scarf;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(sc.r * H, sc.t * H, 8, 24), scarfMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = sc.y * H;
  rig.add(ring);
  const tail = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), scarfMat);
  tail.scale.set(sc.t * H * 1.1, sc.t * H * 2.6, sc.t * H * 0.8);
  tail.position.set(sc.r * H * 0.55, sc.y * H - sc.t * H * 2.2, -sc.r * H * 0.75);
  rig.add(tail);

  // 선생님 학사모
  if (look.cap) {
    const cap = new THREE.Group();
    cap.position.y = look.cap.y * H;
    const dark = toon(0x263238);
    cap.add(new THREE.Mesh(new THREE.CylinderGeometry(0.16 * H, 0.17 * H, 0.08 * H, 16), dark));
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.44 * H, 0.035 * H, 0.44 * H), dark);
    board.position.y = 0.055 * H; board.rotation.y = Math.PI / 4;
    cap.add(board);
    const tassel = new THREE.Mesh(new THREE.SphereGeometry(0.035 * H, 8, 6), toon(0xffca28));
    tassel.position.set(0.15 * H, 0.055 * H, 0.15 * H);
    cap.add(tassel);
    rig.add(cap);
  }

  // 걷기 동작
  const mixer = new THREE.AnimationMixer(model);
  const act = mixer.clipAction(m.clip);
  act.play();
  act.time = 0;

  let blinkIn = 1 + Math.random() * 3, blinkLeft = 0;
  let mood = null, moodLeft = 0, moodLen = 1, lean = 0, grabAmt = 0, spin = 0;
  mixer.update(0);

  return {
    root,
    // 잠깐 표정 짓기: 'dizzy'(부딪혀서 어지러움) · 'happy'(성공해서 깡충)
    setMood(name, sec) { mood = name; moodLeft = moodLen = sec; },
    // speed: 0~1 (걷는 빠르기), grab: 잡기 중인지
    // pose.push: 바구니를 밀고 있음(앞으로 기울임) · pose.strain: 잡았는데 안 움직임(덜덜)
    animate(dt, speed, grab, t, pose = {}) {
      const walk = Math.min(1, speed * 1.5);
      moodLeft = Math.max(0, moodLeft - dt);
      const now = moodLeft > 0 ? mood : null;

      // 서 있을 땐 첫 장면에 멈추고, 걸을 땐 빠르기에 맞춰 재생
      if (walk < 0.05) { act.time = 0; mixer.update(0); }
      else mixer.update(dt * (0.7 + walk * 1.1));

      // 눈: 몇 초마다 깜빡, 어지러우면 질끈, 기쁘면 눈웃음
      blinkIn -= dt;
      if (blinkIn < 0) { blinkLeft = 0.13; blinkIn = 2 + Math.random() * 3; }
      blinkLeft = Math.max(0, blinkLeft - dt);
      const open = now === 'dizzy' ? 0.15 : blinkLeft > 0 ? 0.1 : 1;
      const happy = now === 'happy';
      eyes.forEach((eye) => { const r = eye.userData.r; eye.scale.set(r, r * 1.2 * open, r * 0.6); eye.visible = !happy; });
      shines.forEach((sh) => { sh.visible = !happy && open > 0.5; });
      smiles.forEach((sm) => { sm.visible = happy; });

      // 기쁘면 깡충깡충 (세 번), 어지러우면 빙글빙글
      body.position.y = happy ? Math.abs(Math.sin((1 - moodLeft / moodLen) * Math.PI * 3)) * 0.55 : 0;
      if (now === 'dizzy') spin += dt * 14; else spin = 0;
      spinner.rotation.y = Math.PI / 2 + spin;

      // 밀 때 앞으로 기울이고, 안 밀리면 덜덜
      const wantLean = pose.push ? 0.3 : pose.strain ? 0.2 : 0;
      lean += (wantLean - lean) * Math.min(1, dt * 10);
      body.position.x = pose.strain ? Math.sin(t * 42) * 0.025 : 0;
      grabAmt += ((grab ? 1 : 0) - grabAmt) * Math.min(1, dt * 12);
      model.updateMatrixWorld(true);
      if (lean > 0.001) { rotateBone(bones.Spine1 || bones.Spine, model, X_AXIS, lean); rotateBone(bones.Spine2, model, X_AXIS, lean * 0.6); }
      if (grabAmt > 0.001) { rotateBone(bones.LeftArm, model, X_AXIS, -1.35 * grabAmt); rotateBone(bones.RightArm, model, X_AXIS, -1.35 * grabAmt); }
    }
  };
}
