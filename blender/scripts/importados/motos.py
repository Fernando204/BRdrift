# Motocicletas: prepara os 5 modelos de "modelos carros 3d/motos" para o jogo.
#
# Fontes (todas CC-BY-4.0, Sketchfab): "Generic Scooter" de tonielpro520, "Harley-Davidson Seventy-Two" de Alex.Ka,
# "Harley Davidson Fatboy 1990" de ProfMusanches, "Scooter" de TiqKai e "Yamaha YZF-R1 (Race)" de dragos12_.
#
# O jogo espera (src/vehicles/Motorcycle.js), em metros, chão em z = 0, frente em -Y e esquerda em +X (Blender):
#   Quadro           tudo que não se mexe em relação à moto; a origem do arquivo é o centro de gravidade, no chão
#   Guidao           garfo, para-lama dianteiro, guidão, espelhos: origem no eixo de direção, com o Z local ao longo dele
#   Roda_Dianteira, Roda_Traseira   origem no centro do eixo, giram em X
#   Cavalete         descanso: recolhe quando a moto anda (origem na articulação, gira em X)
# e as luzes com os materiais Lente_Farol, Lente_Vermelha e Lente_Ambar.
#
# Uso:  blender -b --python blender/scripts/importados/motos.py -- [ids] [--ver pasta]
#       (depois: npm run optimize:motos && npm run lods -- motos && npm run embed)
import bpy, bmesh, math, os, sys
import numpy as np
from mathutils import Matrix, Vector

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.normpath(os.path.join(AQUI, '..', '..', '..'))
C = {}
exec(open(os.path.join(AQUI, 'comum.py'), encoding='utf-8').read(), C)
FONTES = os.path.join(C['REPO'], 'modelos carros 3d', 'motos')
GRUPOS = ('Quadro', 'Guidao', 'Roda_Dianteira', 'Roda_Traseira', 'Cavalete')


class Ilha:
    """Uma peça solta: limites e centro, já no referencial do jogo."""
    def __init__(self, o, faces, lo, hi, pontos):
        self.o, self.faces, self.lo, self.hi, self.p = o, faces, lo, hi, pontos
        self.c = (lo + hi) / 2
        self.mat = o.data.materials[0].name if o.data.materials else ''


