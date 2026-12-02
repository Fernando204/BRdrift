# Honda Civic G6 — organiza o carro numa hierarquia pronta para o Three.js:
#
#   HondaCivicG6
#   ├── Body          carroceria fixa (caixa, para-lamas, colunas, assoalho, caixas de roda, limpadores...)
#   ├── Glass         para-brisa e vidro traseiro
#   ├── Hood          pivô na dobradiça (gira em X)          └── Hood_Panel
#   ├── TrunkLid      pivô na dobradiça (gira em X)          └── TrunkLid_Panel, moldura/placa, lanternas da tampa, emblemas
#   ├── FrontBumper   └── FrontBumper_Cover, grade, entrada de ar, placa
#   ├── RearBumper    └── RearBumper_Cover
#   ├── Door_FL/FR/RL/RR   pivô na dobradiça da frente (gira em Z): painel, vidro, moldura, maçaneta, forro, retrovisor
#   ├── Lights        Headlight_L/R, Taillight_L/R (lentes com materiais próprios para o jogo acender)
#   ├── Wheel_FL/FR/RL/RR  centro do eixo; giram em X local
#   └── Interior      painel, bancos, SteeringWheel (gira no eixo da coluna)
#
# Cada peça móvel tem a origem no pivô (a malha é deslocada para isso); as peças fixas ficam com a
# transformação identidade. Escala 1, sem rotação aplicada em malha nenhuma.
import bpy, re
from mathutils import Matrix, Vector
import numpy as np


def _verts(o):
    return np.array([(o.matrix_world @ v.co)[:] for v in o.data.vertices])


def _empty(name, coll, parent, loc=(0, 0, 0), size=0.15, kind='PLAIN_AXES'):
    e = bpy.data.objects.get(name)
    if e is not None and e.type != 'EMPTY':
        e.name = name + '_old'; e = None
    if e is None:
        e = bpy.data.objects.new(name, None); coll.objects.link(e)
    e.empty_display_type = kind; e.empty_display_size = size
    e.parent = parent; e.matrix_parent_inverse = Matrix.Identity(4)
    e.matrix_basis = Matrix.Translation(Vector(loc) - (parent.matrix_world.translation if parent else Vector()))
    bpy.context.view_layer.update()                  # matrix_world do pivô em dia antes de pendurar as peças
    return e


def _attach(o, parent, bake=True):
    """Muda o pai mantendo a posição no mundo; se a malha está em coordenadas do mundo, desloca os vértices
    para a origem do novo pai (transformação local = identidade)."""
    mw = o.matrix_world.copy()
    local = parent.matrix_world.inverted() @ mw
    o.parent = parent; o.matrix_parent_inverse = Matrix.Identity(4)
    if bake and o.type == 'MESH' and o.data.users == 1:
        o.data.transform(local); o.data.update()
        o.matrix_basis = Matrix.Identity(4)
    else:
        o.matrix_basis = local


def _rename(o, new):
    if o.name == new: return o
    other = bpy.data.objects.get(new)
    if other is not None and other is not o: other.name = new + '_old'
    o.name = new
    if o.type == 'MESH': o.data.name = new
    return o


def clean_mirror_names(coll):
    """'Headlight_L_Lente_R' (cópia espelhada) -> 'Headlight_R_Lente'; 'Door_F_Panel_L' -> 'Door_FL_Panel'."""
    for o in list(coll.all_objects):
        n = o.name
        if '_L_' in n and n.endswith('_R'):
            n = n[:-2].replace('_L_', '_R_', 1)
        m = re.match(r'^Door_([FR])_(.+)_([LR])$', n)
        if m:
            n = 'Door_%s%s_%s' % (m.group(1), m.group(3), m.group(2))
        if n != o.name: _rename(o, n)


def box_uv(o, size=0.12):
    """UV por projeção de caixa (eixo dominante da normal de cada face): textura repetida a cada `size` m."""
    me = o.data
    uvl = me.uv_layers.get('UVMap') or me.uv_layers.new(name='UVMap')
    for p in me.polygons:
        ax = int(np.argmax(np.abs(p.normal)))
        a, b = [k for k in range(3) if k != ax]
        for li in p.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            uvl.data[li].uv = (co[a] / size, co[b] / size)


def ensure_uvs(coll):
    textured = {m.name for m in bpy.data.materials if m.use_nodes and any(n.type == 'TEX_IMAGE' for n in m.node_tree.nodes)}
    for o in coll.all_objects:
        if o.type == 'MESH' and not o.data.uv_layers and any(s.material and s.material.name in textured for s in o.material_slots):
            box_uv(o)


