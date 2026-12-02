# Honda Civic G6 — monta o carro inteiro no Blender (coleção "HondaCivicG6").
# Uso (Blender, console Python ou MCP):
#   ns = {'__file__': r"<repo>/blender/scripts/civic/build.py"}; exec(open(ns['__file__'], encoding='utf-8').read(), ns)
#   ns['run']()            # tudo     |   ns['run'](('body',))   # só a carroceria
import bpy, os, importlib
D = bpy.app.driver_namespace
HERE = os.path.dirname(os.path.abspath(__file__))
D['civic_dir'] = HERE
MODULES = [('geom', 'civic_geom'), ('shape', 'civic_shape'), ('body', 'civic_body'), ('materials', 'civic_materials'),
           ('panels', 'civic_panels')]


def load(name, key):
    path = os.path.join(HERE, name + '.py')
    if not os.path.exists(path): return None
    ns = {'__file__': path}
    exec(open(path, encoding='utf-8').read(), ns)
    D[key] = ns
    return ns


def load_all(extra=()):
    for n, k in list(MODULES) + list(extra):
        load(n, k)


def clear(coll_name='HondaCivicG6'):
    c = bpy.data.collections.get(coll_name)
    if c:
        for o in list(c.all_objects):
            me = o.data if o.type == 'MESH' else None
            bpy.data.objects.remove(o)
            if me is not None and me.users == 0: bpy.data.meshes.remove(me)
    for m in list(bpy.data.meshes):
        if m.users == 0: bpy.data.meshes.remove(m)


def run(parts=('body',)):
    load_all([('lights', 'civic_lights'), ('details', 'civic_details'), ('interior', 'civic_interior'), ('wheels', 'civic_wheels')])
    G = D['civic_geom']
    clear()
    coll = G['collection']('HondaCivicG6')
    root = bpy.data.objects.get('HondaCivicG6')
    if root is None:
        root = bpy.data.objects.new('HondaCivicG6', None); coll.objects.link(root)
        root.empty_display_type = 'ARROWS'; root.empty_display_size = 0.5
    mats = D['civic_materials']['build_all']()
    out = {}
    if 'body' in parts or 'all' in parts:
        o, dom = D['civic_panels']['build'](mats, coll, root); out.update(o)
    for key, mod in (('lights', 'civic_lights'), ('details', 'civic_details'), ('interior', 'civic_interior'), ('wheels', 'civic_wheels')):
        if (key in parts or 'all' in parts) and D.get(mod):
            out.update(D[mod]['build'](mats, coll, root) or {})
    if 'all' in parts:                      # hierarquia final (pivôs de portas, capô, tampa; grupos)
        load('hierarchy', 'civic_hierarchy')['organize'](root, coll)
    D['civic_out'] = out
    return out