class Moto:
    def __init__(self, arquivo, pneus, escala=1.0, giro=0.0, rake=26, cabeca=(0, -0.3, 1.0), frente=0.48, solda=1e-5):
        """pneus: (objeto dianteiro, traseiro) ou função que devolve os pontos de cada pneu; giro (graus em Z) leva a frente para -Y."""
        T = Matrix.Scale(escala, 4) @ Matrix.Rotation(math.radians(giro), 4, 'Z')
        self.objs = C['importar'](os.path.join(FONTES, arquivo), T)
        C['sem_transmissao']()
        self.solda = solda
        # eixos: centro e raio de cada pneu; a moto é nivelada (os dois tocam z = 0) e centralizada
        d, t = [self.pontos_pneu(p) for p in pneus]
        cd, rd = self.roda(d); ct, rt = self.roda(t)
        ang = math.atan2((ct[2] - rt) - (cd[2] - rd), ct[1] - cd[1])
        self.aplicar(Matrix.Rotation(-ang, 4, 'X'))
        d, t = [self.pontos_pneu(p) for p in pneus]
        cd, rd = self.roda(d); ct, rt = self.roda(t)
        base = cd[1] + (ct[1] - cd[1]) * (1 - frente)      # carga no eixo da frente: posição do centro de gravidade
        M = Matrix.Translation((-ct[0], -base, -(ct[2] - rt)))
        self.aplicar(M)
        d, t = [self.pontos_pneu(p) for p in pneus]
        self.pd, self.pt = d, t
        self.ed, self.rd = self.roda(d); self.et, self.rt = self.roda(t)
        self.rake = math.radians(rake)
        self.cabeca = Vector((cabeca[0], cabeca[1] - base, cabeca[2] - (ct[2] - rt)))
        self.eixo = Vector((0, math.sin(self.rake), math.cos(self.rake)))      # do chão para o guidão, inclinado para trás
        self.partes = {g: [] for g in GRUPOS}

    def pontos_pneu(self, p):
        if callable(p):
            return p(self)
        return C['coords'](next(o for o in self.objs if o.name == p).data)

    @staticmethod
    def roda(p):
        lo, hi = p.min(0), p.max(0)
        return (lo + hi) / 2, float((hi[2] - lo[2]) / 2)

    def aplicar(self, M):
        for o in self.objs:
            o.data.transform(M)
            o.data.update()

    def adiante(self, p):
        """Distância do ponto à frente (+) ou atrás (-) do eixo de direção, no plano lateral."""
        y = self.cabeca.y + (p[2] - self.cabeca.z) * math.tan(self.rake)
        return (y - p[1]) * math.cos(self.rake)

    def dentro(self, i, centro, raio, meia):
        """A peça cabe no cilindro da roda? Devolve também se é centrada no eixo (pneu, aro, disco)."""
        r = np.hypot(i.p[:, 1] - centro[1], i.p[:, 2] - centro[2])
        x = np.abs(i.p[:, 0] - centro[0])
        cabe = r.max() < raio * 1.02 and x.max() < meia
        centrada = math.hypot(i.c[1] - centro[1], i.c[2] - centro[2]) < 0.012
        return cabe, centrada

    def separar(self, regra):
        """regra(moto, ilha) -> grupo ('' apaga a peça)."""
        for o in list(self.objs):
            I = C['ilhas'](o.data, self.solda)
            co = C['coords'](o.data)
            ls = np.empty(len(o.data.polygons), dtype=np.int64); o.data.polygons.foreach_get('loop_start', ls)
            lt = np.empty(len(o.data.polygons), dtype=np.int64); o.data.polygons.foreach_get('loop_total', lt)
            lv = np.empty(len(o.data.loops), dtype=np.int64); o.data.loops.foreach_get('vertex_index', lv)
            rot = np.empty(len(o.data.polygons), dtype=object)
            for faces, lo, hi in I:
                idx = np.concatenate([lv[ls[f]:ls[f] + lt[f]] for f in faces])
                g = regra(self, Ilha(o, faces, lo, hi, co[np.unique(idx)]))
                rot[faces] = g or 'fora'
            for g, me in C['separar'](o, rot).items():
                if g != 'fora':
                    self.partes[g].append(me)
        self.objs = []

    def montar(self, endireitar=0.0):
        """Objetos finais, com as origens nos eixos. endireitar: graus para desfazer o guidão virado do original."""
        for o in [o for o in bpy.data.objects]:
            bpy.data.objects.remove(o)
        R = self.eixo.to_track_quat('Z', 'X').to_matrix()
        x = Vector((1, 0, 0)); z = self.eixo; y = z.cross(x)
        base = Matrix((x, y, z)).transposed()
        if endireitar:
            D = Matrix.Translation(self.cabeca) @ Matrix.Rotation(math.radians(endireitar), 4, self.eixo) @ Matrix.Translation(-self.cabeca)
            for g in ('Guidao', 'Roda_Dianteira'):
                for me in self.partes[g]:
                    me.transform(D)
            self.simetria()
            self.nivelar()
            z = self.eixo; x = Vector((1, 0, 0)); y = z.cross(x)
            base = Matrix((x, y, z)).transposed()
        self.o = {}
        for g in GRUPOS:
            if self.partes[g]:
                self.o[g] = C['montar'](g, self.partes[g])
        ed = self.ed
        C['origem'](self.o['Guidao'], self.cabeca, base)
        C['origem'](self.o['Roda_Dianteira'], (0, ed[1], ed[2]))
        C['origem'](self.o['Roda_Traseira'], (0, self.et[1], self.et[2]))
        if 'Cavalete' in self.o:
            lo, hi = C['caixa_de']([self.o['Cavalete']])
            C['origem'](self.o['Cavalete'], ((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, hi[2]))
        return self.o

    def simetria(self):
        """Acerto fino do guidão endireitado: as peças em par (bengalas, espelhos, manoplas) ficam simétricas em X."""
        grupos = {}
        for g in ('Guidao',):
            for me in self.partes[g]:
                for f, lo, hi in C['ilhas'](me, self.solda):
                    if len(f) >= 90:
                        grupos.setdefault((me.materials[0].name, len(f)), []).append((lo + hi) / 2)
        pares = [sorted(v, key=lambda c: c[0]) for v in grupos.values() if len(v) == 2 and abs(v[0][0] - v[1][0]) > 0.15]
        d = Vector(np.mean([p[1] - p[0] for p in pares], axis=0)).normalized()
        R = d.rotation_difference(Vector((1, 0, 0))).to_matrix().to_4x4()
        M = Matrix.Translation(self.cabeca) @ R @ Matrix.Translation(-self.cabeca)
        meio = np.mean([(M @ Vector((p[0] + p[1]) / 2)).x for p in pares])
        M = Matrix.Translation((-meio, 0, 0)) @ M
        print('simetria: pares', len(pares), 'acerto', round(math.degrees(d.angle(Vector((1, 0, 0)))), 2), 'graus', round(float(-meio), 4), 'm')
        for g in ('Guidao', 'Roda_Dianteira'):
            for me in self.partes[g]:
                me.transform(M)
        p = np.vstack([C['coords'](me) for me in self.partes['Roda_Dianteira'] if me.materials[0].name == 'tire'])
        self.ed = (p.min(0) + p.max(0)) / 2
        self.rd = float((p[:, 2].max() - p[:, 2].min()) / 2)

    def nivelar(self):
        """As duas rodas de volta ao chão depois de endireitar o guidão."""
        ang = math.atan2((self.et[2] - self.rt) - (self.ed[2] - self.rd), self.et[1] - self.ed[1])
        R = Matrix.Rotation(-ang, 4, 'X')
        M = Matrix.Translation((0, 0, self.rt - (R @ Vector(self.et)).z)) @ R
        for v in self.partes.values():
            for me in v:
                me.transform(M)
        self.ed = np.array(M @ Vector(self.ed)); self.et = np.array(M @ Vector(self.et))
        self.cabeca = M @ self.cabeca
        self.eixo = (R.to_3x3() @ self.eixo).normalized()

    def descanso(self, x, y, z, comprimento=None):
        """Descanso lateral simples (o modelo não tem): haste e pé, do lado esquerdo."""
        bm = bmesh.new()
        topo, pe = Vector((x, y, z)), Vector((x + z * 0.42, y - 0.06, 0.035 + (x + z * 0.42) * 0.0))
        d = topo - pe
        r = bmesh.ops.create_cone(bm, cap_ends=True, segments=10, radius1=0.009, radius2=0.012, depth=d.length)
        q = Vector((0, 0, 1)).rotation_difference(d).to_matrix().to_4x4()
        bmesh.ops.transform(bm, matrix=Matrix.Translation((topo + pe) / 2) @ q, verts=r['verts'])
        r = bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.transform(bm, matrix=Matrix.Translation(pe) @ Matrix.Diagonal((0.05, 0.075, 0.008, 1)), verts=r['verts'])
        me = bpy.data.meshes.new('Cavalete')
        bm.to_mesh(me); bm.free()
        me.materials.append(C['material']('Descanso_Preto', cor=(0.03, 0.03, 0.032), metal=0.6, rugosidade=0.45))
        if not me.uv_layers:
            me.uv_layers.new(name='UVMap')
        self.partes['Cavalete'].append(me)


def srgb(h):
    return tuple(((int(h[i:i + 2], 16) / 255) ** 2.2) for i in (1, 3, 5))


def bsdf(m):
    return next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')


def apagar_luz(m):
    """Sem emissão no arquivo: quem acende é o jogo."""
    b = bsdf(m)
    for l in list(b.inputs['Emission Color'].links):
        m.node_tree.links.remove(l)
    b.inputs['Emission Strength'].default_value = 0


def desligar(m, *entradas):
    b = bsdf(m)
    for e in entradas:
        for l in list(b.inputs[e].links):
            m.node_tree.links.remove(l)


def copia(nome, de, **kw):
    """Cópia de um material (com as texturas) com o nome de uma luz do jogo."""
    m = bpy.data.materials.get(nome)
    if m is None:
        m = bpy.data.materials[de].copy()
        m.name = nome
        apagar_luz(m)
        C['material'](nome, **kw)
    return m


def pintar_faces(me, faces, material):
    me.materials.append(material)
    k = len(me.materials) - 1
    for f in faces:
        me.polygons[int(f)].material_index = k


def pintura_na_textura(o, de, faces):
    """Lataria cuja cor está na textura: material próprio com as mesmas texturas. O jogo troca nele só os pixels da cor de
    fábrica (paintMask em motorcycles.config.js), então logotipos e parafusos continuam aparecendo."""
    pintar_faces(o.data, faces, copia('Moto_Pintura_Textura', de, clearcoat=1.0))


def texturas(limites, padrao=512, jpeg=True):
    """Reduz as texturas (limites: {nome da imagem: lado}) e grava em JPEG as que não têm transparência."""
    com_alfa = set()
    for m in bpy.data.materials:
        if m.node_tree and m.users:
            for n in m.node_tree.nodes:
                if n.type == 'TEX_IMAGE' and n.image and n.outputs['Alpha'].links:
                    com_alfa.add(n.image.name)
    for im in bpy.data.images:
        if im.type != 'IMAGE' or not im.size[0]:
            continue
        lado = limites.get(im.name, padrao)
        if max(im.size) > lado:
            k = lado / max(im.size)
            im.scale(max(4, int(im.size[0] * k)), max(4, int(im.size[1] * k)))
        if jpeg and im.name not in com_alfa and max(im.size) > 64:
            im.file_format = 'JPEG'
            im.pack()


def alisar(m, angulo=38):
    """Une os vértices repetidos e recalcula as normais: a malha vinha com três vértices próprios por triângulo, o que triplicava
    o arquivo e não deixava os níveis de detalhe simplificarem nada."""
    for o in m.o.values():
        me = o.data
        bm = bmesh.new(); bm.from_mesh(me)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-5)
        bm.to_mesh(me); bm.free()
        if me.has_custom_normals:
            with bpy.context.temp_override(object=o, active_object=o, mesh=me):
                bpy.ops.mesh.customdata_custom_splitnormals_clear()
        lisos = {k for k, x in enumerate(me.materials) if not any(n.type == 'TEX_IMAGE' for n in x.node_tree.nodes)}
        for f in me.polygons:                          # sem textura, a UV só serviria para separar os vértices de novo
            if f.material_index in lisos:
                for l in f.loop_indices:
                    me.uv_layers[0].data[l].uv = (0, 0)
        me.shade_smooth()
        me.set_sharp_from_angle(angle=math.radians(angulo))


