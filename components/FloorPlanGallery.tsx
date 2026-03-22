import React, { useCallback, useState } from 'react';
import { FloorPlan } from '../types';
import { Download, Home, Info, Ruler, X, Layers, FileText, Loader2 } from 'lucide-react';
import ClipperLib from 'clipper-lib';
import { jsPDF } from "jspdf";
import autoTable from 'jspdf-autotable';

interface FloorPlanGalleryProps {
  plans: FloorPlan[];
  onClose: () => void;
}

/** 
 * Calculates the signed area of a polygon.
 */
function getSignedArea(points: [number, number][]): number {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length;
    area += points[i][0] * points[j][1];
    area -= points[j][0] * points[i][1];
  }
  return area / 2;
}

/**
 * Calculates perpendicular distance from point p to line segment (p1, p2).
 */
function pointLineDistance(p: [number, number], p1: [number, number], p2: [number, number]): number {
  const [x, y] = p;
  const [x1, y1] = p1;
  const [x2, y2] = p2;

  const A = x - x1;
  const B = y - y1;
  const C = x2 - x1;
  const D = y2 - y1;

  const dot = A * C + B * D;
  const len_sq = C * C + D * D;
  let param = -1;
  
  if (len_sq !== 0) {
    param = dot / len_sq;
  }

  let xx, yy;

  if (param < 0) {
    xx = x1;
    yy = y1;
  } else if (param > 1) {
    xx = x2;
    yy = y2;
  } else {
    xx = x1 + param * C;
    yy = y1 + param * D;
  }

  const dx = x - xx;
  const dy = y - yy;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Ramer-Douglas-Peucker (RDP) Algorithm
 */
function rdp(points: [number, number][], epsilon: number): [number, number][] {
  if (points.length < 3) return points;

  let dmax = 0;
  let index = 0;
  const end = points.length - 1;

  for (let i = 1; i < end; i++) {
    const d = pointLineDistance(points[i], points[0], points[end]);
    if (d > dmax) {
      index = i;
      dmax = d;
    }
  }

  if (dmax > epsilon) {
    const res1 = rdp(points.slice(0, index + 1), epsilon);
    const res2 = rdp(points.slice(index, end + 1), epsilon);
    return res1.slice(0, res1.length - 1).concat(res2);
  } else {
    return [points[0], points[end]];
  }
}

/**
 * Removes vertices that form an angle close to 180 degrees (collinear).
 */
function filterCollinearPoints(points: [number, number][], thresholdRadians = 0.1): [number, number][] {
  if (points.length < 3) return points;

  const filtered: [number, number][] = [];
  const n = points.length;

  for (let i = 0; i < n; i++) {
    const p1 = points[(i - 1 + n) % n];
    const p2 = points[i];
    const p3 = points[(i + 1) % n];

    const v1x = p2[0] - p1[0];
    const v1y = p2[1] - p1[1];
    
    const v2x = p3[0] - p2[0];
    const v2y = p3[1] - p2[1];

    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);

    if (l1 < 1e-9 || l2 < 1e-9) {
      filtered.push(p2);
      continue;
    }

    const dot = (v1x * v2x + v1y * v2y) / (l1 * l2);
    
    if (dot < Math.cos(thresholdRadians)) {
      filtered.push(p2);
    }
  }
  
  return filtered;
}

/** 
 * Aggressively simplifies a polygon using Weld + RDP + Collinear Filter logic.
 */
function simplifyPolygon(points: [number, number][], epsilon = 0.05): [number, number][] {
  if (!points || points.length < 3) return points || [];

  const welded: [number, number][] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const prev = welded[welded.length - 1];
    const curr = points[i];
    if (Math.hypot(curr[0] - prev[0], curr[1] - prev[1]) > 0.001) {
      welded.push(curr);
    }
  }
  
  if (welded.length > 2) {
    const first = welded[0];
    const last = welded[welded.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.001) {
      welded.pop();
    }
  }

  if (welded.length < 3) return welded;
  
  let cx = 0, cy = 0;
  for (const p of welded) { cx += p[0]; cy += p[1]; }
  cx /= welded.length;
  cy /= welded.length;

  let maxDistSq = -1;
  let farthestIdx = 0;
  for (let i = 0; i < welded.length; i++) {
    const dsq = (welded[i][0] - cx) ** 2 + (welded[i][1] - cy) ** 2;
    if (dsq > maxDistSq) {
      maxDistSq = dsq;
      farthestIdx = i;
    }
  }

  const rotated = [...welded.slice(farthestIdx), ...welded.slice(0, farthestIdx)];
  const closedForRDP = [...rotated, rotated[0]];
  const rdpResult = rdp(closedForRDP, epsilon);
  
  if (rdpResult.length > 1) {
    rdpResult.pop();
  }

  return filterCollinearPoints(rdpResult, 0.08); 
}

