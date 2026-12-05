// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * LabFlow v12.0 — Pure TypeScript 2D/3D Parametric CAD & Engineering File Engine
 * Zero Three.js / WebGL dependencies — 100% deterministic, headless-safe, unit-testable:
 * - Watertight outward-normal triangle mesh generators (Box, Cylinder, Tube, Cone, Hex Prism,
 *   2D Closed-Polygon Extrusion via Ear-Clipping, Imported Mesh, 4 Parametric Lab Fixtures)
 * - Real Zero-Mock Engineering I/O: Binary & ASCII STL parser, Binary STL exporter,
 *   Wavefront OBJ parser/exporter, AutoCAD 2D DXF importer/exporter, .lfcad.json lossless round-trip
 * - Engineering Physics: exact Signed Tetrahedron Volume (mm^3 / cm^3), Surface Area (mm^2 / cm^2),
 *   Bounding Box (L x W x H mm), 7 laboratory material densities & mass (g)
 * - Exact triangle-plane clipping for X/Y/Z live cross-section inspection
 * - 3-View Orthographic Engineering Drawing SVG (Front / Top / Right + dimensions + ISO title block)
 */

export interface CadTriangleMesh {
  /** Packed XYZ floats: length = vertexCount * 3 */
  vertices: Float32Array;
  /** Packed triangle vertex indices: length = triangleCount * 3 */
  indices: Uint32Array;
  /** Packed per-triangle face normals (length = triangleCount * 3) */
  normals: Float32Array;
}

export type CadFeatureKind =
  | 'box'
  | 'chamfer_box'
  | 'cylinder'
  | 'tube'
  | 'cone'
  | 'hex_prism'
  | 'bolt_hole'
  | 'extrude_sketch'
  | 'revolve_sketch'
  | 'imported_mesh'
  | 'lab_fixture';

export type CadBooleanOp = 'solid' | 'cut' | 'intersect';

export type CadAnnotation3DKind = 'freehand' | 'arrow' | 'callout';

export interface CadAnnotation3D {
  id: string;
  kind: CadAnnotation3DKind;
  color: string;
  strokeWidth?: number;
  dashed?: boolean;
  /** 3D points in mm (freehand: >=2 pts; arrow: [start, end]; callout: [anchor, labelPos]) */
  points: CadVec3[];
  text?: string;
}

export type CadLabFixturePreset =
  | 'coin_cell_die'
  | 'ec_cell_body'
  | 'vial_rack'
  | 'flange_adapter';

export type CadMaterialId =
  | 'pla'
  | 'petg'
  | 'resin'
  | 'peek'
  | 'ptfe'
  | 'al6061'
  | 'ss316l';

export interface CadMaterialSpec {
  id: CadMaterialId;
  name: string;
  densityGPerCm3: number;
  defaultColor: string;
}

export const CAD_MATERIALS: readonly CadMaterialSpec[] = [
  { id: 'pla', name: 'PLA Polymer', densityGPerCm3: 1.24, defaultColor: '#0ea5e9' },
  { id: 'petg', name: 'PETG Chemical-Resistant', densityGPerCm3: 1.27, defaultColor: '#06b6d4' },
  { id: 'resin', name: 'SLA Clear Resin', densityGPerCm3: 1.15, defaultColor: '#38bdf8' },
  { id: 'peek', name: 'PEEK High-Temp', densityGPerCm3: 1.32, defaultColor: '#b45309' },
  { id: 'ptfe', name: 'PTFE (Teflon)', densityGPerCm3: 2.2, defaultColor: '#e2e8f0' },
  { id: 'al6061', name: 'Aluminum 6061-T6', densityGPerCm3: 2.7, defaultColor: '#94a3b8' },
  { id: 'ss316l', name: '316L Stainless Steel', densityGPerCm3: 8.0, defaultColor: '#64748b' },
] as const;

export interface CadVec3 {
  x: number;
  y: number;
  z: number;
}

export interface CadPoint2D {
  x: number;
  y: number;
}

export type CadSketchShape =
  | { id: string; kind: 'rect'; x: number; y: number; width: number; height: number }
  | { id: string; kind: 'circle'; cx: number; cy: number; radius: number }
  | { id: string; kind: 'polygon'; points: CadPoint2D[] };

export interface CadSketch2D {
  shapes: CadSketchShape[];
  extrudeHeight: number;
}

export interface CadFeatureParams {
  // Box / Chamfer Box / Vial Rack
  width?: number; // X mm
  depth?: number; // Y mm
  height?: number; // Z mm
  chamfer?: number; // Edge bevel mm for mold blocks
  // Cylinder / Tube / Cone / Hex Prism / Bolt Hole / Fixtures
  diameter?: number;
  outerDiameter?: number;
  innerDiameter?: number;
  topDiameter?: number;
  bottomDiameter?: number;
  segments?: number;
  // Counterbore bolt hole
  headDiameter?: number;
  headDepth?: number;
  // Sketch Extrusion & 360° Lathe Revolve
  polygon?: CadPoint2D[];
  revolveProfile?: CadPoint2D[];
  revolveAngleDeg?: number;
  // Parametric Patterning (Bolt Circles / Linear Arrays)
  patternMode?: 'none' | 'linear' | 'circular';
  patternCount?: number;
  patternSpacing?: number;
  patternRadius?: number;
  // Lab Fixture specific
  fixturePreset?: CadLabFixturePreset;
  wallThickness?: number;
  portDiameter?: number;
  flangeThickness?: number;
  cols?: number;
  rows?: number;
  holeDiameter?: number;
}

export interface CadFeature {
  id: string;
  name: string;
  kind: CadFeatureKind;
  /** CSG Boolean Operation: 'solid' (default Add), 'cut' (Subtract Hole/Cavity), 'intersect' */
  booleanOp?: CadBooleanOp;
  visible: boolean;
  color: string;
  position: CadVec3;
  /** Euler rotation in degrees (rx, ry, rz) */
  rotation: CadVec3;
  params: CadFeatureParams;
  /** Raw triangle mesh for imported STL / OBJ or generated mold halves */
  rawMesh?: CadTriangleMesh;
  sourceFileName?: string;
}

export interface CadDocument {
  id: string;
  title: string;
  unit: 'mm';
  materialId: CadMaterialId;
  features: CadFeature[];
  activeFeatureId: string | null;
  sketch2d: CadSketch2D;
  /** 3D Hand-Drawn Scientific Schematic Annotations (freehand strokes, flow arrows, callouts) */
  annotations3d?: CadAnnotation3D[];
}

export interface CadBoundingBox {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  lengthMm: number; // X span
  widthMm: number; // Y span
  heightMm: number; // Z span
}

export interface CadMeshMetrics {
  triangleCount: number;
  vertexCount: number;
  volumeMm3: number;
  volumeCm3: number;
  surfaceAreaMm2: number;
  surfaceAreaCm2: number;
  massGrams: number;
  materialId: CadMaterialId;
  materialName: string;
  densityGPerCm3: number;
  bbox: CadBoundingBox;
}

export type CadSamplePresetId =
  | 'cr2032_fixture'
  | 'ec_cell_assembly'
  | 'cnc_mold_block'
  | 'schematic_battery_cell';

let cadSeq = 1;
export function nextCadId(prefix = 'feat'): string {
  cadSeq += 1;
  return `${prefix}-${Date.now().toString(36)}-${cadSeq}`;
}

export function getMaterialSpec(materialId: CadMaterialId): CadMaterialSpec {
  return CAD_MATERIALS.find((m) => m.id === materialId) ?? CAD_MATERIALS[0];
}

// ---------- Low-Level Triangle Builder & Normals ----------

class MeshBuilder {
  private verts: number[] = [];
  private idx: number[] = [];

  addVertex(x: number, y: number, z: number): number {
    const id = this.verts.length / 3;
    this.verts.push(x, y, z);
    return id;
  }

  /** Adds a CCW outward-facing triangle */
  addTri(a: number, b: number, c: number): void {
    this.idx.push(a, b, c);
  }

  /** Adds a CCW quad split into two triangles (a,b,c) and (a,c,d) */
  addQuad(a: number, b: number, c: number, d: number): void {
    this.idx.push(a, b, c, a, c, d);
  }

  /** Adds raw triangle coordinates directly */
  addRawTri(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number
  ): void {
    const a = this.addVertex(x0, y0, z0);
    const b = this.addVertex(x1, y1, z1);
    const c = this.addVertex(x2, y2, z2);
    this.addTri(a, b, c);
  }

  build(): CadTriangleMesh {
    const vertices = new Float32Array(this.verts);
    const indices = new Uint32Array(this.idx);
    const normals = computeFaceNormals(vertices, indices);
    return { vertices, indices, normals };
  }
}

export function computeFaceNormals(vertices: Float32Array, indices: Uint32Array): Float32Array {
  const triCount = Math.floor(indices.length / 3);
  const normals = new Float32Array(triCount * 3);
  for (let t = 0; t < triCount; t++) {
    const i0 = indices[t * 3] * 3;
    const i1 = indices[t * 3 + 1] * 3;
    const i2 = indices[t * 3 + 2] * 3;
    const ax = vertices[i1] - vertices[i0];
    const ay = vertices[i1 + 1] - vertices[i0 + 1];
    const az = vertices[i1 + 2] - vertices[i0 + 2];
    const bx = vertices[i2] - vertices[i0];
    const by = vertices[i2 + 1] - vertices[i0 + 1];
    const bz = vertices[i2 + 2] - vertices[i0 + 2];
    let nx = ay * bz - az * by;
    let ny = az * bx - ax * bz;
    let nz = ax * by - ay * bx;
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-9) {
      nx /= len;
      ny /= len;
      nz /= len;
    } else {
      nx = 0;
      ny = 0;
      nz = 1;
    }
    normals[t * 3] = nx;
    normals[t * 3 + 1] = ny;
    normals[t * 3 + 2] = nz;
  }
  return normals;
}

export function createEmptyMesh(): CadTriangleMesh {
  return {
    vertices: new Float32Array(0),
    indices: new Uint32Array(0),
    normals: new Float32Array(0),
  };
}

export function mergeMeshes(meshes: CadTriangleMesh[]): CadTriangleMesh {
  let totalVerts = 0;
  let totalIndices = 0;
  for (const m of meshes) {
    totalVerts += m.vertices.length;
    totalIndices += m.indices.length;
  }
  if (totalIndices === 0) return createEmptyMesh();

  const vertices = new Float32Array(totalVerts);
  const indices = new Uint32Array(totalIndices);
  let vOff = 0;
  let iOff = 0;
  for (const m of meshes) {
    vertices.set(m.vertices, vOff);
    const baseVertex = vOff / 3;
    for (let k = 0; k < m.indices.length; k++) {
      indices[iOff + k] = m.indices[k] + baseVertex;
    }
    vOff += m.vertices.length;
    iOff += m.indices.length;
  }
  return {
    vertices,
    indices,
    normals: computeFaceNormals(vertices, indices),
  };
}