def uma_uv():
    """Fica só a primeira camada de UV: as outras camadas usadas pelas texturas são cópias dela (conferido na R1)."""
    for me in bpy.data.meshes:
        while len(me.uv_layers) > 1:
            me.uv_layers.remove(me.uv_layers[-1])
    for m in bpy.data.materials:
        for n in list(m.node_tree.nodes if m.node_tree else []):
            if n.type == 'UVMAP':
                m.node_tree.nodes.remove(n)


# ------------------------------------------------------------------ as motos
def cg_scooter():
    """Scooter 50 (Generic Scooter): pintura lisa, faróis e setas em peças próprias."""
    m = Moto('generic_scooter.glb', ('Object_30', 'Object_31'), rake=26, cabeca=(0, -0.30, 1.02), frente=0.45)
    guidao = {'Object_20', 'Object_29', 'Object_38', 'Object_5', 'Object_7', 'Object_22', 'Object_24', 'Object_4'}

    def regra(m, i):
        n = i.o.name
        cabe, centrada = m.dentro(i, m.ed, m.rd, 0.13)
        if n == 'Object_30' or n == 'Object_3':
            return 'Roda_Dianteira'
        if n == 'Object_31':
            return 'Roda_Traseira'
        if n in ('Object_34', 'Object_35', 'Object_39') and i.hi[2] - i.lo[2] > 0.25:
            return 'Roda_Dianteira' if i.c[1] < 0 else 'Roda_Traseira'
        if n == 'Object_39' and i.c[1] < 0:            # raios do disco e cubo
            return 'Roda_Dianteira'
        if n == 'Object_17' and i.lo[2] < 0.12:
            return 'Cavalete'
        if n in guidao or i.c[2] > 1.0:
            return 'Guidao'
        if n == 'Object_19' and i.c[1] < -0.3:         # para-lama
            return 'Guidao'
        if i.c[1] < m.ed[1] + 0.16 and i.c[2] < 0.5:   # garfo, pinça, amortecedores
            return 'Guidao'
        return 'Quadro'

    M = C['material']
    M('Moto_Pintura', cor=srgb('#eceae4'), metal=0.0, rugosidade=0.28, clearcoat=0.8)
    M('Moto_Cromado', cor=(0.6, 0.6, 0.62), metal=1.0, rugosidade=0.18)
    M('Moto_Espelhos', cor=(0.75, 0.78, 0.8), metal=1.0, rugosidade=0.04)
    M('Moto_Metal_Preto', cor=(0.03, 0.03, 0.032), metal=0.5, rugosidade=0.45)
    M('Moto_Plastico', cor=(0.022, 0.022, 0.024), rugosidade=0.62)
    M('Moto_Roda_1', cor=(0.45, 0.46, 0.48), metal=0.85, rugosidade=0.34)
    M('Moto_Couro', rugosidade=0.7)
    M('Moto_Freio_Disco', metal=0.8, rugosidade=0.35)
    M('Moto_Vidros', cor=(0.05, 0.06, 0.06), rugosidade=0.05, alfa=0.25)
    M('Moto_Vidros_1', cor=(0.35, 0.38, 0.4), rugosidade=0.05, alfa=0.18)
    M('Moto_Vidro_Laranja', cor=(0.9, 0.28, 0.02), rugosidade=0.1, alfa=0.35)
    M('Moto_Vidros_Vermelhos', cor=(0.6, 0.01, 0.01), rugosidade=0.1, alfa=0.45)
    ren = lambda a, b: setattr(bpy.data.materials[a], 'name', b)
    M('Moto_Refletor_Farol', metal=0.4, rugosidade=0.25); ren('Moto_Refletor_Farol', 'Lente_Farol')
    M('Moto_Refletor_Farol_1', rugosidade=0.3); ren('Moto_Refletor_Farol_1', 'Lente_Ambar')
    ren('Moto_Refletor_Lanterna', 'Lente_Vermelha')
    pneu = M('Moto_Pneu', cor=(0.02, 0.02, 0.021), rugosidade=0.9)
    ambar = bpy.data.materials['Lente_Ambar']
    for o in m.objs:
        if o.name in ('Object_30', 'Object_31'):
            o.data.materials[0] = pneu
        if o.name == 'Object_9':                       # as duas pontas da lanterna são as setas de trás
            for faces, lo, hi in C['ilhas'](o.data, 1e-5):
                if lo[0] * hi[0] > 0:
                    pintar_faces(o.data, faces, ambar) if ambar.name not in [x.name for x in o.data.materials] else [setattr(o.data.polygons[int(f)], 'material_index', 1) for f in faces]
    for nome, vidro in (('Moto_Vidros', 'Moto_Vidro_Painel'), ('Moto_Vidros_1', 'Moto_Vidro_Farol'), ('Moto_Vidros_Vermelhos', 'Moto_Vidro_Vermelho')):
        ren(nome, vidro)
    m.separar(regra)
    m.montar()
    texturas({}, 512)
    alisar(m)
    return m