/**
 * Robust Offset using ClipperLib (Miter Joins, Inward Offset)
 */
function offsetPolygon(inputPoints: [number, number][], distance: number): [number, number][] {
  const points = simplifyPolygon(inputPoints);
  if (points.length < 3) return points;

  const scale = 1e6;
  const path = points.map(p => ({
    X: Math.round(p[0] * scale),
    Y: Math.round(p[1] * scale)
  }));

  const cleanPath = [];
  if (path.length > 0) {
    cleanPath.push(path[0]);
    for (let i = 1; i < path.length; i++) {
      const prev = cleanPath[cleanPath.length - 1];
      const curr = path[i];
      if (prev.X !== curr.X || prev.Y !== curr.Y) {
        cleanPath.push(curr);
      }
    }
    const first = cleanPath[0];
    const last = cleanPath[cleanPath.length - 1];
    if (cleanPath.length > 1 && first.X === last.X && first.Y === last.Y) {
      cleanPath.pop();
    }
  }

  if (cleanPath.length < 3) return [];

  const orientation = ClipperLib.Clipper.Orientation(cleanPath);
  if (!orientation) {
    cleanPath.reverse();
  }

  const co = new ClipperLib.ClipperOffset();
  co.MiterLimit = 2.0; 
  co.AddPath(cleanPath, ClipperLib.JoinType.jtMiter, ClipperLib.EndType.etClosedPolygon);

  const solution = new ClipperLib.Paths();
  co.Execute(solution, -distance * scale);

  if (!solution || solution.length === 0) return [];

  let bestPath = solution[0];
  let maxArea = -1;

  for (let i = 0; i < solution.length; i++) {
    const area = Math.abs(ClipperLib.Clipper.Area(solution[i]));
    if (area > maxArea) {
      maxArea = area;
      bestPath = solution[i];
    }
  }

  return bestPath.map((pt: any) => [pt.X / scale, pt.Y / scale]);
}

