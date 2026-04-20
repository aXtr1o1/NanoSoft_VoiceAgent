"use client";

import { useRef, useMemo } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";

interface WaveformProps {
  isActive: boolean;
  isSpeaking: boolean;
  audioLevel?: number;
}

function WaveBars({ isActive, isSpeaking, audioLevel = 0 }: WaveformProps) {
  const groupRef = useRef<THREE.Group>(null);
  const barsRef = useRef<THREE.Mesh[]>([]);
  const timeRef = useRef(0);
  const BAR_COUNT = 64;

  const bars = useMemo(() => Array.from({ length: BAR_COUNT }, (_, i) => i), []);

  useFrame((_, delta) => {
    timeRef.current += delta;
    const t = timeRef.current;

    barsRef.current.forEach((bar, i) => {
      if (!bar) return;
      const n = i / BAR_COUNT;
      let targetHeight = 0.04;

      if (isActive || isSpeaking) {
        const w1 = Math.sin(t * 3 + n * Math.PI * 4) * 0.5 + 0.5;
        const w2 = Math.sin(t * 5.5 + n * Math.PI * 6 + 1.2) * 0.5 + 0.5;
        const w3 = Math.sin(t * 2 + n * Math.PI * 2 + 2.4) * 0.5 + 0.5;
        const combined = w1 * 0.5 + w2 * 0.3 + w3 * 0.2;
        const baseAmp = isSpeaking ? 0.8 : 0.4;
        targetHeight = combined * (baseAmp + audioLevel * 0.6) + 0.04;
        targetHeight *= 0.3 + Math.sin(n * Math.PI) * 0.7;
      }

      bar.scale.y += (targetHeight - bar.scale.y) * 0.15;
      bar.position.y = bar.scale.y * 0.5;

      const mat = bar.material as THREE.MeshBasicMaterial;
      const intensity = bar.scale.y / 1.5;
      if (isSpeaking) {
        mat.color.setHex(0xbf00ff);
        mat.opacity = 0.4 + intensity * 0.6;
      } else if (isActive) {
        mat.color.setHex(0x00f5ff);
        mat.opacity = 0.3 + intensity * 0.7;
      } else {
        mat.color.setHex(0x00f5ff);
        mat.opacity = 0.15 + Math.sin(t * 0.5 + i * 0.1) * 0.05;
      }
    });

    if (groupRef.current) groupRef.current.rotation.y = Math.sin(t * 0.3) * 0.1;
  });

  return (
    <group ref={groupRef}>
      {bars.map((_, i) => {
        const angle = (i / BAR_COUNT) * Math.PI * 2;
        const r = 2.2;
        return (
          <mesh
            key={i}
            position={[Math.cos(angle) * r, 0.02, Math.sin(angle) * r]}
            rotation={[0, -angle + Math.PI / 2, 0]}
            ref={(el: THREE.Mesh | null) => { if (el) barsRef.current[i] = el; }}
          >
            <boxGeometry args={[0.06, 1, 0.06]} />
            <meshBasicMaterial color="#00f5ff" transparent opacity={0.2} />
          </mesh>
        );
      })}
    </group>
  );
}

function RingOrbit({ isActive, isSpeaking }: { isActive: boolean; isSpeaking: boolean }) {
  const r1 = useRef<THREE.Mesh>(null);
  const r2 = useRef<THREE.Mesh>(null);
  const r3 = useRef<THREE.Mesh>(null);
  const t = useRef(0);

  useFrame((_, delta) => {
    t.current += delta;
    const tt = t.current;
    if (r1.current) { r1.current.rotation.z = tt * 0.8; r1.current.rotation.x = Math.sin(tt * 0.3) * 0.3; }
    if (r2.current) { r2.current.rotation.z = -tt * 0.5; r2.current.rotation.y = tt * 0.4; }
    if (r3.current) { r3.current.rotation.x = tt * 0.6; r3.current.rotation.z = -tt * 0.3; }
  });

  const c = isSpeaking ? "#bf00ff" : "#00f5ff";
  const o = isActive || isSpeaking ? 0.6 : 0.2;

  return (
    <group>
      <mesh ref={r1}><torusGeometry args={[2.8, 0.008, 8, 120]} /><meshBasicMaterial color={c} transparent opacity={o} /></mesh>
      <mesh ref={r2}><torusGeometry args={[3.2, 0.005, 8, 120]} /><meshBasicMaterial color={c} transparent opacity={o * 0.6} /></mesh>
      <mesh ref={r3}><torusGeometry args={[3.6, 0.004, 8, 120]} /><meshBasicMaterial color={c} transparent opacity={o * 0.4} /></mesh>
    </group>
  );
}

