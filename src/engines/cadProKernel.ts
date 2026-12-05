// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v12.1 — Professional CAD / CSG / Mold / CNC-CAM / 3D Schematic Kernel
 * Pure TypeScript, zero external 3D/WebGL dependencies, 100% deterministic & unit-testable.
 * Inspired by open-source CAD ecosystems (OpenSCAD/JSCAD CSG, FreeCAD PartDesign, Tinkercad Holes,
 * PrusaSlicer DFM, GRBL 3-Axis CAM, Blender Grease Pencil technical illustrations).
 */

import {
  buildFeatureMesh,
  CadAnnotation3D,
  CadAnnotation3DKind,
  CadBoundingBox,
  CadDocument,
  CadFeature,
  CadMaterialId,
  CadPoint2D,
  CadTriangleMesh,
  CadVec3,
  computeBoundingBox,
  computeFaceNormals,
  computeMeshMetrics,
  createEmptyMesh,
  getMaterialSpec,
  mergeMeshes,
  nextCadId,
} from './cadStudioEngine';

export type { CadAnnotation3D, CadAnnotation3DKind };

// ============================================================================
// 1. BSP-Tree 3D CSG Boolean Engine (Union / Subtract / Intersect)
// ============================================================================

const CSG_EPS = 1e-4;

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface CsgPlane {
  nx: number;
  ny: number;
  nz: number;
  w: number;
}

interface CsgPoly {
  verts: Vec3[];
  plane: CsgPlane;
}