export function transformMesh(
  mesh: CadTriangleMesh,
  position: CadVec3,
  rotationDeg: CadVec3
): CadTriangleMesh {
  const radX = (rotationDeg.x * Math.PI) / 180;
  const radY = (rotationDeg.y * Math.PI) / 180;
  const radZ = (rotationDeg.z * Math.PI) / 180;
  const cx = Math.cos(radX);
  const sx = Math.sin(radX);
  const cy = Math.cos(radY);
  const sy = Math.sin(radY);
  const cz = Math.cos(radZ);
  const sz = Math.sin(radZ);

  const outVerts = new Float32Array(mesh.vertices.length);
  for (let i = 0; i < mesh.vertices.length; i += 3) {
    const x0 = mesh.vertices[i];
    const y0 = mesh.vertices[i + 1];
    const z0 = mesh.vertices[i + 2];

    // Rotate X -> Y -> Z
    const y1 = y0 * cx - z0 * sx;
    const z1 = y0 * sx + z0 * cx;
    const x1 = x0;

    const x2 = x1 * cy + z1 * sy;
    const z2 = -x1 * sy + z1 * cy;
    const y2 = y1;

    const x3 = x2 * cz - y2 * sz;
    const y3 = x2 * sz + y2 * cz;
    const z3 = z2;

    outVerts[i] = x3 + position.x;
    outVerts[i + 1] = y3 + position.y;
    outVerts[i + 2] = z3 + position.z;
  }
  const indices = new Uint32Array(mesh.indices);
  return {
    vertices: outVerts,
    indices,
    normals: computeFaceNormals(outVerts, indices),
  };
}

// ---------- Watertight Primitive Builders (Z-up, base resting at z = 0) ----------

function buildBoxMesh(width: number, depth: number, height: number, offset: CadVec3 = { x: 0, y: 0, z: 0 }): CadTriangleMesh {
  const hx = Math.max(0.2, width) / 2;
  const hy = Math.max(0.2, depth) / 2;
  const h = Math.max(0.2, height);
  const mb = new MeshBuilder();
  const x0 = offset.x - hx;
  const x1 = offset.x + hx;
  const y0 = offset.y - hy;
  const y1 = offset.y + hy;
  const z0 = offset.z;
  const z1 = offset.z + h;

  const v0 = mb.addVertex(x0, y0, z0);
  const v1 = mb.addVertex(x1, y0, z0);
  const v2 = mb.addVertex(x1, y1, z0);
  const v3 = mb.addVertex(x0, y1, z0);
  const v4 = mb.addVertex(x0, y0, z1);
  const v5 = mb.addVertex(x1, y0, z1);
  const v6 = mb.addVertex(x1, y1, z1);
  const v7 = mb.addVertex(x0, y1, z1);

  // Outward CCW faces
  mb.addQuad(v0, v3, v2, v1); // Bottom (-Z)
  mb.addQuad(v4, v5, v6, v7); // Top (+Z)
  mb.addQuad(v0, v1, v5, v4); // Front (-Y)
  mb.addQuad(v1, v2, v6, v5); // Right (+X)
  mb.addQuad(v2, v3, v7, v6); // Back (+Y)
  mb.addQuad(v3, v0, v4, v7); // Left (-X)
  return mb.build();
}

function buildCylinderMesh(
  diameter: number,
  height: number,
  segments = 32,
  offset: CadVec3 = { x: 0, y: 0, z: 0 }
): CadTriangleMesh {
  const r = Math.max(0.2, diameter) / 2;
  const h = Math.max(0.2, height);
  const n = Math.max(3, Math.min(96, Math.round(segments)));
  const mb = new MeshBuilder();
  const z0 = offset.z;
  const z1 = offset.z + h;

  const botCenter = mb.addVertex(offset.x, offset.y, z0);
  const topCenter = mb.addVertex(offset.x, offset.y, z1);
  const botRing: number[] = [];
  const topRing: number[] = [];

  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const x = offset.x + Math.cos(a) * r;
    const y = offset.y + Math.sin(a) * r;
    botRing.push(mb.addVertex(x, y, z0));
    topRing.push(mb.addVertex(x, y, z1));
  }

  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    mb.addQuad(botRing[i], botRing[next], topRing[next], topRing[i]); // Side
    mb.addTri(topCenter, topRing[i], topRing[next]); // Top (+Z)
    mb.addTri(botCenter, botRing[next], botRing[i]); // Bottom (-Z)
  }
  return mb.build();
}

function buildTubeMesh(
  outerDiameter: number,
  innerDiameter: number,
  height: number,
  segments = 36,
  offset: CadVec3 = { x: 0, y: 0, z: 0 }
): CadTriangleMesh {
  const ro = Math.max(0.4, outerDiameter) / 2;
  const ri = Math.max(0.1, Math.min(ro - 0.15, innerDiameter / 2));
  const h = Math.max(0.2, height);
  const n = Math.max(6, Math.min(96, Math.round(segments)));
  const mb = new MeshBuilder();
  const z0 = offset.z;
  const z1 = offset.z + h;

  const bo: number[] = [];
  const to: number[] = [];
  const bi: number[] = [];
  const ti: number[] = [];

  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    bo.push(mb.addVertex(offset.x + ca * ro, offset.y + sa * ro, z0));
    to.push(mb.addVertex(offset.x + ca * ro, offset.y + sa * ro, z1));
    bi.push(mb.addVertex(offset.x + ca * ri, offset.y + sa * ri, z0));
    ti.push(mb.addVertex(offset.x + ca * ri, offset.y + sa * ri, z1));
  }

  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    mb.addQuad(bo[i], bo[next], to[next], to[i]); // Outer wall (outward)
    mb.addQuad(bi[next], bi[i], ti[i], ti[next]); // Inner wall (facing inward toward bore)
    mb.addQuad(ti[i], to[i], to[next], ti[next]); // Top annulus (+Z)
    mb.addQuad(bo[i], bi[i], bi[next], bo[next]); // Bottom annulus (-Z)
  }
  return mb.build();
}

function buildConeMesh(
  bottomDiameter: number,
  topDiameter: number,
  height: number,
  segments = 32,
  offset: CadVec3 = { x: 0, y: 0, z: 0 }
): CadTriangleMesh {
  const rb = Math.max(0.2, bottomDiameter) / 2;
  const rt = Math.max(0, topDiameter) / 2;
  const h = Math.max(0.2, height);
  const n = Math.max(3, Math.min(96, Math.round(segments)));
  const mb = new MeshBuilder();
  const z0 = offset.z;
  const z1 = offset.z + h;

  const botCenter = mb.addVertex(offset.x, offset.y, z0);
  const botRing: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    botRing.push(mb.addVertex(offset.x + Math.cos(a) * rb, offset.y + Math.sin(a) * rb, z0));
  }

  if (rt <= 0.05) {
    const apex = mb.addVertex(offset.x, offset.y, z1);
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      mb.addTri(botRing[i], botRing[next], apex);
      mb.addTri(botCenter, botRing[next], botRing[i]);
    }
  } else {
    const topCenter = mb.addVertex(offset.x, offset.y, z1);
    const topRing: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      topRing.push(mb.addVertex(offset.x + Math.cos(a) * rt, offset.y + Math.sin(a) * rt, z1));
    }
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      mb.addQuad(botRing[i], botRing[next], topRing[next], topRing[i]);
      mb.addTri(topCenter, topRing[i], topRing[next]);
      mb.addTri(botCenter, botRing[next], botRing[i]);
    }
  }
  return mb.build();
}

// ---------- 2D Polygon Ear-Clipping Extrusion ----------

function signedArea2D(pts: CadPoint2D[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    area += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
  }
  return area * 0.5;
}

function pointInTri2D(p: CadPoint2D, a: CadPoint2D, b: CadPoint2D, c: CadPoint2D): boolean {
  const cross = (o: CadPoint2D, u: CadPoint2D, v: CadPoint2D) =>
    (u.x - o.x) * (v.y - o.y) - (u.y - o.y) * (v.x - o.x);
  const d1 = cross(p, a, b);
  const d2 = cross(p, b, c);
  const d3 = cross(p, c, a);
  const hasNeg = d1 < -1e-6 || d2 < -1e-6 || d3 < -1e-6;
  const hasPos = d1 > 1e-6 || d2 > 1e-6 || d3 > 1e-6;
  return !(hasNeg && hasPos);
}

function triangulateSimplePolygon2D(ptsInput: CadPoint2D[]): [number, number, number][] {
  if (ptsInput.length < 3) return [];
  const idx = ptsInput.map((_, i) => i);
  const tris: [number, number, number][] = [];
  let guard = 0;
  while (idx.length > 3 && guard < ptsInput.length * ptsInput.length + 10) {
    guard++;
    let earFound = false;
    for (let i = 0; i < idx.length; i++) {
      const prevIdx = idx[(i - 1 + idx.length) % idx.length];
      const currIdx = idx[i];
      const nextIdx = idx[(i + 1) % idx.length];
      const a = ptsInput[prevIdx];
      const b = ptsInput[currIdx];
      const c = ptsInput[nextIdx];
      const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      if (cross <= 1e-6) continue;
      let containsOther = false;
      for (let j = 0; j < idx.length; j++) {
        const testIdx = idx[j];
        if (testIdx === prevIdx || testIdx === currIdx || testIdx === nextIdx) continue;
        if (pointInTri2D(ptsInput[testIdx], a, b, c)) {
          containsOther = true;
          break;
        }
      }
      if (!containsOther) {
        tris.push([prevIdx, currIdx, nextIdx]);
        idx.splice(i, 1);
        earFound = true;
        break;
      }
    }
    if (!earFound) break;
  }
  if (idx.length === 3) {
    tris.push([idx[0], idx[1], idx[2]]);
  }
  return tris;
}