def cg_seventy_two():
    """Harley-Davidson Seventy-Two: veio com o guidão virado, que aqui é endireitado."""
    def pneu(lado):
        def f(m):
            o = next(o for o in m.objs if o.name == 'Object_17')
            I = sorted(C['ilhas'](o.data, 1e-5), key=lambda i: i[1][1])
            f, lo, hi = I[0 if lado < 0 else 1]
            p = C['coords'](o.data)
            return p[(p[:, 1] >= lo[1] - 1e-6) & (p[:, 1] <= hi[1] + 1e-6)]
        return f
    E = 0.87
    m = Moto('harley-davidson_seventy-two_hd_fxt_2015.glb', (pneu(-1), pneu(1)), escala=E, rake=33, cabeca=(0, -0.40 * E, 1.02 * E), frente=0.46)
    # ângulo do guidão virado: a normal do pneu dianteiro (menor componente principal) contra o eixo X
    p = m.pd - m.pd.mean(0)
    n = Vector(np.linalg.svd(p, full_matrices=False)[2][2])
    n = -n if n.x < 0 else n
    m.rd = float(np.linalg.norm(p, axis=1).max())          # raio de verdade (de lado, a caixa do pneu virado é menor)
    melhor = min(np.arange(-45, 45, 0.05), key=lambda a: -(Matrix.Rotation(math.radians(a), 3, m.eixo) @ n).x)
    print('guidão virado', round(float(melhor), 2), 'graus; normal', n)
    # passa o eixo de direção pelo plano da roda endireitada
    cr = Vector(m.ed)
    fora = (Matrix.Rotation(math.radians(melhor), 4, m.eixo) @ (cr - m.cabeca)).x
    print('roda fora do centro depois de endireitar', round(fora, 4))
    normal = np.array(n)

    def regra(m, i):
        if i.mat == 'wingblackmate':
            return ''                                  # cópia invisível (alfa 0) dos para-lamas
        rel = i.p - np.array(m.ed)
        ao_longo = rel @ normal
        r = np.sqrt(np.maximum((rel ** 2).sum(1) - ao_longo ** 2, 0))
        cr = (i.c - np.array(m.ed)); fc = np.linalg.norm(cr - normal * (cr @ normal))
        if r.max() < m.rd * 1.02 and np.abs(ao_longo).max() < 0.115 and (fc < 0.02 or (i.mat == 'chrome' and np.abs(ao_longo).max() < 0.06)):
            return 'Roda_Dianteira'
        cabe, centrada = m.dentro(i, m.et, m.rt, 0.14)
        if cabe and centrada:
            return 'Roda_Traseira'
        if i.mat == 'tire':
            return 'Roda_Dianteira' if i.c[1] < 0 else 'Roda_Traseira'
        x, y, z = i.c
        if i.mat == 'chrome' and i.lo[2] < 0.03:
            return 'Cavalete'
        painel = abs(x) < 0.1 and z < 1.05 and y > m.cabeca.y + 0.02
        if y < 0.1 and z > 0.97 and not painel:
            return 'Guidao'
        if m.adiante(i.c) > -0.035 and not painel and i.mat not in ('seat',):
            return 'Guidao'
        return 'Quadro'

    M = C['material']
    M('body_color', cor=srgb('#a3101c'), metal=0.25, rugosidade=0.3, clearcoat=1.0)
    bpy.data.materials['body_color'].name = 'Moto_Pintura'
    M('chrome', cor=(0.55, 0.55, 0.57), metal=1.0, rugosidade=0.16)
    M('black_chrome', cor=(0.03, 0.03, 0.032), metal=1.0, rugosidade=0.22)
    M('black_mate', cor=(0.015, 0.015, 0.016)); M('black_plastic', cor=(0.015, 0.015, 0.016), metal=0.4, rugosidade=0.3)
    M('Mirror', rugosidade=0.04)
    for x in ('headlight', 'reflectors', 'tire', 'Mirror'):
        apagar_luz(bpy.data.materials[x])
    M('tire', rugosidade=0.88)
    bpy.data.materials['headlight'].name = 'Lente_Farol'
    bpy.data.materials['brakelight'].name = 'Lente_Vermelha'
    M('Lente_Vermelha', metal=0.0, rugosidade=0.2)
    bpy.data.materials['reflectors'].name = 'Lente_Ambar'
    M('Lente_Ambar', metal=0.0, rugosidade=0.2)
    bpy.data.materials['spdglass'].name = 'Vidro_Painel'
    desligar(bpy.data.materials['Vidro_Painel'], 'Alpha')
    M('Vidro_Painel', metal=0.0, rugosidade=0.05, alfa=0.25)
    m.separar(regra)
    m.fora = fora
    m.montar(endireitar=melhor)
    # o garfo pode ficar alguns milímetros fora do centro: alinha com a roda
    lo, hi = C['caixa_de']([m.o['Roda_Dianteira']])
    return m