function vAdd(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function vSub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function vDot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function vCross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function vLerp(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

function planeFromPoints(a: Vec3, b: Vec3, c: Vec3): CsgPlane | null {
  const n = vCross(vSub(b, a), vSub(c, a));
  const len = Math.hypot(n.x, n.y, n.z);
  if (len < 1e-9) return null;
  const nx = n.x / len;
  const ny = n.y / len;
  const nz = n.z / len;
  return { nx, ny, nz, w: nx * a.x + ny * a.y + nz * a.z };
}

function flipPlane(p: CsgPlane): CsgPlane {
  return { nx: -p.nx, ny: -p.ny, nz: -p.nz, w: -p.w };
}

function flipPoly(poly: CsgPoly): CsgPoly {
  return {
    verts: [...poly.verts].reverse(),
    plane: flipPlane(poly.plane),
  };
}

function splitPolygon(
  plane: CsgPlane,
  polygon: CsgPoly,
  coplanarFront: CsgPoly[],
  coplanarBack: CsgPoly[],
  front: CsgPoly[],
  back: CsgPoly[]
): void {
  const COPLANAR = 0;
  const FRONT = 1;
  const BACK = 2;
  const SPANNING = 3;

  let polygonType = 0;
  const types: number[] = [];
  for (let i = 0; i < polygon.verts.length; i++) {
    const v = polygon.verts[i];
    const t = plane.nx * v.x + plane.ny * v.y + plane.nz * v.z - plane.w;
    const type = t < -CSG_EPS ? BACK : t > CSG_EPS ? FRONT : COPLANAR;
    polygonType |= type;
    types.push(type);
  }

  switch (polygonType) {
    case COPLANAR: {
      const dot =
        plane.nx * polygon.plane.nx +
        plane.ny * polygon.plane.ny +
        plane.nz * polygon.plane.nz;
      if (dot > 0) coplanarFront.push(polygon);
      else coplanarBack.push(polygon);
      break;
    }
    case FRONT:
      front.push(polygon);
      break;
    case BACK:
      back.push(polygon);
      break;
    case SPANNING: {
      const f: Vec3[] = [];
      const b: Vec3[] = [];
      const len = polygon.verts.length;
      for (let i = 0; i < len; i++) {
        const j = (i + 1) % len;
        const ti = types[i];
        const tj = types[j];
        const vi = polygon.verts[i];
        const vj = polygon.verts[j];
        if (ti !== BACK) f.push(vi);
        if (ti !== FRONT) b.push(vi);
        if ((ti | tj) === SPANNING) {
          const d = vSub(vj, vi);
          const denom = plane.nx * d.x + plane.ny * d.y + plane.nz * d.z;
          const t =
            Math.abs(denom) > 1e-12
              ? (plane.w - (plane.nx * vi.x + plane.ny * vi.y + plane.nz * vi.z)) / denom
              : 0.5;
          const v = vLerp(vi, vj, Math.max(0, Math.min(1, t)));
          f.push(v);
          b.push(v);
        }
      }
      if (f.length >= 3) front.push({ verts: f, plane: polygon.plane });
      if (b.length >= 3) back.push({ verts: b, plane: polygon.plane });
      break;
    }
  }
}

class BspNode {
  plane: CsgPlane | null = null;
  front: BspNode | null = null;
  back: BspNode | null = null;
  polygons: CsgPoly[] = [];

  constructor(polygons?: CsgPoly[], depth = 0) {
    if (polygons && polygons.length > 0) {
      this.build(polygons, depth);
    }
  }

  clone(): BspNode {
    const node = new BspNode();
    node.plane = this.plane ? { ...this.plane } : null;
    node.polygons = this.polygons.map((p) => ({
      verts: p.verts.map((v) => ({ ...v })),
      plane: { ...p.plane },
    }));
    node.front = this.front ? this.front.clone() : null;
    node.back = this.back ? this.back.clone() : null;
    return node;
  }

  invert(): void {
    for (let i = 0; i < this.polygons.length; i++) {
      this.polygons[i] = flipPoly(this.polygons[i]);
    }
    if (this.plane) this.plane = flipPlane(this.plane);
    if (this.front) this.front.invert();
    if (this.back) this.back.invert();
    const tmp = this.front;
    this.front = this.back;
    this.back = tmp;
  }

  clipPolygons(polygons: CsgPoly[]): CsgPoly[] {
    if (!this.plane) return polygons.slice();
    let front: CsgPoly[] = [];
    let back: CsgPoly[] = [];
    for (let i = 0; i < polygons.length; i++) {
      splitPolygon(this.plane, polygons[i], front, back, front, back);
    }
    if (this.front) front = this.front.clipPolygons(front);
    if (this.back) back = this.back.clipPolygons(back);
    else back = [];
    return front.concat(back);
  }

  clipTo(bsp: BspNode): void {
    this.polygons = bsp.clipPolygons(this.polygons);
    if (this.front) this.front.clipTo(bsp);
    if (this.back) this.back.clipTo(bsp);
  }

  allPolygons(): CsgPoly[] {
    let list = this.polygons.slice();
    if (this.front) list = list.concat(this.front.allPolygons());
    if (this.back) list = list.concat(this.back.allPolygons());
    return list;
  }

  build(polygons: CsgPoly[], depth = 0): void {
    if (polygons.length === 0) return;
    // Pick median polygon to keep BSP trees balanced on cylindrical meshes
    const pivotIdx = Math.floor(polygons.length / 2);
    if (!this.plane) this.plane = { ...polygons[pivotIdx].plane };
    if (depth > 44) {
      this.polygons.push(...polygons);
      return;
    }
    const front: CsgPoly[] = [];
    const back: CsgPoly[] = [];
    for (let i = 0; i < polygons.length; i++) {
      splitPolygon(this.plane, polygons[i], this.polygons, this.polygons, front, back);
    }
    if (front.length > 0) {
      if (!this.front) this.front = new BspNode();
      this.front.build(front, depth + 1);
    }
    if (back.length > 0) {
      if (!this.back) this.back = new BspNode();
      this.back.build(back, depth + 1);
    }
  }
}

function meshToCsgPolys(mesh: CadTriangleMesh): CsgPoly[] {
  const polys: CsgPoly[] = [];
  const v = mesh.vertices;
  const idx = mesh.indices;
  const triCount = Math.floor(idx.length / 3);
  for (let t = 0; t < triCount; t++) {
    const i0 = idx[t * 3] * 3;
    const i1 = idx[t * 3 + 1] * 3;
    const i2 = idx[t * 3 + 2] * 3;
    const a: Vec3 = { x: v[i0], y: v[i0 + 1], z: v[i0 + 2] };
    const b: Vec3 = { x: v[i1], y: v[i1 + 1], z: v[i1 + 2] };
    const c: Vec3 = { x: v[i2], y: v[i2 + 1], z: v[i2 + 2] };
    const plane = planeFromPoints(a, b, c);
    if (plane) {
      polys.push({ verts: [a, b, c], plane });
    }
  }
  return polys;
}

function csgPolysToMesh(polys: CsgPoly[]): CadTriangleMesh {
  const verts: number[] = [];
  const indices: number[] = [];
  const vertMap = new Map<string, number>();

  const getVertIdx = (p: Vec3): number => {
    const key = `${Math.round(p.x * 2000)},${Math.round(p.y * 2000)},${Math.round(p.z * 2000)}`;
    const existing = vertMap.get(key);
    if (existing !== undefined) return existing;
    const id = verts.length / 3;
    verts.push(p.x, p.y, p.z);
    vertMap.set(key, id);
    return id;
  };

  for (const poly of polys) {
    if (poly.verts.length < 3) continue;
    const v0 = getVertIdx(poly.verts[0]);
    for (let i = 1; i < poly.verts.length - 1; i++) {
      const v1 = getVertIdx(poly.verts[i]);
      const v2 = getVertIdx(poly.verts[i + 1]);
      if (v0 !== v1 && v1 !== v2 && v2 !== v0) {
        indices.push(v0, v1, v2);
      }
    }
  }

  const vertices = new Float32Array(verts);
  const idxArr = new Uint32Array(indices);
  return {
    vertices,
    indices: idxArr,
    normals: computeFaceNormals(vertices, idxArr),
  };
}

function bboxesOverlap(a: CadBoundingBox, b: CadBoundingBox): boolean {
  return (
    a.minX <= b.maxX + CSG_EPS &&
    a.maxX >= b.minX - CSG_EPS &&
    a.minY <= b.maxY + CSG_EPS &&
    a.maxY >= b.minY - CSG_EPS &&
    a.minZ <= b.maxZ + CSG_EPS &&
    a.maxZ >= b.minZ - CSG_EPS
  );
}

/** Exact 3D CSG Boolean Union: A ∪ B */
export function csgUnion(meshA: CadTriangleMesh, meshB: CadTriangleMesh): CadTriangleMesh {
  if (meshA.indices.length === 0) return meshB;
  if (meshB.indices.length === 0) return meshA;
  if (!bboxesOverlap(computeBoundingBox(meshA), computeBoundingBox(meshB))) {
    return mergeMeshes([meshA, meshB]);
  }
  const a = new BspNode(meshToCsgPolys(meshA));
  const b = new BspNode(meshToCsgPolys(meshB));
  a.clipTo(b);
  b.clipTo(a);
  b.invert();
  b.clipTo(a);
  b.invert();
  a.build(b.allPolygons());
  return csgPolysToMesh(a.allPolygons());
}

/** Exact 3D CSG Boolean Subtract: A \ B (true watertight cavity/hole cutting!) */
export function csgSubtract(meshA: CadTriangleMesh, meshB: CadTriangleMesh): CadTriangleMesh {
  if (meshA.indices.length === 0) return createEmptyMesh();
  if (meshB.indices.length === 0) return meshA;
  if (!bboxesOverlap(computeBoundingBox(meshA), computeBoundingBox(meshB))) {
    return meshA;
  }
  const a = new BspNode(meshToCsgPolys(meshA));
  const b = new BspNode(meshToCsgPolys(meshB));
  a.invert();
  a.clipTo(b);
  b.clipTo(a);
  b.invert();
  b.clipTo(a);
  b.invert();
  a.build(b.allPolygons());
  a.invert();
  return csgPolysToMesh(a.allPolygons());
}

/** Exact 3D CSG Boolean Intersect: A ∩ B */
export function csgIntersect(meshA: CadTriangleMesh, meshB: CadTriangleMesh): CadTriangleMesh {
  if (meshA.indices.length === 0 || meshB.indices.length === 0) return createEmptyMesh();
  if (!bboxesOverlap(computeBoundingBox(meshA), computeBoundingBox(meshB))) {
    return createEmptyMesh();
  }
  const a = new BspNode(meshToCsgPolys(meshA));
  const b = new BspNode(meshToCsgPolys(meshB));
  a.invert();
  b.clipTo(a);
  b.invert();
  a.clipTo(b);
  b.clipTo(a);
  a.build(b.allPolygons());
  a.invert();
  return csgPolysToMesh(a.allPolygons());
}

// ============================================================================
// 2. Document Boolean Evaluation (Tinkercad/OpenSCAD Solid + Cut + Intersect)
// ============================================================================

export interface EvaluatedRenderSolid {
  feature: CadFeature;
  mesh: CadTriangleMesh;
  isGhostCut?: boolean;
}

/**
 * Evaluates all visible features in a CadDocument with full CSG Boolean support:
 * - Solid features stay multi-colored and distinct.
 * - Any feature with `booleanOp === 'cut'` truly subtracts from all preceding solid features!
 * - Any feature with `booleanOp === 'intersect'` intersects preceding solid features.
 * - Cut tools are also returned as translucent ghost previews (`isGhostCut: true`) for easy editing.
 */
export function evaluateDocumentRenderSolids(doc: CadDocument): {
  solids: EvaluatedRenderSolid[];
  ghostCuts: EvaluatedRenderSolid[];
  combinedSolidMesh: CadTriangleMesh;
} {
  const solids: EvaluatedRenderSolid[] = [];
  const ghostCuts: EvaluatedRenderSolid[] = [];

  for (const feat of doc.features) {
    if (!feat.visible) continue;
    const mesh = buildFeatureMesh(feat);
    if (mesh.indices.length === 0) continue;

    const op = feat.booleanOp ?? 'solid';
    if (op === 'cut') {
      ghostCuts.push({ feature: feat, mesh, isGhostCut: true });
      for (let i = 0; i < solids.length; i++) {
        solids[i] = {
          ...solids[i],
          mesh: csgSubtract(solids[i].mesh, mesh),
        };
      }
    } else if (op === 'intersect') {
      ghostCuts.push({ feature: feat, mesh, isGhostCut: true });
      for (let i = 0; i < solids.length; i++) {
        solids[i] = {
          ...solids[i],
          mesh: csgIntersect(solids[i].mesh, mesh),
        };
      }
    } else {
      solids.push({ feature: feat, mesh });
    }
  }

  const nonEmptySolids = solids.filter((s) => s.mesh.indices.length > 0);
  const combinedSolidMesh = mergeMeshes(nonEmptySolids.map((s) => s.mesh));
  return { solids: nonEmptySolids, ghostCuts, combinedSolidMesh };
}

// ============================================================================
// 3. Two-Part CNC / 3D-Print Mold Generator (Core & Cavity + Alignment Pins)
// ============================================================================

export interface MoldSplitOptions {
  wallMm?: number;
  clearanceMm?: number;
  dowelDiameterMm?: number;
  includeSprue?: boolean;
  sprueDiameterMm?: number;
}

function buildQuickBox(
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number
): CadTriangleMesh {
  const verts = new Float32Array([
    minX, minY, minZ,
    maxX, minY, minZ,
    maxX, maxY, minZ,
    minX, maxY, minZ,
    minX, minY, maxZ,
    maxX, minY, maxZ,
    maxX, maxY, maxZ,
    minX, maxY, maxZ,
  ]);
  const indices = new Uint32Array([
    0, 3, 2, 0, 2, 1, // -Z
    4, 5, 6, 4, 6, 7, // +Z
    0, 1, 5, 0, 5, 4, // -Y
    1, 2, 6, 1, 6, 5, // +X
    2, 3, 7, 2, 7, 6, // +Y
    3, 0, 4, 3, 4, 7, // -X
  ]);
  return { vertices: verts, indices, normals: computeFaceNormals(verts, indices) };
}

function buildQuickCylinder(
  cx: number,
  cy: number,
  z0: number,
  z1: number,
  radius: number,
  segs = 16
): CadTriangleMesh {
  const verts: number[] = [];
  const idx: number[] = [];
  const addV = (x: number, y: number, z: number) => {
    const id = verts.length / 3;
    verts.push(x, y, z);
    return id;
  };
  const bc = addV(cx, cy, z0);
  const tc = addV(cx, cy, z1);
  const bot: number[] = [];
  const top: number[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    bot.push(addV(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius, z0));
    top.push(addV(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius, z1));
  }
  for (let i = 0; i < segs; i++) {
    const n = (i + 1) % segs;
    idx.push(bot[i], bot[n], top[n], bot[i], top[n], top[i]);
    idx.push(tc, top[i], top[n]);
    idx.push(bc, bot[n], bot[i]);
  }
  const vArr = new Float32Array(verts);
  const iArr = new Uint32Array(idx);
  return { vertices: vArr, indices: iArr, normals: computeFaceNormals(vArr, iArr) };
}

function scaleMeshFromCenter(mesh: CadTriangleMesh, sx: number, sy: number, sz: number): CadTriangleMesh {
  const bb = computeBoundingBox(mesh);
  const cx = (bb.minX + bb.maxX) * 0.5;
  const cy = (bb.minY + bb.maxY) * 0.5;
  const cz = (bb.minZ + bb.maxZ) * 0.5;
  const outV = new Float32Array(mesh.vertices.length);
  for (let i = 0; i < mesh.vertices.length; i += 3) {
    outV[i] = cx + (mesh.vertices[i] - cx) * sx;
    outV[i + 1] = cy + (mesh.vertices[i + 1] - cy) * sy;
    outV[i + 2] = cz + (mesh.vertices[i + 2] - cz) * sz;
  }
  const indices = new Uint32Array(mesh.indices);
  return { vertices: outV, indices, normals: computeFaceNormals(outV, indices) };
}

/**
 * Automatically generates a real 2-part CNC / 3D-Print Mold (Bottom Core + Top Cavity)
 * by subtracting the target part (inflated by clearanceMm) from upper/lower mold blocks,
 * adding 4 corner alignment dowel pins/sockets and an optional pouring sprue channel!
 */
export function generateTwoPartMoldFromMesh(
  partMesh: CadTriangleMesh,
  partTitle: string,
  options: MoldSplitOptions = {}
): {
  bottomMoldFeature: CadFeature;
  topMoldFeature: CadFeature;
  partingZ: number;
  moldDimensionsMm: { length: number; width: number; height: number };
} {
  const wall = Math.max(4, options.wallMm ?? 7);
  const clearance = Math.max(0, Math.min(1.5, options.clearanceMm ?? 0.25));
  const dowelD = Math.max(2.5, Math.min(8, options.dowelDiameterMm ?? 4));
  const includeSprue = options.includeSprue ?? true;
  const sprueD = Math.max(3, Math.min(12, options.sprueDiameterMm ?? 5));

  const bb = computeBoundingBox(partMesh);
  const partingZ = (bb.minZ + bb.maxZ) * 0.5;
  const cx = (bb.minX + bb.maxX) * 0.5;
  const cy = (bb.minY + bb.maxY) * 0.5;

  // Apply uniform clearance expansion to part mesh for mold release tolerance
  const sx = bb.lengthMm > 1 ? (bb.lengthMm + clearance * 2) / bb.lengthMm : 1;
  const sy = bb.widthMm > 1 ? (bb.widthMm + clearance * 2) / bb.widthMm : 1;
  const sz = bb.heightMm > 1 ? (bb.heightMm + clearance * 2) / bb.heightMm : 1;
  const cavityTool = clearance > 0.01 ? scaleMeshFromCenter(partMesh, sx, sy, sz) : partMesh;

  const minX = bb.minX - wall - dowelD;
  const maxX = bb.maxX + wall + dowelD;
  const minY = bb.minY - wall - dowelD;
  const maxY = bb.maxY + wall + dowelD;
  const minZ = bb.minZ - wall;
  const maxZ = bb.maxZ + wall;

  // Raw bottom & top mold blocks split at partingZ
  const rawBottom = buildQuickBox(minX, maxX, minY, maxY, minZ, partingZ);
  const rawTop = buildQuickBox(minX, maxX, minY, maxY, partingZ, maxZ);

  // Subtract actual part cavity from both halves
  let bottomMesh = csgSubtract(rawBottom, cavityTool);
  let topMesh = csgSubtract(rawTop, cavityTool);

  // Add 4 corner alignment dowel pins on bottom mold & matching sockets on top mold
  const pinInset = dowelD * 0.85 + 2;
  const corners: [number, number][] = [
    [minX + pinInset, minY + pinInset],
    [maxX - pinInset, minY + pinInset],
    [maxX - pinInset, maxY - pinInset],
    [minX + pinInset, maxY - pinInset],
  ];
  const pinH = Math.min(4.5, wall * 0.6);
  const pinMeshes: CadTriangleMesh[] = [];
  for (const [px, py] of corners) {
    pinMeshes.push(buildQuickCylinder(px, py, partingZ, partingZ + pinH, dowelD / 2, 12));
    const socket = buildQuickCylinder(px, py, partingZ - 0.5, partingZ + pinH + 0.5, dowelD / 2 + clearance, 12);
    topMesh = csgSubtract(topMesh, socket);
  }
  bottomMesh = mergeMeshes([bottomMesh, ...pinMeshes]);

  // Optional vertical pouring sprue through top mold into cavity
  if (includeSprue) {
    const sprue = buildQuickCylinder(cx, cy, partingZ, maxZ + 1, sprueD / 2, 14);
    topMesh = csgSubtract(topMesh, sprue);
  }

  const bottomMoldFeature: CadFeature = {
    id: nextCadId('mold-bot'),
    name: `${partTitle} — Core (Bottom Mold)`,
    kind: 'imported_mesh',
    booleanOp: 'solid',
    visible: true,
    color: '#0284c7',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    params: {},
    rawMesh: bottomMesh,
    sourceFileName: 'generated_bottom_mold.stl',
  };

  const topMoldFeature: CadFeature = {
    id: nextCadId('mold-top'),
    name: `${partTitle} — Cavity (Top Mold)`,
    kind: 'imported_mesh',
    booleanOp: 'solid',
    visible: true,
    color: '#f59e0b',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    params: {},
    rawMesh: topMesh,
    sourceFileName: 'generated_top_mold.stl',
  };

  return {
    bottomMoldFeature,
    topMoldFeature,
    partingZ,
    moldDimensionsMm: {
      length: maxX - minX,
      width: maxY - minY,
      height: maxZ - minZ,
    },
  };
}

// ============================================================================
// 4. Fabrication DFM Analyzer (3D Printability + Watertight + CNC Machinability)
// ============================================================================

export interface FabricationDfmReport {
  isWatertight: boolean;
  openEdgeCount: number;
  overhangAreaPct: number;
  needsSupports: boolean;
  /** FDM 3D Print Estimates */
  layerHeightMm: number;
  infillPct: number;
  layerCount: number;
  estimatedPrintMinutes: number;
  estimatedFilamentGrams: number;
  /** CNC 3-Axis Milling Estimates */
  recommendedStockMm: { x: number; y: number; z: number };
  recommendedEndmillMm: number;
  hasUndercuts: boolean;
  warnings: string[];
}

export function analyzeFabricationDfm(
  mesh: CadTriangleMesh,
  materialId: CadMaterialId,
  options: { layerHeightMm?: number; infillPct?: number } = {}
): FabricationDfmReport {
  const layerHeightMm = options.layerHeightMm ?? 0.2;
  const infillPct = Math.max(10, Math.min(100, options.infillPct ?? 25));
  const metrics = computeMeshMetrics(mesh, materialId);
  const mat = getMaterialSpec(materialId);
  const bb = metrics.bbox;

  const v = mesh.vertices;
  const idx = mesh.indices;
  const n = mesh.normals;
  const triCount = Math.floor(idx.length / 3);

  // Quantized undirected edge frequency audit (watertight manifold => every edge has even count >= 2)
  const edgeCounts = new Map<string, number>();
  const quantKey = (vi: number) => {
    const o = vi * 3;
    return `${Math.round(v[o] * 200)},${Math.round(v[o + 1] * 200)},${Math.round(v[o + 2] * 200)}`;
  };

  let totalArea = 0;
  let overhangArea = 0;
  const zFloorTol = bb.minZ + 0.35;

  for (let t = 0; t < triCount; t++) {
    const a = idx[t * 3];
    const b = idx[t * 3 + 1];
    const c = idx[t * 3 + 2];
    const ks = [quantKey(a), quantKey(b), quantKey(c)];
    for (let e = 0; e < 3; e++) {
      const k1 = ks[e];
      const k2 = ks[(e + 1) % 3];
      const edgeKey = k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`;
      edgeCounts.set(edgeKey, (edgeCounts.get(edgeKey) ?? 0) + 1);
    }

    const ax = v[b * 3] - v[a * 3];
    const ay = v[b * 3 + 1] - v[a * 3 + 1];
    const az = v[b * 3 + 2] - v[a * 3 + 2];
    const bx = v[c * 3] - v[a * 3];
    const by = v[c * 3 + 1] - v[a * 3 + 1];
    const bz = v[c * 3 + 2] - v[a * 3 + 2];
    const area = 0.5 * Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx);
    totalArea += area;

    // Downward-facing normal steeper than 45° (nz < -0.707) above the print bed counts as overhang
    const nz = n[t * 3 + 2];
    const avgZ = (v[a * 3 + 2] + v[b * 3 + 2] + v[c * 3 + 2]) / 3;
    if (nz < -0.707 && avgZ > zFloorTol) {
      overhangArea += area;
    }
  }

  let openEdgeCount = 0;
  for (const count of edgeCounts.values()) {
    if (count % 2 !== 0) openEdgeCount++;
  }
  const isWatertight = triCount > 0 && openEdgeCount === 0;
  const overhangAreaPct = totalArea > 1e-6 ? (overhangArea / totalArea) * 100 : 0;
  const needsSupports = overhangAreaPct > 4.5;

  const layerCount = Math.max(1, Math.ceil(bb.heightMm / Math.max(0.05, layerHeightMm)));
  // Shell + infill effective volume model (1.2 mm perimeter wall + internal infill fraction)
  const shellVolCm3 = Math.min(metrics.volumeCm3, (metrics.surfaceAreaMm2 * 1.1) / 1000);
  const coreVolCm3 = Math.max(0, metrics.volumeCm3 - shellVolCm3);
  const effectiveVolCm3 = shellVolCm3 + coreVolCm3 * (infillPct / 100);
  const estimatedFilamentGrams = effectiveVolCm3 * mat.densityGPerCm3;
  // Realistic desktop FDM volumetric flow (~6.5 mm^3/s at 0.2mm, scaled by layer height)
  const flowMm3PerSec = 6.5 * (layerHeightMm / 0.2);
  const estimatedPrintMinutes = Math.max(
    3,
    Math.round(((effectiveVolCm3 * 1000) / Math.max(2, flowMm3PerSec) + layerCount * 1.8) / 60)
  );

  // CNC stock with 4 mm XY / 2 mm Z machining allowance
  const recommendedStockMm = {
    x: Math.ceil(bb.lengthMm + 6),
    y: Math.ceil(bb.widthMm + 6),
    z: Math.ceil(bb.heightMm + 3),
  };
  const minPlanar = Math.min(bb.lengthMm, bb.widthMm);
  const recommendedEndmillMm = minPlanar < 15 ? 2 : minPlanar < 40 ? 3 : 6;

  const warnings: string[] = [];
  if (!isWatertight) {
    warnings.push(`Non-manifold mesh detected (${openEdgeCount} open edges)`);
  }
  if (needsSupports) {
    warnings.push(`Overhang >45° (${overhangAreaPct.toFixed(1)}% area) — enable 3D print supports or split mold`);
  }
  if (bb.lengthMm > 220 || bb.widthMm > 220 || bb.heightMm > 250) {
    warnings.push('Exceeds standard 220×220×250 mm desktop FDM build volume');
  }

  return {
    isWatertight,
    openEdgeCount,
    overhangAreaPct,
    needsSupports,
    layerHeightMm,
    infillPct,
    layerCount,
    estimatedPrintMinutes,
    estimatedFilamentGrams,
    recommendedStockMm,
    recommendedEndmillMm,
    hasUndercuts: overhangAreaPct > 2.5,
    warnings,
  };
}

// ============================================================================
// 5. Real 3-Axis CNC Contour Toolpath & GRBL/Fanuc G-Code Generator (.nc)
// ============================================================================

export interface CncCamParams {
  toolDiameterMm?: number;
  stepDownMm?: number;
  feedRateMmMin?: number;
  plungeRateMmMin?: number;
  spindleRpm?: number;
  safeZMm?: number;
}

export interface CncToolpathResult {
  gcode: string;
  toolpathLoops: CadVec3[][];
  passCount: number;
  estimatedMachiningMinutes: number;
  totalPathLengthMm: number;
}

/** 2D Andrew's Monotone Chain Convex Hull for clean outer CNC contour milling */
function convexHull2D(points: CadPoint2D[]): CadPoint2D[] {
  if (points.length <= 3) return points;
  const pts = [...points].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  const cross = (o: CadPoint2D, a: CadPoint2D, b: CadPoint2D) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: CadPoint2D[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: CadPoint2D[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

/** Outward polygon offset by cutter radius r */
function offsetConvexPoly2D(hull: CadPoint2D[], radius: number): CadPoint2D[] {
  if (hull.length < 3) return hull;
  let cx = 0;
  let cy = 0;
  for (const p of hull) {
    cx += p.x;
    cy += p.y;
  }
  cx /= hull.length;
  cy /= hull.length;
  return hull.map((p) => {
    const dx = p.x - cx;
    const dy = p.y - cy;
    const d = Math.hypot(dx, dy) || 1;
    return { x: p.x + (dx / d) * radius, y: p.y + (dy / d) * radius };
  });
}

/**
 * Generates real 3-Axis CNC contour milling toolpaths and GRBL/Fanuc G-Code (.nc)
 * by slicing the 3D triangle mesh at horizontal Z-levels and offsetting by cutter radius.
 */
export function generateCncGcode(
  mesh: CadTriangleMesh,
  partTitle: string,
  params: CncCamParams = {}
): CncToolpathResult {
  const toolD = Math.max(1, params.toolDiameterMm ?? 3);
  const stepDown = Math.max(0.5, params.stepDownMm ?? 2.5);
  const feed = Math.max(60, params.feedRateMmMin ?? 600);
  const plunge = Math.max(30, params.plungeRateMmMin ?? 180);
  const rpm = Math.max(3000, params.spindleRpm ?? 12000);
  const bb = computeBoundingBox(mesh);
  const safeZ = params.safeZMm ?? bb.maxZ + 6;

  const lines: string[] = [
    `(LabFlow CAD Studio — 3-Axis CNC Contour Program)`,
    `(Part: ${partTitle.replace(/[()]/g, '')})`,
    `(Tool: Flat Endmill D=${toolD.toFixed(2)} mm | Stepdown: ${stepDown.toFixed(2)} mm | Feed: F${feed})`,
    `G21 (Units: Millimeters)`,
    `G90 (Absolute Positioning)`,
    `G17 (XY Plane)`,
    `M3 S${Math.round(rpm)} (Spindle CW)`,
    `G0 Z${safeZ.toFixed(3)}`,
  ];

  const v = mesh.vertices;
  const idx = mesh.indices;
  const triCount = Math.floor(idx.length / 3);
  const toolpathLoops: CadVec3[][] = [];
  let totalPathLengthMm = 0;

  const height = Math.max(0.5, bb.heightMm);
  const passCount = Math.max(1, Math.min(40, Math.ceil(height / stepDown)));

  for (let pass = 1; pass <= passCount; pass++) {
    const zCut = Math.max(bb.minZ, bb.maxZ - pass * stepDown);
    const slicePts: CadPoint2D[] = [];

    // Intersect every triangle with horizontal plane z = zCut
    for (let t = 0; t < triCount; t++) {
      const i0 = idx[t * 3] * 3;
      const i1 = idx[t * 3 + 1] * 3;
      const i2 = idx[t * 3 + 2] * 3;
      const triPts = [
        { x: v[i0], y: v[i0 + 1], z: v[i0 + 2] },
        { x: v[i1], y: v[i1 + 1], z: v[i1 + 2] },
        { x: v[i2], y: v[i2 + 1], z: v[i2 + 2] },
      ];
      for (let e = 0; e < 3; e++) {
        const a = triPts[e];
        const b = triPts[(e + 1) % 3];
        if ((a.z <= zCut && b.z >= zCut) || (b.z <= zCut && a.z >= zCut)) {
          const dz = b.z - a.z;
          const frac = Math.abs(dz) > 1e-6 ? (zCut - a.z) / dz : 0;
          slicePts.push({
            x: a.x + (b.x - a.x) * frac,
            y: a.y + (b.y - a.y) * frac,
          });
        }
      }
    }

    // Fallback to bounding silhouette if Z sits right on flat cap
    if (slicePts.length < 3) {
      slicePts.push(
        { x: bb.minX, y: bb.minY },
        { x: bb.maxX, y: bb.minY },
        { x: bb.maxX, y: bb.maxY },
        { x: bb.minX, y: bb.maxY }
      );
    }

    const hull = convexHull2D(slicePts);
    const offsetLoop = offsetConvexPoly2D(hull, toolD / 2);
    if (offsetLoop.length < 3) continue;

    const loop3d: CadVec3[] = [];
    const start = offsetLoop[0];
    lines.push(`(Pass ${pass}/${passCount} at Z=${zCut.toFixed(3)} mm)`);
    lines.push(`G0 X${start.x.toFixed(3)} Y${start.y.toFixed(3)}`);
    lines.push(`G1 Z${zCut.toFixed(3)} F${plunge.toFixed(0)}`);
    loop3d.push({ x: start.x, y: start.y, z: zCut });

    for (let i = 1; i <= offsetLoop.length; i++) {
      const prev = offsetLoop[i - 1];
      const curr = offsetLoop[i % offsetLoop.length];
      totalPathLengthMm += Math.hypot(curr.x - prev.x, curr.y - prev.y);
      lines.push(`G1 X${curr.x.toFixed(3)} Y${curr.y.toFixed(3)} F${feed.toFixed(0)}`);
      loop3d.push({ x: curr.x, y: curr.y, z: zCut });
    }
    lines.push(`G0 Z${safeZ.toFixed(3)}`);
    toolpathLoops.push(loop3d);
  }

  lines.push(`M5 (Spindle Stop)`);
  lines.push(`G0 X0.000 Y0.000`);
  lines.push(`M30 (Program End)`);

  const estimatedMachiningMinutes = Math.max(
    0.5,
    Number((totalPathLengthMm / feed + passCount * 0.15).toFixed(1))
  );

  return {
    gcode: lines.join('\n') + '\n',
    toolpathLoops,
    passCount,
    estimatedMachiningMinutes,
    totalPathLengthMm,
  };
}

// ============================================================================
// 6. 3D Hand-Drawn Technical Schematic Annotations & Isometric Vector SVG
// ============================================================================

// CadAnnotation3D & CadAnnotation3DKind are imported and re-exported from cadStudioEngine.ts

export interface IsometricCameraParams {
  yaw: number;
  pitch: number;
  distance: number;
  panX: number;
  panY: number;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '8');
  const num = parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(num)) return [100, 116, 139];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

/**
 * Computes exploded world translation offset for a feature relative to the assembly center.
 */
export function computeExplodeOffset(
  featureMesh: CadTriangleMesh,
  assemblyCenter: CadVec3,
  explodeFactor: number,
  featureIndex: number
): CadVec3 {
  if (explodeFactor <= 0.001) return { x: 0, y: 0, z: 0 };
  const bb = computeBoundingBox(featureMesh);
  const fcx = (bb.minX + bb.maxX) * 0.5;
  const fcy = (bb.minY + bb.maxY) * 0.5;
  const fcz = (bb.minZ + bb.maxZ) * 0.5;
  const dx = fcx - assemblyCenter.x;
  const dy = fcy - assemblyCenter.y;
  const dz = fcz - assemblyCenter.z;
  const mag = Math.hypot(dx, dy, dz);
  if (mag < 1.5) {
    // Stacked concentric parts explode vertically along Z cleanly
    return { x: 0, y: 0, z: (featureIndex - 0.5) * 24 * explodeFactor };
  }
  const scale = 1.15 * explodeFactor;
  return { x: dx * scale, y: dy * scale, z: dz * scale + (dz >= 0 ? 10 : -10) * explodeFactor };
}

/**
 * Exports the current 3D view (including Exploded Assembly, Technical Toon shading,
 * 3D hand-drawn curves, 3D flow arrows, and 3D callout labels) as a publication-ready
 * scalable vector SVG for journals, slides, and posters!
 */
export function buildIsometricIllustrationSvg(
  doc: CadDocument,
  camera: IsometricCameraParams,
  options: {
    width?: number;
    height?: number;
    toonStyle?: boolean;
    explodeFactor?: number;
  } = {}
): string {
  const width = options.width ?? 880;
  const height = options.height ?? 560;
  const toonStyle = options.toonStyle ?? true;
  const explodeFactor = options.explodeFactor ?? 0;

  const { solids, combinedSolidMesh } = evaluateDocumentRenderSolids(doc);
  const bb = computeBoundingBox(combinedSolidMesh);
  const cxModel = (bb.minX + bb.maxX) * 0.5;
  const cyModel = (bb.minY + bb.maxY) * 0.5;
  const czModel = (bb.minZ + bb.maxZ) * 0.5;

  const cosY = Math.cos(camera.yaw);
  const sinY = Math.sin(camera.yaw);
  const cosP = Math.cos(camera.pitch);
  const sinP = Math.sin(camera.pitch);
  const fov = Math.min(width, height) * 1.18;
  const camDist = Math.max(25, camera.distance);
  const halfW = width * 0.5;
  const halfH = height * 0.5;

  const projectWorld = (wx: number, wy: number, wz: number): [number, number, number] => {
    const dx = wx - cxModel;
    const dy = wy - cyModel;
    const dz = wz - czModel;
    const rx = dx * cosY - dy * sinY;
    const ry = dx * sinY + dy * cosY;
    const camX = rx;
    const camY = dz * cosP - ry * sinP;
    const camZ = ry * cosP + dz * sinP;
    const denom = Math.max(8, camDist - camZ);
    const s = fov / denom;
    return [halfW + camX * s, halfH - camY * s, camZ];
  };

  const projectDir = (nx: number, ny: number, nz: number): [number, number, number] => {
    const rx = nx * cosY - ny * sinY;
    const ry = nx * sinY + ny * cosY;
    return [rx, nz * cosP - ry * sinP, ry * cosP + nz * sinP];
  };

  interface SvgTri {
    d: string;
    fill: string;
    stroke: string;
    depth: number;
  }
  const tris: SvgTri[] = [];
  const keyL = [0.42, 0.62, 0.66];

  solids.forEach(({ feature, mesh }, fIdx) => {
    const exp = computeExplodeOffset(mesh, { x: cxModel, y: cyModel, z: czModel }, explodeFactor, fIdx);
    const [baseR, baseG, baseB] = hexToRgb(feature.color || '#0ea5e9');
    const v = mesh.vertices;
    const idx = mesh.indices;
    const norms = mesh.normals;
    const triCount = Math.floor(idx.length / 3);
    for (let t = 0; t < triCount; t++) {
      const i0 = idx[t * 3] * 3;
      const i1 = idx[t * 3 + 1] * 3;
      const i2 = idx[t * 3 + 2] * 3;
      const [x0, y0, z0] = projectWorld(v[i0] + exp.x, v[i0 + 1] + exp.y, v[i0 + 2] + exp.z);
      const [x1, y1, z1] = projectWorld(v[i1] + exp.x, v[i1 + 1] + exp.y, v[i1 + 2] + exp.z);
      const [x2, y2, z2] = projectWorld(v[i2] + exp.x, v[i2 + 1] + exp.y, v[i2 + 2] + exp.z);
      const cross2d = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
      if (cross2d > 0) continue;

      const [nx, ny, nz] = projectDir(norms[t * 3], norms[t * 3 + 1], norms[t * 3 + 2]);
      const dot = Math.max(0, nx * keyL[0] + ny * keyL[1] + nz * keyL[2]);
      // Technical Toon / Cel Shading quantizes lighting into 3 crisp illustration bands
      const shade = toonStyle
        ? dot > 0.65
          ? 1.12
          : dot > 0.25
            ? 0.86
            : 0.62
        : 0.35 + dot * 0.72;
      const r = Math.min(255, Math.round(baseR * shade));
      const g = Math.min(255, Math.round(baseG * shade));
      const b = Math.min(255, Math.round(baseB * shade));
      tris.push({
        d: `M${x0.toFixed(1)},${y0.toFixed(1)}L${x1.toFixed(1)},${y1.toFixed(1)}L${x2.toFixed(1)},${y2.toFixed(1)}Z`,
        fill: `rgb(${r},${g},${b})`,
        stroke: toonStyle ? 'rgba(15,23,42,0.42)' : 'rgba(15,23,42,0.18)',
        depth: (z0 + z1 + z2) / 3,
      });
    }
  });

  tris.sort((a, b) => a.depth - b.depth);

  // Render 3D schematic annotations (freehand strokes, flow arrows, callouts)
  const annSvg: string[] = [];
  for (const ann of doc.annotations3d ?? []) {
    if (ann.points.length < 2) continue;
    const pts = ann.points.map((p) => projectWorld(p.x, p.y, p.z));
    const sw = ann.strokeWidth ?? 2.2;
    const dash = ann.dashed ? ' stroke-dasharray="6 4"' : '';

    if (ann.kind === 'freehand') {
      const pathD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
      annSvg.push(
        `<path d="${pathD}" fill="none" stroke="${escapeXml(ann.color)}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"${dash} />`
      );
    } else if (ann.kind === 'arrow') {
      const a = pts[0];
      const b = pts[pts.length - 1];
      const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const headLen = 11;
      const h1x = b[0] - headLen * Math.cos(angle - 0.42);
      const h1y = b[1] - headLen * Math.sin(angle - 0.42);
      const h2x = b[0] - headLen * Math.cos(angle + 0.42);
      const h2y = b[1] - headLen * Math.sin(angle + 0.42);
      annSvg.push(
        `<line x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}" stroke="${escapeXml(ann.color)}" stroke-width="${sw}"${dash} />`,
        `<polygon points="${b[0].toFixed(1)},${b[1].toFixed(1)} ${h1x.toFixed(1)},${h1y.toFixed(1)} ${h2x.toFixed(1)},${h2y.toFixed(1)}" fill="${escapeXml(ann.color)}" />`
      );
      if (ann.text) {
        const mx = (a[0] + b[0]) * 0.5;
        const my = (a[1] + b[1]) * 0.5 - 8;
        annSvg.push(
          `<text x="${mx.toFixed(1)}" y="${my.toFixed(1)}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="12" font-weight="700" fill="${escapeXml(ann.color)}">${escapeXml(ann.text)}</text>`
        );
      }
    } else if (ann.kind === 'callout') {
      const anchor = pts[0];
      const tip = pts[pts.length - 1];
      const label = ann.text || 'Label';
      const boxW = Math.max(76, label.length * 9 + 18);
      annSvg.push(
        `<circle cx="${anchor[0].toFixed(1)}" cy="${anchor[1].toFixed(1)}" r="3.5" fill="${escapeXml(ann.color)}" />`,
        `<line x1="${anchor[0].toFixed(1)}" y1="${anchor[1].toFixed(1)}" x2="${tip[0].toFixed(1)}" y2="${tip[1].toFixed(1)}" stroke="${escapeXml(ann.color)}" stroke-width="1.6" />`,
        `<rect x="${(tip[0] - boxW / 2).toFixed(1)}" y="${(tip[1] - 12).toFixed(1)}" width="${boxW}" height="22" rx="3" fill="#ffffff" stroke="${escapeXml(ann.color)}" stroke-width="1.4" />`,
        `<text x="${tip[0].toFixed(1)}" y="${(tip[1] + 3).toFixed(1)}" text-anchor="middle" font-family="Inter, system-ui, sans-serif" font-size="11.5" font-weight="700" fill="#0f172a">${escapeXml(label)}</text>`
      );
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
  <rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff" />
  <rect x="12" y="12" width="${width - 24}" height="${height - 24}" fill="none" stroke="#e2e8f0" stroke-width="1.2" />
  <g stroke-linejoin="round" stroke-width="${toonStyle ? '0.75' : '0.45'}">
    ${tris.map((t) => `<path d="${t.d}" fill="${t.fill}" stroke="${t.stroke}" />`).join('\n    ')}
  </g>
  <g>
    ${annSvg.join('\n    ')}
  </g>
  <text x="24" y="${height - 22}" font-family="Inter, system-ui, sans-serif" font-size="12" font-weight="700" fill="#334155">${escapeXml(doc.title || '3D Technical Schematic')}</text>
  <text x="${width - 24}" y="${height - 22}" text-anchor="end" font-family="ui-monospace, monospace" font-size="10.5" fill="#64748b">${bb.lengthMm.toFixed(1)} × ${bb.widthMm.toFixed(1)} × ${bb.heightMm.toFixed(1)} mm · LabFlow CAD Studio</text>
</svg>`;
}

// ============================================================================
// 7. OpenSCAD-Style Parametric Mini-Script Compiler
// ============================================================================

/**
 * Compiles concise OpenSCAD-inspired parametric commands into live CadFeature items:
 * Examples:
 *   box(40, 40, 12)
 *   chamfer_box(40, 40, 12, 2)
 *   cut cylinder(20, 14) at(0, 0, 2)
 *   cut bolt(3, 14) circle(4, 15)
 *   tube(30, 18, 22) at(0, 0, 12)
 */
export function parseMiniCadScript(script: string): CadFeature[] {
  const features: CadFeature[] = [];
  const statements = script
    .split(/[;\n]+/)
    .map((s) => s.replace(/\/\/.*$/, '').trim())
    .filter(Boolean);

  for (const stmt of statements) {
    let rest = stmt;
    let booleanOp: 'solid' | 'cut' | 'intersect' = 'solid';
    if (/^cut\s+/i.test(rest)) {
      booleanOp = 'cut';
      rest = rest.replace(/^cut\s+/i, '');
    } else if (/^intersect\s+/i.test(rest)) {
      booleanOp = 'intersect';
      rest = rest.replace(/^intersect\s+/i, '');
    }

    // Optional position: at(x, y, z)
    let pos: CadVec3 = { x: 0, y: 0, z: 0 };
    const atMatch = rest.match(/at\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)/i);
    if (atMatch) {
      pos = { x: parseFloat(atMatch[1]), y: parseFloat(atMatch[2]), z: parseFloat(atMatch[3]) };
      rest = rest.replace(atMatch[0], '').trim();
    }

    // Optional circular pattern: circle(count, radius)
    let patternMode: 'none' | 'linear' | 'circular' = 'none';
    let patternCount = 1;
    let patternRadius = 16;
    const circMatch = rest.match(/circle\(\s*(\d+)\s*,\s*([-\d.]+)\s*\)/i);
    if (circMatch) {
      patternMode = 'circular';
      patternCount = Math.max(2, Math.min(24, parseInt(circMatch[1], 10)));
      patternRadius = Math.max(2, parseFloat(circMatch[2]));
      rest = rest.replace(circMatch[0], '').trim();
    }

    const numList = (m: RegExpMatchArray | null) =>
      m ? m[1].split(',').map((n) => parseFloat(n.trim())).filter(Number.isFinite) : [];

    const color = booleanOp === 'cut' ? '#ef4444' : '#0284c7';

    if (/^chamfer_box\(/i.test(rest)) {
      const nums = numList(rest.match(/chamfer_box\(([^)]+)\)/i));
      features.push({
        id: nextCadId('scad'),
        name: booleanOp === 'cut' ? 'Cut Chamfer Cavity' : 'Chamfer Block',
        kind: 'chamfer_box',
        booleanOp,
        visible: true,
        color,
        position: pos,
        rotation: { x: 0, y: 0, z: 0 },
        params: {
          width: nums[0] ?? 40,
          depth: nums[1] ?? 40,
          height: nums[2] ?? 12,
          chamfer: nums[3] ?? 2,
          patternMode,
          patternCount,
          patternRadius,
        },
      });
    } else if (/^box\(/i.test(rest)) {
      const nums = numList(rest.match(/box\(([^)]+)\)/i));
      features.push({
        id: nextCadId('scad'),
        name: booleanOp === 'cut' ? 'Cut Box Pocket' : 'Script Box',
        kind: 'box',
        booleanOp,
        visible: true,
        color,
        position: pos,
        rotation: { x: 0, y: 0, z: 0 },
        params: {
          width: nums[0] ?? 30,
          depth: nums[1] ?? 30,
          height: nums[2] ?? 10,
          patternMode,
          patternCount,
          patternRadius,
        },
      });
    } else if (/^cylinder\(/i.test(rest)) {
      const nums = numList(rest.match(/cylinder\(([^)]+)\)/i));
      features.push({
        id: nextCadId('scad'),
        name: booleanOp === 'cut' ? 'Cut Bore Hole' : 'Script Cylinder',
        kind: 'cylinder',
        booleanOp,
        visible: true,
        color,
        position: pos,
        rotation: { x: 0, y: 0, z: 0 },
        params: {
          diameter: nums[0] ?? 20,
          height: nums[1] ?? 15,
          segments: 24,
          patternMode,
          patternCount,
          patternRadius,
        },
      });
    } else if (/^tube\(/i.test(rest)) {
      const nums = numList(rest.match(/tube\(([^)]+)\)/i));
      features.push({
        id: nextCadId('scad'),
        name: 'Script Tube',
        kind: 'tube',
        booleanOp,
        visible: true,
        color,
        position: pos,
        rotation: { x: 0, y: 0, z: 0 },
        params: {
          outerDiameter: nums[0] ?? 26,
          innerDiameter: nums[1] ?? 16,
          height: nums[2] ?? 18,
          segments: 28,
          patternMode,
          patternCount,
          patternRadius,
        },
      });
    } else if (/^bolt\(/i.test(rest)) {
      const nums = numList(rest.match(/bolt\(([^)]+)\)/i));
      const mSize = nums[0] ?? 3;
      features.push({
        id: nextCadId('scad'),
        name: `M${mSize} Bolt Cut`,
        kind: 'bolt_hole',
        booleanOp: booleanOp === 'solid' ? 'cut' : booleanOp,
        visible: true,
        color: '#ef4444',
        position: pos,
        rotation: { x: 0, y: 0, z: 0 },
        params: {
          diameter: mSize + 0.3,
          headDiameter: mSize * 1.9,
          headDepth: mSize * 0.9,
          height: nums[1] ?? 16,
          patternMode,
          patternCount,
          patternRadius,
        },
      });
    }
  }

  return features;
}

export { vAdd };
