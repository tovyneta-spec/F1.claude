import * as THREE from 'three';

/** Plató del garaje: suelo oscuro, plataforma giratoria y fondo en degradado, lejos del circuito. */
export class Studio {
  readonly root = new THREE.Group();
  /** Centro de la plataforma, a ras de suelo. */
  readonly center = new THREE.Vector3(0, 400, 0);
  readonly top = 0.12;

  constructor(scene: THREE.Scene) {
    const add = (g: THREE.BufferGeometry, m: THREE.Material, y = 0) => { const o = new THREE.Mesh(g, m); o.position.y = y; o.receiveShadow = true; this.root.add(o); return o; };
    const back = new THREE.SphereGeometry(16, 48, 24), n = back.attributes.position.count, col = new Float32Array(n * 3);
    const low = new THREE.Color(0x0a1016), mid = new THREE.Color(0x2c4a56), top = new THREE.Color(0x05080c), c = new THREE.Color();
    for (let k = 0; k < n; k++) {
      const y = back.attributes.position.getY(k) / 16;
      if (y < 0.12) c.lerpColors(low, mid, Math.max(0, (y + 0.05) / 0.17)); else c.lerpColors(mid, top, Math.min(1, (y - 0.12) / 0.5));
      c.toArray(col, k * 3);
    }
    back.setAttribute('color', new THREE.BufferAttribute(col, 3));
    add(back, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false })).userData.sinAO = true;
    add(new THREE.CircleGeometry(16, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1b2329, roughness: 0.55, metalness: 0.1 }));
    add(new THREE.CylinderGeometry(3.7, 3.8, this.top, 96).translate(0, this.top / 2, 0), new THREE.MeshStandardMaterial({ color: 0x39454c, roughness: 0.4, metalness: 0.35 }));
    add(new THREE.TorusGeometry(3.76, 0.025, 8, 128).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x35c3dd, toneMapped: false }), this.top * 0.6);
    this.root.position.copy(this.center);
    this.root.visible = false;
    scene.add(this.root);
  }
}