function CenterSphere({ isActive, isSpeaking }: { isActive: boolean; isSpeaking: boolean }) {
  const mesh = useRef<THREE.Mesh>(null);
  const core = useRef<THREE.Mesh>(null);
  const t = useRef(0);

  useFrame((_, delta) => {
    t.current += delta;
    const tt = t.current;
    if (mesh.current) {
      mesh.current.rotation.y = tt * 0.5;
      mesh.current.rotation.x = tt * 0.3;
      const pulse = isActive || isSpeaking ? 1 + Math.sin(tt * (isSpeaking ? 4 : 2)) * 0.08 : 1 + Math.sin(tt * 0.8) * 0.02;
      mesh.current.scale.setScalar(pulse);
    }
    if (core.current) core.current.rotation.y = -t.current * 0.7;
  });

  return (
    <group>
      <mesh ref={mesh}>
        <icosahedronGeometry args={[0.85, 1]} />
        <meshBasicMaterial color={isSpeaking ? "#bf00ff" : "#00f5ff"} wireframe transparent opacity={isActive || isSpeaking ? 0.6 : 0.2} />
      </mesh>
      <mesh ref={core}>
        <sphereGeometry args={[0.5, 32, 32]} />
        <meshBasicMaterial color={isSpeaking ? "#bf00ff" : "#00f5ff"} transparent opacity={isActive || isSpeaking ? 0.15 : 0.05} />
      </mesh>
      <mesh>
        <sphereGeometry args={[0.15, 16, 16]} />
        <meshBasicMaterial color={isSpeaking ? "#ff00ff" : "#ffffff"} transparent opacity={isActive || isSpeaking ? 0.9 : 0.3} />
      </mesh>
    </group>
  );
}

function Particles({ isActive, isSpeaking }: { isActive: boolean; isSpeaking: boolean }) {
  const pts = useRef<THREE.Points>(null);
  const t = useRef(0);

  const geo = useMemo(() => {
    // Deterministic pseudo-random so rendering stays pure/idempotent.
    const rand01 = (seed: number) => {
      const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
      return x - Math.floor(x);
    };
    const count = 120;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const r = 1.5 + rand01(i + 1) * 3;
      const theta = rand01(i + 11) * Math.PI * 2;
      const phi = Math.acos(2 * rand01(i + 111) - 1);
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      pos[i * 3 + 2] = r * Math.cos(phi);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    return g;
  }, []);

  useFrame((_, delta) => {
    t.current += delta;
    if (pts.current) {
      pts.current.rotation.y = t.current * 0.05;
      pts.current.rotation.x = t.current * 0.03;
      const mat = pts.current.material as THREE.PointsMaterial;
      mat.opacity = isActive || isSpeaking ? 0.4 + Math.sin(t.current * 2) * 0.2 : 0.15;
      mat.color.setHex(isSpeaking ? 0xbf00ff : 0x00f5ff);
    }
  });

  return (
    <points ref={pts} geometry={geo}>
      <pointsMaterial color="#00f5ff" size={0.04} transparent opacity={0.2} sizeAttenuation />
    </points>
  );
}

export default function VoiceWaveform({ isActive, isSpeaking, audioLevel = 0 }: WaveformProps) {
  return (
    <div className="w-full h-full">
      <Canvas camera={{ position: [0, 1.5, 6], fov: 50 }} gl={{ antialias: true, alpha: true }} style={{ background: "transparent" }}>
        <ambientLight intensity={0.1} />
        <WaveBars isActive={isActive} isSpeaking={isSpeaking} audioLevel={audioLevel} />
        <RingOrbit isActive={isActive} isSpeaking={isSpeaking} />
        <CenterSphere isActive={isActive} isSpeaking={isSpeaking} />
        <Particles isActive={isActive} isSpeaking={isSpeaking} />
      </Canvas>
    </div>
  );
}