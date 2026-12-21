import * as THREE from 'three';
import { Chunk, CHUNK_SIZE_X, CHUNK_SIZE_Y, CHUNK_SIZE_Z } from './Chunk';
import { getTextureAtlas, TextureEntry } from './TextureAtlas';
import { getBlockProps, BlockType } from './BlockRegistry';
import { ChunkManager } from './ChunkManager';

// Per-face UV data
interface FaceUV {
  u0: number; v0: number; u1: number; v1: number;
}

const ATLAS_SIZE = 256;
const TEX_SIZE = 16;

function getFaceUV(textureName: string): FaceUV {
  const entry = getTextureAtlas().getTexture(textureName);
  const pad = 0.5 / ATLAS_SIZE;
  return {
    u0: entry.u + pad,
    v0: entry.v + pad,
    u1: entry.u + (TEX_SIZE / ATLAS_SIZE) - pad,
    v1: entry.v + (TEX_SIZE / ATLAS_SIZE) - pad,
  };
}

// Face directions
const FACES = [
  { dx: 0, dy: 0, dz: 1,  name: 'north' }, // +Z (front)
  { dx: 0, dy: 0, dz: -1, name: 'south' }, // -Z (back)
  { dx: 1, dy: 0, dz: 0,  name: 'east' },  // +X (right)
  { dx: -1, dy: 0, dz: 0, name: 'west' },  // -X (left)
  { dx: 0, dy: 1, dz: 0,  name: 'top' },   // +Y (up)
  { dx: 0, dy: -1, dz: 0, name: 'bottom' }, // -Y (down)
];

export interface ChunkMesh {
  mesh: THREE.Mesh;
  transparentMesh?: THREE.Mesh;
}

export class MeshBuilder {
  private material: THREE.MeshLambertMaterial;
  private transparentMaterial: THREE.MeshLambertMaterial;

  constructor() {
    const atlasCanvas = getTextureAtlas().getCanvas();
    const ctx = atlasCanvas.getContext('2d')!;
    const imageData = ctx.getImageData(0, 0, atlasCanvas.width, atlasCanvas.height);

    // Create a DataTexture from the raw pixel data
    const texture = new THREE.DataTexture(
      imageData.data,
      atlasCanvas.width,
      atlasCanvas.height,
      THREE.RGBAFormat,
    );
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestFilter;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;

    this.material = new THREE.MeshLambertMaterial({
      map: texture,
      side: THREE.FrontSide,
    });

    this.transparentMaterial = new THREE.MeshLambertMaterial({
      map: texture,
      side: THREE.DoubleSide,
      transparent: true,
      alphaTest: 0.1,
      depthWrite: false,
    });
  }

  buildChunkMesh(chunk: Chunk, chunkManager: ChunkManager): ChunkMesh | null {
    const positions: number[] = [];
    const uvs: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];

    const transPositions: number[] = [];
    const transUvs: number[] = [];
    const transNormals: number[] = [];
    const transIndices: number[] = [];

    let vertexIndex = 0;
    let transVertexIndex = 0;

    for (let lx = 0; lx < CHUNK_SIZE_X; lx++) {
      for (let ly = 0; ly < CHUNK_SIZE_Y; ly++) {
        for (let lz = 0; lz < CHUNK_SIZE_Z; lz++) {
          const blockId = chunk.getBlock(lx, ly, lz);
          if (blockId === BlockType.AIR) continue;

          const props = getBlockProps(blockId);
          const isTransparent = props.transparent;

          for (const face of FACES) {
            const nx = lx + face.dx;
            const ny = ly + face.dy;
            const nz = lz + face.dz;

            const neighborId = chunkManager.getBlock(
              chunk.cx * CHUNK_SIZE_X + nx,
              ny,
              chunk.cz * CHUNK_SIZE_Z + nz
            );

            const neighborProps = getBlockProps(neighborId);

            // Skip face if neighbor is solid and not transparent
            if (neighborProps.solid && !neighborProps.transparent) continue;
            // Skip if same transparent block adjacent
            if (neighborProps.transparent && isTransparent && neighborId === blockId) continue;

            this.addFace(
              isTransparent ? transPositions : positions,
              isTransparent ? transUvs : uvs,
              isTransparent ? transNormals : normals,
              isTransparent ? transIndices : indices,
              isTransparent ? transVertexIndex : vertexIndex,
              lx, ly, lz, face, props,
              chunk.cx, chunk.cz
            );

            if (isTransparent) {
              transVertexIndex += 4;
            } else {
              vertexIndex += 4;
            }
          }
        }
      }
    }