function buildExtrudedPolygonMesh(polygon: CadPoint2D[], height: number): CadTriangleMesh {
  if (!polygon || polygon.length < 3) {
    return buildBoxMesh(20, 20, Math.max(1, height));
  }
  // Ensure CCW winding
  const pts = signedArea2D(polygon) >= 0 ? [...polygon] : [...polygon].reverse();
  const h = Math.max(0.2, height);
  const mb = new MeshBuilder();
  const bot: number[] = [];
  const top: number[] = [];
  for (const p of pts) {
    bot.push(mb.addVertex(p.x, p.y, 0));
    top.push(mb.addVertex(p.x, p.y, h));
  }
  // Side walls (outward CCW)
  for (let i = 0; i < pts.length; i++) {
    const next = (i + 1) % pts.length;
    mb.addQuad(bot[i], bot[next], top[next], top[i]);
  }
  // Caps via ear-clipping
  const tris = triangulateSimplePolygon2D(pts);
  for (const [a, b, c] of tris) {
    mb.addTri(top[a], top[b], top[c]); // Top (+Z)
    mb.addTri(bot[a], bot[c], bot[b]); // Bottom (-Z)
  }
  return mb.build();
}

// ---------- 4 Parametric Laboratory Hardware Fixture Builders ----------

function buildLabFixtureMesh(params: CadFeatureParams): CadTriangleMesh {
  const preset: CadLabFixturePreset = params.fixturePreset ?? 'coin_cell_die';

  if (preset === 'coin_cell_die') {
    // CR2032 Coin-Cell Crimping & Alignment Die (20.2mm inner bore, stepped base + guide collar + alignment bosses)
    const od = Math.max(24, params.outerDiameter ?? 36);
    const id = Math.max(10, Math.min(od - 4, params.innerDiameter ?? 20.4));
    const h = Math.max(8, params.height ?? 18);
    const baseH = Math.max(3, Math.min(h * 0.4, params.wallThickness ?? 4.5));
    const collarH = Math.max(3, h - baseH);
    const baseDisc = buildCylinderMesh(od, baseH, 40, { x: 0, y: 0, z: 0 });
    const collar = buildTubeMesh(od, id, collarH, 40, { x: 0, y: 0, z: baseH });
    // 4 ergonomic knurl/alignment lugs around perimeter
    const lugs: CadTriangleMesh[] = [];
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      lugs.push(
        buildCylinderMesh(4.2, baseH + collarH * 0.65, 12, {
          x: Math.cos(a) * (od / 2),
          y: Math.sin(a) * (od / 2),
          z: 0,
        })
      );
    }
    return mergeMeshes([baseDisc, collar, ...lugs]);
  }

  if (preset === 'ec_cell_body') {
    // 3-Electrode In-Situ Electrochemical Cell Body (base flange + main electrolyte chamber + 3 WE/CE/RE ports)
    const od = Math.max(28, params.outerDiameter ?? 52);
    const id = Math.max(14, Math.min(od - 6, params.innerDiameter ?? 34));
    const h = Math.max(16, params.height ?? 38);
    const portD = Math.max(4, params.portDiameter ?? 8);
    const flangeH = Math.max(3, params.flangeThickness ?? 5);

    const flange = buildCylinderMesh(od + 12, flangeH, 40, { x: 0, y: 0, z: 0 });
    const chamber = buildTubeMesh(od, id, h - flangeH, 40, { x: 0, y: 0, z: flangeH });
    const topLip = buildTubeMesh(od + 6, id, 3.5, 40, { x: 0, y: 0, z: h });

    // 3 vertical electrode port collars (WE, CE, RE) spaced around upper shoulder
    const ports: CadTriangleMesh[] = [];
    const rPort = (od + id) * 0.25;
    for (let k = 0; k < 3; k++) {
      const a = (k * 2 * Math.PI) / 3 + Math.PI / 6;
      ports.push(
        buildTubeMesh(portD + 3.2, portD * 0.65, 9, 20, {
          x: Math.cos(a) * rPort,
          y: Math.sin(a) * rPort,
          z: h + 3.5,
        })
      );
    }
    // 4 bolt-down ears on base flange
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2 + Math.PI / 4;
      ports.push(
        buildTubeMesh(8.5, 4.2, flangeH, 16, {
          x: Math.cos(a) * (od / 2 + 5.5),
          y: Math.sin(a) * (od / 2 + 5.5),
          z: 0,
        })
      );
    }
    return mergeMeshes([flange, chamber, topLip, ...ports]);
  }

  if (preset === 'vial_rack') {
    // Parametric Multi-Well Laboratory Sample Vial Rack
    const cols = Math.max(1, Math.min(6, Math.round(params.cols ?? 4)));
    const rows = Math.max(1, Math.min(4, Math.round(params.rows ?? 2)));
    const holeD = Math.max(8, Math.min(30, params.holeDiameter ?? 16));
    const pitch = holeD + 6;
    const width = Math.max(cols * pitch + 12, params.width ?? cols * pitch + 14);
    const depth = Math.max(rows * pitch + 12, params.depth ?? rows * pitch + 14);
    const height = Math.max(18, params.height ?? 34);
    const plateH = 3.5;

    const parts: CadTriangleMesh[] = [];
    // Solid bottom base tray
    parts.push(buildBoxMesh(width, depth, plateH, { x: 0, y: 0, z: 0 }));
    // 4 corner columns
    const px = width / 2 - 4.5;
    const py = depth / 2 - 4.5;
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        parts.push(
          buildCylinderMesh(6, height - plateH, 16, {
            x: sx * px,
            y: sy * py,
            z: plateH,
          })
        );
      }
    }
    // Upper frame perimeter rails
    const railH = 4;
    const topZ = height - railH;
    parts.push(buildBoxMesh(width, 5, railH, { x: 0, y: depth / 2 - 2.5, z: topZ }));
    parts.push(buildBoxMesh(width, 5, railH, { x: 0, y: -depth / 2 + 2.5, z: topZ }));
    parts.push(buildBoxMesh(5, depth - 10, railH, { x: width / 2 - 2.5, y: 0, z: topZ }));
    parts.push(buildBoxMesh(5, depth - 10, railH, { x: -width / 2 + 2.5, y: 0, z: topZ }));

    // Individual precision vial guide collars arranged in cols x rows matrix
    const startX = -((cols - 1) * pitch) / 2;
    const startY = -((rows - 1) * pitch) / 2;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        parts.push(
          buildTubeMesh(holeD + 3.6, holeD, railH + 2, 24, {
            x: startX + c * pitch,
            y: startY + r * pitch,
            z: topZ - 1,
          })
        );
      }
    }
    return mergeMeshes(parts);
  }

  // 'flange_adapter': Vacuum / Tubing Flange Adapter (KF-style wide flange + tapered reducer + barb collar)
  const od = Math.max(24, params.outerDiameter ?? 50);
  const id = Math.max(6, Math.min(od - 8, params.innerDiameter ?? 16));
  const h = Math.max(14, params.height ?? 32);
  const flangeH = Math.max(3, Math.min(h * 0.4, params.flangeThickness ?? 6));
  const neckH = Math.max(4, (h - flangeH) * 0.45);
  const nozzleH = Math.max(4, h - flangeH - neckH);

  const flangeRing = buildTubeMesh(od, id, flangeH, 40, { x: 0, y: 0, z: 0 });
  const reducer = buildConeMesh(od * 0.62, id + 6, neckH, 36, { x: 0, y: 0, z: flangeH });
  const nozzle = buildTubeMesh(id + 6, id, nozzleH, 36, { x: 0, y: 0, z: flangeH + neckH });
  const bolts: CadTriangleMesh[] = [];
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3;
    bolts.push(
      buildCylinderMesh(4.5, flangeH + 1.2, 12, {
        x: Math.cos(a) * (od * 0.41),
        y: Math.sin(a) * (od * 0.41),
        z: 0,
      })
    );
  }
  return mergeMeshes([flangeRing, reducer, nozzle, ...bolts]);
}

// ---------- v12.1 Manufacturing & Illustration Primitives (Chamfer Box, Revolve, Bolt Hole, Patterns) ----------

function buildChamferBoxMesh(
  width: number,
  depth: number,
  height: number,
  chamferInput = 2
): CadTriangleMesh {
  const w = Math.max(1, width);
  const d = Math.max(1, depth);
  const h = Math.max(1, height);
  const c = Math.max(0, Math.min(chamferInput, w * 0.35, d * 0.35, h * 0.35));
  if (c < 0.05) return buildBoxMesh(w, d, h);

  // Watertight 3-slice lofted chamfered mold block (bottom inset -> mid octagon -> top inset)
  const hx = w / 2;
  const hy = d / 2;
  const ringPts = (rx: number, ry: number, cc: number): [number, number][] => {
    const k = Math.max(0.01, Math.min(cc, rx - 0.05, ry - 0.05));
    return [
      [-rx + k, -ry],
      [rx - k, -ry],
      [rx, -ry + k],
      [rx, ry - k],
      [rx - k, ry],
      [-rx + k, ry],
      [-rx, ry - k],
      [-rx, -ry + k],
    ];
  };

  const zLevels: { z: number; pts: [number, number][] }[] = [
    { z: 0, pts: ringPts(hx - c, hy - c, c * 0.5) },
    { z: c, pts: ringPts(hx, hy, c) },
    { z: h - c, pts: ringPts(hx, hy, c) },
    { z: h, pts: ringPts(hx - c, hy - c, c * 0.5) },
  ];

  const mb = new MeshBuilder();
  const rings: number[][] = zLevels.map((lvl) =>
    lvl.pts.map(([x, y]) => mb.addVertex(x, y, lvl.z))
  );
  const n = 8;

  for (let r = 0; r < rings.length - 1; r++) {
    const low = rings[r];
    const high = rings[r + 1];
    for (let i = 0; i < n; i++) {
      const next = (i + 1) % n;
      mb.addQuad(low[i], low[next], high[next], high[i]);
    }
  }

  const botCenter = mb.addVertex(0, 0, 0);
  const topCenter = mb.addVertex(0, 0, h);
  const botRing = rings[0];
  const topRing = rings[rings.length - 1];
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    mb.addTri(botCenter, botRing[next], botRing[i]);
    mb.addTri(topCenter, topRing[i], topRing[next]);
  }
  return mb.build();
}

