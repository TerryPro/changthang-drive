"""Blender background conversion for the user's privately imported 24328785 scene.
Run with the imported .blend open, followed by -- <source texture folder>.
Only scripts are distributable. The source scene and output stay local.
"""
from pathlib import Path
import sys
import shutil
import bpy
import bmesh
from mathutils import Matrix, Vector

out = Path(__file__).resolve().parents[1] / '.tools' / 'local-tank'
out.mkdir(parents=True, exist_ok=True)
src = Path(sys.argv[sys.argv.index('--') + 1])
for i in (1, 2, 3, 4, 6):
    shutil.copyfile(src / f'3d66Model-24328785-files-{i:03d}.jpg', out / f'{i}.jpg')

scene = bpy.context.scene
objects = {int(ob.name[-3:]): ob for ob in scene.objects if ob.type == 'MESH'}
if set(objects) != set(range(1, 106)):
    raise ValueError('Expected 105 meshes in the original imported 24328785 scene')
world = {k: ob.matrix_world.copy() for k, ob in objects.items()}
roles = {
    # 37 is the stamped roof skin with a cutout for the separate sunroof (40).
    'paint': [37, 38, 73, 78, 88, 99, 100],
    'rubber': [3, 5, 7, 11, 16, 17, 18, 29, 34, 35, 67, 71, 72, 75, 76, 77, 82, 83, 85, 87, 89, 91, 92, 95, 96, 98, 101, 103, 105],
    'satin': [1, 2, 4, 12, 13, 31, 32, 33, 65, 70, 81, 93],
    'roofRails': [10],
    'glass': [36, 69, 74, 86, 97, 102],
    'roof': [40], 'seats': [19], 'trim': [21, 23, 24], 'door': [79, 84, 94, 104],
    'liner': [22, 39], 'spare': [68], 'lens': [28], 'reflector': [26, 27],
    'stop': [66], 'staticMirror': [80, 90], 'hub': [30], 'lighting': [25],
    # The source includes duplicate seat shells, A pillar and windscreen borders.
    'skip': [6, 8, 9, 14, 15, 20],
}
role = {i: key for key, ids in roles.items() for i in ids}
for i, side in enumerate(('FL', 'RL', 'FR', 'RR')):
    order = ('cap','rim','spoke','tyre') if i == 0 else ('rim','cap','tyre','spoke')
    for j, part in enumerate(order):
        role[41 + i*4 + j] = side + '_' + part
    role[57+i*2] = side + '_disc'
    role[58+i*2] = side + '_brake'
assert set(role) == set(objects)

materials = {}
def slot(mesh, name):
    if name not in materials:
        materials[name] = bpy.data.materials.new(name)
    if name not in mesh.materials:
        mesh.materials.append(materials[name])
    return mesh.materials.find(name)

# Classify islands, never cut through individual triangles of the steering wheel.
def split(mesh, k):
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=0.000008)
    for v in bm.verts:
        v.tag = False
    for v in bm.verts:
        if v.tag:
            continue
        verts = [v]
        v.tag = True
        for a in verts:
            for e in a.link_edges:
                b = e.other_vert(a)
                if not b.tag:
                    b.tag = True
                    verts.append(b)
        lo = Vector([min(a.co[j] for a in verts) for j in range(3)])
        hi = Vector([max(a.co[j] for a in verts) for j in range(3)])
        x, y, z = (lo + hi) * 0.5
        name = role[k]
        if k == 24:
            if lo.x > -0.565 and hi.x < -0.17 and lo.z > 0.995 and hi.z < 1.36 and lo.y > 0.25 and hi.y < 0.48:
                name = 'steer'
            elif lo.x > -0.53 and hi.x < 0.15 and lo.z > 1.14 and hi.z < 1.28 and lo.y > 0.59 and hi.y < 0.65:
                name = 'display'
            elif lo.z > 1.53 and hi.z < 1.62 and abs(x)<0.01 and hi.x > 0.12:
                name = 'mirrorBack'
        elif k == 30:
            name = 'badge' if y > 1 else 'hub'
        elif k == 25:
            if abs(y)>2.25:
                name = 'plate'
            elif y < -2 and z>0.8:
                name = 'tail'
            elif y>2 and z<0.68:
                name = 'fog'
            elif y>1.9:
                name = 'head'
        elif k == 35 and lo.z > 1.16 and hi.y>0.83:
            # Keep the intake panel, remove the parked blades and their arms.
            # The game animates both replacements and clears rain under them.
            name = 'cowl' if hi.x-lo.x > 1 else 'parkedWiper'
        for a in verts:
            for f in a.link_faces:
                f.material_index = slot(mesh, name)
    if k == 35 and 'parkedWiper' in mesh.materials:
        idx = mesh.materials.find('parkedWiper')
        bmesh.ops.delete(bm,geom=[f for f in bm.faces if f.material_index == idx],context='FACES')
    bm.to_mesh(mesh)
    bm.free()

# Mesh coordinates in metres. glTF's +Y is up, -Z is forward after export.
for k, ob in objects.items():
    if role[k] == 'skip':
        bpy.data.objects.remove(ob, do_unlink=True)
        continue
    mesh = ob.data.copy()
    ob.parent = None
    ob.matrix_world = Matrix.Identity(4)
    ob.data = mesh
    mesh.transform(Matrix.Scale(0.001,4) @ Matrix.Translation(Vector((38.5,-116,-25.66))) @ world[k])
    mesh.materials.clear()
    slot(mesh, role[k])
    for f in mesh.polygons:
        f.material_index = 0
    # The first UV channel in this MAX file is a planar projection.
    if len(mesh.uv_layers)>1:
        mesh.uv_layers.active_index = 1
        mesh.uv_layers[1].active_render = True
    keep = mesh.uv_layers.active.name
    for key in list(mesh.uv_layers.keys()):
        if key != keep:
            mesh.uv_layers.remove(mesh.uv_layers[key])
    if k in (24, 25, 30, 35):
        split(mesh,k)
    # Remove subpixel detail from emblems, calipers and the grille only.
    ratio = {30:0.085, 34:0.18, 70:0.25}.get(k)
    if role[k].endswith(('_cap','_brake')):
        ratio=0.12
    if ratio:
        bm=bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.remove_doubles(bm, verts=list(bm.verts),dist=0.00001)
        bm.to_mesh(mesh)
        bm.free()
        ob.modifiers.new('Detail','DECIMATE').ratio=ratio
    ob.name=f'part{k:03d}'
bpy.context.view_layer.update()
bpy.ops.export_scene.gltf(filepath=str(out/'vehicle.glb'),export_format='GLB',
    export_apply=True,export_animations=False,export_yup=True,export_texcoords=True,
    export_normals=True,export_cameras=False,export_lights=False)
print('Local model:',out)