def cg_fatboy():
    """Harley-Davidson Fat Boy: uma malha só, com uma textura; rodas e garfo são recortados face a face, pela posição."""
    E = 2.09
    def pneu(y, z, r):
        return lambda m: np.array([[-0.1, y - r, z - r], [0.1, y + r, z + r]]) + m.desloca
    Moto.desloca = np.zeros(3)
    m = Moto.__new__(Moto)
    m.objs = C['importar'](os.path.join(FONTES, 'harley_davidson_fatboy_1990.glb'), Matrix.Scale(E, 4))
    C['sem_transmissao']()
    ed, rd, et, rt = np.array([0, -0.838, -0.317]), 0.357, np.array([0, 0.829, -0.338]), 0.338
    base = ed[1] + (et[1] - ed[1]) * (1 - 0.46)
    d = np.array([0, -base, 0.676])
    m.solda = 1e-6
    m.aplicar(Matrix.Translation(d))
    m.ed, m.rd, m.et, m.rt = ed + d, rd, et + d, rt
    m.rake = math.radians(32)
    m.cabeca = Vector((0, -0.425 + d[1], 0.29 + d[2]))
    m.eixo = Vector((0, math.sin(m.rake), math.cos(m.rake)))
    m.partes = {g: [] for g in GRUPOS}

    o = m.objs[0]
    me = o.data
    c = C['centros'](me)
    nor = np.empty(len(me.polygons) * 3); me.polygons.foreach_get('normal', nor); nor = nor.reshape(-1, 3)
    x, y, z = c[:, 0], c[:, 1] - d[1], c[:, 2] - d[2]       # medidas tiradas das vistas do original
    farol = (y < -0.555) & (z > 0.25) & (z < 0.50) & (np.abs(x) < 0.125) & (nor[:, 1] < -0.55)
    lanterna = (y > 1.0) & (np.abs(x) < 0.075) & (z > -0.09) & (z < -0.01) & (nor[:, 1] > 0.5)
    print('faces farol', farol.sum(), 'lanterna', lanterna.sum())
    copia('Lente_Farol', 'Material.001', metal=0.1, rugosidade=0.15)
    verm = copia('Lente_Vermelha', 'Material.001')
    desligar(verm, 'Base Color', 'Metallic', 'Roughness')
    C['material']('Lente_Vermelha', cor=(0.45, 0.01, 0.01), metal=0.0, rugosidade=0.2)
    pintar_faces(me, np.nonzero(farol)[0], bpy.data.materials['Lente_Farol'])
    pintar_faces(me, np.nonzero(lanterna)[0], verm)
    bpy.data.materials['Material.001'].name = 'Moto_Fatboy'
    adiante = (-0.425 + (z - 0.29) * math.tan(m.rake) - y) * math.cos(m.rake)
    rf, rr = np.hypot(y - ed[1], z - ed[2]), np.hypot(y - et[1], z - et[2])
    g = np.full(len(c), 'Quadro', dtype=object)
    g[((adiante > -0.03) & (z < 0.45)) | ((z < 0.08) & (y < -0.465)) | ((z >= 0.44) & (y < 0)) | ((z > 0.40) & (y < -0.38))] = 'Guidao'
    # rodas: no original, o pneu está fundido com o para-lama. A metade limpa (a que fica fora dele) é copiada girada em
    # 180 graus e vira a outra metade; do miolo (cubo, raios, disco) fica o original
    co = C['coords'](me) - d
    lv = np.array([list(p.vertices)[:3] for p in me.polygons])
    for nome, e, r, u in (('Roda_Dianteira', ed, rd, (-0.6, -0.8)), ('Roda_Traseira', et, rt, (0.2, -0.98))):
        rv = np.hypot(co[:, 1] - e[1], co[:, 2] - e[2]); xv = np.abs(co[:, 0])
        rc = np.hypot(y - e[1], z - e[2])
        limpa = ((y - e[1]) * u[0] + (z - e[2]) * u[1]) > 0
        cabe = ((rv < r * 1.02) & (xv < 0.103))[lv].all(1)
        aro = rc > r * 0.55
        g[aro & (rc < r * 0.985) & (np.abs(x) < 0.092)] = 'fora'
        g[aro & ~limpa & cabe & (rc < r * 0.985)] = 'fora'
        g[~aro & cabe] = nome
        g[aro & limpa & cabe] = nome + '_meia'
    for n, malha in C['separar'](o, g).items():
        if n == 'fora':
            continue
        m.partes[n.replace('_meia', '')].append(malha)
        if n.endswith('_meia'):
            c0 = Vector((m.ed if 'Dianteira' in n else m.et))
            outra = malha.copy()
            outra.transform(Matrix.Translation(c0) @ Matrix.Rotation(math.pi, 4, 'X') @ Matrix.Translation(-c0))
            m.partes[n.replace('_meia', '')].append(outra)
    m.objs = []
    m.descanso(0.15, 0.08, 0.20)
    m.montar()
    pintura_fatboy(m)
    texturas({}, 1024)
    return m


