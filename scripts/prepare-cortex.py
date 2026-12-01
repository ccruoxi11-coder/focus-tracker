"""Build the mobile cortex GLB from the pinned HRA binary. Offline dependencies:
NumPy and fast-simplification==0.2.0. Usage: python prepare-cortex.py source.glb output.glb
The upstream binary URL, citation and license are in dist/media/cortex-source.json.
"""
import hashlib
import json
import struct
import sys
from pathlib import Path

import fast_simplification
import numpy as np

SOURCE_SHA = "c5711a1a8bc62ca930b8bcf076def15315c11f5ad9bc7901e51f698406d38dbc"
REGION_TERMS = (
    "gyrus", "gyri", "insular_cortex", "lobule", "operculum", "precuneus",
    "planum", "temporal_pole", "occipital_pole", "frontal_pole", "cuneus",
    "isthmus", "limen_insula", "cerebellar_vermis", "paravermis_of_cerebellum",
    "lateral_hemisphere_of_cerebellum", "part_of_pons", "pontine_tegmentum",
    "of_medulla_oblongata", "cerebral_peduncle", "cerebellar_peduncle", "inferior_olive",
)


def read_surfaces(path):
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != SOURCE_SHA:
        raise ValueError("Input must match HRA female brain v1.3; compare cortex-source.json.")
    end = 20 + struct.unpack_from("<I", raw, 12)[0]
    gltf = json.loads(raw[20:end])
    binary = memoryview(raw)[end + 8:]

    def read(index):
        accessor = gltf["accessors"][index]
        view = gltf["bufferViews"][accessor["bufferView"]]
        size = {"SCALAR": 1, "VEC3": 3}[accessor["type"]]
        offset = view.get("byteOffset", 0) + accessor.get("byteOffset", 0)
        dtype = {5123: "<u2", 5125: "<u4", 5126: "<f4"}[accessor["componentType"]]
        return np.frombuffer(binary, dtype, accessor["count"] * size, offset).reshape(-1, size)

    points, faces, vertex_offset = [], [], 0
    for mesh in gltf["meshes"]:
        if not any(term in mesh["name"] for term in REGION_TERMS):
            continue
        primitive = mesh["primitives"][0]
        positions = read(primitive["attributes"]["POSITION"])
        indices = read(primitive["indices"]).reshape(-1, 3)
        # Process anatomical regions separately to avoid closing the real intervening sulci.
        # Normalise the metre-scale source before solving the quadric error metric.
        vertices, triangles = fast_simplification.simplify(
            np.ascontiguousarray(positions * 1000, dtype=np.float64),
            np.ascontiguousarray(indices, dtype=np.int32),
            target_count=min(len(indices), max(28, round(len(indices) * 0.085))),
        )
        points.append(vertices)
        faces.append(triangles + vertex_offset)
        vertex_offset += len(vertices)
    positions, indices = np.concatenate(points), np.concatenate(faces)
    a, b, c = positions[indices].transpose(1, 0, 2)
    valid = np.linalg.norm(np.cross(b - a, c - a), axis=1) > 1e-9
    kept, remapped = np.unique(indices[valid].reshape(-1), return_inverse=True)
    positions, indices = positions[kept], remapped.reshape(-1, 3)
    positions -= (positions.min(axis=0) + positions.max(axis=0)) * 0.5
    positions *= 2 / np.ptp(positions, axis=0).max()
    return positions, indices


