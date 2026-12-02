# Exporta o Civic (raiz "HondaCivicG6" e tudo abaixo dela) para GLB e salva as texturas geradas em PNG.
# Uso: ns = {}; exec(open(export.py).read(), ns); ns['export_glb'](r'<repo>/blender/export/civic.glb')
import bpy, os, json, struct


def export_glb(path):
    root = bpy.data.objects['HondaCivicG6']
    objs = [root] + list(root.children_recursive)
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in objs:
        o.hide_set(False); o.select_set(True)
    bpy.context.view_layer.objects.active = root
    props = {p.identifier for p in bpy.ops.export_scene.gltf.get_rna_type().properties}
    kw = dict(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=True,
              export_texcoords=True, export_normals=True, export_tangents=False, export_materials='EXPORT',
              export_image_format='AUTO', export_cameras=False, export_lights=False, export_extras=False,
              export_animations=False, export_skins=False, export_morph=False, export_draco_mesh_compression_enable=False)
    bpy.ops.export_scene.gltf(**{k: v for k, v in kw.items() if k in props})
    return summary(path)


def summary(path):
    with open(path, 'rb') as f:
        data = f.read()
    n = struct.unpack_from('<I', data, 12)[0]
    js = json.loads(data[20:20 + n])
    mats = {m['name']: dict(alpha=m.get('alphaMode', 'OPAQUE'), double=m.get('doubleSided', False),
                            ext=sorted(m.get('extensions', {}).keys())) for m in js.get('materials', [])}
    return dict(bytes=len(data), nodes=len(js.get('nodes', [])), meshes=len(js.get('meshes', [])),
                materials=mats, images=[i.get('name') for i in js.get('images', [])],
                extensions=js.get('extensionsUsed', []), roots=[js['nodes'][i]['name'] for i in js['scenes'][0]['nodes']])


def save_textures(folder):
    os.makedirs(folder, exist_ok=True)
    out = []
    for img in bpy.data.images:
        if not img.name.startswith('Civic_'): continue
        p = os.path.join(folder, img.name + '.png')
        img.file_format = 'PNG'
        try:
            img.save(filepath=p)                      # grava uma cópia; a imagem continua empacotada no .blend
        except TypeError:
            img.filepath_raw = p; img.save()
        out.append(p)
    return out
