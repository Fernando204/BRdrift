# Ferramentas para preparar um carro pronto (GLB de terceiros, ex.: Sketchfab) para o jogo.
#
# O jogo espera (ver src/vehicles/Vehicle.js e vehicles.config.js):
#   - metros, chão em z = 0, frente em -Y e motorista (esquerda) em +X no Blender
#     (no glTF exportado: x = esquerda, y = cima, z = frente);
#   - as 4 rodas como objetos soltos na raiz, com a origem no centro do eixo e sem rotação (giram em X);
#   - o volante com a origem no centro e o eixo Z local (Y no glTF) ao longo da coluna de direção;
#   - as peças da porta do motorista com nomes "...Esquerda/Esquerdo" (a do carona é achada trocando
#     por "Direita/Direito");
#   - lentes com os materiais Lente_Farol, Lente_Vermelha, Lente_Re_Branca e Lente_Ambar.
#
# Uso típico (num script do carro): ns = {}; exec(open(comum.py).read(), ns); depois ns['importar'](...).
import bpy, math, os
import numpy as np
from mathutils import Matrix, Vector

REPO = r"C:\Users\user\Desktop\programas\BR-DRIFT\car-game"


def importar(caminho, transformacao):
    """Cena vazia, importa o GLB e deixa cada malha solta, com a transformação final aplicada nos vértices."""
    bpy.ops.wm.read_homefile(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=caminho)
    objs = [o for o in bpy.data.objects if o.type == 'MESH']
    for o in objs:
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
    for o in [o for o in bpy.data.objects if o.type != 'MESH']:
        bpy.data.objects.remove(o)
    for o in objs:
        if o.data.users > 1:
            o.data = o.data.copy()
        o.data.transform(transformacao @ o.matrix_world)
        o.matrix_world = Matrix.Identity(4)
        o.data.update()
    return objs


def coords(me):
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    return co.reshape(-1, 3)


def centros(me):
    c = np.empty(len(me.polygons) * 3)
    me.polygons.foreach_get('center', c)
    return c.reshape(-1, 3)


def ilhas(me, solda=None):
    """Partes soltas (vértices ligados por arestas): lista de (índices das faces, mínimo, máximo).
    solda (m): vértices nessa distância contam como um só (modelos em "sopa de triângulos", sem vértices
    compartilhados, viram peças de novo)."""
    nv = len(me.vertices)
    ev = np.empty(len(me.edges) * 2, dtype=np.int64)
    me.edges.foreach_get('vertices', ev)
    ev = ev.reshape(-1, 2)
    if solda:
        _, ident = np.unique(np.round(coords(me) / solda).astype(np.int64), axis=0, return_inverse=True)
        ev = ident.reshape(-1)[ev]
    lab = np.arange(nv) if not solda else np.arange(ident.max() + 1)
    while True:                                   # propagação do menor rótulo até estabilizar
        m = np.minimum(lab[ev[:, 0]], lab[ev[:, 1]])
        new = lab.copy()
        np.minimum.at(new, ev[:, 0], m)
        np.minimum.at(new, ev[:, 1], m)
        new = new[new]
        if np.array_equal(new, lab):
            break
        lab = new
    co = coords(me)
    ls = np.empty(len(me.polygons), dtype=np.int64)
    me.polygons.foreach_get('loop_start', ls)
    lv = np.empty(len(me.loops), dtype=np.int64)
    me.loops.foreach_get('vertex_index', lv)
    vlab = lab if not solda else lab[ident.reshape(-1)]          # rótulo de cada vértice original
    flab = vlab[lv[ls]]
    out = []
    rotulos = np.unique(flab)
    ov = np.argsort(vlab, kind='stable'); sv = vlab[ov]
    of = np.argsort(flab, kind='stable'); sf = flab[of]
    va, vb = np.searchsorted(sv, rotulos), np.searchsorted(sv, rotulos, side='right')
    fa, fb = np.searchsorted(sf, rotulos), np.searchsorted(sf, rotulos, side='right')
    for i in range(len(rotulos)):
        p = co[ov[va[i]:vb[i]]]
        out.append((np.sort(of[fa[i]:fb[i]]), p.min(0), p.max(0)))
    return out


def _apagar_faces(me, mascara):
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.faces[i] for i in np.nonzero(mascara)[0]], context='FACES')
    soltos = [v for v in bm.verts if not v.link_faces]
    if soltos:
        bmesh.ops.delete(bm, geom=soltos, context='VERTS')
    bm.to_mesh(me)
    bm.free()
    me.update()


