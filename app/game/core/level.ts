export const VIEW_WIDTH = 1280;
export const VIEW_HEIGHT = 720;
export const WORLD_WIDTH = 6600;
export const GROUND_Y = 580;
export const ARENA_START = 5200;

export type LevelCollider = {
  id: string;
  kind: "Solid" | "OneWay" | "Boundary" | "Trigger";
  x: number;
  y: number;
  w: number;
  h: number;
  visual?: "ground" | "moss-platform" | "ruin-wall" | "none";
};

// This is the single source of truth for both collision and foreground art.
export const LEVEL_COLLIDERS: LevelCollider[] = [
  { id:"ground", kind:"Solid", x:0, y:GROUND_Y, w:WORLD_WIDTH, h:180, visual:"ground" },
  { id:"left", kind:"Boundary", x:-40, y:0, w:40, h:720, visual:"none" },
  { id:"right", kind:"Boundary", x:WORLD_WIDTH, y:0, w:40, h:720, visual:"none" },
  { id:"wall-a", kind:"Solid", x:1120, y:500, w:55, h:80, visual:"ruin-wall" },
  { id:"wall-b", kind:"Solid", x:3180, y:510, w:65, h:70, visual:"ruin-wall" },
  { id:"p1", kind:"OneWay", x:640, y:450, w:230, h:22, visual:"moss-platform" },
  { id:"p2", kind:"OneWay", x:1360, y:420, w:260, h:22, visual:"moss-platform" },
  { id:"p3", kind:"OneWay", x:1840, y:475, w:190, h:22, visual:"moss-platform" },
  { id:"p4", kind:"OneWay", x:2400, y:410, w:260, h:22, visual:"moss-platform" },
  { id:"p5", kind:"OneWay", x:2850, y:460, w:220, h:22, visual:"moss-platform" },
  { id:"p6", kind:"OneWay", x:3440, y:430, w:230, h:22, visual:"moss-platform" },
  { id:"p7", kind:"OneWay", x:3820, y:360, w:210, h:22, visual:"moss-platform" },
  { id:"p8", kind:"OneWay", x:4470, y:460, w:220, h:22, visual:"moss-platform" },
  { id:"arena-left-buffer", kind:"Trigger", x:ARENA_START, y:0, w:150, h:580, visual:"none" },
  { id:"arena-right-buffer", kind:"Trigger", x:6400, y:0, w:150, h:580, visual:"none" },
];

export const LEVEL_ZONES = [
  { id:"entrance", name:"入口森林", start:0, end:1600, tint:"rgba(111,204,142,.04)" },
  { id:"deep", name:"森林深处", start:1600, end:3200, tint:"rgba(18,98,91,.16)" },
  { id:"ruins", name:"古代遗迹", start:3200, end:5200, tint:"rgba(117,93,61,.13)" },
  { id:"boss", name:"森冠圣域", start:5200, end:WORLD_WIDTH, tint:"rgba(76,30,45,.15)" },
] as const;