def pintura_fatboy(m):
    """Tanque e para-lamas: tudo é uma malha só, então a divisa com o banco e com a mesa é cortada por planos."""
    planos = {'Quadro': [((0, -0.50, 0), (0, 1, 0)), ((0, 0.18, 0), (0, 1, 0)), ((0, 0.585, 0.70), (0, 0.128, -0.056))], 'Guidao': [((0, 0, 0.49), (0, 0, 1))]}
    for nome, cortes in planos.items():
        o = m.o[nome]; me = o.data; inv = o.matrix_world.inverted()
        bm = bmesh.new(); bm.from_mesh(me)
        for p, n in cortes:
            bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-5, plane_co=inv @ Vector(p), plane_no=inv.to_3x3() @ Vector(n))
        bm.to_mesh(me); bm.free(); me.update()
        x, y, z = np.array([o.matrix_world @ Vector(p) for p in C['centros'](me)]).T
        x = np.abs(x)
        if nome == 'Quadro':
            r = np.hypot(y - m.et[1], z - m.et[2])
            tanque = (y > -0.50) & (y < 0.18) & (z > 0.765) & (z < 1.14) & (x < 0.32)
            s = tanque | ((r > 0.27) & (r < 0.47) & (x < 0.135) & (z > 0.45) & ((y - 0.585) * 0.128 - (z - 0.70) * 0.056 > 0))
        else:
            r = np.hypot(y - m.ed[1], z - m.ed[2])
            s = (r > np.where(y > -0.8, 0.352, 0.362)) & (r < np.where(y > -0.8, 0.405, 0.45)) & (x < 0.125) & (z > 0.49) & (y > -1.12) & (y < -0.56)
        mi = np.empty(len(me.polygons), dtype=np.int32); me.polygons.foreach_get('material_index', mi)
        s &= mi == [a.name for a in me.materials].index('Moto_Fatboy')
        pintura_na_textura(o, 'Moto_Fatboy', np.nonzero(s)[0])


