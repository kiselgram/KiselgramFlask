/*
 * Kiselgram — scroll-driven 3D landing experience
 * static/js/landing3d.js
 *
 * Five scenes mapped to global scroll progress p (0..1):
 *   0.0–0.2  Hero: extruded "Kiselgram", paper-plane beacon on the i, signal drone
 *   0.2–0.4  Highway: rolling delivery pod + horizontal feature cards
 *   0.4–0.6  Portal: doors open 110°, camera flies into the encrypted interior
 *   0.6–0.8  Evolution: five crossfading UI layers, counter ticks to v4.8
 *   0.8–1.0  Tower: 14 hoverable/clickable glass floors
 */

import * as THREE from 'three';
import { FontLoader } from 'three/addons/loaders/FontLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const smooth = (x, a, b) => THREE.MathUtils.smoothstep(x, a, b);
const FONT_URL = '/static/vendor/landing3d/fonts/helvetiker_bold.typeface.json';
const DOOR_OPEN_ANGLE = THREE.MathUtils.degToRad(110);
const WHEEL_RADIUS = 0.46;

const SCENES = [
    { name: 'THE SIGNAL', start: 0.0, end: 0.2 },
    { name: 'FEATURE HIGHWAY', start: 0.2, end: 0.4 },
    { name: 'ENCRYPTED PORTAL', start: 0.4, end: 0.6 },
    { name: 'ECOSYSTEM', start: 0.6, end: 0.8 },
    { name: '14-FEATURE TOWER', start: 0.8, end: 1.0 },
];

const FEATURES = [
    ['Instant Messaging', 'Encrypted personal chats with reactions, replies, read receipts and scheduled sends.'],
    ['Group Chats', 'Roles, permissions, invites and mute controls for rooms of any size.'],
    ['Channels', 'Broadcast to subscribers with granular admin rights and discussion threads.'],
    ['Video Calls', 'WebRTC audio and video rooms with screen sharing for up to 50 participants.'],
    ['Stories', 'Photo, video and music moments that expire automatically after 24 hours.'],
    ['Saved Messages', 'A personal cloud note: files, links and reminders in one permanent chat.'],
    ['Music Library', 'Collect tracks from any conversation into a playlist that follows you.'],
    ['Global Search', 'Find people, chats and decrypted message text across the whole app.'],
    ['File Sharing', 'Images, video, audio and documents with safe, path-checked uploads.'],
    ['Full Customization', 'Themes, wallpapers, status emoji, stickers and premium looks.'],
    ['Security & Privacy', 'AES-256-GCM at rest, per-device sessions and last-seen controls.'],
    ['Bot Platform', 'Bots, slash commands and webhooks that plug into any conversation.'],
    ['Multi-Account', 'Switch between accounts instantly without signing out of the browser.'],
    ['Admin Panel', 'Live load graphs, moderation, user controls and database backups.'],
];

const LAYERS = [
    { name: 'CHAT CORE', at: 0.0 },
    { name: 'MUSIC LIBRARY', at: 0.25 },
    { name: 'SAVED MESSAGES', at: 0.5 },
    { name: 'BOT WEBHOOKS', at: 0.75 },
    { name: 'v4.8 ECOSYSTEM', at: 1.0 },
];

const MILESTONES = [
    { at: 0.0, v: 'v4.0', text: 'A chat room. Clean, fast, ready to grow.' },
    { at: 0.25, v: 'v4.2', text: 'Music lands in the conversation.' },
    { at: 0.5, v: 'v4.4', text: 'Saved Messages becomes your cloud pocket.' },
    { at: 0.75, v: 'v4.6', text: 'Bot webhooks connect the outside world.' },
    { at: 1.0, v: 'v4.8', text: 'One ecosystem. Fourteen ways to use it.' },
];

const state = {
    p: 0,
    time: 0,
    active: 0,
    reduced: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    pointerX: -9999,
    pointerY: -9999,
    ndc: new THREE.Vector2(-10, -10),
    hoverFloor: -1,
    focusedFloor: -1,
    cameraTween: false,
    cardShift: 1,
    lastVersion: '',
    lastMilestone: -1,
};

let gsap = window.gsap || null;
let ScrollTrigger = window.ScrollTrigger || null;
let lenis = null;
let renderer = null;
let camera = null;
let scene = null;

/* ─────────────────────────── utilities ───────────────────────────── */

function setBase(mat) {
    if (mat && mat.userData.baseOpacity === undefined) {
        mat.userData.baseOpacity = mat.opacity;
    }
    return mat;
}

function applyGroupOpacity(group, weight) {
    if (!group) return;
    group.visible = weight > 0.002;
    if (!group.visible) return;
    group.traverse((obj) => {
        const material = obj.material;
        if (!material) return;
        const list = Array.isArray(material) ? material : [material];
        list.forEach((m) => {
            setBase(m);
            m.opacity = m.userData.baseOpacity * weight;
            m.transparent = m.opacity < 0.999 || m.userData.alwaysTransparent === true;
            if ('depthWrite' in m) m.depthWrite = m.opacity > 0.62;
        });
    });
}

function glowTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.2, 'rgba(150,240,255,.72)');
    g.addColorStop(0.55, 'rgba(80,180,255,.22)');
    g.addColorStop(1, 'rgba(80,180,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(canvas);
}
const GLOW = { tex: null };