def separar(o, rotulos):
    """rotulos: um nome por face ('' = fica no objeto). Devolve {nome: malha nova com aquelas faces}."""
    rotulos = np.asarray(rotulos, dtype=object)
    usados = sorted({r for r in rotulos if r})
    out = {}
    for nome in usados:
        me = o.data.copy()
        me.name = nome
        _apagar_faces(me, rotulos != nome)
        out[nome] = me
    if usados:
        _apagar_faces(o.data, rotulos != '')
    return out


def montar(nome, malhas, colecao=None):
    """Um objeto com todas as malhas (cada uma com os próprios materiais), na origem do mundo."""
    colecao = colecao or bpy.context.scene.collection
    objs = []
    for me in malhas:
        o = bpy.data.objects.new(me.name, me)
        colecao.objects.link(o)
        objs.append(o)
    if len(objs) > 1:
        with bpy.context.temp_override(active_object=objs[0], object=objs[0], selected_objects=objs,
                                       selected_editable_objects=objs):
            bpy.ops.object.join()
    o = objs[0]
    renomear(o, nome)
    return o


def renomear(o, nome):
    outro = bpy.data.objects.get(nome)
    if outro is not None and outro is not o:
        outro.name = nome + '_velho'
    o.name = nome
    o.data.name = nome
    return o


def origem(o, ponto, base=None):
    """Põe a origem do objeto em `ponto` (e a orientação `base`, matriz 3x3), sem mover a malha no mundo."""
    M = Matrix.Translation(Vector(ponto)) @ (base.to_4x4() if base is not None else Matrix.Identity(4))
    o.data.transform(M.inverted())
    o.matrix_world = M
    o.data.update()
    return o


def base_volante(pontos_aro):
    """Base com Z = normal do plano do aro (apontando para trás/cima, para o motorista) e X ~ lateral do carro."""
    p = np.asarray(pontos_aro)
    c = p.mean(0)
    _, _, vt = np.linalg.svd(p - c)
    z = Vector(vt[2]).normalized()
    if z.y < 0:                                   # frente do carro em -Y: o motorista fica em +Y em relação ao aro
        z = -z
    x = Vector((1, 0, 0))
    x = (x - z * x.dot(z)).normalized()
    y = z.cross(x)
    return Matrix((x, y, z)).transposed(), Vector(c)


def espelhar_x(me, nome):
    """Cópia espelhada em X (para o lado oposto), com as faces viradas de volta para fora."""
    import bmesh
    novo = me.copy()
    novo.name = nome
    novo.transform(Matrix.Scale(-1, 4, Vector((1, 0, 0))))
    bm = bmesh.new()
    bm.from_mesh(novo)
    bmesh.ops.reverse_faces(bm, faces=bm.faces[:])
    bm.to_mesh(novo)
    bm.free()
    novo.update()
    return novo


def material(nome, cor=None, metal=None, rugosidade=None, alfa=None, emissao=None, clearcoat=None):
    m = bpy.data.materials.get(nome) or bpy.data.materials.new(nome)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    if cor is not None:
        b.inputs['Base Color'].default_value = (*cor[:3], 1)
    if metal is not None:
        b.inputs['Metallic'].default_value = metal
    if rugosidade is not None:
        b.inputs['Roughness'].default_value = rugosidade
    if alfa is not None:
        b.inputs['Alpha'].default_value = alfa
        try:
            m.surface_render_method = 'BLENDED'
        except Exception:
            m.blend_method = 'BLEND'
    if clearcoat is not None:
        b.inputs['Coat Weight'].default_value = clearcoat
        b.inputs['Coat Roughness'].default_value = 0.05
    return m


def trocar_material(o, de, para):
    for i, s in enumerate(o.material_slots):
        if s.material is not None and s.material.name == de:
            o.material_slots[i].material = para


def dizimar(o, razao):
    """Reduz a malha (colapso) aplicando o modificador; preserva bordas e emendas de material."""
    if razao >= 1 or not len(o.data.polygons):
        return o
    md = o.modifiers.new('Reduzir', 'DECIMATE')
    md.ratio = razao
    md.use_collapse_triangulate = True
    with bpy.context.temp_override(object=o, active_object=o):
        bpy.ops.object.modifier_apply(modifier=md.name)
    return o


def triangulos(objs=None):
    objs = objs or [o for o in bpy.data.objects if o.type == 'MESH']
    n = 0
    for o in objs:
        o.data.calc_loop_triangles()
        n += len(o.data.loop_triangles)
    return n