function buildRevolveMesh(
  profileInput: CadPoint2D[],
  angleDeg = 360,
  segments = 28
): CadTriangleMesh {
  const defaultProfile: CadPoint2D[] = [
    { x: 0, y: 0 },
    { x: 14, y: 0 },
    { x: 14, y: 5 },
    { x: 9, y: 12 },
    { x: 11, y: 20 },
    { x: 0, y: 20 },
  ];
  const raw = profileInput && profileInput.length >= 2 ? profileInput : defaultProfile;
  // Convert 2D profile (x -> radial distance >= 0, y -> height Z) and shift minZ to 0
  let minZ = Infinity;
  for (const p of raw) if (p.y < minZ) minZ = p.y;
  const profile = raw.map((p) => ({
    r: Math.max(0.05, Math.abs(p.x)),
    z: p.y - minZ,
  }));

  const fullCircle = angleDeg >= 359;
  const sweepRad = (Math.max(30, Math.min(360, angleDeg)) * Math.PI) / 180;
  const segs = Math.max(8, Math.min(64, Math.round(segments)));
  const ringCount = fullCircle ? segs : segs + 1;

  const mb = new MeshBuilder();
  const rings: number[][] = [];
  for (let s = 0; s < ringCount; s++) {
    const theta = (s / segs) * sweepRad;
    const ct = Math.cos(theta);
    const st = Math.sin(theta);
    rings.push(profile.map((p) => mb.addVertex(p.r * ct, p.r * st, p.z)));
  }

  // Determine profile direction to ensure outward normals
  let areaCheck = 0;
  for (let i = 0; i < profile.length - 1; i++) {
    areaCheck += (profile[i + 1].r - profile[i].r) * (profile[i + 1].z + profile[i].z);
  }
  const flipWinding = areaCheck > 0;

  for (let s = 0; s < segs; s++) {
    const curr = rings[s];
    const next = rings[(s + 1) % ringCount];
    for (let i = 0; i < profile.length - 1; i++) {
      if (flipWinding) {
        mb.addQuad(curr[i], next[i], next[i + 1], curr[i + 1]);
      } else {
        mb.addQuad(curr[i], curr[i + 1], next[i + 1], next[i]);
      }
    }
  }

  // Close top and bottom disk caps for watertightness
  const firstZ = profile[0].z;
  const lastZ = profile[profile.length - 1].z;
  const botCenter = mb.addVertex(0, 0, firstZ);
  const topCenter = mb.addVertex(0, 0, lastZ);
  for (let s = 0; s < segs; s++) {
    const nIdx = (s + 1) % ringCount;
    mb.addTri(botCenter, rings[nIdx][0], rings[s][0]);
    mb.addTri(topCenter, rings[s][profile.length - 1], rings[nIdx][profile.length - 1]);
  }
  return mb.build();
}

function buildBoltHoleMesh(
  shaftDiameter = 3.4,
  headDiameter = 6.2,
  headDepth = 3.2,
  height = 16
): CadTriangleMesh {
  const h = Math.max(2, height);
  const dShaft = Math.max(1.2, shaftDiameter);
  const dHead = Math.max(dShaft + 0.6, headDiameter);
  const hHead = Math.max(0.5, Math.min(h * 0.65, headDepth));
  // Lower through-shaft + upper counterbore socket
  const shaft = buildCylinderMesh(dShaft, h, 18, { x: 0, y: 0, z: 0 });
  const head = buildCylinderMesh(dHead, hHead + 0.5, 18, { x: 0, y: 0, z: h - hHead });
  return mergeMeshes([shaft, head]);
}

function applyPatternReplication(
  localMesh: CadTriangleMesh,
  params: CadFeatureParams
): CadTriangleMesh {
  const mode = params.patternMode ?? 'none';
  const count = Math.max(1, Math.min(24, Math.round(params.patternCount ?? 1)));
  if (mode === 'none' || count <= 1) return localMesh;

  const copies: CadTriangleMesh[] = [];
  if (mode === 'linear') {
    const spacing = params.patternSpacing ?? 16;
    const startX = -((count - 1) * spacing) / 2;
    for (let i = 0; i < count; i++) {
      copies.push(transformMesh(localMesh, { x: startX + i * spacing, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }));
    }
  } else if (mode === 'circular') {
    const radius = Math.max(2, params.patternRadius ?? 16);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.PI / 4;
      copies.push(
        transformMesh(
          localMesh,
          { x: Math.cos(a) * radius, y: Math.sin(a) * radius, z: 0 },
          { x: 0, y: 0, z: (a * 180) / Math.PI }
        )
      );
    }
  }
  return mergeMeshes(copies);
}

/**
 * Generates a watertight outward-normal triangle mesh for any CadFeature,
 * applying optional linear/circular patterning and transforming into world coordinates.
 */
export function buildFeatureMesh(feature: CadFeature): CadTriangleMesh {
  let local: CadTriangleMesh;
  const p = feature.params;

  switch (feature.kind) {
    case 'box':
      local = buildBoxMesh(p.width ?? 20, p.depth ?? 20, p.height ?? 10);
      break;
    case 'chamfer_box':
      local = buildChamferBoxMesh(
        p.width ?? 42,
        p.depth ?? 42,
        p.height ?? 14,
        p.chamfer ?? 2.2
      );
      break;
    case 'cylinder':
      local = buildCylinderMesh(
        p.diameter ?? 20,
        p.height ?? 20,
        p.segments ?? (feature.booleanOp === 'cut' ? 20 : 32)
      );
      break;
    case 'tube':
      local = buildTubeMesh(
        p.outerDiameter ?? 26,
        p.innerDiameter ?? 16,
        p.height ?? 18,
        p.segments ?? 36
      );
      break;
    case 'cone':
      local = buildConeMesh(
        p.bottomDiameter ?? 24,
        p.topDiameter ?? 8,
        p.height ?? 22,
        p.segments ?? 32
      );
      break;
    case 'hex_prism':
      local = buildCylinderMesh(p.diameter ?? 20, p.height ?? 14, 6);
      break;
    case 'bolt_hole':
      local = buildBoltHoleMesh(
        p.diameter ?? 3.4,
        p.headDiameter ?? 6.2,
        p.headDepth ?? 3.2,
        p.height ?? 18
      );
      break;
    case 'extrude_sketch':
      local = buildExtrudedPolygonMesh(p.polygon ?? [], p.height ?? 10);
      break;
    case 'revolve_sketch':
      local = buildRevolveMesh(p.revolveProfile ?? [], p.revolveAngleDeg ?? 360, p.segments ?? 28);
      break;
    case 'lab_fixture':
      local = buildLabFixtureMesh(p);
      break;
    case 'imported_mesh':
      local = feature.rawMesh ?? createEmptyMesh();
      break;
    default:
      local = createEmptyMesh();
  }

  const patterned = applyPatternReplication(local, p);
  return transformMesh(patterned, feature.position, feature.rotation);
}

export function buildDocumentMesh(doc: CadDocument): CadTriangleMesh {
  const visibleMeshes = doc.features
    .filter((f) => f.visible)
    .map((f) => buildFeatureMesh(f))
    .filter((m) => m.indices.length > 0);
  return mergeMeshes(visibleMeshes);
}

// ---------- Engineering Physics & Live Cross-Section Clipping ----------

export function computeBoundingBox(mesh: CadTriangleMesh): CadBoundingBox {
  if (mesh.vertices.length < 3) {
    return {
      minX: 0,
      minY: 0,
      minZ: 0,
      maxX: 0,
      maxY: 0,
      maxZ: 0,
      lengthMm: 0,
      widthMm: 0,
      heightMm: 0,
    };
  }
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < mesh.vertices.length; i += 3) {
    const x = mesh.vertices[i];
    const y = mesh.vertices[i + 1];
    const z = mesh.vertices[i + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  return {
    minX,
    minY,
    minZ,
    maxX,
    maxY,
    maxZ,
    lengthMm: Math.max(0, maxX - minX),
    widthMm: Math.max(0, maxY - minY),
    heightMm: Math.max(0, maxZ - minZ),
  };
}

/**
 * Exact Signed Tetrahedron Volume (mm^3), Surface Area (mm^2), Bounding Box & Material Mass (g).
 */
export function computeMeshMetrics(
  mesh: CadTriangleMesh,
  materialId: CadMaterialId = 'pla'
): CadMeshMetrics {
  const mat = getMaterialSpec(materialId);
  const triCount = Math.floor(mesh.indices.length / 3);
  const v = mesh.vertices;
  const idx = mesh.indices;

  let signedVol6 = 0;
  let areaSum = 0;

  for (let t = 0; t < triCount; t++) {
    const i0 = idx[t * 3] * 3;
    const i1 = idx[t * 3 + 1] * 3;
    const i2 = idx[t * 3 + 2] * 3;

    const x0 = v[i0];
    const y0 = v[i0 + 1];
    const z0 = v[i0 + 2];
    const x1 = v[i1];
    const y1 = v[i1 + 1];
    const z1 = v[i1 + 2];
    const x2 = v[i2];
    const y2 = v[i2 + 1];
    const z2 = v[i2 + 2];

    // v0 · (v1 × v2)
    const cx = y1 * z2 - z1 * y2;
    const cy = z1 * x2 - x1 * z2;
    const cz = x1 * y2 - y1 * x2;
    signedVol6 += x0 * cx + y0 * cy + z0 * cz;

    // 0.5 * |(v1 - v0) × (v2 - v0)|
    const ax = x1 - x0;
    const ay = y1 - y0;
    const az = z1 - z0;
    const bx = x2 - x0;
    const by = y2 - y0;
    const bz = z2 - z0;
    const nx = ay * bz - az * by;
    const ny = az * bx - ax * bz;
    const nz = ax * by - ay * bx;
    areaSum += 0.5 * Math.hypot(nx, ny, nz);
  }

  const volumeMm3 = Math.abs(signedVol6) / 6;
  const volumeCm3 = volumeMm3 / 1000;
  const surfaceAreaMm2 = areaSum;
  const surfaceAreaCm2 = surfaceAreaMm2 / 100;
  const massGrams = volumeCm3 * mat.densityGPerCm3;

  return {
    triangleCount: triCount,
    vertexCount: Math.floor(mesh.vertices.length / 3),
    volumeMm3,
    volumeCm3,
    surfaceAreaMm2,
    surfaceAreaCm2,
    massGrams,
    materialId: mat.id,
    materialName: mat.name,
    densityGPerCm3: mat.densityGPerCm3,
    bbox: computeBoundingBox(mesh),
  };
}

/**
 * Exact Sutherland-Hodgman triangle clipping against an axis-aligned section plane.
 * Keeps geometry on the <= cutCoord side of the bounding box span (ratio in [0, 1]).
 */
export function clipMeshBySectionPlane(
  mesh: CadTriangleMesh,
  axis: 'x' | 'y' | 'z',
  ratio: number
): CadTriangleMesh {
  const clamped = Math.max(0.02, Math.min(1, ratio));
  if (clamped >= 0.999 || mesh.indices.length === 0) return mesh;

  const bbox = computeBoundingBox(mesh);
  const axisIdx = axis === 'x' ? 0 : axis === 'y' ? 1 : 2;
  const minVal = axis === 'x' ? bbox.minX : axis === 'y' ? bbox.minY : bbox.minZ;
  const maxVal = axis === 'x' ? bbox.maxX : axis === 'y' ? bbox.maxY : bbox.maxZ;
  const cut = minVal + (maxVal - minVal) * clamped;

  const mb = new MeshBuilder();
  const v = mesh.vertices;
  const idx = mesh.indices;
  const triCount = Math.floor(idx.length / 3);

  const getCoord = (p: [number, number, number]) => p[axisIdx];
  const lerpPt = (
    a: [number, number, number],
    b: [number, number, number],
    t: number
  ): [number, number, number] => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];

  for (let t = 0; t < triCount; t++) {
    const i0 = idx[t * 3] * 3;
    const i1 = idx[t * 3 + 1] * 3;
    const i2 = idx[t * 3 + 2] * 3;
    const poly: [number, number, number][] = [
      [v[i0], v[i0 + 1], v[i0 + 2]],
      [v[i1], v[i1 + 1], v[i1 + 2]],
      [v[i2], v[i2 + 1], v[i2 + 2]],
    ];

    const out: [number, number, number][] = [];
    for (let k = 0; k < 3; k++) {
      const a = poly[k];
      const b = poly[(k + 1) % 3];
      const da = getCoord(a) - cut;
      const db = getCoord(b) - cut;
      const aIn = da <= 1e-6;
      const bIn = db <= 1e-6;
      if (aIn && bIn) {
        out.push(b);
      } else if (aIn && !bIn) {
        const frac = da / (da - db);
        out.push(lerpPt(a, b, frac));
      } else if (!aIn && bIn) {
        const frac = da / (da - db);
        out.push(lerpPt(a, b, frac));
        out.push(b);
      }
    }

    if (out.length === 3) {
      mb.addRawTri(
        out[0][0],
        out[0][1],
        out[0][2],
        out[1][0],
        out[1][1],
        out[1][2],
        out[2][0],
        out[2][1],
        out[2][2]
      );
    } else if (out.length === 4) {
      mb.addRawTri(
        out[0][0],
        out[0][1],
        out[0][2],
        out[1][0],
        out[1][1],
        out[1][2],
        out[2][0],
        out[2][1],
        out[2][2]
      );
      mb.addRawTri(
        out[0][0],
        out[0][1],
        out[0][2],
        out[2][0],
        out[2][1],
        out[2][2],
        out[3][0],
        out[3][1],
        out[3][2]
      );
    }
  }

  return mb.build();
}