def organize(root, coll):
    clean_mirror_names(coll)
    ensure_uvs(coll)
    get = bpy.data.objects.get
    for old, new in (('Body', 'Body_Shell'), ('Hood', 'Hood_Panel'), ('TrunkLid', 'TrunkLid_Panel'),
                     ('FrontBumper', 'FrontBumper_Cover'), ('RearBumper', 'RearBumper_Cover')):
        o = get(old)
        if o is not None and o.type == 'MESH': _rename(o, new)

    def group(name, members, loc=(0, 0, 0), parent=root, size=0.15, kind='PLAIN_AXES'):
        e = _empty(name, coll, parent, loc, size, kind)
        for m in members:
            o = get(m) if isinstance(m, str) else m
            if o is not None and o is not e: _attach(o, e)
        return e

    # ---- pivôs medidos na própria malha
    hv = _verts(get('Hood_Panel')); i = np.argmax(hv[:, 1])
    hood_pivot = (0.0, float(hv[i, 1]) - 0.01, float(hv[i, 2]) - 0.01)
    tv = _verts(get('TrunkLid_Panel')); tv_top = tv[tv[:, 2] > np.percentile(tv[:, 2], 60)]; i = np.argmin(tv_top[:, 1])
    trunk_pivot = (0.0, float(tv_top[i, 1]) + 0.01, float(tv_top[i, 2]) - 0.01)
    def door_hinge(panel):
        v = _verts(get(panel)); band = v[(v[:, 2] > 0.55) & (v[:, 2] < 0.85)]
        i = np.argmin(band[:, 1])
        x = float(band[i, 0]); return (x - np.sign(x) * 0.015, float(band[i, 1]) + 0.01, 0.70)

    # ---- grupos
    body = ['Body_Shell', 'Body_Deck', 'Cowl', 'Fender_F_L', 'Fender_F_R', 'Quarter_L', 'Quarter_R', 'Pillar_B_L', 'Pillar_B_R',
            'Roof_Molding_L', 'Roof_Molding_R', 'FuelDoor_L', 'FuelDoor_Contorno_L', 'Antenna_Base', 'Underbody', 'Radiator',
            'WheelWell_F_L', 'WheelWell_F_R', 'WheelWell_R_L', 'WheelWell_R_R', 'Exhaust', 'Exhaust_Interno',
            'Wiper_Motorista', 'Wiper_Motorista_Eixo', 'Wiper_Passageiro', 'Wiper_Passageiro_Eixo']
    group('Body', body, size=0.4)
    group('Glass', ['Windshield', 'RearWindow', 'RearWindow_Desembacador'])
    group('Hood', ['Hood_Panel'], hood_pivot, kind='SINGLE_ARROW')
    trunk_parts = ['TrunkLid_Panel', 'Garnish_Placa', 'Plate_Rear', 'Plate_Rear_H', 'Emblema_H_Traseiro', 'Emblema_Civic', 'Emblema_LX']
    for side in 'LR':
        trunk_parts += ['Taillight_%s_%s_%s' % (side, k, p) for k in ('Interna', 'Re') for p in ('Lente', 'Carcaca')]
    group('TrunkLid', trunk_parts, trunk_pivot, kind='SINGLE_ARROW')
    group('FrontBumper', ['FrontBumper_Cover', 'FrontBumper_Intake', 'FrontBumper_Intake_Travessa', 'Plate_Front', 'Plate_Front_H',
                          'Grille', 'Grille_Moldura', 'Grille_Frisos', 'Emblema_H_Dianteiro'])
    group('RearBumper', ['RearBumper_Cover'])
    for d in ('FL', 'FR', 'RL', 'RR'):
        side = 'L' if d[1] == 'L' else 'R'
        parts = [o.name for o in coll.all_objects if o.name.startswith('Door_%s_' % d)]
        e = group('Door_' + d, parts, door_hinge('Door_%s_Panel' % d), kind='SINGLE_ARROW')
        if d[0] == 'F':                                   # o retrovisor do G6 é preso na porta (no triângulo preto)
            _attach(get('Mirror_Sail_' + side), e)
            mv = np.vstack([_verts(get('Mirror_%s_%s' % (side, k))) for k in ('Braco',)])
            m = group('Mirror_' + side, ['Mirror_%s_%s' % (side, k) for k in ('Carcaca', 'Espelho', 'Braco')], tuple(mv.mean(0)), parent=e)
    lights = group('Lights', [])
    for side in 'LR':
        hl = [o.name for o in coll.all_objects if o.name.startswith('Headlight_%s_' % side)]
        c = _verts(get('Headlight_%s_Lente' % side)).mean(0)
        group('Headlight_' + side, hl, tuple(c), parent=lights)
        tl = ['Taillight_%s_%s_%s' % (side, k, p) for k in ('Ambar', 'Vermelha') for p in ('Lente', 'Carcaca')]
        c = np.vstack([_verts(get(n)) for n in tl if 'Lente' in n]).mean(0)
        group('Taillight_' + side, tl, tuple(c), parent=lights)
    # o que sobrou solto na raiz vai para Body
    for o in list(root.children):
        if o.type == 'MESH': _attach(o, get('Body'))
    return root
