export interface UploadedFile {
  name: string;
  size: number;
  url: string;
  lastModified: number;
}

export interface FloorData {
  id: string;
  name: string;
  height: number; // Height to the next floor
  ffl: number;    // Absolute elevation
  sliceY: number; // Absolute elevation + 1.5m
}

export interface SliceSegment {
  start: [number, number]; // X, Z
  end: [number, number];   // X, Z
}

export interface FloorPlan {
  floorId: string;
  floorName: string;
  segments: SliceSegment[];
  loops: [number, number][][]; // Chained segments into polygons
  area: number;                // Gross External Area
  width: number;
  depth: number;
}

export interface ViewerProps {
  file: UploadedFile;
  onReset: () => void;
}

export enum ViewMode {
  PERSPECTIVE = 'PERSPECTIVE',
  ORTHOGRAPHIC = 'ORTHOGRAPHIC'
}