def cg_retro():
    """Scooter retrô com bagagem ("Scooter" de TiqKai): peças já separadas, fora de escala."""
    E = 0.21
    m = Moto('scooter.glb', ('Object_92', 'Object_98'), escala=E, rake=25.5, cabeca=(0, 2.45 * E, 5.2 * E), frente=0.44)
    N = lambda *k: {'Object_%d' % i for i in k}
    dianteira, traseira = N(92, 94, 96), N(98, 100, 102)
    guidao = N(38, 40, 58, 60, 61, 62, 64, 72, 74, 76, 78, 80, 81, 83)
    for n, r in {**{k: 0.3 for k in (8, 10, 12, 14, 26, 28, 30, 32, 34, 36)}, 22: 0.45}.items():
        C['dizimar'](next(o for o in m.objs if o.name == 'Object_%d' % n), r)      # malas e cordas: densas à toa
    def regra(m, i):
        n = i.o.name
        return 'Roda_Dianteira' if n in dianteira else 'Roda_Traseira' if n in traseira else 'Guidao' if n in guidao else 'Quadro'
    M = C['material']
    ren = lambda a, b: setattr(bpy.data.materials[a], 'name', b)
    farol = M('Lente_Farol', cor=(0.85, 0.87, 0.85), metal=0.1, rugosidade=0.12)
    for o in m.objs:
        if o.name == 'Object_67':
            o.data.materials[0] = farol
        if o.name in ('Object_92', 'Object_98'):
            o.data.materials[0] = M('Moto_Pneu', cor=(0.02, 0.02, 0.021), rugosidade=0.9)
    M('Material.012', cor=(0.8, 0.8, 0.78)); apagar_luz(bpy.data.materials['Material.012'])
    ren('Material.006', 'Lente_Vermelha'); M('Lente_Vermelha', metal=0.0)
    ren('Material.005', 'Lente_Ambar'); M('Lente_Ambar', cor=(0.8, 0.24, 0.02), metal=0.0)
    ren('Material', 'Moto_Pintura_Textura'); ren('Material.001', 'Moto_Pintura'); ren('mirror', 'Moto_Espelhos'); M('Moto_Espelhos', rugosidade=0.04)
    m.separar(regra)
    m.descanso(0.13, m.et[1] - 0.42, 0.21)
    m.montar()
    texturas({'Image_0': 1024}, 512)
    return m


def cg_r1():
    """Yamaha YZF-R1: sai o cavalete de box; garfo, mesa e semiguidões saem da carenagem."""
    E = 1.03
    m = Moto('yamaha_yzf-r1_race.glb', ('Object_24', 'Object_23'), escala=E, giro=-90, rake=24, cabeca=(0, -0.389 * E, 0.9 * E), frente=0.51)

    def regra(m, i):
        n = i.o.name
        if n in ('Object_5', 'Object_11'):             # cavalete de box e a segunda camada (idêntica) dos vidros
            return ''
        x, y, z = i.c
        frente = y < m.ed[1] + 0.5
        if n in ('Object_22', 'Object_23', 'Object_24', 'Object_25'):
            return 'Roda_Dianteira' if y < 0 else 'Roda_Traseira'
        if n == 'Object_10' and m.dentro(i, m.et, m.rt, 0.2) == (True, True):
            return 'Roda_Traseira'
        lado, d = np.abs(i.p[:, 0]).max(), m.adiante(i.c)
        if n == 'Object_16':                           # carenagem; do garfo, só o para-lama
            return 'Guidao' if lado < 0.15 and y < m.ed[1] + 0.13 and i.hi[2] < 0.66 and i.lo[2] > 0.28 else 'Quadro'
        if n in ('Object_8', 'Object_9', 'Object_18', 'Object_19') and frente:
            dd = (m.cabeca.y + (i.p[:, 2] - m.cabeca.z) * math.tan(m.rake) - i.p[:, 1]) * math.cos(m.rake)
            r = np.hypot(i.p[:, 1] - m.ed[1], i.p[:, 2] - m.ed[2])
            if r.max() < 0.30 and lado < 0.2:
                return 'Guidao'                        # pinças e ponta do garfo
            if dd.min() > -0.10 and dd.max() < 0.13 and lado < 0.17 and z < 0.96:
                return 'Guidao'                        # bengalas e mesa
            if z > 0.80 and z < 1.02 and dd.min() > -0.2 and dd.max() < 0.16 and n == 'Object_18':
                return 'Guidao'                        # semiguidões, manetes e punhos
        return 'Quadro'

    M = C['material']
    ren = lambda a, b: setattr(bpy.data.materials[a], 'name', b)
    lente = bpy.data.materials['mat_light618']; apagar_luz(lente)
    verm = copia('Lente_Vermelha', 'mat_light618')
    luz = next(o for o in m.objs if o.name == 'Object_13')
    pintar_faces(luz.data, np.nonzero(C['centros'](luz.data)[:, 1] > 0)[0], verm)
    ren('mat_light618', 'Lente_Farol')
    for v, a in (('mat_glasstint618_001', 0.35), ('BASE_glass_edge', 0.4)):
        desligar(bpy.data.materials[v], 'Base Color', 'Alpha', 'Metallic', 'Roughness', 'Normal', 'Transmission Weight')
        M(v, cor=(0.05, 0.055, 0.06), metal=0.0, rugosidade=0.05, alfa=a)
    ren('mat_glasstint618_001', 'Vidro_Bolha'); ren('BASE_glass_edge', 'Vidro_Borda')
    desligar(bpy.data.materials['mat_mirrorview'], 'Base Color', 'Metallic', 'Roughness', 'Normal')
    M('mat_mirrorview', cor=(0.8, 0.8, 0.8), metal=1.0, rugosidade=0.04)
    desligar(bpy.data.materials['mat_livery_0_618_001'], 'Coat Weight'); M('mat_livery_0_618_001', clearcoat=1.0)
    for x in ('mat_brake618', 'mat_gear618', 'mat_chain_1_001'):
        desligar(bpy.data.materials[x], 'Alpha'); bsdf(bpy.data.materials[x]).inputs['Alpha'].default_value = 1
    for o in m.objs:                                   # carenagem, tanque, rabeta e para-lama; o banco e o painel ficam pretos
        if o.name == 'Object_16':
            peca = lambda f, lo, hi: len(f) > 700 and not (lo[1] > 0.2 and hi[1] < 0.6 and hi[0] - lo[0] > 0.3) and not (lo[2] > 0.8 and hi[1] < -0.1)
            pintura_na_textura(o, 'mat_livery_0_618_001', np.concatenate([i[0] for i in C['ilhas'](o.data, 1e-5) if peca(*i)]))
    m.separar(regra)
    m.descanso(0.13, 0.10, 0.24)
    m.montar()
    texturas({'Image_20': 1024, 'Image_3': 1024, 'Image_24': 512}, 512)
    return m