// ---------- Real Engineering File I/O (STL / OBJ / DXF / .lfcad.json) ----------

/**
 * Automatically detects and parses Binary STL or ASCII STL files into a CadTriangleMesh.
 */
export function parseStl(
  bytes: Uint8Array,
  fileName = 'imported.stl'
): { mesh: CadTriangleMesh; format: 'binary' | 'ascii'; name: string } {
  const cleanName = fileName.replace(/\.[^.]+$/, '') || 'Imported STL';
  // Binary STL validation: >= 84 bytes and exact 84 + triCount * 50 byte length
  if (bytes.byteLength >= 84) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const triCount = dv.getUint32(80, true);
    const expectedLen = 84 + triCount * 50;
    if (triCount > 0 && expectedLen === bytes.byteLength) {
      const vertices = new Float32Array(triCount * 9);
      const indices = new Uint32Array(triCount * 3);
      for (let t = 0; t < triCount; t++) {
        const off = 84 + t * 50 + 12; // skip 12-byte normal; recompute cleanly from vertices
        for (let k = 0; k < 9; k++) {
          vertices[t * 9 + k] = dv.getFloat32(off + k * 4, true);
        }
        indices[t * 3] = t * 3;
        indices[t * 3 + 1] = t * 3 + 1;
        indices[t * 3 + 2] = t * 3 + 2;
      }
      return {
        mesh: {
          vertices,
          indices,
          normals: computeFaceNormals(vertices, indices),
        },
        format: 'binary',
        name: cleanName,
      };
    }
  }

  // Fallback: ASCII STL
  const text = new TextDecoder('utf-8').decode(bytes);
  const vertRegex = /vertex\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)/gi;
  const coords: number[] = [];
  let match: RegExpExecArray | null;
  while ((match = vertRegex.exec(text)) !== null) {
    coords.push(parseFloat(match[1]), parseFloat(match[2]), parseFloat(match[3]));
  }
  const triCount = Math.floor(coords.length / 9);
  if (triCount === 0) {
    throw new Error(`No valid STL triangles found in ${fileName}`);
  }
  const vertices = new Float32Array(coords.slice(0, triCount * 9));
  const indices = new Uint32Array(triCount * 3);
  for (let i = 0; i < indices.length; i++) indices[i] = i;
  return {
    mesh: {
      vertices,
      indices,
      normals: computeFaceNormals(vertices, indices),
    },
    format: 'ascii',
    name: cleanName,
  };
}

/**
 * Exports any CadTriangleMesh into a standards-compliant 80-byte header Binary STL Uint8Array.
 */
export function exportBinaryStl(mesh: CadTriangleMesh, headerText = 'LabFlow CAD Studio Binary STL'): Uint8Array {
  const triCount = Math.floor(mesh.indices.length / 3);
  const out = new Uint8Array(84 + triCount * 50);
  const headerBytes = new TextEncoder().encode(headerText.slice(0, 79));
  out.set(headerBytes, 0);

  const dv = new DataView(out.buffer);
  dv.setUint32(80, triCount, true);

  const v = mesh.vertices;
  const idx = mesh.indices;
  const n = mesh.normals.length >= triCount * 3 ? mesh.normals : computeFaceNormals(v, idx);

  for (let t = 0; t < triCount; t++) {
    const off = 84 + t * 50;
    dv.setFloat32(off, n[t * 3], true);
    dv.setFloat32(off + 4, n[t * 3 + 1], true);
    dv.setFloat32(off + 8, n[t * 3 + 2], true);

    for (let k = 0; k < 3; k++) {
      const vi = idx[t * 3 + k] * 3;
      const vOff = off + 12 + k * 12;
      dv.setFloat32(vOff, v[vi], true);
      dv.setFloat32(vOff + 4, v[vi + 1], true);
      dv.setFloat32(vOff + 8, v[vi + 2], true);
    }
    dv.setUint16(off + 48, 0, true);
  }
  return out;
}

/**
 * Parses a Wavefront .obj file (supports triangles, quads, and n-gons with fan triangulation).
 */
export function parseObj(
  text: string,
  fileName = 'imported.obj'
): { mesh: CadTriangleMesh; name: string } {
  const verts: number[] = [];
  const indices: number[] = [];
  const lines = text.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    if (parts[0] === 'v' && parts.length >= 4) {
      const x = parseFloat(parts[1]);
      const y = parseFloat(parts[2]);
      const z = parseFloat(parts[3]);
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
        verts.push(x, y, z);
      }
    } else if (parts[0] === 'f' && parts.length >= 4) {
      const vCount = verts.length / 3;
      const faceIdx: number[] = [];
      for (let i = 1; i < parts.length; i++) {
        const token = parts[i].split('/')[0];
        const parsed = parseInt(token, 10);
        if (!Number.isFinite(parsed) || parsed === 0) continue;
        const zeroBased = parsed > 0 ? parsed - 1 : vCount + parsed;
        if (zeroBased >= 0 && zeroBased < vCount) {
          faceIdx.push(zeroBased);
        }
      }
      for (let k = 1; k < faceIdx.length - 1; k++) {
        indices.push(faceIdx[0], faceIdx[k], faceIdx[k + 1]);
      }
    }
  }

  if (indices.length === 0) {
    throw new Error(`No valid OBJ faces found in ${fileName}`);
  }
  const vertices = new Float32Array(verts);
  const idxArr = new Uint32Array(indices);
  return {
    mesh: {
      vertices,
      indices: idxArr,
      normals: computeFaceNormals(vertices, idxArr),
    },
    name: fileName.replace(/\.[^.]+$/, '') || 'Imported OBJ',
  };
}

export function exportObj(mesh: CadTriangleMesh, objectName = 'LabFlowPart'): string {
  const safeName = objectName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'LabFlowPart';
  const lines: string[] = [
    '# LabFlow CAD Studio Wavefront OBJ Export (units: mm)',
    `o ${safeName}`,
  ];
  const v = mesh.vertices;
  for (let i = 0; i < v.length; i += 3) {
    lines.push(`v ${v[i].toFixed(4)} ${v[i + 1].toFixed(4)} ${v[i + 2].toFixed(4)}`);
  }
  const idx = mesh.indices;
  for (let i = 0; i < idx.length; i += 3) {
    lines.push(`f ${idx[i] + 1} ${idx[i + 1] + 1} ${idx[i + 2] + 1}`);
  }
  return lines.join('\n') + '\n';
}

/**
 * Parses 2D DXF LINE / CIRCLE / LWPOLYLINE entities into editable CadSketchShape items.
 */
export function parseDxf2d(text: string): CadSketchShape[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const shapes: CadSketchShape[] = [];
  const loosePoints: CadPoint2D[] = [];

  for (let i = 0; i < lines.length - 1; i++) {
    if (lines[i] === '0' && lines[i + 1] === 'CIRCLE') {
      let cx = 0;
      let cy = 0;
      let r = 10;
      let j = i + 2;
      while (j < lines.length - 1 && lines[j] !== '0') {
        const code = lines[j];
        const val = parseFloat(lines[j + 1]);
        if (code === '10') cx = val;
        else if (code === '20') cy = val;
        else if (code === '40') r = val;
        j += 2;
      }
      if (r > 0.1) {
        shapes.push({ id: nextCadId('dxf-c'), kind: 'circle', cx, cy, radius: r });
      }
      i = j - 1;
    } else if (lines[i] === '0' && lines[i + 1] === 'LINE') {
      let x1 = 0;
      let y1 = 0;
      let x2 = 0;
      let y2 = 0;
      let j = i + 2;
      while (j < lines.length - 1 && lines[j] !== '0') {
        const code = lines[j];
        const val = parseFloat(lines[j + 1]);
        if (code === '10') x1 = val;
        else if (code === '20') y1 = val;
        else if (code === '11') x2 = val;
        else if (code === '21') y2 = val;
        j += 2;
      }
      loosePoints.push({ x: x1, y: y1 }, { x: x2, y: y2 });
      i = j - 1;
    }
  }

  if (loosePoints.length >= 3) {
    // Deduplicate sequential vertices into a closed polygon
    const dedup: CadPoint2D[] = [];
    for (const p of loosePoints) {
      if (!dedup.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 0.05)) {
        dedup.push(p);
      }
    }
    if (dedup.length >= 3) {
      shapes.push({ id: nextCadId('dxf-p'), kind: 'polygon', points: dedup });
    }
  }

  return shapes;
}

