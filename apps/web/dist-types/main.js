import * as THREE from "three";
import { MAP_SIZE } from "@kantai/core";
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b2540);
const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 200);
camera.position.set(MAP_SIZE / 2, 22, MAP_SIZE / 2 + 18);
camera.lookAt(MAP_SIZE / 2, 0, MAP_SIZE / 2);
scene.add(new THREE.AmbientLight(0xffffff, 0.6));
const sun = new THREE.DirectionalLight(0xffffff, 1.2);
sun.position.set(10, 20, 5);
scene.add(sun);
// 海: 20x20 の格子
const tile = new THREE.BoxGeometry(0.96, 0.2, 0.96);
const sea = new THREE.InstancedMesh(tile, new THREE.MeshStandardMaterial({ color: 0x1f6fa8 }), MAP_SIZE * MAP_SIZE);
const m = new THREE.Matrix4();
for (let y = 0; y < MAP_SIZE; y++)
    for (let x = 0; x < MAP_SIZE; x++)
        sea.setMatrixAt(y * MAP_SIZE + x, m.makeTranslation(x + 0.5, 0, y + 0.5));
scene.add(sea);
addEventListener("resize", () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
});
renderer.setAnimationLoop(() => renderer.render(scene, camera));
