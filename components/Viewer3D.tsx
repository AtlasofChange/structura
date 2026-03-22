
import React, { Suspense, useMemo, useState, useCallback, useRef } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, Center, Bounds, Grid, Environment, PerspectiveCamera } from '@react-three/drei';
import * as THREE from 'three';
import { UploadedFile, FloorData, FloorPlan, SliceSegment } from '../types';
import Model from './Model';
import Spinner from './Spinner';
import FloorPlanGallery from './FloorPlanGallery';
import { X, RotateCw, Box, Settings2, Activity, Plus, Minus, Layers, Scissors, AlertTriangle, ArrowUpFromLine, Scaling } from 'lucide-react';

interface Viewer3DProps {
  file: UploadedFile;
  onReset: () => void;
}

/** 
 * Robust chaining utility to turn segments into polygons.
 * Uses a greedy matching approach with specific distance thresholds to close loops.
 */
function chainSegments(segments: SliceSegment[]): [number, number][][] {
  const loops: [number, number][][] = [];
  // Filter out microscopic segments that are likely noise (shorter than 1mm)
  const filteredSegments = segments.filter(seg => {
    const d = Math.hypot(seg.end[0] - seg.start[0], seg.end[1] - seg.start[1]);
    return d > 0.001;
  });
  
  const unused = [...filteredSegments];
  const tolerance = 0.005; // 5mm tolerance for joining vertex points

  while (unused.length > 0) {
    const loop: [number, number][] = [];
    const first = unused.shift()!;
    loop.push(first.start, first.end);

    let found = true;
    while (found) {
      found = false;
      const lastPoint = loop[loop.length - 1];
      
      for (let i = 0; i < unused.length; i++) {
        const seg = unused[i];
        
        // Match start of segment
        if (Math.hypot(seg.start[0] - lastPoint[0], seg.start[1] - lastPoint[1]) < tolerance) {
          loop.push(seg.end);
          unused.splice(i, 1);
          found = true;
          break;
        }
        // Match end of segment (reversed)
        if (Math.hypot(seg.end[0] - lastPoint[0], seg.end[1] - lastPoint[1]) < tolerance) {
          loop.push(seg.start);
          unused.splice(i, 1);
          found = true;
          break;
        }
      }
    }
    
    // Check if the loop is effectively closed
    if (loop.length > 2) {
      const firstPt = loop[0];
      const lastPt = loop[loop.length - 1];
      if (Math.hypot(firstPt[0] - lastPt[0], firstPt[1] - lastPt[1]) < tolerance) {
        // Successful closed loop
        loop.pop(); // Remove duplicate point
        loops.push(loop);
      } else {
        // Discard incomplete or open segments that don't form valid geometry
        // This helps remove "phantom" single lines.
      }
    }
  }
  return loops;
}

/** Area utility using shoelace formula */
function calculatePolygonArea(points: [number, number][]): number {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length;
    area += points[i][0] * points[j][1];
    area -= points[j][0] * points[i][1];
  }
  return Math.abs(area) / 2;
}

