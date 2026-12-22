# Troca as peças no .blend, salva e exporta.
def cria(nome, colecao, M):
    velho = bpy.data.objects.get(nome)
    if velho: bpy.data.objects.remove(velho)
    v = M.verts(); me = bpy.data.meshes.new(nome)
    me.from_pydata(v.tolist(), [], M.f)
    mats = sorted(set(M.m), key=lambda m: (m != PINT, m))
    for m in mats: me.materials.append(bpy.data.materials[m])
    me.polygons.foreach_set('material_index', [mats.index(m) for m in M.m]); me.polygons.foreach_set('use_smooth', [True] * len(M.f))
    me.update()
    if len(me.loops) != len(M.n): raise SystemExit(f'{nome}: {len(me.loops)} cantos e {len(M.n)} normais')
    n = np.array(M.n); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    me.normals_split_custom_set(n.tolist())
    o = bpy.data.objects.new(nome, me); bpy.data.collections[colecao].objects.link(o)
    return o

REMOVIDOS = []
# a parede corta-fogo e o painel passavam da lataria antiga: cabem agora dentro da nova
def encolhe(nome, sx, topo):
    o = bpy.data.objects[nome]
    for v in o.data.vertices:
        w = o.matrix_world @ v.co; w.x *= sx; w.z = min(w.z, topo); v.co = o.matrix_world.inverted() @ w
if max(abs(v.co.x) for v in bpy.data.objects['Parede_Corta_Fogo'].data.vertices) > .70: encolhe('Parede_Corta_Fogo', .93, .80)
# os aerofólios do body-kit acompanham a altura da tampa nova
bpy.context.view_layer.update()
def altura_tampa(y):
    o = bpy.data.objects['Tampa_Porta_Malas']; inv = o.matrix_world.inverted(); z = []
    for x in (-.45, -.2, 0, .2, .45):
        ok, p, *_ = o.ray_cast(inv @ Vector((x, y, 1.6)), inv.to_3x3() @ Vector((0, 0, -1)))
        if ok: z.append((o.matrix_world @ p).z)
    return float(np.mean(z)) if len(z) == 5 else None
ys = np.arange(1.50, 1.93, .02); antes = {y: altura_tampa(y) for y in ys}
tot = 0
for nome, (col, M) in objetos.items():
    cria(nome, col, M); t = sum(len(f) - 2 for f in M.f); tot += t; print(f'{nome:44s} {t}')
print('triangulos externos', tot)
bpy.context.view_layer.update()
par = [(y, altura_tampa(y) - antes[y]) for y in ys if antes[y] and altura_tampa(y)]; reta = np.polyfit(*zip(*par), 1); y0, y1 = par[0][0], par[-1][0]
print('tampa: diferença de altura', [(round(float(y), 2), round(d, 3)) for y, d in par[::4]])
for nome in ('Kit_Aerofolio', 'Kit_Aerofolio_Classico'):
    o = bpy.data.objects[nome]; inv = o.matrix_world.inverted()
    for v in o.data.vertices:
        w = o.matrix_world @ v.co; w.z += float(np.polyval(reta, min(max(w.y, y0), y1))); v.co = inv @ w
args = sys.argv[sys.argv.index('--') + 1:]
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=args[0], compress=True)

# peças que não foram refeitas (interior, rodas) não podem atravessar a lataria
dg = bpy.context.evaluated_depsgraph_get()
for o in bpy.data.objects:
    if o.type not in ('MESH', 'CURVE') or o.name in objetos or o.name.startswith('Kit_') or any(k in o.name for k in ('Pneu', 'Roda_', 'Calota', 'Porcas', 'Freio_D', 'Freio_T')): continue
    me = o.evaluated_get(dg).to_mesh(); p = np.array([(o.matrix_world @ v.co)[:] for v in me.vertices])
    if len(p):
        f = S.F(p); i = f.argmax()
        if f[i] > -.012: print('fora da lataria:', o.name, round(float(f[i]), 3), p[i].round(3))

if len(args) > 1:
    C = {'__name__': 'comum', '__file__': os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'importados', 'comum.py')}
    exec(open(C['__file__'], encoding='utf-8').read(), C)
    print('glb', C['exportar'](args[1], ('MESH', 'EMPTY', 'CURVE', 'FONT')))
