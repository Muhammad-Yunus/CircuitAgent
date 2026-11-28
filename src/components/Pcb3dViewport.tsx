import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { PcbFootprintInstance, PcbProject, SolderMaskColor } from '../types/pcb.ts';

interface Pcb3dViewportProps {
  project: PcbProject;
  theme: 'light' | 'dark';
}

const MASK_HEX: Record<SolderMaskColor, number> = {
  midnight: 0x16233d,
  sage: 0x2f5a4f,
  lavender: 0x45416e,
  obsidian: 0x1c2029,
  ivory: 0xd8d4ca,
};

export function Pcb3dViewport({ project, theme }: Pcb3dViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [explodeFactor, setExplodeFactor] = useState(0);
  const [cameraPreset, setCameraPreset] = useState<'iso' | 'top' | 'edge' | 'stack'>('iso');
  const [dockCollapsed, setDockCollapsed] = useState(false);

  const explodeTargetRef = useRef(0);
  const cameraPresetRef = useRef<'iso' | 'top' | 'edge' | 'stack'>('iso');
  const requestRenderRef = useRef<() => void>(() => {});
  const cameraTransitionActiveRef = useRef(false);

  useEffect(() => {
    explodeTargetRef.current = explodeFactor;
    requestRenderRef.current();
  }, [explodeFactor]);

  const selectPreset = (preset: 'iso' | 'top' | 'edge' | 'stack') => {
    setCameraPreset(preset);
    cameraPresetRef.current = preset;
    if (preset === 'stack') {
      setExplodeFactor(1);
      explodeTargetRef.current = 1;
    } else if (explodeFactor === 1 && preset !== 'edge') {
      setExplodeFactor(0);
      explodeTargetRef.current = 0;
    }
    cameraTransitionActiveRef.current = true;
    requestRenderRef.current();
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      const probeCanvas = document.createElement('canvas');
      const gl = probeCanvas.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = container.clientWidth || 960;
    const height = container.clientHeight || 560;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const bgColor = theme === 'dark' ? 0x0b101b : 0xeff2f9;
    scene.background = new THREE.Color(bgColor);
    scene.fog = new THREE.FogExp2(bgColor, 0.0022);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTexture = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;
    pmremGenerator.dispose();

    const boardW = project.edgeCuts.widthMm;
    const boardH = project.edgeCuts.heightMm;
    const maxDim = Math.max(boardW, boardH);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.5, 1200);
    camera.position.set(maxDim * 0.72, maxDim * 0.65, maxDim * 0.85);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.target.set(0, 0, 0);
    controls.minDistance = 20;
    controls.maxDistance = maxDim * 3.5;

    // 3-Point Studio Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.75);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4e6, 1.85);
    keyLight.position.set(maxDim * 0.7, maxDim * 1.1, maxDim * 0.6);
    keyLight.castShadow = !isSoftwareGl;
    if (keyLight.castShadow) {
      keyLight.shadow.mapSize.set(1024, 1024);
      const d = maxDim * 0.75;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = d;
      keyLight.shadow.camera.bottom = -d;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.8);
    rimLight.position.set(-maxDim * 0.8, maxDim * 0.4, -maxDim * 0.6);
    scene.add(rimLight);

    // Materials library (varied roughness & metalness >= 0.25 delta between adjacent parts)
    const maskHex = MASK_HEX[project.edgeCuts.solderMask] ?? MASK_HEX.midnight;
    const maskMaterial = new THREE.MeshStandardMaterial({
      color: maskHex,
      roughness: 0.62,
      metalness: 0.06,
    });
    const fr4Material = new THREE.MeshStandardMaterial({
      color: 0xa89b6e,
      roughness: 0.78,
      metalness: 0.02,
      transparent: true,
      opacity: 0.88,
    });
    const goldMaterial = new THREE.MeshStandardMaterial({
      color: 0xe6c367,
      roughness: 0.18,
      metalness: 0.94,
    });
    const steelMaterial = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.24,
      metalness: 0.9,
    });
    const epoxyMaterial = new THREE.MeshStandardMaterial({
      color: 0x1e222b,
      roughness: 0.55,
      metalness: 0.05,
    });
    const ceramicMaterial = new THREE.MeshStandardMaterial({
      color: 0xb88b61,
      roughness: 0.45,
      metalness: 0.08,
    });
    const darkPlasticMaterial = new THREE.MeshStandardMaterial({
      color: 0x262c3a,
      roughness: 0.7,
      metalness: 0.04,
    });
    const silkMaterial = new THREE.MeshStandardMaterial({
      color: project.edgeCuts.solderMask === 'ivory' ? 0x1e293b : 0xf1f5f9,
      roughness: 0.8,
      metalness: 0.0,
    });

    const boardThickness = project.edgeCuts.thicknessMm || 1.6;
    const disposables: { dispose: () => void }[] = [
      maskMaterial,
      fr4Material,
      goldMaterial,
      steelMaterial,
      epoxyMaterial,
      ceramicMaterial,
      darkPlasticMaterial,
      silkMaterial,
    ];

    // Helper to create rounded board shape centered at origin
    const createBoardShape = (w: number, h: number, r: number) => {
      const shape = new THREE.Shape();
      const hw = w / 2;
      const hh = h / 2;
      const rad = Math.min(r, hw * 0.4, hh * 0.4);
      shape.moveTo(-hw + rad, -hh);
      shape.lineTo(hw - rad, -hh);
      shape.quadraticCurveTo(hw, -hh, hw, -hh + rad);
      shape.lineTo(hw, hh - rad);
      shape.quadraticCurveTo(hw, hh, hw - rad, hh);
      shape.lineTo(-hw + rad, hh);
      shape.quadraticCurveTo(-hw, hh, -hw, hh - rad);
      shape.lineTo(-hw, -hh + rad);
      shape.quadraticCurveTo(-hw, -hh, -hw + rad, -hh);
      return shape;
    };

    const boardShape = createBoardShape(boardW, boardH, project.edgeCuts.cornerRadiusMm);
    const boardGroup = new THREE.Group();
    scene.add(boardGroup);

    // Ground contact shadow plane
    const deskPlaneGeo = new THREE.PlaneGeometry(maxDim * 4, maxDim * 4);
    const deskPlaneMat = new THREE.MeshStandardMaterial({
      color: theme === 'dark' ? 0x090d17 : 0xe3e7f3,
      roughness: 0.92,
      metalness: 0.02,
    });
    const deskMesh = new THREE.Mesh(deskPlaneGeo, deskPlaneMat);
    deskMesh.rotation.x = -Math.PI / 2;
    deskMesh.position.y = -boardThickness / 2 - 0.1;
    deskMesh.receiveShadow = true;
    scene.add(deskMesh);
    disposables.push(deskPlaneGeo, deskPlaneMat);

    // Layer Stack Groups (animated smoothly for Exploded Stack-Up view)
    const stackLayers: { group: THREE.Group; baseOffset: number; explodeOffset: number }[] = [];

    // 1. Core FR4 Substrate
    const coreGroup = new THREE.Group();
    const coreGeo = new THREE.ExtrudeGeometry(boardShape, {
      depth: boardThickness * 0.72,
      bevelEnabled: false,
    });
    coreGeo.rotateX(-Math.PI / 2);
    coreGeo.center();
    const coreMesh = new THREE.Mesh(coreGeo, fr4Material);
    coreMesh.castShadow = true;
    coreMesh.receiveShadow = true;
    coreGroup.add(coreMesh);
    boardGroup.add(coreGroup);
    stackLayers.push({ group: coreGroup, baseOffset: 0, explodeOffset: 0 });
    disposables.push(coreGeo);

    // 2. Internal Copper Stack-up Planes (for 4L/6L/8L)
    const internalCount = Math.max(0, project.edgeCuts.layers - 2);
    const innerColors = [0x3d8b7d, 0x6f538c, 0x456b9c, 0x8f7443];
    for (let i = 0; i < internalCount; i++) {
      const innerGroup = new THREE.Group();
      const innerGeo = new THREE.BoxGeometry(boardW - 1.2, 0.08, boardH - 1.2);
      const innerMat = new THREE.MeshStandardMaterial({
        color: innerColors[i % innerColors.length],
        roughness: 0.35,
        metalness: 0.65,
        transparent: true,
        opacity: 0.85,
      });
      const innerMesh = new THREE.Mesh(innerGeo, innerMat);
      innerGroup.add(innerMesh);
      boardGroup.add(innerGroup);
      const frac = (i + 1) / (internalCount + 1) - 0.5;
      stackLayers.push({
        group: innerGroup,
        baseOffset: frac * boardThickness * 0.6,
        explodeOffset: (internalCount / 2 - i) * 7.5,
      });
      disposables.push(innerGeo, innerMat);
    }

    // 3. Bottom Copper & Mask Layer
    const bottomGroup = new THREE.Group();
    const bottomGeo = new THREE.BoxGeometry(boardW, 0.14, boardH);
    const bottomMesh = new THREE.Mesh(bottomGeo, maskMaterial);
    bottomGroup.add(bottomMesh);
    boardGroup.add(bottomGroup);
    stackLayers.push({
      group: bottomGroup,
      baseOffset: -boardThickness / 2 + 0.07,
      explodeOffset: -16,
    });
    disposables.push(bottomGeo);

    // 4. Top Copper & Solder Mask Layer + Traces + Mounting Rings + Components
    const topGroup = new THREE.Group();
    const topMaskGeo = new THREE.ExtrudeGeometry(boardShape, {
      depth: 0.16,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2,
    });
    topMaskGeo.rotateX(-Math.PI / 2);
    topMaskGeo.center();
    const topMaskMesh = new THREE.Mesh(topMaskGeo, maskMaterial);
    topMaskMesh.receiveShadow = true;
    topGroup.add(topMaskMesh);
    disposables.push(topMaskGeo);

    // Mounting Hole Gold Annular Rings
    for (const hole of project.edgeCuts.mountingHoles) {
      const ringGeo = new THREE.RingGeometry(hole.drillMm / 2, hole.padMm / 2, 24);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMesh = new THREE.Mesh(ringGeo, goldMaterial);
      ringMesh.position.set(hole.x - boardW / 2, 0.12, hole.y - boardH / 2);
      topGroup.add(ringMesh);
      disposables.push(ringGeo);
    }

    // Routed Copper Traces on Top Layer (metallic relief)
    const fCuColorMat = new THREE.MeshStandardMaterial({
      color: 0xd99b66,
      roughness: 0.28,
      metalness: 0.85,
    });
    const bCuColorMat = new THREE.MeshStandardMaterial({
      color: 0x6c92d8,
      roughness: 0.28,
      metalness: 0.85,
    });
    disposables.push(fCuColorMat, bCuColorMat);

    for (const trace of project.traces.slice(0, 160)) {
      const targetGroup = trace.layer === 'B.Cu' ? bottomGroup : topGroup;
      const mat = trace.layer === 'B.Cu' ? bCuColorMat : fCuColorMat;
      const yPos = trace.layer === 'B.Cu' ? -0.09 : 0.11;

      for (let i = 0; i < trace.points.length - 1; i++) {
        const p1 = trace.points[i];
        const p2 = trace.points[i + 1];
        const dx = p2.x - p1.x;
        const dz = p2.y - p1.y;
        const len = Math.hypot(dx, dz);
        if (len < 0.05) continue;

        const segGeo = new THREE.BoxGeometry(len, 0.04, Math.max(0.22, trace.widthMm));
        const segMesh = new THREE.Mesh(segGeo, mat);
        segMesh.position.set(
          (p1.x + p2.x) / 2 - boardW / 2,
          yPos,
          (p1.y + p2.y) / 2 - boardH / 2
        );
        segMesh.rotation.y = -Math.atan2(dz, dx);
        targetGroup.add(segMesh);
        disposables.push(segGeo);
      }
    }

    // Composite 3D Components Group
    const componentsGroup = new THREE.Group();
    const build3DComponent = (fp: PcbFootprintInstance) => {
      const g = new THREE.Group();
      const cx = fp.x - boardW / 2;
      const cz = fp.y - boardH / 2;
      g.position.set(cx, 0.1, cz);
      g.rotation.y = (-fp.rotation * Math.PI) / 180;

      // Render ENIG Gold Pads
      for (const pad of fp.pads.slice(0, 32)) {
        const padGeo = new THREE.BoxGeometry(pad.width, 0.06, pad.height);
        const padMesh = new THREE.Mesh(padGeo, goldMaterial);
        padMesh.position.set(pad.x, 0.03, pad.y);
        g.add(padMesh);
        disposables.push(padGeo);
      }

      if (fp.packageType === 'module') {
        // Multi-part SoM: sub-PCB + metallic RF/SoC shield + connector rails
        const subGeo = new THREE.BoxGeometry(fp.widthMm * 0.92, 0.9, fp.heightMm * 0.92);
        const subMesh = new THREE.Mesh(subGeo, epoxyMaterial);
        subMesh.position.y = 0.7;
        subMesh.castShadow = true;
        g.add(subMesh);

        const shieldGeo = new THREE.BoxGeometry(fp.widthMm * 0.65, 1.4, fp.heightMm * 0.65);
        const shieldMesh = new THREE.Mesh(shieldGeo, steelMaterial);
        shieldMesh.position.y = 1.6;
        shieldMesh.castShadow = true;
        g.add(shieldMesh);

        const icCapGeo = new THREE.BoxGeometry(fp.widthMm * 0.35, 0.3, fp.heightMm * 0.35);
        const icCapMesh = new THREE.Mesh(icCapGeo, darkPlasticMaterial);
        icCapMesh.position.y = 2.4;
        g.add(icCapMesh);
        disposables.push(subGeo, shieldGeo, icCapGeo);
      } else if (fp.packageType === 'connector') {
        const lower = (fp.footprintName + fp.value).toLowerCase();
        if (lower.includes('sma')) {
          // Brass SMA RF edge connector (base flange + hex collar + threaded barrel + center pin)
          const baseGeo = new THREE.BoxGeometry(6.2, 5.4, 2.2);
          const baseMesh = new THREE.Mesh(baseGeo, goldMaterial);
          baseMesh.position.set(0, 2.7, 0);
          baseMesh.castShadow = true;
          g.add(baseMesh);

          const barrelGeo = new THREE.CylinderGeometry(2.8, 2.8, 7.5, 16);
          barrelGeo.rotateX(Math.PI / 2);
          const barrelMesh = new THREE.Mesh(barrelGeo, goldMaterial);
          barrelMesh.position.set(0, 2.8, 4.2);
          barrelMesh.castShadow = true;
          g.add(barrelMesh);

          const dielecGeo = new THREE.CylinderGeometry(1.8, 1.8, 7.6, 12);
          dielecGeo.rotateX(Math.PI / 2);
          const dielecMesh = new THREE.Mesh(dielecGeo, silkMaterial);
          dielecMesh.position.set(0, 2.8, 4.2);
          g.add(dielecMesh);
          disposables.push(baseGeo, barrelGeo, dielecGeo);
        } else if (lower.includes('header') || lower.includes('2x')) {
          // Pin Header shroud + gold pins
          const shroudGeo = new THREE.BoxGeometry(fp.widthMm * 0.94, 2.4, fp.heightMm * 0.9);
          const shroudMesh = new THREE.Mesh(shroudGeo, darkPlasticMaterial);
          shroudMesh.position.y = 1.25;
          shroudMesh.castShadow = true;
          g.add(shroudMesh);
          disposables.push(shroudGeo);

          for (const pad of fp.pads.slice(0, 20)) {
            const pinGeo = new THREE.BoxGeometry(0.64, 7.2, 0.64);
            const pinMesh = new THREE.Mesh(pinGeo, goldMaterial);
            pinMesh.position.set(pad.x, 3.6, pad.y);
            pinMesh.castShadow = true;
            g.add(pinMesh);
            disposables.push(pinGeo);
          }
        } else {
          // RJ45 / USB-C metallic shielded shell + internal housing
          const housingGeo = new THREE.BoxGeometry(fp.widthMm * 0.9, fp.bodyHeightMm, fp.heightMm * 0.9);
          const housingMesh = new THREE.Mesh(housingGeo, steelMaterial);
          housingMesh.position.y = fp.bodyHeightMm / 2 + 0.05;
          housingMesh.castShadow = true;
          g.add(housingMesh);

          const portVoidGeo = new THREE.BoxGeometry(
            fp.widthMm * 0.66,
            fp.bodyHeightMm * 0.56,
            fp.heightMm * 0.25
          );
          const portVoidMesh = new THREE.Mesh(portVoidGeo, darkPlasticMaterial);
          portVoidMesh.position.set(0, fp.bodyHeightMm * 0.52, fp.heightMm * 0.38);
          g.add(portVoidMesh);
          disposables.push(housingGeo, portVoidGeo);
        }
      } else if (fp.packageType === 'passive' || fp.packageType === 'diode') {
        const bodyGeo = new THREE.BoxGeometry(fp.widthMm * 0.56, fp.bodyHeightMm, fp.heightMm * 0.72);
        const bodyMesh = new THREE.Mesh(
          bodyGeo,
          fp.packageType === 'diode' ? epoxyMaterial : ceramicMaterial
        );
        bodyMesh.position.y = fp.bodyHeightMm / 2 + 0.04;
        bodyMesh.castShadow = true;
        g.add(bodyMesh);

        const capGeo = new THREE.BoxGeometry(fp.widthMm * 0.2, fp.bodyHeightMm * 1.02, fp.heightMm * 0.76);
        const capL = new THREE.Mesh(capGeo, steelMaterial);
        capL.position.set(-fp.widthMm * 0.34, fp.bodyHeightMm / 2 + 0.04, 0);
        const capR = new THREE.Mesh(capGeo, steelMaterial);
        capR.position.set(fp.widthMm * 0.34, fp.bodyHeightMm / 2 + 0.04, 0);
        g.add(capL, capR);
        disposables.push(bodyGeo, capGeo);
      } else {
        // IC / Crystal (epoxy package + bevel cap + pin-1 marker)
        const icGeo = new THREE.BoxGeometry(fp.widthMm * 0.82, fp.bodyHeightMm, fp.heightMm * 0.82);
        const icMesh = new THREE.Mesh(
          icGeo,
          fp.packageType === 'crystal' ? steelMaterial : epoxyMaterial
        );
        icMesh.position.y = fp.bodyHeightMm / 2 + 0.06;
        icMesh.castShadow = true;
        g.add(icMesh);

        const dotGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.05, 12);
        const dotMesh = new THREE.Mesh(dotGeo, silkMaterial);
        dotMesh.position.set(-fp.widthMm * 0.25, fp.bodyHeightMm + 0.07, -fp.heightMm * 0.25);
        g.add(dotMesh);
        disposables.push(icGeo, dotGeo);
      }

      return g;
    };

    for (const fp of project.footprints) {
      if (!fp.placed) continue;
      componentsGroup.add(build3DComponent(fp));
    }

    topGroup.add(componentsGroup);
    boardGroup.add(topGroup);
    stackLayers.push({
      group: topGroup,
      baseOffset: boardThickness / 2 - 0.06,
      explodeOffset: 16,
    });

    // Animation & On-Demand Render Coordinator (supports Software WebGL fenceSync)
    let frameId = 0;
    let disposed = false;
    let renderBusy = false;
    let renderDirty = false;
    let currentExplode = 0;
    const clock = new THREE.Clock();
    const targetCamPos = new THREE.Vector3();

    const getPresetCamPos = (preset: 'iso' | 'top' | 'edge' | 'stack') => {
      switch (preset) {
        case 'top':
          return targetCamPos.set(0.01, maxDim * 1.15, 0.01);
        case 'edge':
          return targetCamPos.set(0, maxDim * 0.14, maxDim * 1.05);
        case 'stack':
          return targetCamPos.set(maxDim * 0.85, maxDim * 0.65, maxDim * 0.85);
        default:
          return targetCamPos.set(maxDim * 0.68, maxDim * 0.58, maxDim * 0.82);
      }
    };

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const delta = Math.min(clock.getDelta(), 0.08);

        // Smooth explode interpolation
        const targetExp = explodeTargetRef.current;
        if (Math.abs(currentExplode - targetExp) > 0.002) {
          currentExplode = THREE.MathUtils.damp(currentExplode, targetExp, 7.5, delta);
          for (const item of stackLayers) {
            item.group.position.y =
              item.baseOffset + item.explodeOffset * currentExplode;
          }
          renderDirty = true;
        } else {
          currentExplode = targetExp;
          for (const item of stackLayers) {
            item.group.position.y =
              item.baseOffset + item.explodeOffset * currentExplode;
          }
        }

        // Smooth camera preset transition
        if (cameraTransitionActiveRef.current) {
          const desired = getPresetCamPos(cameraPresetRef.current);
          camera.position.lerp(desired, 1 - Math.exp(-6 * delta));
          controls.target.lerp(new THREE.Vector3(0, 0, 0), 1 - Math.exp(-6 * delta));
          if (camera.position.distanceTo(desired) < 0.35) {
            camera.position.copy(desired);
            cameraTransitionActiveRef.current = false;
          } else {
            renderDirty = true;
          }
        }

        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty && !disposed) requestRender();
        };

        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    requestRenderRef.current = requestRender;

    const handleControlStart = () => {
      cameraTransitionActiveRef.current = false;
    };
    controls.addEventListener('change', requestRender);
    controls.addEventListener('start', handleControlStart);

    const handleResize = () => {
      if (!container || disposed) return;
      const w = container.clientWidth || 960;
      const h = container.clientHeight || 560;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener('resize', handleResize);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', handleResize);
      controls.removeEventListener('change', requestRender);
      controls.removeEventListener('start', handleControlStart);
      controls.dispose();
      envTexture.dispose();
      for (const d of disposables) d.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [project, theme]);

  return (
    <div className="relative h-full w-full overflow-hidden">
      {/* Dedicated WebGL Mount Ref (unobstructed center) */}
      <div ref={mountRef} className="w-full h-full" />

      {/* Minimal Top-Left Spec Readout */}
      <div className="pointer-events-none absolute top-4 left-4 px-3.5 py-2 rounded-lg border border-[#e2e6f2] dark:border-[#232e46] bg-white/95 dark:bg-[#131a2a]/95 text-xs">
        <div className="font-display font-semibold">{project.name}</div>
        <div className="font-mono text-[11px] text-[#535c75] dark:text-[#a7b3cf] tabular-nums mt-0.5">
          {project.edgeCuts.widthMm} × {project.edgeCuts.heightMm} mm · {project.edgeCuts.layers}{' '}
          copper layers · {project.metrics.footprintCount} parts
        </div>
      </div>

      {/* Collapsible Bottom Control Dock (Zero Viewport Occlusion) */}
      <div className="absolute bottom-5 left-1/2 -translate-x-1/2 max-w-[94vw] flex flex-col items-center">
        <button
          type="button"
          onClick={() => setDockCollapsed((c) => !c)}
          className="mb-1.5 flex items-center gap-1.5 px-3 py-1 rounded-md border border-[#e2e6f2] dark:border-[#232e46] bg-white dark:bg-[#131a2a] text-[11px] font-medium text-[#535c75] dark:text-[#a7b3cf] shadow-xs"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              <span>Show 3D Controls</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              <span>Hide Controls</span>
            </>
          )}
        </button>

        {!dockCollapsed && (
          <div className="flex flex-wrap items-center gap-4 px-4 py-2.5 rounded-xl border border-[#e2e6f2] dark:border-[#232e46] bg-white dark:bg-[#131a2a] shadow-md text-xs">
            {/* Camera Presets */}
            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#eff2f9] dark:bg-[#1a2337]">
              {(
                [
                  ['iso', 'Isometric'],
                  ['top', 'Top View'],
                  ['edge', 'Edge Profile'],
                  ['stack', 'Exploded Stack-Up'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => selectPreset(id)}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                    cameraPreset === id
                      ? 'bg-white dark:bg-[#131a2a] text-[#1a2033] dark:text-white shadow-xs'
                      : 'text-[#535c75] dark:text-[#a7b3cf]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Stack-Up Explode Slider */}
            <div className="flex items-center gap-2.5">
              <span className="text-[#535c75] dark:text-[#a7b3cf] whitespace-nowrap">
                Layer Separation
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={explodeFactor}
                onChange={(e) => setExplodeFactor(Number(e.target.value))}
                className="w-28 accent-[#5c76e0] dark:accent-[#8ea5ff]"
              />
              <span className="font-mono text-[11px] tabular-nums w-9 text-right">
                {Math.round(explodeFactor * 100)}%
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