def exportar(caminho, tipos=('MESH',), imagens='AUTO'):
    """Exporta todos os objetos da cena como GLB (Y para cima), sem câmeras nem luzes.
    tipos: o que entra no arquivo (só malhas, por padrão; o Chevette também tem vazios, curvas e textos).
    imagens: 'JPEG' grava assim todas as texturas sem transparência."""
    vl = bpy.context.view_layer
    for o in vl.objects:
        o.hide_set(False)
        o.select_set(o.type in tipos)
    vl.objects.active = next(o for o in vl.objects if o.type == 'MESH')   # o exportador exige um objeto ativo
    props = {p.identifier for p in bpy.ops.export_scene.gltf.get_rna_type().properties}
    kw = dict(filepath=caminho, export_format='GLB', use_selection=True, export_yup=True, export_apply=True,
              export_texcoords=True, export_normals=True, export_tangents=False, export_materials='EXPORT',
              export_image_format=imagens, export_image_quality=88, export_cameras=False, export_lights=False, export_extras=False,
              export_animations=False, export_skins=False, export_morph=False,
              export_draco_mesh_compression_enable=False)
    # logo depois de read_homefile o contexto do script fica sem janela (e sem active_object): usa a 1ª janela
    janelas = bpy.context.window_manager.windows
    over = dict(window=janelas[0], screen=janelas[0].screen) if janelas else {}
    with bpy.context.temp_override(**over):
        bpy.ops.export_scene.gltf(**{k: v for k, v in kw.items() if k in props})
    return os.path.getsize(caminho)


def gltf(v):
    """Ponto do Blender (frente -Y, cima Z) no referencial do modelo no jogo (x = esquerda, y = cima, z = frente)."""
    return [round(float(v[0]), 3), round(float(v[2]), 3), round(float(-v[1]), 3)]


def sem_transmissao():
    """Materiais de terceiros às vezes usam transmissão (KHR_materials_transmission), cara no Three.js:
    o jogo controla a transparência dos vidros e das lentes por conta própria."""
    for m in bpy.data.materials:
        if not m.use_nodes:
            continue
        for n in m.node_tree.nodes:
            if n.type == 'BSDF_PRINCIPLED' and 'Transmission Weight' in n.inputs:
                n.inputs['Transmission Weight'].default_value = 0.0


def alfa_recortado(limite_semi=0.25):
    """Material cujo alfa vem de uma textura quase só 0 ou 1 (grade, emblema, decalque, atlas do interior)
    passa a ser recorte (MASK no glTF, com um nó Round) em vez de mistura (BLEND). Em BLEND o Three.js não
    grava profundidade e ordena por objeto: o interior do Mustang RTR era desenhado por cima do volante.
    Vidros e lentes ficam como estão."""
    for m in bpy.data.materials:
        if not m.node_tree or any(p in m.name for p in ('Vidro', 'Lente', 'Glass')):
            continue
        b = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if b is None or not b.inputs['Alpha'].links:
            continue
        ligacao = b.inputs['Alpha'].links[0]
        tex = ligacao.from_node
        if tex.type != 'TEX_IMAGE' or tex.image is None:
            continue
        a = np.array(tex.image.pixels[:]).reshape(-1, 4)[:, 3]
        if ((a > 0.05) & (a < 0.95)).mean() > limite_semi:
            continue
        r = m.node_tree.nodes.new('ShaderNodeMath')
        r.operation = 'ROUND'
        m.node_tree.links.new(ligacao.from_socket, r.inputs[0])
        m.node_tree.links.new(r.outputs[0], b.inputs['Alpha'])
        try:
            m.surface_render_method = 'DITHERED'
        except Exception:
            m.blend_method = 'CLIP'


def caixa_de(objs):
    """Mínimo e máximo (mundo) de uma lista de objetos de malha."""
    P = np.vstack([coords(o.data) @ np.array(o.matrix_world.to_3x3()).T + np.array(o.matrix_world.translation)
                   for o in objs if o.type == 'MESH' and len(o.data.vertices)])
    return P.min(0), P.max(0)


def folga_paralama(roda, corpo, raio_pneu, meia_largura):
    """Distância (m) do topo do pneu até a borda do para-lama logo acima dele: limite do rebaixamento."""
    c = roda
    menor = 9.0
    for o in corpo:
        p = coords(o.data)
        sel = (np.abs(p[:, 0] - c[0]) < meia_largura) & (np.abs(p[:, 1] - c[1]) < 0.12) & (p[:, 2] > c[2] + raio_pneu * 0.6)
        if sel.any():
            menor = min(menor, float(p[sel, 2].min()))
    return round(menor - (c[2] + raio_pneu), 3)