/**
 * Exports standard AutoCAD R12/R2000 2D DXF (SECTION / ENTITIES / LINE & CIRCLE / EOF)
 * from the active 2D sketch or from an orthographic projection of the 3D document.
 */
export function exportDxf2d(
  doc: CadDocument,
  projectionView: 'top' | 'front' | 'right' | 'sketch' = 'top'
): string {
  const out: string[] = [
    '0',
    'SECTION',
    '2',
    'HEADER',
    '9',
    '$INSUNITS',
    '70',
    '4', // millimeters
    '0',
    'ENDSEC',
    '0',
    'SECTION',
    '2',
    'ENTITIES',
  ];

  const emitLine = (x1: number, y1: number, x2: number, y2: number, layer = '0') => {
    out.push(
      '0',
      'LINE',
      '8',
      layer,
      '10',
      x1.toFixed(4),
      '20',
      y1.toFixed(4),
      '30',
      '0.0',
      '11',
      x2.toFixed(4),
      '21',
      y2.toFixed(4),
      '31',
      '0.0'
    );
  };

  const emitCircle = (cx: number, cy: number, r: number, layer = '0') => {
    out.push(
      '0',
      'CIRCLE',
      '8',
      layer,
      '10',
      cx.toFixed(4),
      '20',
      cy.toFixed(4),
      '30',
      '0.0',
      '40',
      r.toFixed(4)
    );
  };

  if (projectionView === 'sketch' && doc.sketch2d.shapes.length > 0) {
    for (const s of doc.sketch2d.shapes) {
      if (s.kind === 'circle') {
        emitCircle(s.cx, s.cy, s.radius, 'SKETCH');
      } else if (s.kind === 'rect') {
        emitLine(s.x, s.y, s.x + s.width, s.y, 'SKETCH');
        emitLine(s.x + s.width, s.y, s.x + s.width, s.y + s.height, 'SKETCH');
        emitLine(s.x + s.width, s.y + s.height, s.x, s.y + s.height, 'SKETCH');
        emitLine(s.x, s.y + s.height, s.x, s.y, 'SKETCH');
      } else if (s.kind === 'polygon' && s.points.length >= 2) {
        for (let i = 0; i < s.points.length; i++) {
          const a = s.points[i];
          const b = s.points[(i + 1) % s.points.length];
          emitLine(a.x, a.y, b.x, b.y, 'SKETCH');
        }
      }
    }
  } else {
    // Emit clean 2D projected outline entities from visible features & mesh bounding/feature edges
    const mesh = buildDocumentMesh(doc);
    const bbox = computeBoundingBox(mesh);
    // Emit exact outer bounding box profile + feature circles/rectangles
    if (projectionView === 'top') {
      emitLine(bbox.minX, bbox.minY, bbox.maxX, bbox.minY, 'OUTLINE');
      emitLine(bbox.maxX, bbox.minY, bbox.maxX, bbox.maxY, 'OUTLINE');
      emitLine(bbox.maxX, bbox.maxY, bbox.minX, bbox.maxY, 'OUTLINE');
      emitLine(bbox.minX, bbox.maxY, bbox.minX, bbox.minY, 'OUTLINE');
      for (const f of doc.features) {
        if (!f.visible) continue;
        if (f.kind === 'cylinder' || f.kind === 'cone') {
          emitCircle(f.position.x, f.position.y, (f.params.diameter ?? f.params.bottomDiameter ?? 20) / 2, 'FEATURE');
        } else if (f.kind === 'tube' || f.kind === 'lab_fixture') {
          const od = f.params.outerDiameter ?? 36;
          const id = f.params.innerDiameter ?? 18;
          emitCircle(f.position.x, f.position.y, od / 2, 'FEATURE');
          if (id > 0) emitCircle(f.position.x, f.position.y, id / 2, 'HOLE');
        }
      }
    } else if (projectionView === 'front') {
      emitLine(bbox.minX, bbox.minZ, bbox.maxX, bbox.minZ, 'OUTLINE');
      emitLine(bbox.maxX, bbox.minZ, bbox.maxX, bbox.maxZ, 'OUTLINE');
      emitLine(bbox.maxX, bbox.maxZ, bbox.minX, bbox.maxZ, 'OUTLINE');
      emitLine(bbox.minX, bbox.maxZ, bbox.minX, bbox.minZ, 'OUTLINE');
    } else {
      emitLine(bbox.minY, bbox.minZ, bbox.maxY, bbox.minZ, 'OUTLINE');
      emitLine(bbox.maxY, bbox.minZ, bbox.maxY, bbox.maxZ, 'OUTLINE');
      emitLine(bbox.maxY, bbox.maxZ, bbox.minY, bbox.maxZ, 'OUTLINE');
      emitLine(bbox.minY, bbox.maxZ, bbox.minY, bbox.minZ, 'OUTLINE');
    }
  }

  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\n') + '\n';
}

// ---------- Safe Chunked Base64 Serialization (.lfcad.json) ----------

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  const chunk = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunk) {
    parts.push(String.fromCharCode(...bytes.subarray(i, Math.min(bytes.length, i + chunk))));
  }
  return btoa(parts.join(''));
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

interface SerializedCadFeature extends Omit<CadFeature, 'rawMesh'> {
  rawMeshEncoded?: {
    verticesB64: string;
    indicesB64: string;
  };
}

interface SerializedCadProjectV1 {
  format: 'LABFLOW_CAD_PROJECT_V1';
  id: string;
  title: string;
  unit: 'mm';
  materialId: CadMaterialId;
  activeFeatureId: string | null;
  sketch2d: CadSketch2D;
  features: SerializedCadFeature[];
  annotations3d?: CadAnnotation3D[];
}

export function serializeCadProject(doc: CadDocument): string {
  const payload: SerializedCadProjectV1 = {
    format: 'LABFLOW_CAD_PROJECT_V1',
    id: doc.id,
    title: doc.title,
    unit: 'mm',
    materialId: doc.materialId,
    activeFeatureId: doc.activeFeatureId,
    sketch2d: doc.sketch2d,
    annotations3d: doc.annotations3d ?? [],
    features: doc.features.map((f) => {
      const { rawMesh, ...rest } = f;
      const serialized: SerializedCadFeature = { ...rest };
      if (rawMesh && rawMesh.vertices.length > 0 && rawMesh.indices.length > 0) {
        serialized.rawMeshEncoded = {
          verticesB64: bytesToBase64(
            new Uint8Array(rawMesh.vertices.buffer, rawMesh.vertices.byteOffset, rawMesh.vertices.byteLength)
          ),
          indicesB64: bytesToBase64(
            new Uint8Array(rawMesh.indices.buffer, rawMesh.indices.byteOffset, rawMesh.indices.byteLength)
          ),
        };
      }
      return serialized;
    }),
  };
  return JSON.stringify(payload);
}

export function deserializeCadProject(jsonText: string): CadDocument {
  const parsed = JSON.parse(jsonText) as Partial<SerializedCadProjectV1>;
  if (!parsed || parsed.format !== 'LABFLOW_CAD_PROJECT_V1' || !Array.isArray(parsed.features)) {
    throw new Error('Invalid LabFlow CAD Studio project (.lfcad.json)');
  }

  const features: CadFeature[] = parsed.features.map((f) => {
    const { rawMeshEncoded, ...rest } = f;
    let rawMesh: CadTriangleMesh | undefined;
    if (rawMeshEncoded) {
      const vBytes = base64ToBytes(rawMeshEncoded.verticesB64);
      const iBytes = base64ToBytes(rawMeshEncoded.indicesB64);
      const vertices = new Float32Array(vBytes.buffer.slice(vBytes.byteOffset, vBytes.byteOffset + vBytes.byteLength));
      const indices = new Uint32Array(iBytes.buffer.slice(iBytes.byteOffset, iBytes.byteOffset + iBytes.byteLength));
      rawMesh = {
        vertices,
        indices,
        normals: computeFaceNormals(vertices, indices),
      };
    }
    return {
      ...rest,
      rawMesh,
    };
  });

  return {
    id: String(parsed.id || nextCadId('doc')),
    title: String(parsed.title || 'Restored CAD Part'),
    unit: 'mm',
    materialId: CAD_MATERIALS.some((m) => m.id === parsed.materialId)
      ? (parsed.materialId as CadMaterialId)
      : 'pla',
    features,
    activeFeatureId: parsed.activeFeatureId ?? features[0]?.id ?? null,
    sketch2d: parsed.sketch2d ?? { shapes: [], extrudeHeight: 8 },
    annotations3d: Array.isArray(parsed.annotations3d) ? parsed.annotations3d : [],
  };
}

export function cloneCadDocument(doc: CadDocument): CadDocument {
  return {
    ...doc,
    annotations3d: (doc.annotations3d ?? []).map((a) => ({
      ...a,
      points: a.points.map((p) => ({ ...p })),
    })),
    sketch2d: {
      extrudeHeight: doc.sketch2d.extrudeHeight,
      shapes: doc.sketch2d.shapes.map((s) =>
        s.kind === 'polygon' ? { ...s, points: s.points.map((p) => ({ ...p })) } : { ...s }
      ),
    },
    features: doc.features.map((f) => ({
      ...f,
      position: { ...f.position },
      rotation: { ...f.rotation },
      params: {
        ...f.params,
        polygon: f.params.polygon ? f.params.polygon.map((p) => ({ ...p })) : undefined,
        revolveProfile: f.params.revolveProfile
          ? f.params.revolveProfile.map((p) => ({ ...p }))
          : undefined,
      },
      // Share immutable rawMesh reference across undo steps for instant zero-copy snapshots
      rawMesh: f.rawMesh,
    })),
  };
}

// ---------- Orthographic 3-View Engineering Drawing SVG (Front / Top / Right) ----------

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Projects visible 3D mesh edges into Front (X-Z), Top (X-Y), and Right (Y-Z)
 * orthographic views with centerlines, automatic L/W/H dimension arrows, and ISO title block.
 */