MOTOS = {'scooter_50': cg_scooter, 'scooter_retro': cg_retro, 'seventy_two': cg_seventy_two, 'fat_boy': cg_fatboy, 'yzf_r1': cg_r1}


# ------------------------------------------------------------------ conferência em imagem
def ver(m, saida, grupos=True):
    cores = dict(Quadro=(0.6, 0.6, 0.62), Guidao=(0.1, 0.45, 0.95), Roda_Dianteira=(0.95, 0.35, 0.1), Roda_Traseira=(0.2, 0.8, 0.3), Cavalete=(0.95, 0.1, 0.8))
    sc = bpy.context.scene
    sc.render.resolution_x, sc.render.resolution_y = 1000, 700
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = 2.6; cam.data.clip_end = 100
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'OBJECT'
    for g, o in m.o.items():
        o.color = (*cores[g], 1)
    def foto(nome, d, alvo=(0, 0, 0.6)):
        d = Vector(d).normalized(); cam.location = Vector(alvo) + d * 10
        cam.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
        sc.render.filepath = saida + '_' + nome + '.png'
        bpy.ops.render.render(write_still=True)
    foto('lado', (1, 0, 0)); foto('frente', (0, -1, 0)); foto('q', (1, -1, 0.6))
    for g in ('Quadro',):
        m.o[g].hide_render = True
    foto('moveis', (1, -0.6, 0.35))
    m.o['Quadro'].hide_render = False
    for g in ('Guidao', 'Roda_Dianteira', 'Roda_Traseira', 'Cavalete'):
        if g in m.o: m.o[g].hide_render = True
    foto('quadro', (1, -0.6, 0.35))
    for o in m.o.values(): o.hide_render = False
    sc.render.engine = 'BLENDER_EEVEE'
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    f = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND'); f.inputs[0].default_value = (0.75, 0.78, 0.82, 1); f.inputs[1].default_value = 1.1
    sol = bpy.data.objects.new('sol', bpy.data.lights.new('sol', 'SUN')); sol.data.energy = 3; sol.rotation_euler = (0.7, 0.3, 0.4); sc.collection.objects.link(sol)
    foto('cor1', (1, -1, 0.5)); foto('cor2', (-1, 1, 0.5))
    bpy.data.objects.remove(cam); bpy.data.objects.remove(sol)


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    pasta = args[args.index('--ver') + 1] if '--ver' in args else None
    ids = [a for a in args if a in MOTOS] or list(MOTOS)
    for id in ids:
        m = MOTOS[id]()
        C['alfa_recortado']()
        uma_uv()
        saida = os.path.join(RAIZ, 'blender', 'export', 'motos')
        os.makedirs(saida, exist_ok=True)
        if pasta:
            ver(m, os.path.join(pasta, id))
        C['exportar'](os.path.join(saida, id + '.glb'), imagens='JPEG')
        print('MOTO', id, 'tri', C['triangulos'](), 'kb', os.path.getsize(os.path.join(saida, id + '.glb')) // 1024)
        g = C['gltf']
        print('   eixo d', g(m.ed), 'raio', round(m.rd, 3), '| eixo t', g(m.et), 'raio', round(m.rt, 3), '| cabeça', g(m.cabeca))
        for n, o in m.o.items():
            lo, hi = C['caixa_de']([o]); print('  ', n, g(lo), g(hi), C['triangulos']([o]))