def secao(arquivo, x0, objs=None):
    """Corte lateral no plano x = x0: salva em .npy os segmentos [(y, z), (y, z)] onde os triângulos cruzam o
    plano (desenhe com tools/desenhar_secao.py). Ajuda a achar o assento, o encosto e o painel do motorista."""
    objs = objs or [o for o in bpy.data.objects if o.type == 'MESH']
    segs = []
    for o in objs:
        me = o.data
        me.calc_loop_triangles()
        if not len(me.loop_triangles):
            continue
        tv = np.empty(len(me.loop_triangles) * 3, dtype=np.int64)
        me.loop_triangles.foreach_get('vertices', tv)
        p = coords(me) @ np.array(o.matrix_world.to_3x3()).T + np.array(o.matrix_world.translation)
        T = p[tv.reshape(-1, 3)]                                  # (n, 3 vértices, xyz)
        d = T[:, :, 0] - x0
        cruza = (d.min(1) < 0) & (d.max(1) > 0)
        T, d = T[cruza], d[cruza]
        pts = []
        for a, b in ((0, 1), (1, 2), (2, 0)):
            da, db = d[:, a], d[:, b]
            t = np.where(da * db < 0, da / np.where(da - db == 0, 1, da - db), np.nan)
            pts.append(T[:, a, 1:] + (T[:, b, 1:] - T[:, a, 1:]) * t[:, None])
        P = np.stack(pts, 1)                                      # (n, 3 arestas, yz), duas válidas por triângulo
        ok = ~np.isnan(P[:, :, 0])
        for k in range(len(P)):
            q = P[k][ok[k]]
            if len(q) >= 2:
                segs.append(q[:2])
    np.save(arquivo, np.array(segs).reshape(-1, 2, 2))
    return arquivo


def mover_tudo(M):
    """Aplica a matriz M nos vértices de todos os objetos de malha (que ainda estão sem transformação)."""
    for o in bpy.data.objects:
        if o.type == 'MESH':
            o.data.transform(M)
            o.data.update()


def juntar_fixos(prefixo='Fixo_'):
    """Junta os objetos fixos que usam o mesmo material num só (menos nós no GLB; o jogo funde por material
    de qualquer forma). Devolve a lista de objetos resultantes."""
    grupos = {}
    for o in [o for o in bpy.data.objects if o.type == 'MESH' and o.name.startswith(prefixo)]:
        m = o.data.materials[0].name if o.data.materials and o.data.materials[0] else 'sem_material'
        grupos.setdefault(m, []).append(o)
    out = []
    for m, objs in grupos.items():
        if len(objs) > 1:
            with bpy.context.temp_override(active_object=objs[0], object=objs[0], selected_objects=objs,
                                           selected_editable_objects=objs):
                bpy.ops.object.join()
        out.append(renomear(objs[0], prefixo + m))
    return out


def limpar_cor(m):
    """Tira a textura ligada à cor base (a pintura do jogo troca só a cor)."""
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    for link in list(b.inputs['Base Color'].links):
        m.node_tree.links.remove(link)
    return m


def texturas_ate(lado=512):
    """Reduz as texturas maiores que `lado` px (o carro é visto de longe; corta o tamanho do GLB)."""
    for im in bpy.data.images:
        w, h = im.size
        if max(w, h) > lado:
            k = lado / max(w, h)
            im.scale(max(1, int(w * k)), max(1, int(h * k)))


def so_uv0():
    """Tira os mapas UV extras e as cores por vértice (o jogo usa só o primeiro UV)."""
    for me in {o.data for o in bpy.data.objects if o.type == 'MESH'}:
        while len(me.uv_layers) > 1:
            me.uv_layers.remove(me.uv_layers[-1])
        for a in list(me.color_attributes):
            me.color_attributes.remove(a)


def uv_unico(me):
    """Um só mapa UV, sempre com o mesmo nome (criado vazio se faltar), e nenhuma cor por vértice: malhas de origens
    diferentes podem ser juntadas sem que uma perca o mapa da outra."""
    while len(me.uv_layers) > 1:
        me.uv_layers.remove(me.uv_layers[-1])
    if not me.uv_layers:
        me.uv_layers.new(name='UVMap')
    me.uv_layers[0].name = 'UVMap'
    for a in list(me.color_attributes):
        me.color_attributes.remove(a)