    if (positions.length === 0 && transPositions.length === 0) return null;

    const result: ChunkMesh = {
      mesh: new THREE.Mesh(),
      transparentMesh: undefined,
    };

    if (positions.length > 0) {
      result.mesh = this.createMesh(positions, uvs, normals, indices, this.material);
      result.mesh.position.set(
        chunk.cx * CHUNK_SIZE_X,
        0,
        chunk.cz * CHUNK_SIZE_Z
      );
    } else {
      result.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
      result.mesh.visible = false;
    }

    if (transPositions.length > 0) {
      result.transparentMesh = this.createMesh(transPositions, transUvs, transNormals, transIndices, this.transparentMaterial);
      result.transparentMesh.position.set(
        chunk.cx * CHUNK_SIZE_X,
        0,
        chunk.cz * CHUNK_SIZE_Z
      );
    }

    return result;
  }

  private createMesh(
    positions: number[], uvs: number[], normals: number[],
    indices: number[], material: THREE.Material
  ): THREE.Mesh {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setIndex(indices);
    geo.computeBoundingSphere();
    geo.computeBoundingBox();

    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  private addFace(
    positions: number[], uvs: number[], normals: number[], indices: number[],
    vi: number,
    lx: number, ly: number, lz: number,
    face: typeof FACES[0],
    props: ReturnType<typeof getBlockProps>,
    _cx: number, _cz: number
  ): void {
    // Determine texture
    let texName = props.sideTexture;
    if (face.name === 'top') texName = props.topTexture;
    else if (face.name === 'bottom') texName = props.bottomTexture;

    const uv = getFaceUV(texName);

    // Face vertices — use local chunk coords since mesh is positioned at world origin
    const verts = this.getFaceVertices(lx, ly, lz, face);

    for (const v of verts) {
      positions.push(v.x, v.y, v.z);
      normals.push(face.dx, face.dy, face.dz);
    }

    uvs.push(uv.u0, uv.v1, uv.u1, uv.v1, uv.u1, uv.v0, uv.u0, uv.v0);
    indices.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3);
  }

  private getFaceVertices(x: number, y: number, z: number, face: typeof FACES[0]): {x: number, y: number, z: number}[] {
    // Use the block coordinate as the corner
    switch (face.name) {
      case 'north': // +Z
        return [
          { x, y, z: z + 1 },
          { x: x + 1, y, z: z + 1 },
          { x: x + 1, y: y + 1, z: z + 1 },
          { x, y: y + 1, z: z + 1 },
        ];
      case 'south': // -Z
        return [
          { x: x + 1, y, z },
          { x, y, z },
          { x, y: y + 1, z },
          { x: x + 1, y: y + 1, z },
        ];
      case 'east': // +X
        return [
          { x: x + 1, y, z: z + 1 },
          { x: x + 1, y, z },
          { x: x + 1, y: y + 1, z },
          { x: x + 1, y: y + 1, z: z + 1 },
        ];
      case 'west': // -X
        return [
          { x, y, z },
          { x, y, z: z + 1 },
          { x, y: y + 1, z: z + 1 },
          { x, y: y + 1, z },
        ];
      case 'top': // +Y
        return [
          { x, y: y + 1, z: z + 1 },
          { x: x + 1, y: y + 1, z: z + 1 },
          { x: x + 1, y: y + 1, z },
          { x, y: y + 1, z },
        ];
      case 'bottom': // -Y
        return [
          { x, y, z },
          { x: x + 1, y, z },
          { x: x + 1, y, z: z + 1 },
          { x, y, z: z + 1 },
        ];
      default:
        return [];
    }
  }
}