function textSprite(text, opts = {}) {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 160;
    const ctx = canvas.getContext('2d');
    const size = opts.size || 52;
    ctx.font = `${opts.weight || 650} ${size}px Inter, -apple-system, 'Segoe UI', sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = opts.align || 'left';
    ctx.fillStyle = opts.color || '#dcecff';
    ctx.fillText(text, opts.pad || 18, 82);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    const mat = setBase(new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        opacity: opts.opacity === undefined ? 1 : opts.opacity,
        depthWrite: false,
    }));
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(opts.width || 3.4, opts.height || 0.53, 1);
    return sprite;
}

function addEdges(mesh, color = 0x77c9ff, opacity = 0.4) {
    const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(mesh.geometry, 32),
        setBase(new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false })),
    );
    mesh.add(edges);
    return edges;
}

function makeStars(count, radius, color, size) {
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
        const r = radius * (0.45 + Math.random() * 0.55);
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
        pos[i * 3 + 1] = r * Math.cos(phi) * 0.65;
        pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return new THREE.Points(geo, setBase(new THREE.PointsMaterial({
        color, size, transparent: true, opacity: 0.75,
        blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
    })));
}

function sceneWeight(index, p) {
    const s = SCENES[index];
    const fade = 0.035;
    let w = 1;
    if (index > 0) w *= smooth(p, s.start - fade, s.start + fade);
    if (index < SCENES.length - 1) w *= 1 - smooth(p, s.end - fade, s.end + fade);
    return clamp(w, 0, 1);
}

function localProgress(index, p) {
    const s = SCENES[index];
    return clamp((p - s.start) / (s.end - s.start), 0, 1);
}

/* ─────────────────────────── scene 1: hero ───────────────────────── */

function buildBeacon() {
    const group = new THREE.Group();
    const shape = new THREE.Shape();
    shape.moveTo(-0.19, -0.09);
    shape.lineTo(0.24, 0.015);
    shape.lineTo(-0.03, 0.21);
    shape.lineTo(0.015, 0.04);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.055, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.01, bevelSegments: 2,
    });
    geo.center();
    const plane = new THREE.Mesh(geo, setBase(new THREE.MeshStandardMaterial({
        color: 0xc9f7ff, emissive: 0x37d6ff, emissiveIntensity: 2.6,
        metalness: 0.35, roughness: 0.2, transparent: true, opacity: 1,
    })));
    plane.scale.setScalar(0.82);
    group.add(plane);

    if (!GLOW.tex) GLOW.tex = glowTexture();
    const halo = new THREE.Sprite(setBase(new THREE.SpriteMaterial({
        map: GLOW.tex, color: 0x6ce8ff, transparent: true, opacity: 0.85,
        blending: THREE.AdditiveBlending, depthWrite: false,
    })));
    halo.scale.set(1.25, 1.25, 1);
    group.add(halo);

    const light = new THREE.PointLight(0x5fdcff, 4.2, 7, 2);
    group.add(light);

    const rings = [];
    for (let i = 0; i < 3; i++) {
        const ring = new THREE.Mesh(
            new THREE.TorusGeometry(0.2, 0.008, 6, 40),
            setBase(new THREE.MeshBasicMaterial({
                color: 0x7fe9ff, transparent: true, opacity: 0.5,
                blending: THREE.AdditiveBlending, depthWrite: false,
            })),
        );
        group.add(ring);
        rings.push(ring);
    }
    return { group, plane, halo, light, rings };
}

function buildDrone() {
    const group = new THREE.Group();
    const shell = setBase(new THREE.MeshPhysicalMaterial({
        color: 0x243b63, metalness: 0.78, roughness: 0.25, clearcoat: 1,
        emissive: 0x102243, emissiveIntensity: 0.6,
    }));
    const body = new THREE.Mesh(new RoundedBoxGeometry(0.94, 0.26, 0.5, 4, 0.12), shell);
    group.add(body);

    const canopy = new THREE.Mesh(
        new THREE.SphereGeometry(0.2, 20, 14),
        setBase(new THREE.MeshPhysicalMaterial({
            color: 0x8ce9ff, emissive: 0x2ec8ff, emissiveIntensity: 1.6,
            metalness: 0.1, roughness: 0.12, transparent: true, opacity: 0.9,
        })),
    );
    canopy.position.set(0.32, 0.02, 0);
    canopy.scale.set(1.3, 0.72, 0.9);
    group.add(canopy);

    const armMat = setBase(new THREE.MeshStandardMaterial({ color: 0x36517d, metalness: 0.7, roughness: 0.35 }));
    const ringMat = setBase(new THREE.MeshStandardMaterial({
        color: 0x6cdcff, emissive: 0x2890cc, emissiveIntensity: 1.1, metalness: 0.5, roughness: 0.3,
    }));
    const bladeMat = setBase(new THREE.MeshStandardMaterial({
        color: 0xbfe9ff, transparent: true, opacity: 0.48, metalness: 0.4, roughness: 0.4,
    }));
    const rotors = [];
    for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
            const arm = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.5), armMat);
            arm.position.set(sx * 0.46, 0, sz * 0.22);
            arm.rotation.y = sx * 0.5;
            group.add(arm);
            const rotor = new THREE.Group();
            rotor.position.set(sx * 0.7, 0.07, sz * 0.42);
            const ring = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.022, 8, 24), ringMat);
            ring.rotation.x = Math.PI / 2;
            rotor.add(ring);
            const blade = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.012, 0.035), bladeMat);
            blade.position.y = 0.015;
            rotor.add(blade);
            group.add(rotor);
            rotors.push(rotor);
        }
    }

    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.34, 6), armMat);
    antenna.position.set(-0.25, 0.28, 0);
    group.add(antenna);
    const tip = new THREE.Mesh(
        new THREE.SphereGeometry(0.045, 12, 8),
        setBase(new THREE.MeshBasicMaterial({ color: 0xff9a70 })),
    );
    tip.position.set(-0.25, 0.46, 0);
    group.add(tip);
    return { group, rotors, tip };
}

function buildHero() {
    const group = new THREE.Group();
    const wordGroup = new THREE.Group();
    group.add(wordGroup);

    const stars = makeStars(420, 24, 0x9fc8ff, 0.045);
    group.add(stars);

    const floor = new THREE.GridHelper(40, 40, 0x2c68b8, 0x172842);
    floor.position.y = -2.4;
    floor.material = setBase(floor.material);
    floor.material.transparent = true;
    floor.material.opacity = 0.16;
    floor.material.userData.baseOpacity = 0.16;
    group.add(floor);

    const beacon = buildBeacon();
    wordGroup.add(beacon.group);

    const drone = buildDrone();
    group.add(drone.group);

    const segments = 26;
    const cableGeo = new THREE.BufferGeometry();
    cableGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(segments * 3), 3));
    const cable = new THREE.Line(cableGeo, setBase(new THREE.LineBasicMaterial({
        color: 0x84e8ff, transparent: true, opacity: 0.72, depthWrite: false,
    })));
    group.add(cable);

    const api = {
        group, wordGroup, beacon, drone, cable, segments, stars, floor,
        dotLocal: new THREE.Vector3(1.2, 1.05, 0.55),
        wordReady: false,
    };

    const wordMat = setBase(new THREE.MeshPhysicalMaterial({
        color: 0xe9f3ff, metalness: 0.52, roughness: 0.2, clearcoat: 1,
        clearcoatRoughness: 0.18, emissive: 0x14264f, emissiveIntensity: 0.55,
    }));

    new FontLoader().load(FONT_URL, (font) => {
        const size = 1.62;
        const depth = 0.34;
        let cursor = 0;
        for (const ch of 'Kiselgram') {
            const rawShapes = font.generateShapes(ch, size);
            let shapes = rawShapes;
            if (ch === 'i' || ch === 'j') {
                const measured = rawShapes.map((shape) => ({
                    shape,
                    box: new THREE.Box2().setFromPoints(shape.extractPoints(10).shape),
                })).sort((a, b) => a.box.min.y - b.box.min.y);
                // The dot is the upper contour — drop it and replace it with the paper plane.
                shapes = measured.slice(0, -1).map((item) => item.shape);
                if (measured.length > 1) {
                    const dot = measured[measured.length - 1].box;
                    api.dotLocal.set(cursor + (dot.min.x + dot.max.x) * 0.5, (dot.min.y + dot.max.y) * 0.5 + 0.02, depth + 0.2);
                }
            }
            const geo = new THREE.ExtrudeGeometry(shapes, {
                depth, curveSegments: 8,
                bevelEnabled: true, bevelThickness: 0.026, bevelSize: 0.018, bevelSegments: 3,
            });
            const mesh = new THREE.Mesh(geo, wordMat);
            mesh.position.x = cursor;
            wordGroup.add(mesh);
            const glyph = font.data.glyphs[ch];
            cursor += (glyph ? glyph.ha / font.data.resolution : 0.56) * size + 0.012;
        }
        wordGroup.position.x = -cursor * 0.5;
        api.wordReady = true;
        applyGroupOpacity(group, sceneWeight(0, state.p));
    }, undefined, () => {
        const fallback = $('#kg-fallback-word');
        if (fallback) fallback.style.display = 'block';
    });

    applyGroupOpacity(group, sceneWeight(0, state.p));
    return api;
}

function updateHero(api, localP, t) {
    api.wordGroup.position.y = lerp(0.1, 0.67, localP);
    api.wordGroup.rotation.y = Math.sin(t * 0.35) * 0.045 + localP * 0.1;
    api.wordGroup.rotation.x = Math.sin(t * 0.5) * 0.012;

    api.beacon.group.position.copy(api.dotLocal);
    api.beacon.group.position.y += Math.sin(t * 1.7) * 0.035;
    api.beacon.group.rotation.y = Math.sin(t * 1.2) * 0.22;
    api.beacon.group.rotation.z = Math.sin(t * 0.9) * 0.08;
    api.beacon.group.scale.setScalar(1 + Math.sin(t * 2.4) * 0.055);
    api.beacon.halo.material.userData.baseOpacity = 0.7 + Math.sin(t * 2.6) * 0.16;
    api.beacon.light.intensity = 3.8 + Math.sin(t * 2.6) * 0.9;
    api.beacon.rings.forEach((ring, i) => {
        const cycle = (t * 0.42 + i / api.beacon.rings.length) % 1;
        ring.scale.setScalar(1 + cycle * 2.1);
        ring.material.userData.baseOpacity = (1 - cycle) * 0.42;
        ring.rotation.z = t * 0.2 + i;
    });

    // Cable length is explicitly lerped from short to long as p advances.
    const cableLength = lerp(0.95, 3.35, localP);
    const beaconLocalY = api.wordGroup.position.y + api.beacon.group.position.y;
    const dotWorldX = api.wordGroup.position.x + api.beacon.group.position.x;
    api.drone.group.position.set(
        dotWorldX + 0.92 + Math.sin(t * 0.42) * 0.1,
        beaconLocalY + cableLength + 0.1,
        0.55 + Math.sin(t * 0.6) * 0.08,
    );
    // The specified gentle sway that makes the drone look like it is lifting the cable.
    api.drone.group.rotation.z = Math.sin(t * 2) * 0.03;
    api.drone.group.rotation.y = Math.sin(t * 0.7) * 0.08;
    api.drone.rotors.forEach((rotor, i) => {
        rotor.rotation.y = t * 11 * (i % 2 === 0 ? 1 : -1);
    });
    api.drone.tip.material.userData.baseOpacity = 0.55 + Math.sin(t * 5) * 0.45;
    api.drone.tip.material.transparent = true;

    api.group.updateMatrixWorld(true);
    const start = new THREE.Vector3(0, -0.16, 0);
    api.drone.group.localToWorld(start);
    api.group.worldToLocal(start);
    const end = new THREE.Vector3(0, 0.05, 0);
    api.beacon.group.localToWorld(end);
    api.group.worldToLocal(end);
    const pos = api.cable.geometry.attributes.position;
    for (let i = 0; i < api.segments; i++) {
        const u = i / (api.segments - 1);
        const sag = Math.sin(u * Math.PI);
        pos.setXYZ(i,
            lerp(start.x, end.x, u) + sag * Math.sin(t * 2) * 0.035,
            lerp(start.y, end.y, u) - sag * 0.09,
            lerp(start.z, end.z, u) + sag * Math.cos(t * 1.6) * 0.025,
        );
    }
    pos.needsUpdate = true;
}

/* ────────────────────── scene 2: feature highway ─────────────────── */

function buildHighway() {
    const group = new THREE.Group();
    const pod = new THREE.Group();
    group.add(pod);

    const bodyMat = setBase(new THREE.MeshPhysicalMaterial({
        color: 0x1e355d, metalness: 0.72, roughness: 0.24, clearcoat: 1,
        emissive: 0x0c1e3c, emissiveIntensity: 0.7,
    }));
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.7, 1.45, 8, 28), bodyMat);
    body.rotation.z = Math.PI / 2;
    pod.add(body);
    addEdges(body, 0x7fdcff, 0.32);

    const glass = new THREE.Mesh(
        new THREE.SphereGeometry(0.58, 24, 16),
        setBase(new THREE.MeshPhysicalMaterial({
            color: 0x7fe0ff, metalness: 0.1, roughness: 0.08, transparent: true,
            opacity: 0.42, emissive: 0x1c9bd1, emissiveIntensity: 0.7, clearcoat: 1,
        })),
    );
    glass.position.set(0.95, 0.16, 0);
    glass.scale.set(0.85, 0.86, 0.92);
    pod.add(glass);

    const cargo = new THREE.Mesh(
        new RoundedBoxGeometry(1.0, 0.42, 0.9, 4, 0.1),
        setBase(new THREE.MeshStandardMaterial({
            color: 0x2b4c7d, metalness: 0.6, roughness: 0.3,
            emissive: 0x2866a8, emissiveIntensity: 0.45,
        })),
    );
    cargo.position.set(-0.55, 0.66, 0);
    pod.add(cargo);

    const stripeMat = setBase(new THREE.MeshBasicMaterial({ color: 0x66e4ff, transparent: true, opacity: 0.85 }));
    [-0.42, 0.42].forEach((z) => {
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.035, 0.05), stripeMat);
        stripe.position.set(0, -0.36, z);
        pod.add(stripe);
    });

    const wheelMat = setBase(new THREE.MeshStandardMaterial({ color: 0x121b2e, metalness: 0.6, roughness: 0.55 }));
    const hubMat = setBase(new THREE.MeshStandardMaterial({
        color: 0x88dfff, emissive: 0x35b8e8, emissiveIntensity: 1.2, metalness: 0.5, roughness: 0.3,
    }));
    const wheels = [];
    for (const x of [-0.86, 0.86]) {
        for (const z of [-0.52, 0.52]) {
            const wheel = new THREE.Group();
            const tyre = new THREE.Mesh(new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.2, 26), wheelMat);
            tyre.rotation.z = Math.PI / 2;
            wheel.add(tyre);
            const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.22, 16), hubMat);
            hub.rotation.z = Math.PI / 2;
            wheel.add(hub);
            for (let i = 0; i < 4; i++) {
                const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.72, 0.02), hubMat);
                spoke.rotation.x = (i * Math.PI) / 4;
                wheel.add(spoke);
            }
            wheel.position.set(x, -0.72, z);
            pod.add(wheel);
            wheels.push(wheel);
        }
    }

    const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(80, 80),
        setBase(new THREE.MeshStandardMaterial({ color: 0x0a1223, metalness: 0.2, roughness: 0.95 })),
    );
    ground.rotation.x = -Math.PI / 2;
    group.add(ground);
    const grid = new THREE.GridHelper(80, 40, 0x3a83dd, 0x1b3052);
    grid.material = setBase(grid.material);
    grid.material.transparent = true;
    grid.material.opacity = 0.22;
    grid.material.userData.baseOpacity = 0.22;
    group.add(grid);

    const stripes = [];
    const stripeGeo = new THREE.BoxGeometry(0.07, 0.012, 1.2);
    for (let i = 0; i < 18; i++) {
        const line = new THREE.Mesh(stripeGeo, stripeMat);
        line.position.set(i % 2 === 0 ? -1.8 : 1.8, 0.02, i * 2 - 18);
        group.add(line);
        stripes.push(line);
    }

    pod.position.y = 2.35;
    ground.position.y = 1.06;
    grid.position.y = 1.07;
    stripes.forEach((s) => { s.position.y = 1.08; });
    applyGroupOpacity(group, sceneWeight(1, state.p));
    return { group, pod, wheels, stripes, wheelRadius: WHEEL_RADIUS };
}

function updateHighway(api, localP, t) {
    const distance = localP * 42;
    const wheelRotation = distance / api.wheelRadius;
    api.wheels.forEach((wheel) => { wheel.rotation.x = -wheelRotation; });
    api.pod.position.z = -localP * 2.6;
    api.pod.position.y = 2.35 + (state.reduced ? 0 : Math.sin(t * 1.4) * 0.035);
    api.pod.rotation.z = state.reduced ? 0 : Math.sin(t * 0.8) * 0.018;
    api.stripes.forEach((stripe, i) => {
        stripe.position.z = ((i * 2 + distance) % 36) - 18;
    });
    const readout = $('#kg-wheel-value');
    if (readout) readout.textContent = `${wheelRotation.toFixed(2)} rad`;
}

/* ────────────────────── scene 3: encrypted portal ────────────────── */

function buildPortal() {
    const group = new THREE.Group();
    const metal = setBase(new THREE.MeshStandardMaterial({
        color: 0x1a2942, metalness: 0.82, roughness: 0.3, emissive: 0x0a1830, emissiveIntensity: 0.5,
    }));
    const glowMat = setBase(new THREE.MeshBasicMaterial({ color: 0x6ff0c8, transparent: true, opacity: 0.8 }));

    const frame = new THREE.Group();
    group.add(frame);
    [-1.42, 1.42].forEach((x) => {
        const pillar = new THREE.Mesh(new RoundedBoxGeometry(0.26, 3.4, 0.5, 4, 0.08), metal);
        pillar.position.set(x, 2.3, 0);
        frame.add(pillar);
        const edge = new THREE.Mesh(new THREE.BoxGeometry(0.035, 3.2, 0.035), glowMat);
        edge.position.set(x + (x > 0 ? 0.16 : -0.16), 2.3, 0.27);
        frame.add(edge);
    });
    const lintel = new THREE.Mesh(new RoundedBoxGeometry(3.1, 0.3, 0.55, 4, 0.08), metal);
    lintel.position.set(0, 4.05, 0);
    frame.add(lintel);

    const doorGeo = new RoundedBoxGeometry(1.34, 3.0, 0.16, 4, 0.06);
    const doorMat = setBase(new THREE.MeshPhysicalMaterial({
        color: 0x142a3e, metalness: 0.7, roughness: 0.22, clearcoat: 1,
        emissive: 0x0d5b52, emissiveIntensity: 0.5,
    }));
    const doorL = new THREE.Group();
    doorL.position.set(-1.32, 2.3, 0);
    const panelL = new THREE.Mesh(doorGeo, doorMat);
    panelL.position.x = 0.66;
    doorL.add(panelL);
    addEdges(panelL, 0x72f4cf, 0.6);
    group.add(doorL);
    const doorR = new THREE.Group();
    doorR.position.set(1.32, 2.3, 0);
    const panelR = new THREE.Mesh(doorGeo, doorMat);
    panelR.position.x = -0.66;
    doorR.add(panelR);
    addEdges(panelR, 0x72f4cf, 0.6);
    group.add(doorR);

    const tunnel = new THREE.Mesh(
        new THREE.CylinderGeometry(1.5, 1.5, 13, 36, 1, true),
        setBase(new THREE.MeshStandardMaterial({
            color: 0x071018, metalness: 0.3, roughness: 0.9, side: THREE.BackSide,
            emissive: 0x04121a, emissiveIntensity: 0.5,
        })),
    );
    tunnel.rotation.x = Math.PI / 2;
    tunnel.position.set(0, 2.25, -6.5);
    group.add(tunnel);

    const rings = [];
    for (let i = 0; i < 9; i++) {
        const ring = new THREE.Mesh(
            new THREE.TorusGeometry(1.42, 0.022, 8, 48),
            setBase(new THREE.MeshBasicMaterial({
                color: i % 2 ? 0x4fd9ff : 0x7df5c6, transparent: true,
                opacity: 0.42 - i * 0.03, blending: THREE.AdditiveBlending, depthWrite: false,
            })),
        );
        ring.position.set(0, 2.25, -0.8 - i * 1.35);
        group.add(ring);
        rings.push(ring);
    }

    const bits = makeStars(240, 1.4, 0x8ff7d2, 0.035);
    bits.position.set(0, 2.25, -5.5);
    group.add(bits);

    const lock = new THREE.Group();
    const shackle = new THREE.Mesh(
        new THREE.TorusGeometry(0.32, 0.045, 10, 32, Math.PI * 1.45),
        setBase(new THREE.MeshStandardMaterial({ color: 0x9dffdc, emissive: 0x35c9a0, emissiveIntensity: 2.2, metalness: 0.6, roughness: 0.25 })),
    );
    shackle.rotation.z = Math.PI * 0.28;
    lock.add(shackle);
    const lockBody = new THREE.Mesh(
        new RoundedBoxGeometry(0.62, 0.48, 0.16, 4, 0.07),
        setBase(new THREE.MeshStandardMaterial({ color: 0x1e6b62, emissive: 0x2fe3b0, emissiveIntensity: 1.1, metalness: 0.5, roughness: 0.3 })),
    );
    lockBody.position.y = -0.24;
    lock.add(lockBody);
    lock.position.set(0, 2.3, -8.5);
    group.add(lock);

    const path = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 2.5, 8.0),
        new THREE.Vector3(0, 2.4, 5.2),
        new THREE.Vector3(0, 2.3, 2.4),
        new THREE.Vector3(0, 2.25, -1.2),
        new THREE.Vector3(0, 2.25, -5.2),
        new THREE.Vector3(0, 2.25, -7.4),
    ]);

    applyGroupOpacity(group, sceneWeight(2, state.p));
    return { group, doorL, doorR, rings, bits, lock, path, pose: { pos: new THREE.Vector3(), look: new THREE.Vector3() } };
}

function updatePortal(api, localP, t) {
    const open = smooth(localP, 0.06, 0.62);
    const angle = DOOR_OPEN_ANGLE * open;
    api.doorL.rotation.y = -angle;
    api.doorR.rotation.y = angle;
    api.rings.forEach((ring, i) => {
        ring.rotation.z = t * 0.12 * (i % 2 ? 1 : -1);
        ring.material.userData.baseOpacity = (0.42 - i * 0.03) * (0.72 + Math.sin(t * 1.4 + i) * 0.28);
    });
    api.bits.rotation.z = t * 0.02;
    api.lock.rotation.y = Math.sin(t * 0.7) * 0.22;
    api.pose.pos.copy(api.path.getPoint(localP));
    api.pose.look.copy(api.path.getPoint(Math.min(1, localP + 0.07)));
}

/* ─────────────────── scene 4: ecosystem evolution ────────────────── */

function uiPanel(w, h, color = 0x101d38, accent = 0x7ddcff) {
    const group = new THREE.Group();
    const mesh = new THREE.Mesh(
        new RoundedBoxGeometry(w, h, 0.14, 4, 0.12),
        setBase(new THREE.MeshPhysicalMaterial({
            color, metalness: 0.35, roughness: 0.4, transparent: true, opacity: 0.92,
            emissive: color, emissiveIntensity: 0.35,
        })),
    );
    group.add(mesh);
    addEdges(mesh, accent, 0.5);
    return group;
}

function bubble(w, h, color) {
    return new THREE.Mesh(
        new RoundedBoxGeometry(w, h, 0.07, 3, Math.min(0.12, h * 0.35)),
        setBase(new THREE.MeshStandardMaterial({
            color, emissive: color, emissiveIntensity: 0.45, metalness: 0.2, roughness: 0.5,
            transparent: true, opacity: 0.92,
        })),
    );
}

function buildEvolution() {
    const root = new THREE.Group();
    const layers = [];

    // Layer 1 — the chat room.
    const chat = new THREE.Group();
    const shell = uiPanel(5.8, 3.7);
    chat.add(shell);
    const header = new THREE.Mesh(
        new RoundedBoxGeometry(5.5, 0.46, 0.06, 3, 0.1),
        setBase(new THREE.MeshStandardMaterial({ color: 0x1b355d, emissive: 0x1d5c8a, emissiveIntensity: 0.5 })),
    );
    header.position.set(0, 1.5, 0.11);
    chat.add(header);
    const headerLabel = textSprite('KISELGRAM  /  CHAT ROOM', { width: 3.0, height: 0.34, size: 44, color: '#9fe9ff' });
    headerLabel.position.set(-1.15, 1.5, 0.2);
    chat.add(headerLabel);
    [
        [-1.1, 0.78, 2.3, 0x28538a, 0.38],
        [1.05, 0.08, 2.0, 0x355f74, 0.34],
        [-0.9, -0.62, 2.6, 0x2c4a7c, 0.42],
        [1.35, -1.18, 1.5, 0x3e5578, 0.3],
    ].forEach(([x, y, w, color, h]) => {
        const b = bubble(w, h, color);
        b.position.set(x, y, 0.14);
        chat.add(b);
    });
    const chatLabel = textSprite('EVERYTHING STARTS WITH A MESSAGE', { width: 4.2, height: 0.34, size: 40, color: '#bcd6ff' });
    chatLabel.position.set(0, 2.12, 0.2);
    chat.add(chatLabel);
    root.add(chat);
    layers.push(chat);

    // Layer 2 — music library.
    const music = new THREE.Group();
    const musicPanel = uiPanel(2.9, 1.8, 0x14213f, 0xc79cff);
    musicPanel.position.set(3.65, 1.3, 0.5);
    music.add(musicPanel);
    const musicLabel = textSprite('MUSIC LIBRARY', { width: 2.1, height: 0.3, size: 44, color: '#d9bcff' });
    musicLabel.position.set(3.55, 1.85, 0.64);
    music.add(musicLabel);
    const bars = [];
    for (let i = 0; i < 11; i++) {
        const bar = new THREE.Mesh(
            new THREE.BoxGeometry(0.1, 0.5, 0.06),
            setBase(new THREE.MeshBasicMaterial({ color: i % 2 ? 0xa67bff : 0x7fdcff, transparent: true, opacity: 0.9 })),
        );
        bar.position.set(2.75 + i * 0.18, 1.15, 0.64);
        music.add(bar);
        bars.push(bar);
    }
    root.add(music);
    layers.push(music);

    // Layer 3 — saved messages.
    const saved = new THREE.Group();
    const savedPanel = uiPanel(2.9, 1.95, 0x14213f, 0x8ff7c4);
    savedPanel.position.set(-3.65, 1.25, 0.5);
    saved.add(savedPanel);
    const savedLabel = textSprite('SAVED MESSAGES', { width: 2.2, height: 0.3, size: 44, color: '#a9f7d2' });
    savedLabel.position.set(-3.62, 1.92, 0.64);
    saved.add(savedLabel);
    for (let i = 0; i < 3; i++) {
        const note = bubble(2.2 - i * 0.25, 0.24, 0x276055);
        note.position.set(-3.65 + (i % 2 ? 0.12 : -0.12), 1.28 - i * 0.4, 0.64);
        saved.add(note);
    }
    root.add(saved);
    layers.push(saved);

    // Layer 4 — bot webhooks.
    const bots = new THREE.Group();
    const botPanel = uiPanel(4.8, 1.4, 0x101d38, 0xffb07a);
    botPanel.position.set(0, -2.35, 0.55);
    bots.add(botPanel);
    const botLabel = textSprite('BOT WEBHOOKS  /  /command', { width: 3.4, height: 0.3, size: 44, color: '#ffd0a8' });
    botLabel.position.set(-0.55, -2.02, 0.68);
    bots.add(botLabel);
    const nodes = [];
    [-1.75, -0.6, 0.6, 1.75].forEach((x, i) => {
        const node = new THREE.Mesh(
            new THREE.SphereGeometry(0.13, 14, 10),
            setBase(new THREE.MeshStandardMaterial({ color: 0xffb07a, emissive: 0xff8a4c, emissiveIntensity: 2.0 })),
        );
        node.position.set(x, -2.5, 0.7);
        bots.add(node);
        nodes.push(node);
        if (i > 0) {
            const link = new THREE.Mesh(
                new THREE.BoxGeometry(1.13, 0.018, 0.018),
                setBase(new THREE.MeshBasicMaterial({ color: 0x8fdcff, transparent: true, opacity: 0.6 })),
            );
            link.position.set(x - 0.575, -2.5, 0.7);
            bots.add(link);
        }
    });
    root.add(bots);
    layers.push(bots);

    // Layer 5 — complete ecosystem.
    const full = new THREE.Group();
    const orbits = [];
    for (let i = 0; i < 3; i++) {
        const ring = new THREE.Mesh(
            new THREE.TorusGeometry(4.2 + i * 0.55, 0.012, 6, 90),
            setBase(new THREE.MeshBasicMaterial({
                color: [0x69e6ff, 0xa67bff, 0x8ff7c4][i], transparent: true,
                opacity: 0.34 - i * 0.06, blending: THREE.AdditiveBlending, depthWrite: false,
            })),
        );
        ring.rotation.x = 0.5 + i * 0.35;
        ring.rotation.y = i * 0.4;
        full.add(ring);
        orbits.push(ring);
    }
    const badge = textSprite('v4.8  ·  ONE ECOSYSTEM', { width: 4.2, height: 0.4, size: 52, color: '#ffffff' });
    badge.position.set(0, 2.95, 0.9);
    full.add(badge);
    root.add(full);
    layers.push(full);

    applyGroupOpacity(root, 1);
    layers.forEach((layer) => applyGroupOpacity(layer, 1));
    return { group: root, layers, bars, nodes, orbits };
}

function updateEvolution(api, localP, t, sceneWeightValue) {
    api.layers.forEach((layer, i) => {
        const at = LAYERS[i].at;
        const layerWeight = i === 0 ? 1 : smooth(localP, at - 0.22, at);
        applyGroupOpacity(layer, layerWeight * sceneWeightValue);
    });
    api.bars.forEach((bar, i) => {
        const base = 0.22 + Math.abs(Math.sin(t * 1.8 + i * 0.7)) * 0.55;
        bar.scale.y = base / 0.5;
        bar.position.y = 1.15 + (base - 0.5) * 0.5;
    });
    api.nodes.forEach((node, i) => {
        node.scale.setScalar(1 + Math.sin(t * 2 + i * 0.8) * 0.16);
    });
    api.orbits.forEach((ring, i) => {
        ring.rotation.z = t * 0.1 * (i % 2 ? -1 : 1);
    });

    const version = `v${(4 + localP * 0.8).toFixed(1)}`;
    const versionEl = $('#kg-version');
    if (versionEl && version !== state.lastVersion) {
        versionEl.textContent = version;
        state.lastVersion = version;
    }
    const fill = $('#kg-version-fill');
    if (fill) fill.style.width = `${(localP * 100).toFixed(1)}%`;
    let milestone = MILESTONES[0];
    MILESTONES.forEach((m) => { if (localP >= m.at - 0.001) milestone = m; });
    const index = MILESTONES.indexOf(milestone);
    if (index !== state.lastMilestone) {
        const sub = $('#kg-milestone');
        if (sub) sub.textContent = milestone.text;
        $$('#kg-milestones li').forEach((li, i) => {
            li.classList.toggle('is-done', i < index);
            li.classList.toggle('is-current', i === index);
        });
        $$('#kg-layer-stack .kg-layer').forEach((li, i) => {
            li.classList.toggle('is-on', i <= index);
        });
        state.lastMilestone = index;
    }
}

/* ──────────────────── scene 5: interactive tower ─────────────────── */

function buildTower() {
    const group = new THREE.Group();
    const pickMeshes = [];
    const floors = [];

    const core = new THREE.Mesh(
        new THREE.CylinderGeometry(1.05, 1.05, 7.5, 48, 1, true),
        setBase(new THREE.MeshPhysicalMaterial({
            color: 0x8fd8ff, metalness: 0.1, roughness: 0.06, transparent: true,
            opacity: 0.19, transmission: 0.55, thickness: 0.6, side: THREE.DoubleSide,
            emissive: 0x1c5d92, emissiveIntensity: 0.3,
        })),
    );
    core.material.userData.alwaysTransparent = true;
    group.add(core);

    const cap = new THREE.Mesh(
        new THREE.CylinderGeometry(1.15, 1.15, 0.12, 48),
        setBase(new THREE.MeshStandardMaterial({ color: 0x1e3a63, metalness: 0.8, roughness: 0.25, emissive: 0x1b6099, emissiveIntensity: 0.6 })),
    );
    cap.position.y = 3.85;
    group.add(cap);
    const base = cap.clone();
    base.position.y = -3.85;
    group.add(base);

    FEATURES.forEach(([name, copy], i) => {
        const y = -3.25 + i * 0.5;
        const floorGroup = new THREE.Group();
        floorGroup.position.y = y;
        floorGroup.userData.index = i;

        const slabMat = setBase(new THREE.MeshPhysicalMaterial({
            color: 0x1b3960, metalness: 0.45, roughness: 0.28, transparent: true,
            opacity: 0.82, emissive: 0x2a86bb, emissiveIntensity: 0.35,
        }));
        const slab = new THREE.Mesh(new RoundedBoxGeometry(3.5, 0.12, 3.5, 3, 0.05), slabMat);
        floorGroup.add(slab);
        addEdges(slab, 0x7fe2ff, 0.42);

        const stripMat = setBase(new THREE.MeshBasicMaterial({
            color: 0x8be9ff, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false,
        }));
        const strip = new THREE.Mesh(new THREE.BoxGeometry(3.25, 0.035, 0.06), stripMat);
        strip.position.set(0, 0.02, 1.77);
        floorGroup.add(strip);

        const label = textSprite(`${String(i + 1).padStart(2, '0')}  ${name.toUpperCase()}`, {
            width: 2.3, height: 0.23, size: 40, color: '#cfe9ff',
        });
        label.position.set(0, 0.12, 1.85);
        label.material.opacity = 0.68;
        label.material.userData.baseOpacity = 0.68;
        floorGroup.add(label);

        group.add(floorGroup);
        floors.push({ group: floorGroup, slab, strip, label, y, name, copy });
        pickMeshes.push(slab, strip);
    });

    const halo = new THREE.Mesh(
        new THREE.TorusGeometry(2.55, 0.014, 6, 80),
        setBase(new THREE.MeshBasicMaterial({ color: 0x69e6ff, transparent: true, opacity: 0.36, blending: THREE.AdditiveBlending, depthWrite: false })),
    );
    halo.rotation.x = Math.PI / 2;
    halo.position.y = -3.9;
    group.add(halo);

    applyGroupOpacity(group, sceneWeight(4, state.p));
    return { group, floors, pickMeshes, halo, raycaster: new THREE.Raycaster() };
}

function updateTower(api, localP, t, weight) {
    api.group.rotation.y = (state.reduced ? 0 : t * 0.055) + localP * 0.42;
    api.halo.rotation.z = t * 0.06;
    api.floors.forEach((floor, i) => {
        const hot = i === state.hoverFloor || i === state.focusedFloor;
        const targetSlab = hot ? 2.8 : 0.32 + Math.sin(t * 1.15 + i * 0.5) * 0.07;
        const targetStrip = hot ? 3.6 : 0.85;
        floor.slab.material.emissiveIntensity += (targetSlab - floor.slab.material.emissiveIntensity) * 0.14;
        floor.strip.material.userData.baseOpacity += ((hot ? 1 : 0.72) - floor.strip.material.userData.baseOpacity) * 0.14;
        floor.strip.scale.y += ((hot ? 2.1 : 1) - floor.strip.scale.y) * 0.14;
        floor.label.material.userData.baseOpacity += ((hot ? 1 : 0.58) - floor.label.material.userData.baseOpacity) * 0.14;
    });

    if (weight > 0.55 && state.focusedFloor < 0 && state.pointerX > -1000) {
        api.raycaster.setFromCamera(state.ndc, camera);
        const hits = api.raycaster.intersectObjects(api.pickMeshes, false);
        const next = hits.length ? hits[0].object.parent.userData.index : -1;
        if (next !== state.hoverFloor) setHoverFloor(next);
    } else if (state.hoverFloor !== -1 && weight <= 0.55) {
        setHoverFloor(-1);
    }
}

function setHoverFloor(index) {
    state.hoverFloor = index;
    const tooltip = $('#kg-tooltip');
    $$('#kg-tower-list li').forEach((li, i) => li.classList.toggle('is-active', i === index));
    if (!tooltip) return;
    if (index < 0) {
        tooltip.classList.remove('is-visible');
        tooltip.setAttribute('aria-hidden', 'true');
        return;
    }
    const [name, copy] = FEATURES[index];
    tooltip.innerHTML = `<span>FLOOR ${String(index + 1).padStart(2, '0')} / 14</span><strong>${name}</strong><p>${copy}</p>`;
    tooltip.style.left = `${state.pointerX}px`;
    tooltip.style.top = `${state.pointerY}px`;
    tooltip.classList.add('is-visible');
    tooltip.setAttribute('aria-hidden', 'false');
}

function enterFloor(index) {
    if (index < 0 || state.focusedFloor >= 0) return;
    state.focusedFloor = index;
    setHoverFloor(-1);
    const [name, copy] = FEATURES[index];
    $('#kg-focus-num').textContent = `FLOOR ${String(index + 1).padStart(2, '0')} / 14`;
    $('#kg-focus-title').textContent = name;
    $('#kg-focus-copy').textContent = copy;
    $('#kg-focus').classList.add('is-visible');
    $('#kg-focus').setAttribute('aria-hidden', 'false');

    const y = -3.25 + index * 0.5;
    state.cameraTween = true;
    const finish = () => { state.cameraTween = false; };
    if (gsap) {
        gsap.killTweensOf(camera.position);
        gsap.to(camera.position, {
            x: 0, y, z: 0.75, duration: state.reduced ? 0.01 : 1.15, ease: 'power3.inOut',
            onUpdate: () => camera.lookAt(0, y, -2), onComplete: finish,
        });
    } else {
        camera.position.set(0, y, 0.75);
        camera.lookAt(0, y, -2);
        finish();
    }
}

function exitFloor() {
    if (state.focusedFloor < 0) return;
    state.cameraTween = true;
    state.focusedFloor = -1;
    $('#kg-focus').classList.remove('is-visible');
    $('#kg-focus').setAttribute('aria-hidden', 'true');
    const finish = () => {
        state.cameraTween = false;
        camera.lookAt(0, 0, 0);
    };
    if (gsap) {
        gsap.killTweensOf(camera.position);
        gsap.to(camera.position, {
            x: 0, y: 0, z: 10.5, duration: state.reduced ? 0.01 : 0.9, ease: 'power2.inOut',
            onUpdate: () => camera.lookAt(0, 0, 0), onComplete: finish,
        });
    } else {
        camera.position.set(0, 0, 10.5);
        finish();
    }
}

/* ───────────────────── scroll + DOM plumbing ─────────────────────── */

function maxScroll() {
    return Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
}

function scrollToProgress(p) {
    const target = clamp(p, 0, 1) * maxScroll();
    if (lenis) lenis.scrollTo(target, { duration: state.reduced ? 0 : 1.4 });
    else window.scrollTo({ top: target, behavior: state.reduced ? 'auto' : 'smooth' });
}

function buildDomLists() {
    const dots = $('#kg-progress-dots');
    if (dots) {
        dots.innerHTML = SCENES.map(() => '<li></li>').join('');
    }
    const milestones = $('#kg-milestones');
    if (milestones) {
        milestones.innerHTML = MILESTONES.map((m) => `<li>${m.v} · ${m.text}</li>`).join('');
    }
    const layers = $('#kg-layer-stack');
    if (layers) {
        layers.innerHTML = LAYERS.map((l) => `<div class="kg-layer"><span>${l.name}</span><i></i></div>`).join('');
    }
    const list = $('#kg-tower-list');
    if (list) {
        list.innerHTML = FEATURES.map(([name], i) =>
            `<li data-floor="${i}" tabindex="0" role="button"><span>${String(i + 1).padStart(2, '0')}</span>${name}</li>`,
        ).join('');
        $$('#kg-tower-list li').forEach((li) => {
            const index = Number(li.dataset.floor);
            li.addEventListener('click', () => enterFloor(index));
            li.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); enterFloor(index); }
            });
            li.addEventListener('mouseenter', () => { if (state.p > 0.8) setHoverFloor(index); });
            li.addEventListener('mouseleave', () => { if (state.hoverFloor === index) setHoverFloor(-1); });
        });
    }
    const exit = $('#kg-focus-exit');
    if (exit) exit.addEventListener('click', exitFloor);
}

function setupScroll() {
    const onProgress = (p) => { state.p = clamp(p, 0, 1); };

    if (!state.reduced && window.Lenis) {
        try {
            lenis = new window.Lenis({
                duration: 1.15,
                wheelMultiplier: 0.92,
                touchMultiplier: 1.35,
                smoothWheel: true,
                easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
            });
        } catch (e) {
            lenis = null;
        }
    }

    if (gsap && ScrollTrigger) {
        gsap.registerPlugin(ScrollTrigger);
        if (lenis) {
            lenis.on('scroll', ScrollTrigger.update);
            gsap.ticker.add((time) => lenis.raf(time * 1000));
            gsap.ticker.lagSmoothing(0);
        }
        ScrollTrigger.create({
            trigger: '#kg-scroll-space',
            start: 'top top',
            end: 'bottom bottom',
            onUpdate: (self) => onProgress(self.progress),
            onRefresh: (self) => onProgress(self.progress),
        });
    } else {
        const native = () => onProgress(window.scrollY / maxScroll());
        window.addEventListener('scroll', native, { passive: true });
        native();
        if (lenis) {
            const raf = (time) => { lenis.raf(time); requestAnimationFrame(raf); };
            requestAnimationFrame(raf);
        }
    }

    $$('[data-goto]').forEach((link) => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            const index = Number(link.dataset.goto);
            scrollToProgress((SCENES[index]?.start || 0) + 0.012);
        });
    });
    $$('#kg-progress-dots li').forEach((dot, i) => {
        dot.style.cursor = 'pointer';
        dot.addEventListener('click', () => scrollToProgress(SCENES[i].start + 0.012));
    });
}

function bindPointer() {
    window.addEventListener('pointermove', (e) => {
        state.pointerX = e.clientX;
        state.pointerY = e.clientY;
        state.ndc.x = (e.clientX / window.innerWidth) * 2 - 1;
        state.ndc.y = -(e.clientY / window.innerHeight) * 2 + 1;
        const tooltip = $('#kg-tooltip');
        if (tooltip && state.hoverFloor >= 0) {
            tooltip.style.left = `${e.clientX}px`;
            tooltip.style.top = `${e.clientY}px`;
        }
    }, { passive: true });
    window.addEventListener('pointerdown', (e) => {
        if (state.focusedFloor >= 0 || state.p < 0.8) return;
        if (e.target.closest('a, button, #kg-tower-list, #kg-focus')) return;
        state.ndc.x = (e.clientX / window.innerWidth) * 2 - 1;
        state.ndc.y = -(e.clientY / window.innerHeight) * 2 + 1;
        const api = TOWER;
        if (!api) return;
        api.raycaster.setFromCamera(state.ndc, camera);
        const hits = api.raycaster.intersectObjects(api.pickMeshes, false);
        if (hits.length) enterFloor(hits[0].object.parent.userData.index);
    });
    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') exitFloor();
    });
}

/* ─────────────────────── main / render loop ──────────────────────── */

let HERO = null;
let HIGHWAY = null;
let PORTAL = null;
let EVOLUTION = null;
let TOWER = null;

function updateCamera(weights) {
    if (state.focusedFloor >= 0 || state.cameraTween) {
        if (state.focusedFloor >= 0) {
            camera.lookAt(0, -3.25 + state.focusedFloor * 0.5, -2);
        }
        return;
    }
    const px = PORTAL ? PORTAL.pose.pos : new THREE.Vector3();
    const look = PORTAL ? PORTAL.pose.look : new THREE.Vector3();
    const poses = [
        { pos: [0, 0.35, 9.6], look: [0, 0.3, 0] },
        { pos: [0, 2.75, 8.2], look: [0, 1.45, 0] },
        { pos: [px.x, px.y, px.z], look: [look.x, look.y, look.z] },
        { pos: [0, 0.1, 9.4], look: [0, 0, 0] },
        { pos: [0, 0, 10.5], look: [0, 0, 0] },
    ];
    let cx = 0, cy = 0, cz = 0, lx = 0, ly = 0, lz = 0;
    poses.forEach((pose, i) => {
        const w = weights[i];
        cx += pose.pos[0] * w; cy += pose.pos[1] * w; cz += pose.pos[2] * w;
        lx += pose.look[0] * w; ly += pose.look[1] * w; lz += pose.look[2] * w;
    });
    const sway = state.reduced ? 0 : Math.sin(state.time * 0.32) * 0.045;
    camera.position.set(cx + sway, cy + Math.sin(state.time * 0.41) * 0.025, cz);
    camera.lookAt(lx, ly, lz);
}

function updateDom(weights) {
    const p = state.p;
    const fill = $('#kg-progress-fill');
    if (fill) fill.style.height = `${(p * 100).toFixed(2)}%`;
    const value = $('#kg-progress-value');
    if (value) value.textContent = `${String(Math.round(p * 100)).padStart(2, '0')}%`;

    let active = 0;
    SCENES.forEach((s, i) => { if (p >= s.start - 0.01) active = i; });
    if (active !== state.active) {
        state.active = active;
        $('#kg-chapter-number').textContent = String(active + 1).padStart(2, '0');
        $('#kg-chapter-name').textContent = SCENES[active].name;
        $$('#kg-progress-dots li').forEach((dot, i) => dot.classList.toggle('is-current', i === active));
    }
    $$('[data-overlay]').forEach((overlay, i) => {
        const w = weights[i];
        overlay.style.opacity = w.toFixed(3);
        overlay.classList.toggle('is-active', w > 0.04);
    });
    const cue = $('#kg-scroll-cue');
    if (cue) cue.style.opacity = p > 0.035 ? '0' : '1';

    const track = $('#kg-cards-track');
    if (track) {
        track.style.transform = `translate3d(${(-localProgress(1, p) * state.cardShift).toFixed(2)}px, 0, 0)`;
    }

    const veil = $('#kg-veil');
    if (veil) {
        // Darkest exactly where the portal hands off to the ecosystem.
        const edge = clamp(1 - Math.abs(p - 0.6) / 0.035, 0, 1);
        veil.style.opacity = (edge * 0.94).toFixed(3);
    }
}

function measure() {
    const track = $('#kg-cards-track');
    if (track) state.cardShift = Math.max(1, track.scrollWidth - window.innerWidth);
}

function frame(clock) {
    requestAnimationFrame(() => frame(clock));
    state.time = clock.getElapsedTime();
    const p = state.p;
    const weights = SCENES.map((_, i) => sceneWeight(i, p));

    updateDom(weights);
    updateCamera(weights);

    if (HERO) updateHero(HERO, localProgress(0, p), state.time);
    if (HIGHWAY) updateHighway(HIGHWAY, localProgress(1, p), state.time);
    if (PORTAL) updatePortal(PORTAL, localProgress(2, p), state.time);
    if (EVOLUTION) updateEvolution(EVOLUTION, localProgress(3, p), state.time, weights[3]);
    if (TOWER) updateTower(TOWER, localProgress(4, p), state.time, weights[4]);

    if (HERO) applyGroupOpacity(HERO.group, weights[0]);
    if (HIGHWAY) applyGroupOpacity(HIGHWAY.group, weights[1]);
    if (PORTAL) applyGroupOpacity(PORTAL.group, weights[2]);
    if (TOWER) applyGroupOpacity(TOWER.group, weights[4]);

    renderer.render(scene, camera);
}

function main() {
    buildDomLists();
    setupScroll();
    bindPointer();
    measure();

    const canvas = $('#kg-canvas');
    try {
        renderer = new THREE.WebGLRenderer({
            canvas, antialias: true, alpha: true, powerPreference: 'high-performance',
        });
    } catch (err) {
        document.body.classList.add('kg-no-webgl', 'kg-ready', 'kg-loading');
        window.setTimeout(() => document.body.classList.remove('kg-loading'), 120);
        // Scroll, cards, tooltip list and copy still work without WebGL.
        const clock = new THREE.Clock();
        const fallbackFrame = () => {
            requestAnimationFrame(fallbackFrame);
            state.time = clock.getElapsedTime();
            updateDom(SCENES.map((_, i) => sceneWeight(i, state.p)));
            const version = `v${(4 + localProgress(3, state.p) * 0.8).toFixed(1)}`;
            const el = $('#kg-version');
            if (el) el.textContent = version;
        };
        fallbackFrame();
        return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.1, 200);
    camera.position.set(0, 0.35, 9.6);

    scene.add(new THREE.AmbientLight(0x9dbdff, 1.1));
    const hemi = new THREE.HemisphereLight(0xa8d8ff, 0x0c1428, 1.25);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffffff, 2.1);
    key.position.set(4, 7, 8);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x7a9cff, 1.3);
    rim.position.set(-6, 2, -4);
    scene.add(rim);

    HERO = buildHero();
    HIGHWAY = buildHighway();
    PORTAL = buildPortal();
    EVOLUTION = buildEvolution();
    TOWER = buildTower();
    [HERO.group, HIGHWAY.group, PORTAL.group, EVOLUTION.group, TOWER.group].forEach((g) => scene.add(g));

    window.addEventListener('resize', () => {
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(window.innerWidth, window.innerHeight);
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        measure();
        if (ScrollTrigger) ScrollTrigger.refresh();
    });

    document.body.classList.remove('kg-loading');
    document.body.classList.add('kg-ready');
    frame(new THREE.Clock());
}

main();
