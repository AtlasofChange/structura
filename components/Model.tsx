import React, { useMemo, useEffect, forwardRef } from 'react';
import { useLoader } from '@react-three/fiber';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Outlines, Edges } from '@react-three/drei';
import * as THREE from 'three';
import { FloorData } from '../types';

interface ModelProps {
  url: string;
  wireframe?: boolean;
  floors?: FloorData[];
  onLoad?: (stats: { height: number; width: number; yMin: number; yMax: number; scaleFactor: number; meshCount: number }) => void;
}

const Model = forwardRef<THREE.Group, ModelProps>(({ url, wireframe = false, floors = [], onLoad }, ref) => {
  const gltf = useLoader(GLTFLoader, url);

  // We clone the scene so we can modify materials without affecting the cache
  const scene = useMemo(() => gltf.scene.clone(), [gltf]);

  const { scale, stats, meshCount } = useMemo(() => {
    let count = 0;
    const box = new THREE.Box3().setFromObject(scene);
    const rawHeight = box.max.y - box.min.y;
    const rawWidth = box.max.x - box.min.x;
    
    // Auto-detect millimeters vs meters
    const isMillimeters = rawHeight > 100;
    const scaleFactor = isMillimeters ? 0.001 : 1.0;

    scene.traverse((node) => {
      if (node instanceof THREE.Mesh) {
        count++;
        // Apply shadows
        node.castShadow = true;
        node.receiveShadow = true;
      }
    });

    const scaledStats = {
      height: rawHeight * scaleFactor,
      width: rawWidth * scaleFactor,
      yMin: box.min.y * scaleFactor,
      yMax: box.max.y * scaleFactor,
      scaleFactor,
      meshCount: count
    };

    return { scale: scaleFactor, stats: scaledStats, meshCount: count };
  }, [scene]);

  useEffect(() => {
    if (onLoad && stats) {
      onLoad(stats);
    }
  }, [stats, onLoad]);

  // Recursively render meshes with edges and outlines
  const renderMeshNodes = (node: THREE.Object3D) => {
    if (node instanceof THREE.Mesh) {
      return (
        <mesh 
          key={node.uuid}
          geometry={node.geometry}
          position={node.position}
          rotation={node.rotation}
          scale={node.scale}
        >
          <meshStandardMaterial
            color={wireframe ? '#ffffff' : '#cbd5e1'}
            roughness={0.6}
            metalness={0.1}
            transparent={wireframe}
            opacity={wireframe ? 0.3 : 1.0}
            side={THREE.DoubleSide}
          />
          
          {wireframe ? (
            <Edges threshold={10} color="black" lineWidth={2} />
          ) : (
            <>
              <Outlines thickness={2} color="black" transparent={false} opacity={1} />
              <Edges threshold={15} color="#475569" lineWidth={1} />
            </>
          )}
        </mesh>
      );
    }

    if (node.children.length > 0) {
      return (
        <group 
          key={node.uuid} 
          position={node.position} 
          rotation={node.rotation} 
          scale={node.scale}
        >
          {node.children.map(child => renderMeshNodes(child))}
        </group>
      );
    }
    return null;
  };

  return (
    <group ref={ref} scale={[scale, scale, scale]}>
      {/* Visual render tree */}
      {scene.children.map(child => renderMeshNodes(child))}

      {/* Actual hidden geometry for the slicer to traverse - ensures identical hierarchy */}
      <primitive object={scene} visible={false} />

      {/* Visual Slice Planes */}
      {floors.map((floor) => (
        <mesh 
          key={floor.id} 
          name="helper-plane"
          position={[0, floor.sliceY / scale, 0]} 
          rotation={[-Math.PI / 2, 0, 0]}
          scale={[100 / scale, 100 / scale, 1]}
        >
          <planeGeometry args={[1, 1]} />
          <meshStandardMaterial 
            color="#6366f1" 
            transparent 
            opacity={0.15} 
            side={THREE.DoubleSide}
            depthWrite={false}
          />
        </mesh>
      ))}
    </group>
  );
});

Model.displayName = 'Model';
export default Model;