def surface_attributes(vertices, triangles):
    a, b, c = vertices[triangles].transpose(1, 0, 2)
    face_normals = np.cross(b - a, c - a)
    normals = np.zeros_like(vertices)
    for corner in triangles.T:
        np.add.at(normals, corner, face_normals)
    # Thin structures can have exactly opposed adjacent face normals after reduction.
    # Use an incident face normal there so every exported glTF normal is a unit vector.
    cancelled = np.linalg.norm(normals, axis=1) < 1e-12
    for column in triangles.T:
        repair = cancelled[column]
        normals[column[repair]] = face_normals[repair]
    normals /= np.linalg.norm(normals, axis=1, keepdims=True)

    # Bake inexpensive *geometric* contact shading for the creases. Each sample
    # measures occlusion on a depth raster; no microscopy or functional data enter it.
    samples = np.concatenate((vertices, (a + b + c) / 3, (a + b) / 2,
                              (b + c) / 2, (a + c) / 2))
    visible, total = np.zeros(len(vertices)), np.zeros(len(vertices))
    for k in range(48):
        y = 1 - 2 * (k + .5) / 48
        azimuth = k * np.pi * (3 - np.sqrt(5))
        radial = np.sqrt(1 - y*y)
        direction = np.array([radial * np.cos(azimuth), y, radial * np.sin(azimuth)])
        right = np.cross([0, 1, 0], direction)
        right /= np.linalg.norm(right)
        up = np.cross(direction, right)
        x = np.clip(np.floor((samples @ right + 1.8) * 40), 0, 143).astype(int)
        v = np.clip(np.floor((samples @ up + 1.8) * 40), 0, 143).astype(int)
        ids = v * 144 + x
        z = samples @ direction
        depth = np.full(144 * 144, -np.inf)
        np.maximum.at(depth, ids, z)
        occlusion = np.clip((depth[ids[:len(vertices)]] - z[:len(vertices)] - .025) * 18, 0, 1)
        weight = np.maximum(normals @ direction, 0)
        total += weight
        visible += weight * (1 - occlusion)
    light = .31 + .69 * visible / np.maximum(total, 1e-9)
    # VEC4 byte colors have the mandatory four-byte alignment in glTF vertex data.
    colors = np.full((len(vertices), 4), 255, dtype=np.uint8)
    colors[:, :3] = np.round(light[:, None] * 255).astype(np.uint8)
    return normals, colors


def write_glb(path, vertices, indices, normals, colors):
    if len(vertices) >= 65536:
        raise ValueError("Mobile mesh no longer fits its 16-bit index budget")
    payload = bytearray()
    views, accessors = [], []
    for data, kind, component, target in [
        (vertices.astype("<f4"), "VEC3", 5126, 34962),
        (normals.astype("<f4"), "VEC3", 5126, 34962),
        (colors, "VEC4", 5121, 34962),
        (indices.astype("<u2").reshape(-1), "SCALAR", 5123, 34963),
    ]:
        payload.extend(bytes(-len(payload) % 4))
        views.append(dict(buffer=0, byteOffset=len(payload), byteLength=data.nbytes, target=target))
        accessor = dict(bufferView=len(views)-1, componentType=component, count=len(data), type=kind)
        if len(views) == 1:
            accessor.update(min=data.min(axis=0).tolist(), max=data.max(axis=0).tolist())
        if component == 5121:
            accessor["normalized"] = True
        accessors.append(accessor)
        payload.extend(data.tobytes())
    document = {
        "asset": {"version": "2.0", "generator": "FocusLab prepare-cortex.py",
                  "copyright": "Kristen Browne; Heidi Schlehlein. HuBMAP/HRA, 2023. CC BY 4.0. Adapted by FocusLab."},
        "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0, "name": "HRA Brain v1.3"}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1, "COLOR_0": 2},
                                    "indices": 3, "material": 0}]}],
        "materials": [{"pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": .72}}],
        "buffers": [{"byteLength": len(payload)}], "bufferViews": views, "accessors": accessors,
    }
    header = json.dumps(document, separators=(",", ":")).encode()
    header += b" " * (-len(header) % 4)
    payload.extend(bytes(-len(payload) % 4))
    path.write_bytes(struct.pack("<4sII", b"glTF", 2, 28 + len(header) + len(payload))
                     + struct.pack("<I4s", len(header), b"JSON") + header
                     + struct.pack("<I4s", len(payload), b"BIN\0") + payload)


if __name__ == "__main__":
    source, output = map(Path, sys.argv[1:])
    positions, triangles = read_surfaces(source)
    normals, colors = surface_attributes(positions, triangles)
    write_glb(output, positions, triangles, normals, colors)
    print(f"{len(positions):,} vertices, {len(triangles):,} triangles, {output.stat().st_size:,} bytes")