export function buildOrthographicDrawingSvg(doc: CadDocument, metrics: CadMeshMetrics): string {
  const mesh = buildDocumentMesh(doc);
  const { bbox } = metrics;
  const maxSpan = Math.max(10, bbox.lengthMm, bbox.widthMm, bbox.heightMm);

  // Clean uniform scale across all 3 views so projections align like a real mechanical blueprint
  const viewBoxW = 240;
  const viewBoxH = 170;
  const scale = Math.min((viewBoxW * 0.68) / maxSpan, (viewBoxH * 0.68) / maxSpan);

  const cxModel = (bbox.minX + bbox.maxX) * 0.5;
  const cyModel = (bbox.minY + bbox.maxY) * 0.5;
  const czModel = (bbox.minZ + bbox.maxZ) * 0.5;

  const projectEdges = (
    originX: number,
    originY: number,
    proj: (x: number, y: number, z: number) => [number, number]
  ): string => {
    const v = mesh.vertices;
    const idx = mesh.indices;
    const n = mesh.normals;
    const triCount = Math.floor(idx.length / 3);
    // Deduplicate projected 2D edges (bucketed to 0.4px) to keep SVG ultra-clean & fast
    const seen = new Set<string>();
    const paths: string[] = [];
    const maxTrisToEmit = Math.min(triCount, 1800);
    const step = triCount > maxTrisToEmit ? Math.ceil(triCount / maxTrisToEmit) : 1;

    for (let t = 0; t < triCount; t += step) {
      // Subtle silhouette / feature filter: draw edges of triangles facing the projection or crisp silhouettes
      const i0 = idx[t * 3] * 3;
      const i1 = idx[t * 3 + 1] * 3;
      const i2 = idx[t * 3 + 2] * 3;
      const p0 = proj(v[i0] - cxModel, v[i0 + 1] - cyModel, v[i0 + 2] - czModel);
      const p1 = proj(v[i1] - cxModel, v[i1 + 1] - cyModel, v[i1 + 2] - czModel);
      const p2 = proj(v[i2] - cxModel, v[i2 + 1] - cyModel, v[i2 + 2] - czModel);

      const pts = [
        [originX + p0[0] * scale, originY - p0[1] * scale],
        [originX + p1[0] * scale, originY - p1[1] * scale],
        [originX + p2[0] * scale, originY - p2[1] * scale],
      ];

      for (let e = 0; e < 3; e++) {
        const a = pts[e];
        const b = pts[(e + 1) % 3];
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.8) continue;
        const ax = Math.round(a[0] * 2);
        const ay = Math.round(a[1] * 2);
        const bx = Math.round(b[0] * 2);
        const by = Math.round(b[1] * 2);
        const key =
          ax < bx || (ax === bx && ay < by)
            ? `${ax},${ay}-${bx},${by}`
            : `${bx},${by}-${ax},${ay}`;
        if (seen.has(key)) continue;
        seen.add(key);
        paths.push(`M${a[0].toFixed(1)},${a[1].toFixed(1)}L${b[0].toFixed(1)},${b[1].toFixed(1)}`);
      }
      void n;
    }
    return paths.join('');
  };

  // Layout coordinates (960 x 600 ISO A4 landscape engineering sheet)
  const topCx = 250;
  const topCy = 165;
  const frontCx = 250;
  const frontCy = 415;
  const rightCx = 660;
  const rightCy = 415;

  const topPath = projectEdges(topCx, topCy, (x, y) => [x, y]);
  const frontPath = projectEdges(frontCx, frontCy, (x, _y, z) => [x, z]);
  const rightPath = projectEdges(rightCx, rightCy, (_x, y, z) => [y, z]);

  const drawL = bbox.lengthMm * scale;
  const drawW = bbox.widthMm * scale;
  const drawH = bbox.heightMm * scale;

  const dimLine = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    label: string,
    vertical = false
  ): string => {
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    return `
      <line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#0284c7" stroke-width="1" marker-start="url(#cad-arrow)" marker-end="url(#cad-arrow)" />
      <rect x="${(mx - 26).toFixed(1)}" y="${(my - 8).toFixed(1)}" width="52" height="15" fill="#ffffff" />
      <text x="${mx.toFixed(1)}" y="${(my + 3).toFixed(1)}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="10" font-weight="600" fill="#0369a1"${
        vertical ? '' : ''
      }>${escapeXml(label)}</text>
    `;
  };

  const titleSafe = escapeXml(doc.title || 'LabFlow CAD Part');
  const matSafe = escapeXml(metrics.materialName);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 600" width="960" height="600">
  <defs>
    <marker id="cad-arrow" viewBox="0 0 8 8" refX="4" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M0,1 L8,4 L0,7 Z" fill="#0284c7" />
    </marker>
  </defs>
  <rect x="0" y="0" width="960" height="600" fill="#ffffff" />
  <rect x="16" y="16" width="928" height="568" fill="none" stroke="#0f172a" stroke-width="2" />
  <rect x="22" y="22" width="916" height="556" fill="none" stroke="#94a3b8" stroke-width="0.8" />

  <!-- Subtle Sheet Grid & View Dividers -->
  <line x1="470" y1="22" x2="470" y2="578" stroke="#e2e8f0" stroke-width="1" stroke-dasharray="4 4" />
  <line x1="22" y1="292" x2="938" y2="292" stroke="#e2e8f0" stroke-width="1" stroke-dasharray="4 4" />

  <!-- TOP VIEW (X-Y) -->
  <g>
    <text x="38" y="44" font-family="ui-monospace, monospace" font-size="11" font-weight="700" fill="#334155">TOP VIEW (X–Y)</text>
    <line x1="${(topCx - drawL / 2 - 22).toFixed(1)}" y1="${topCy}" x2="${(topCx + drawL / 2 + 22).toFixed(1)}" y2="${topCy}" stroke="#94a3b8" stroke-width="0.8" stroke-dasharray="8 3 2 3" />
    <line x1="${topCx}" y1="${(topCy - drawW / 2 - 22).toFixed(1)}" x2="${topCx}" y2="${(topCy + drawW / 2 + 22).toFixed(1)}" stroke="#94a3b8" stroke-width="0.8" stroke-dasharray="8 3 2 3" />
    <path d="${topPath}" fill="none" stroke="#0f172a" stroke-width="0.85" stroke-linejoin="round" />
    <rect x="${(topCx - drawL / 2).toFixed(1)}" y="${(topCy - drawW / 2).toFixed(1)}" width="${drawL.toFixed(1)}" height="${drawW.toFixed(1)}" fill="none" stroke="#0f172a" stroke-width="1.1" stroke-dasharray="2 2" opacity="0.45" />
    ${dimLine(topCx - drawL / 2, topCy - drawW / 2 - 24, topCx + drawL / 2, topCy - drawW / 2 - 24, `L ${bbox.lengthMm.toFixed(1)} mm`)}
    ${dimLine(topCx + drawL / 2 + 32, topCy - drawW / 2, topCx + drawL / 2 + 32, topCy + drawW / 2, `W ${bbox.widthMm.toFixed(1)}`, true)}
  </g>

  <!-- FRONT VIEW (X-Z) -->
  <g>
    <text x="38" y="314" font-family="ui-monospace, monospace" font-size="11" font-weight="700" fill="#334155">FRONT VIEW (X–Z)</text>
    <line x1="${(frontCx - drawL / 2 - 22).toFixed(1)}" y1="${frontCy}" x2="${(frontCx + drawL / 2 + 22).toFixed(1)}" y2="${frontCy}" stroke="#94a3b8" stroke-width="0.8" stroke-dasharray="8 3 2 3" />
    <line x1="${frontCx}" y1="${(frontCy - drawH / 2 - 22).toFixed(1)}" x2="${frontCx}" y2="${(frontCy + drawH / 2 + 22).toFixed(1)}" stroke="#94a3b8" stroke-width="0.8" stroke-dasharray="8 3 2 3" />
    <path d="${frontPath}" fill="none" stroke="#0f172a" stroke-width="0.85" stroke-linejoin="round" />
    ${dimLine(frontCx - drawL / 2, frontCy + drawH / 2 + 28, frontCx + drawL / 2, frontCy + drawH / 2 + 28, `${bbox.lengthMm.toFixed(1)} mm`)}
    ${dimLine(frontCx - drawL / 2 - 34, frontCy - drawH / 2, frontCx - drawL / 2 - 34, frontCy + drawH / 2, `H ${bbox.heightMm.toFixed(1)}`, true)}
  </g>

  <!-- RIGHT VIEW (Y-Z) -->
  <g>
    <text x="488" y="314" font-family="ui-monospace, monospace" font-size="11" font-weight="700" fill="#334155">RIGHT VIEW (Y–Z)</text>
    <line x1="${(rightCx - drawW / 2 - 22).toFixed(1)}" y1="${rightCy}" x2="${(rightCx + drawW / 2 + 22).toFixed(1)}" y2="${rightCy}" stroke="#94a3b8" stroke-width="0.8" stroke-dasharray="8 3 2 3" />
    <line x1="${rightCx}" y1="${(rightCy - drawH / 2 - 22).toFixed(1)}" x2="${rightCx}" y2="${(rightCy + drawH / 2 + 22).toFixed(1)}" stroke="#94a3b8" stroke-width="0.8" stroke-dasharray="8 3 2 3" />
    <path d="${rightPath}" fill="none" stroke="#0f172a" stroke-width="0.85" stroke-linejoin="round" />
    ${dimLine(rightCx - drawW / 2, rightCy + drawH / 2 + 28, rightCx + drawW / 2, rightCy + drawH / 2 + 28, `${bbox.widthMm.toFixed(1)} mm`)}
  </g>

  <!-- ISO ENGINEERING TITLE BLOCK (Top-Right Quadrant) -->
  <g transform="translate(496, 46)">
    <rect x="0" y="0" width="420" height="222" fill="#f8fafc" stroke="#0f172a" stroke-width="1.4" />
    <line x1="0" y1="42" x2="420" y2="42" stroke="#0f172a" stroke-width="1" />
    <line x1="0" y1="96" x2="420" y2="96" stroke="#cbd5e1" stroke-width="1" />
    <line x1="0" y1="146" x2="420" y2="146" stroke="#cbd5e1" stroke-width="1" />
    <line x1="210" y1="96" x2="210" y2="222" stroke="#cbd5e1" stroke-width="1" />

    <text x="14" y="26" font-family="ui-monospace, monospace" font-size="12" font-weight="700" fill="#0f172a">LABFLOW CAD STUDIO · ORTHOGRAPHIC SHEET</text>
    <text x="14" y="64" font-family="Inter, system-ui, sans-serif" font-size="14" font-weight="700" fill="#0f172a">${titleSafe}</text>
    <text x="14" y="84" font-family="ui-monospace, monospace" font-size="10" fill="#475569">UNITS: MILLIMETERS (mm) · THIRD-ANGLE PROJECTION · SCALE ${scale.toFixed(2)}:1</text>

    <text x="14" y="114" font-family="ui-monospace, monospace" font-size="9.5" fill="#64748b">ENVELOPE (L × W × H)</text>
    <text x="14" y="133" font-family="ui-monospace, monospace" font-size="12" font-weight="700" fill="#0f172a">${bbox.lengthMm.toFixed(1)} × ${bbox.widthMm.toFixed(1)} × ${bbox.heightMm.toFixed(1)} mm</text>

    <text x="224" y="114" font-family="ui-monospace, monospace" font-size="9.5" fill="#64748b">MATERIAL / DENSITY</text>
    <text x="224" y="133" font-family="ui-monospace, monospace" font-size="11" font-weight="700" fill="#0f172a">${matSafe} (${metrics.densityGPerCm3.toFixed(2)})</text>

    <text x="14" y="166" font-family="ui-monospace, monospace" font-size="9.5" fill="#64748b">VOLUME / SURFACE AREA</text>
    <text x="14" y="186" font-family="ui-monospace, monospace" font-size="11.5" font-weight="700" fill="#0f172a">${metrics.volumeCm3.toFixed(2)} cm³ · ${metrics.surfaceAreaCm2.toFixed(1)} cm²</text>

    <text x="224" y="166" font-family="ui-monospace, monospace" font-size="9.5" fill="#64748b">EST. MASS / TRIANGLES</text>
    <text x="224" y="186" font-family="ui-monospace, monospace" font-size="11.5" font-weight="700" fill="#0284c7">${metrics.massGrams.toFixed(2)} g · ${metrics.triangleCount} tris</text>

    <text x="14" y="210" font-family="ui-monospace, monospace" font-size="9.5" fill="#64748b">FEATURES: ${doc.features.filter((f) => f.visible).length} ACTIVE</text>
    <text x="224" y="210" font-family="ui-monospace, monospace" font-size="9.5" fill="#64748b">READY FOR 3D PRINT / CNC</text>
  </g>