const FloorPlanGallery: React.FC<FloorPlanGalleryProps> = ({ plans, onClose }) => {
  const [wallThickness, setWallThickness] = useState(0.6);
  const [isExporting, setIsExporting] = useState(false);

  const getFullPlanBounds = useCallback((simplifiedLoops: [number, number][][], offsetLoops: [number, number][][]) => {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    
    const allPoints = [...simplifiedLoops.flat(), ...offsetLoops.flat()];
    
    if (allPoints.length === 0) return { x: 0, z: 0, w: 100, h: 100 };

    allPoints.forEach(([x, z]) => {
      if (isNaN(x) || isNaN(z)) return;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    });

    const w = maxX - minX;
    const h = maxZ - minZ;
    const pad = Math.max(w, h, 10) * 0.25;

    return {
      x: minX - pad,
      z: minZ - pad,
      w: w + pad * 2,
      h: h + pad * 2
    };
  }, []);

  const downloadSVG = useCallback((plan: FloorPlan, thickness: number) => {
    const simplifiedLoops = plan.loops.map(loop => simplifyPolygon(loop));
    const offsetLoops = simplifiedLoops.map(loop => offsetPolygon(loop, thickness));
    const b = getFullPlanBounds(simplifiedLoops, offsetLoops);

    const svgContent = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.x} ${b.z} ${b.w} ${b.h}">
        <style>
          .gea { stroke: #94a3b8; stroke-width: ${b.w * 0.003}; fill: rgba(148, 163, 184, 0.05); }
          .gia { stroke: #1e3a8a; stroke-width: ${b.w * 0.003}; fill: none; }
        </style>
        ${simplifiedLoops.map(loop => `<polygon points="${loop.map(p => p.join(',')).join(' ')}" class="gea" />`).join('')}
        ${offsetLoops.map(loop => `<polygon points="${loop.map(p => p.join(',')).join(' ')}" class="gia" />`).join('')}
      </svg>
    `;

    const blob = new Blob([svgContent], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${plan.floorName.replace(/\s+/g, '_')}.svg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, [getFullPlanBounds]);

  const handleExportPDF = useCallback(async () => {
    setIsExporting(true);
    // Give UI a moment to show loading state
    await new Promise(resolve => setTimeout(resolve, 100));

    try {
        const doc = new jsPDF({ orientation: 'landscape', format: 'a3', unit: 'mm' });
        const pageWidth = 420;
        const pageHeight = 297;
        const margin = 20;
        const availableWidth = pageWidth - (margin * 2);
        const availableHeight = pageHeight - (margin * 2) - 30; // 30mm for header/footer space

        const summaryData: any[] = [];

        plans.forEach((plan, index) => {
            if (index > 0) doc.addPage();

            // Calculate geometry
            const simplifiedLoops = plan.loops.map(loop => simplifyPolygon(loop));
            const offsetLoops = simplifiedLoops.map(loop => offsetPolygon(loop, wallThickness));
            
            // Stats
            const gia = offsetLoops.reduce((acc, loop) => acc + Math.abs(getSignedArea(loop)), 0);
            const efficiency = plan.area > 0 ? ((gia / plan.area) * 100).toFixed(0) : "0";
            
            summaryData.push([
                plan.floorName,
                plan.area.toFixed(1),
                gia.toFixed(1),
                `${efficiency}%`
            ]);

            // Draw Header
            doc.setFontSize(24);
            doc.setTextColor(30, 58, 138); // #1e3a8a Navy
            doc.text(plan.floorName, margin, margin + 10);
            
            doc.setFontSize(10);
            doc.setTextColor(148, 163, 184); // Slate 400
            doc.text("Floor Plate Analysis", margin, margin + 16);

            // Calculate bounding box for PDF scaling
            let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
            const allPoints = [...simplifiedLoops.flat(), ...offsetLoops.flat()];
            allPoints.forEach(([x, z]) => {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (z < minZ) minZ = z;
                if (z > maxZ) maxZ = z;
            });

            const geoWidth = maxX - minX;
            const geoHeight = maxZ - minZ;

            // Determine scale to fit in available area
            const scaleX = availableWidth / geoWidth;
            const scaleY = availableHeight / geoHeight;
            const scale = Math.min(scaleX, scaleY) * 0.9; // 90% fill of available space

            // Center offsets
            const offsetX = margin + (availableWidth - (geoWidth * scale)) / 2;
            const offsetY = margin + 25 + (availableHeight - (geoHeight * scale)) / 2; // +25 for header offset

            // Transform function
            const tx = (x: number) => offsetX + (x - minX) * scale;
            const ty = (z: number) => offsetY + (geoHeight - (z - minZ)) * scale; 

            // Helper to convert points to vectors for jsPDF.lines
            const getLinesInputs = (loop: [number, number][]) => {
                if (loop.length < 2) return null;
                const points = loop.map(p => ({ x: tx(p[0]), y: ty(p[1]) }));
                const startX = points[0].x;
                const startY = points[0].y;
                
                // Vectors are [dx, dy] relative to previous point
                const vectors: [number, number][] = [];
                for (let i = 1; i < points.length; i++) {
                    vectors.push([points[i].x - points[i-1].x, points[i].y - points[i-1].y]);
                }
                
                return { vectors, startX, startY };
            };

            // Draw GEA (Slate)
            doc.setDrawColor(148, 163, 184); // #94a3b8
            doc.setLineWidth(0.5);
            doc.setFillColor(241, 245, 249); // Very light slate fill
            simplifiedLoops.forEach(loop => {
                const data = getLinesInputs(loop);
                if (data) {
                    doc.lines(data.vectors, data.startX, data.startY, [1, 1], 'FD', true); 
                }
            });

            // Draw GIA (Navy, Solid)
            doc.setDrawColor(30, 58, 138); // #1e3a8a
            doc.setLineWidth(0.7);
            offsetLoops.forEach(loop => {
                 const data = getLinesInputs(loop);
                 if (data) {
                    doc.lines(data.vectors, data.startX, data.startY, [1, 1], 'S', true);
                 }
            });

            // Footer / Metrics
            const footerY = pageHeight - margin;
            doc.setDrawColor(226, 232, 240); // divider line
            doc.line(margin, footerY - 15, pageWidth - margin, footerY - 15);

            const colWidth = (pageWidth - (margin * 2)) / 4;
            
            const drawMetric = (label: string, value: string, x: number, color: [number, number, number] = [15, 23, 42]) => {
                doc.setFontSize(8);
                doc.setTextColor(148, 163, 184); // Label color
                doc.text(label.toUpperCase(), x, footerY - 8);
                doc.setFontSize(14);
                doc.setTextColor(color[0], color[1], color[2]);
                doc.text(value, x, footerY);
            };

            drawMetric("Gross External Area", `${plan.area.toFixed(1)} m²`, margin);
            drawMetric("Gross Internal Area", `${gia.toFixed(1)} m²`, margin + colWidth, [30, 58, 138]); // Navy
            drawMetric("Dimensions", `${plan.width.toFixed(1)}m x ${plan.depth.toFixed(1)}m`, margin + colWidth * 2);
            drawMetric("Efficiency", `${efficiency}%`, margin + colWidth * 3);
        });

        // --- SUMMARY PAGE ---
        doc.addPage();
        doc.setFontSize(24);
        doc.setTextColor(30, 58, 138);
        doc.text("Project Area Schedule", margin, margin + 10);
        
        doc.setFontSize(10);
        doc.setTextColor(100);
        doc.text(`Generated on ${new Date().toLocaleDateString()}`, margin, margin + 18);

        autoTable(doc, {
            head: [['Level Name', 'GEA (m²)', 'GIA (m²)', 'Efficiency']],
            body: summaryData,
            startY: margin + 30,
            theme: 'grid',
            headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
            styles: { fontSize: 12, cellPadding: 4 },
            alternateRowStyles: { fillColor: [248, 250, 252] },
        });

        doc.save('Structura_Report.pdf');

    } catch (e) {
        console.error("PDF Export failed", e);
        alert("Failed to generate PDF. See console.");
    } finally {
        setIsExporting(false);
    }
  }, [plans, wallThickness, getFullPlanBounds]);

  return (
    <div className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-2xl flex items-center justify-center p-4 md:p-8 animate-in fade-in zoom-in-95 duration-300">
      <div className="bg-white w-full max-w-7xl h-full max-h-[92vh] rounded-[40px] shadow-2xl overflow-hidden flex flex-col border border-white/20">
        
        {/* Gallery Header */}
        <div className="p-6 md:p-8 border-b border-slate-100 flex flex-col md:flex-row items-start md:items-center justify-between shrink-0 bg-white gap-4">
          <div className="flex items-center gap-4">
            <div className="bg-indigo-600 p-3 rounded-2xl text-white shadow-lg shadow-indigo-200">
              <Layers size={24} />
            </div>
            <div>
              <h2 className="text-2xl font-bold text-slate-900 tracking-tight">Space Analysis</h2>
              <p className="text-slate-500 text-sm font-medium">Calculated floor plates & simplified boundaries</p>
            </div>
          </div>
          <div className="flex items-center gap-3 w-full md:w-auto">
            <button 
              onClick={handleExportPDF}
              disabled={isExporting}
              className={`flex-1 md:flex-none p-3 px-5 rounded-2xl border transition-all flex items-center justify-center gap-2 font-bold text-xs uppercase tracking-widest
              ${isExporting ? 'bg-indigo-50 text-indigo-400 border-indigo-100' : 'bg-white text-indigo-600 border-indigo-100 hover:bg-indigo-50 hover:border-indigo-200 shadow-sm'}`}
            >
              {isExporting ? <Loader2 size={16} className="animate-spin" /> : <FileText size={16} />} 
              {isExporting ? 'Generating...' : 'Export Report (A3)'}
            </button>
            <button onClick={onClose} className="p-3 bg-slate-100 hover:bg-slate-200 rounded-2xl transition-colors text-slate-600">
              <X size={24} />
            </button>
          </div>
        </div>

        {/* Gallery Scroll Area */}
        <div className="flex-1 overflow-y-auto p-6 md:p-10 bg-slate-50/50">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-10">
            {plans.map((plan) => {
              // Apply RDP simplification
              const simplifiedLoops = plan.loops.map(loop => simplifyPolygon(loop));
              // Apply Clipper Offset
              const offsetLoops = simplifiedLoops.map(loop => offsetPolygon(loop, wallThickness));
              const b = getFullPlanBounds(simplifiedLoops, offsetLoops);
              
              const gia = offsetLoops.reduce((acc, loop) => acc + Math.abs(getSignedArea(loop)), 0);

              return (
                <div key={plan.floorId} className="bg-white rounded-[32px] border border-slate-200 shadow-sm hover:shadow-xl transition-all flex flex-col relative group overflow-hidden">
                  <div className="p-6 border-b border-slate-50 flex items-center justify-between bg-white relative z-10">
                    <div className="flex items-center gap-4">
                      <div className="bg-slate-100 p-2.5 rounded-xl text-slate-600 group-hover:bg-indigo-50 group-hover:text-indigo-600 transition-colors">
                        <Home size={20} />
                      </div>
                      <div>
                        <span className="font-bold text-slate-900 block">{plan.floorName}</span>
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{plan.area.toFixed(1)} m² GEA</span>
                      </div>
                    </div>
                    <button 
                      onClick={() => downloadSVG(plan, wallThickness)}
                      className="p-3 hover:bg-indigo-600 hover:text-white bg-slate-100 text-slate-500 rounded-2xl transition-all shadow-sm"
                      title="Download Vector Plan"
                    >
                      <Download size={20} />
                    </button>
                  </div>
                  
                  {/* Drawing Area - White Background */}
                  <div className="min-h-[450px] bg-white p-10 flex items-center justify-center relative overflow-hidden">
                    <div className="absolute inset-0 opacity-[0.03] pointer-events-none" style={{ 
                      backgroundImage: 'radial-gradient(#000 0.5px, transparent 0.5px)', 
                      backgroundSize: '20px 20px' 
                    }}></div>

                    <svg viewBox={`${b.x} ${b.z} ${b.w} ${b.h}`} className="w-full h-full drop-shadow-sm transition-transform group-hover:scale-[1.02] duration-500">
                       {/* Geometry Layers */}
                       {simplifiedLoops.map((loop, i) => (
                         <g key={`gea-group-${i}`}>
                           <polygon 
                             points={loop.map(p => p.join(',')).join(' ')} 
                             fill="rgba(148, 163, 184, 0.05)"
                             stroke="#94a3b8" 
                             strokeWidth={b.w * 0.003}
                             strokeLinejoin="round"
                           />
                         </g>
                       ))}
                       {offsetLoops.map((loop, i) => (
                         <g key={`gia-group-${i}`}>
                           <polygon 
                             points={loop.map(p => p.join(',')).join(' ')} 
                             fill="none"
                             stroke="#1e3a8a"
                             strokeWidth={b.w * 0.003}
                             strokeLinejoin="round"
                           />
                         </g>
                       ))}
                    </svg>
                  </div>

                  <div className="p-6 grid grid-cols-2 md:grid-cols-4 gap-6 border-t border-slate-50 bg-white">
                    <div className="space-y-1">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest leading-none">GEA</p>
                      <p className="text-base font-bold text-slate-500">{plan.area.toFixed(1)} m²</p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest leading-none">GIA</p>
                      <p className="text-base font-bold text-indigo-600">{gia.toFixed(1)} m²</p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest leading-none">Dimensions</p>
                      <p className="text-base font-bold text-slate-900">{plan.width.toFixed(1)}x{plan.depth.toFixed(1)}m</p>
                    </div>
                    <div className="space-y-1">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest leading-none">Efficiency</p>
                      <p className="text-base font-bold text-slate-900">{plan.area > 0 ? ((gia / plan.area) * 100).toFixed(0) : 0}%</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Action Bar / Tools */}
        <div className="p-6 md:p-8 border-t border-slate-100 shrink-0 bg-white flex flex-col md:flex-row items-center justify-between gap-6">
           <div className="flex items-center gap-6 w-full md:w-auto">
              <div className="flex items-center gap-4 bg-slate-50 px-6 py-3 rounded-2xl border border-slate-100 shadow-sm w-full md:w-auto">
                 <Ruler size={20} className="text-indigo-600" />
                 <div className="flex flex-col">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Internal Offset</span>
                    <div className="flex items-center gap-4">
                      <input 
                        type="range" 
                        min="0.1" 
                        max="1.5" 
                        step="0.05" 
                        value={wallThickness} 
                        onChange={(e) => setWallThickness(parseFloat(e.target.value))}
                        className="w-32 accent-indigo-600 cursor-pointer"
                      />
                      <span className="text-sm font-bold text-slate-900 w-12">{(wallThickness * 1000).toFixed(0)}mm</span>
                    </div>
                 </div>
              </div>
           </div>
           <div className="flex items-center gap-3 text-xs text-slate-500 font-bold uppercase tracking-wider">
              <Info size={16} className="text-indigo-600" />
              <span>SVG Includes GEA & GIA Layers</span>
           </div>
        </div>
      </div>
    </div>
  );
};

export default FloorPlanGallery;