const Viewer3D: React.FC<Viewer3DProps> = ({ file, onReset }) => {
  const [autoRotate, setAutoRotate] = useState(true);
  const [wireframe, setWireframe] = useState(false);
  const [numFloors, setNumFloors] = useState(1);
  const [floorHeights, setFloorHeights] = useState<number[]>([4]);
  const [showPlans, setShowPlans] = useState(false);
  const [generatedPlans, setGeneratedPlans] = useState<FloorPlan[]>([]);
  const [isSlicing, setIsSlicing] = useState(false);
  const [sliceError, setSliceError] = useState<string | null>(null);
  
  const [modelStats, setModelStats] = useState<{ height: number, width: number, yMin: number, yMax: number, scaleFactor: number, meshCount: number } | null>(null);
  const sceneRef = useRef<THREE.Group>(null);

  const floors = useMemo<FloorData[]>(() => {
    const data: FloorData[] = [];
    let currentFFL = 0;
    for (let i = 0; i < numFloors; i++) {
      const name = i === 0 ? 'Ground Floor' : `${i}${i === 1 ? 'st' : i === 2 ? 'nd' : i === 3 ? 'rd' : 'th'} Floor`;
      data.push({
        id: `floor-${i}`,
        name,
        height: floorHeights[i] || 4,
        ffl: currentFFL,
        sliceY: currentFFL + 1.5
      });
      currentFFL += floorHeights[i] || 4;
    }
    return data;
  }, [numFloors, floorHeights]);

  const totalStackHeight = useMemo(() => {
    return floors.reduce((acc, f) => acc + f.height, 0);
  }, [floors]);

  const handleModelLoaded = useCallback((stats: { height: number; width: number; yMin: number; yMax: number; scaleFactor: number; meshCount: number }) => {
    setModelStats(stats);
  }, []);

  const handleNumFloorsChange = (val: number) => {
    const newCount = Math.max(1, Math.min(50, val));
    setNumFloors(newCount);
    setFloorHeights(prev => {
      const next = [...prev];
      while (next.length < newCount) next.push(4);
      return next.slice(0, newCount);
    });
  };

  const updateFloorHeight = (index: number, height: number) => {
    const next = [...floorHeights];
    next[index] = Math.max(0.1, height);
    setFloorHeights(next);
  };

  const generateFloorPlans = useCallback(() => {
    if (!sceneRef.current || !modelStats) {
      setSliceError("Waiting for model to initialize...");
      return;
    }
    setIsSlicing(true);
    setSliceError(null);
    
    setTimeout(() => {
      try {
        const plans: FloorPlan[] = [];
        const containerGroup = sceneRef.current;
        containerGroup.updateMatrixWorld(true);

        const worldBox = new THREE.Box3().setFromObject(containerGroup);
        const worldMinY = worldBox.min.y;
        const worldMaxY = worldBox.max.y;

        floors.forEach(floor => {
          const cutY = worldMinY + floor.sliceY;
          if (cutY < worldMinY || cutY > worldMaxY) return;

          const segments: SliceSegment[] = [];
          let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
          
          containerGroup.traverse((child) => {
            if (child instanceof THREE.Mesh && child.geometry && child.name !== 'helper-plane') {
              const geom = child.geometry;
              const positionAttr = geom.attributes.position;
              const indexAttr = geom.index;
              const matrix = child.matrixWorld;

              const v1 = new THREE.Vector3();
              const v2 = new THREE.Vector3();
              const v3 = new THREE.Vector3();

              const processTriangle = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
                a.applyMatrix4(matrix);
                b.applyMatrix4(matrix);
                c.applyMatrix4(matrix);

                const points: THREE.Vector3[] = [];
                const checkEdge = (p1: THREE.Vector3, p2: THREE.Vector3) => {
                  if ((p1.y < cutY && p2.y > cutY) || (p1.y > cutY && p2.y < cutY)) {
                    const t = (cutY - p1.y) / (p2.y - p1.y);
                    const ix = p1.x + (p2.x - p1.x) * t;
                    const iz = p1.z + (p2.z - p1.z) * t;
                    points.push(new THREE.Vector3(ix, cutY, iz));
                  }
                };

                checkEdge(a, b);
                checkEdge(b, c);
                checkEdge(c, a);

                if (points.length === 2) {
                  segments.push({
                    start: [points[0].x, points[0].z],
                    end: [points[1].x, points[1].z]
                  });
                  points.forEach(p => {
                    minX = Math.min(minX, p.x);
                    maxX = Math.max(maxX, p.x);
                    minZ = Math.min(minZ, p.z);
                    maxZ = Math.max(maxZ, p.z);
                  });
                }
              };

              if (indexAttr) {
                for (let i = 0; i < indexAttr.count; i += 3) {
                  v1.fromBufferAttribute(positionAttr, indexAttr.getX(i));
                  v2.fromBufferAttribute(positionAttr, indexAttr.getX(i + 1));
                  v3.fromBufferAttribute(positionAttr, indexAttr.getX(i + 2));
                  processTriangle(v1.clone(), v2.clone(), v3.clone());
                }
              } else {
                for (let i = 0; i < positionAttr.count; i += 3) {
                  v1.fromBufferAttribute(positionAttr, i);
                  v2.fromBufferAttribute(positionAttr, i + 1);
                  v3.fromBufferAttribute(positionAttr, i + 2);
                  processTriangle(v1.clone(), v2.clone(), v3.clone());
                }
              }
            }
          });

          if (segments.length > 0) {
            const loops = chainSegments(segments);
            const totalArea = loops.reduce((acc, loop) => acc + calculatePolygonArea(loop), 0);

            if (loops.length > 0) {
              plans.push({
                floorId: floor.id,
                floorName: floor.name,
                segments,
                loops,
                area: totalArea,
                width: maxX - minX,
                depth: maxZ - minZ
              });
            }
          }
        });

        if (plans.length === 0) {
          setSliceError(`No closed intersections found at specified floor heights.`);
        } else {
          setGeneratedPlans(plans);
          setShowPlans(true);
        }
      } catch (err) {
        console.error(err);
        setSliceError("Geometric analysis failed.");
      } finally {
        setIsSlicing(false);
      }
    }, 50);
  }, [floors, modelStats]);

  return (
    <div className="relative w-full h-full bg-slate-100 flex overflow-hidden">
      {isSlicing && <Spinner />}
      {showPlans && <FloorPlanGallery plans={generatedPlans} onClose={() => setShowPlans(false)} />}

      {/* Sidebar */}
      <aside className="w-96 bg-white border-r border-slate-200 flex flex-col z-10 shadow-lg shrink-0 h-full">
        <div className="p-6 border-b border-slate-100 shrink-0">
          <div className="flex items-center gap-2 text-[10px] font-bold text-indigo-600 uppercase tracking-widest mb-2">
            <Activity size={12} />
            <span>Active Session</span>
          </div>
          <h2 className="text-slate-900 font-bold text-xl mb-1 truncate">{file.name}</h2>
          <div className="flex items-center gap-2 text-xs text-slate-500 font-medium">
             <span className="px-2 py-0.5 bg-slate-100 rounded border border-slate-200 uppercase">GLB</span>
             <span>{(file.size / (1024 * 1024)).toFixed(2)} MB</span>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6 min-h-0">
          <section>
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Layers size={16} className="text-slate-400" />
                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest">Floor Analysis</h3>
              </div>
              <div className="flex items-center bg-slate-100 rounded-lg p-1 border border-slate-200">
                <button onClick={() => handleNumFloorsChange(numFloors - 1)} className="p-1 hover:bg-white rounded transition-colors text-slate-500"><Minus size={14}/></button>
                <input 
                  type="number" 
                  value={numFloors} 
                  onChange={(e) => handleNumFloorsChange(parseInt(e.target.value))}
                  className="w-10 text-center bg-transparent text-sm font-bold text-slate-900 focus:outline-none"
                />
                <button onClick={() => handleNumFloorsChange(numFloors + 1)} className="p-1 hover:bg-white rounded transition-colors text-slate-500"><Plus size={14}/></button>
              </div>
            </div>

            <div className="space-y-2 mb-4">
              {floors.map((floor, idx) => (
                <div key={floor.id} className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-center justify-between transition-all hover:border-indigo-200 group">
                  <div className="flex flex-col">
                    <span className="text-xs font-bold text-slate-900">{floor.name}</span>
                    <span className="text-[10px] text-indigo-600 font-bold">FFL: +{floor.ffl.toFixed(2)}m</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-[10px] text-slate-400 font-medium uppercase text-right leading-tight">
                      Height<br/>to Next
                    </div>
                    <div className="relative">
                      <input 
                        type="number" 
                        value={floor.height}
                        onChange={(e) => updateFloorHeight(idx, parseFloat(e.target.value))}
                        className="w-20 bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-right text-xs font-bold focus:ring-2 focus:ring-indigo-500 outline-none"
                      />
                      <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-slate-400 pointer-events-none">m</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {sliceError && (
              <div className="mt-4 p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2 text-amber-700 text-[11px] leading-relaxed font-medium">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                <span>{sliceError}</span>
              </div>
            )}
          </section>

          <div className="bg-slate-50 rounded-xl border border-slate-200 p-4">
            <div className="flex items-center gap-2 mb-3">
              <Scaling size={16} className="text-slate-400" />
              <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest">Model Metrics</h3>
            </div>
            {modelStats ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-500 font-medium">Total Height</span>
                  <span className="text-sm font-bold text-slate-900">{modelStats.height.toFixed(2)}m</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-500 font-medium">Unit Detection</span>
                  <span className="text-xs font-bold text-indigo-600">{modelStats.scaleFactor === 0.001 ? 'Millimeters (Auto)' : 'Meters (Auto)'}</span>
                </div>
                <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                   <div 
                    className={`h-full rounded-full transition-all duration-1000 ${totalStackHeight > modelStats.height ? 'bg-amber-500' : 'bg-emerald-500'}`} 
                    style={{ width: `${Math.min(100, (totalStackHeight / modelStats.height) * 100)}%` }}
                   ></div>
                </div>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[10px] text-slate-500 uppercase font-bold">Stack Reach</span>
                  <span className="text-[10px] text-slate-900 font-bold">{totalStackHeight.toFixed(2)}m</span>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-slate-400 text-xs py-2">
                <div className="w-3 h-3 border-2 border-slate-300 border-t-indigo-500 rounded-full animate-spin"></div>
                Analyzing geometry...
              </div>
            )}
          </div>

          <section>
            <div className="flex items-center gap-2 mb-4">
              <Settings2 size={16} className="text-slate-400" />
              <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest">Viewport</h3>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button 
                onClick={() => setAutoRotate(!autoRotate)}
                className={`flex flex-col items-center justify-center p-3 rounded-xl border transition-all ${autoRotate ? 'bg-indigo-50 border-indigo-200 text-indigo-700' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}
              >
                <RotateCw size={18} className={`mb-2 ${autoRotate ? 'animate-spin' : ''}`} />
                <span className="text-xs font-bold">Auto Rotate</span>
              </button>
              <button 
                onClick={() => setWireframe(!wireframe)}
                className={`flex flex-col items-center justify-center p-3 rounded-xl border transition-all ${wireframe ? 'bg-indigo-50 border-indigo-200 text-indigo-700' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}
              >
                <Box size={18} className="mb-2" />
                <span className="text-xs font-bold">Wireframe</span>
              </button>
            </div>
          </section>
        </div>

        <div className="p-4 border-t border-slate-200 bg-white space-y-3 shrink-0">
          <button 
            onClick={generateFloorPlans}
            className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold text-sm shadow-lg shadow-indigo-200 transition-all flex items-center justify-center gap-2 group disabled:opacity-50"
            disabled={!modelStats || isSlicing}
          >
            <Scissors size={18} className="group-hover:rotate-12 transition-transform" />
            Generate Floor Slices
          </button>
          
          <button onClick={onReset} className="w-full py-3.5 rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900 transition-all text-sm font-bold flex items-center justify-center gap-2">
            <X size={18} /> Discard Model
          </button>
        </div>
      </aside>

      <div className="flex-1 relative bg-slate-100 overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,_#ffffff_0%,_#f1f5f9_100%)]"></div>
        
        <Suspense fallback={<Spinner />}>
          <Canvas shadows dpr={[1, 2]}>
            <PerspectiveCamera makeDefault position={[25, 25, 25]} fov={35} />
            <ambientLight intensity={0.6} />
            <directionalLight position={[10, 20, 10]} intensity={1.5} castShadow />
            <Environment preset="city" />

            <Bounds fit clip observe margin={1.1}>
              <Center bottom position={[0, 0, 0]}>
                <Model ref={sceneRef} url={file.url} wireframe={wireframe} floors={floors} onLoad={handleModelLoaded} />
              </Center>
            </Bounds>

            <Grid 
              infiniteGrid 
              fadeDistance={100} 
              sectionColor="#6366f1" 
              cellColor="#cbd5e1" 
              sectionSize={5}
              cellSize={1}
              position={[0, -0.01, 0]} 
              sectionThickness={1.5}
            />
            
            <OrbitControls makeDefault autoRotate={autoRotate} enableDamping />
          </Canvas>
        </Suspense>

        <div className="absolute top-8 right-8 pointer-events-none">
          <div className="bg-white/90 backdrop-blur-md px-6 py-4 rounded-2xl border border-slate-200 shadow-xl flex items-center gap-4 animate-in slide-in-from-right-4">
             <div className="bg-indigo-600 p-2.5 rounded-xl text-white">
                <ArrowUpFromLine size={20} />
             </div>
             <div>
               <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Active Stack</p>
               {modelStats ? (
                 <p className="text-sm font-bold text-slate-900">{numFloors} Floors / {totalStackHeight.toFixed(1)}m</p>
               ) : (
                 <p className="text-sm font-bold text-slate-400">Loading...</p>
               )}
             </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Viewer3D;