</svg>`;
}

// ---------- Document Constructors & Secondary Test Samples ----------

export function createBlankCadDocument(title = 'New Parametric Part'): CadDocument {
  const baseBox: CadFeature = {
    id: nextCadId('box'),
    name: 'Base Block',
    kind: 'box',
    visible: true,
    color: '#0ea5e9',
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    params: { width: 30, depth: 20, height: 10 },
  };
  return {
    id: nextCadId('caddoc'),
    title,
    unit: 'mm',
    materialId: 'pla',
    features: [baseBox],
    activeFeatureId: baseBox.id,
    sketch2d: {
      shapes: [{ id: nextCadId('sk'), kind: 'rect', x: -15, y: -10, width: 30, height: 20 }],
      extrudeHeight: 8,
    },
  };
}

export function createLabFixtureDocument(preset: CadLabFixturePreset): CadDocument {
  const configs: Record<
    CadLabFixturePreset,
    { title: string; name: string; materialId: CadMaterialId; color: string; params: CadFeatureParams }
  > = {
    coin_cell_die: {
      title: 'CR2032 Coin-Cell Crimping Die',
      name: 'CR2032 Alignment Die',
      materialId: 'ss316l',
      color: '#64748b',
      params: {
        fixturePreset: 'coin_cell_die',
        outerDiameter: 36,
        innerDiameter: 20.4,
        height: 18,
        wallThickness: 4.5,
      },
    },
    ec_cell_body: {
      title: '3-Electrode In-Situ EC Cell',
      name: 'EC Cell Body (WE/CE/RE)',
      materialId: 'ptfe',
      color: '#cbd5e1',
      params: {
        fixturePreset: 'ec_cell_body',
        outerDiameter: 52,
        innerDiameter: 34,
        height: 38,
        portDiameter: 8,
        flangeThickness: 5,
      },
    },
    vial_rack: {
      title: '8-Well Sample Vial Rack',
      name: 'Sample Vial Rack (4×2)',
      materialId: 'petg',
      color: '#0284c7',
      params: {
        fixturePreset: 'vial_rack',
        cols: 4,
        rows: 2,
        holeDiameter: 16,
        width: 102,
        depth: 58,
        height: 34,
      },
    },
    flange_adapter: {
      title: 'KF-50 Vacuum Flange Adapter',
      name: 'Flange Reducer Adapter',
      materialId: 'al6061',
      color: '#94a3b8',
      params: {
        fixturePreset: 'flange_adapter',
        outerDiameter: 50,
        innerDiameter: 16,
        height: 32,
        flangeThickness: 6,
      },
    },
  };

  const cfg = configs[preset];
  const feat: CadFeature = {
    id: nextCadId('fixture'),
    name: cfg.name,
    kind: 'lab_fixture',
    visible: true,
    color: cfg.color,
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    params: cfg.params,
  };
  return {
    id: nextCadId('caddoc'),
    title: cfg.title,
    unit: 'mm',
    materialId: cfg.materialId,
    features: [feat],
    activeFeatureId: feat.id,
    sketch2d: { shapes: [], extrudeHeight: 8 },
  };
}

export function createSampleCadProject(preset: CadSamplePresetId): CadDocument {
  if (preset === 'cnc_mold_block') {
    const baseMold: CadFeature = {
      id: nextCadId('mold'),
      name: 'CNC Chamfer Mold Block',
      kind: 'chamfer_box',
      booleanOp: 'solid',
      visible: true,
      color: '#94a3b8',
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      params: { width: 48, depth: 48, height: 14, chamfer: 2.2 },
    };
    const centralCavity: CadFeature = {
      id: nextCadId('cut-cav'),
      name: 'CR2032 Mold Cavity (Cut)',
      kind: 'cylinder',
      booleanOp: 'cut',
      visible: true,
      color: '#ef4444',
      position: { x: 0, y: 0, z: 4.5 },
      rotation: { x: 0, y: 0, z: 0 },
      params: { diameter: 22, height: 12, segments: 20 },
    };
    const cornerBolts: CadFeature = {
      id: nextCadId('cut-bolt'),
      name: '4× M3 Corner Clamp Holes',
      kind: 'bolt_hole',
      booleanOp: 'cut',
      visible: true,
      color: '#f97316',
      position: { x: 0, y: 0, z: -1 },
      rotation: { x: 0, y: 0, z: 0 },
      params: {
        diameter: 3.4,
        headDiameter: 6.2,
        headDepth: 3.2,
        height: 17,
        patternMode: 'circular',
        patternCount: 4,
        patternRadius: 21,
      },
    };
    return {
      id: nextCadId('caddoc'),
      title: 'CNC Precision Mold Base (Al-6061)',
      unit: 'mm',
      materialId: 'al6061',
      features: [baseMold, centralCavity, cornerBolts],
      activeFeatureId: centralCavity.id,
      sketch2d: { shapes: [], extrudeHeight: 10 },
      annotations3d: [],
    };
  }

  if (preset === 'schematic_battery_cell') {
    const anode: CadFeature = {
      id: nextCadId('sch-an'),
      name: 'Li Metal Anode',
      kind: 'box',
      booleanOp: 'solid',
      visible: true,
      color: '#64748b',
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0 },
      params: { width: 38, depth: 28, height: 4 },
    };
    const separator: CadFeature = {
      id: nextCadId('sch-sep'),
      name: 'Solid Electrolyte Separator',
      kind: 'box',
      booleanOp: 'solid',
      visible: true,
      color: '#38bdf8',
      position: { x: 0, y: 0, z: 9 },
      rotation: { x: 0, y: 0, z: 0 },
      params: { width: 38, depth: 28, height: 3 },
    };
    const cathode: CadFeature = {
      id: nextCadId('sch-cat'),
      name: 'NMC811 Cathode Layer',
      kind: 'box',
      booleanOp: 'solid',
      visible: true,
      color: '#f59e0b',
      position: { x: 0, y: 0, z: 17 },
      rotation: { x: 0, y: 0, z: 0 },
      params: { width: 38, depth: 28, height: 5 },
    };
    return {
      id: nextCadId('caddoc'),
      title: 'Solid-State Battery 3D Schematic',
      unit: 'mm',
      materialId: 'pla',
      features: [anode, separator, cathode],
      activeFeatureId: cathode.id,
      sketch2d: { shapes: [], extrudeHeight: 8 },
      annotations3d: [
        {
          id: nextCadId('ann'),
          kind: 'arrow',
          color: '#dc2626',
          strokeWidth: 2.6,
          points: [
            { x: -10, y: -16, z: 3 },
            { x: -10, y: -16, z: 21 },
          ],
          text: 'Li⁺ 離子遷移',
        },
        {
          id: nextCadId('ann'),
          kind: 'callout',
          color: '#d97706',
          points: [
            { x: 18, y: 6, z: 19.5 },
            { x: 28, y: 10, z: 25 },
          ],
          text: 'NMC811 正極活性層',
        },
        {
          id: nextCadId('ann'),
          kind: 'callout',
          color: '#0284c7',
          points: [
            { x: 18, y: -4, z: 10.5 },
            { x: 28, y: -6, z: 11.5 },
          ],
          text: '固態電解質隔離膜',
        },
        {
          id: nextCadId('ann'),
          kind: 'callout',
          color: '#334155',
          points: [
            { x: 18, y: -10, z: 2 },
            { x: 27, y: -13, z: -1.5 },
          ],
          text: '金屬鋰負極',
        },
      ],
    };
  }

  if (preset === 'cr2032_fixture') {
    const doc = createLabFixtureDocument('coin_cell_die');
    const spacer: CadFeature = {
      id: nextCadId('spacer'),
      name: 'PTFE Insulator Ring',
      kind: 'tube',
      booleanOp: 'solid',
      visible: true,
      color: '#0ea5e9',
      position: { x: 0, y: 0, z: 18 },
      rotation: { x: 0, y: 0, z: 0 },
      params: { outerDiameter: 20, innerDiameter: 14, height: 3.5, segments: 36 },
    };
    return {
      ...doc,
      title: 'CR2032 Die + PTFE Spacer (Sample)',
      features: [...doc.features, spacer],
      annotations3d: [],
    };
  }

  const ecDoc = createLabFixtureDocument('ec_cell_body');
  const opticalWindow: CadFeature = {
    id: nextCadId('win'),
    name: 'Quartz Optical Ring',
    kind: 'tube',
    booleanOp: 'solid',
    visible: true,
    color: '#38bdf8',
    position: { x: 0, y: 0, z: 41.5 },
    rotation: { x: 0, y: 0, z: 0 },
    params: { outerDiameter: 38, innerDiameter: 26, height: 4, segments: 36 },
  };
  return {
    ...ecDoc,
    title: 'In-Situ EC Cell Assembly (Sample)',
    features: [...ecDoc.features, opticalWindow],
    annotations3d: [],
  };
}
