# Honda Civic G6 — materiais PBR (Principled BSDF), todos exportáveis para glTF/Three.js:
# cor/metal/rugosidade, verniz (KHR_materials_clearcoat), transparência por alfa (vidros e lentes),
# emissão (lanternas e faróis, controlada pelo jogo) e texturas pequenas geradas aqui (tecido, pneu).
import bpy, math
import numpy as np

MATS = {}


def principled(name, color, rough=0.5, metal=0.0, alpha=1.0, coat=0.0, coat_rough=0.03, emission=None,
               emit_strength=0.0, ior=1.5, spec=0.5, normal_tex=None, color_tex=None, normal_strength=1.0, backface=True):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nodes = nt.nodes
    for n in list(nodes): nodes.remove(n)
    out = nodes.new('ShaderNodeOutputMaterial'); out.location = (300, 0)
    b = nodes.new('ShaderNodeBsdfPrincipled'); b.location = (0, 0)
    nt.links.new(b.outputs['BSDF'], out.inputs['Surface'])
    def inp(*names):
        for n in names:
            if n in b.inputs: return b.inputs[n]
    inp('Base Color').default_value = (*color, 1.0)
    inp('Roughness').default_value = rough
    inp('Metallic').default_value = metal
    inp('IOR').default_value = ior
    if inp('Specular IOR Level'): inp('Specular IOR Level').default_value = spec
    if coat > 0 and inp('Coat Weight'):
        inp('Coat Weight').default_value = coat
        inp('Coat Roughness').default_value = coat_rough
    if alpha < 1.0:
        inp('Alpha').default_value = alpha
        try: m.surface_render_method = 'BLENDED'
        except Exception: pass
        try: m.blend_method = 'BLEND'
        except Exception: pass
        m.use_backface_culling = False
    if emission is not None:
        inp('Emission Color').default_value = (*emission, 1.0)
        inp('Emission Strength').default_value = emit_strength
    if color_tex is not None:
        t = nodes.new('ShaderNodeTexImage'); t.image = color_tex; t.location = (-400, 200)
        nt.links.new(t.outputs['Color'], inp('Base Color'))
    if normal_tex is not None:
        t = nodes.new('ShaderNodeTexImage'); t.image = normal_tex; t.location = (-500, -250)
        t.image.colorspace_settings.name = 'Non-Color'
        nm = nodes.new('ShaderNodeNormalMap'); nm.location = (-200, -250); nm.inputs['Strength'].default_value = normal_strength
        nt.links.new(t.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], inp('Normal'))
    m.diffuse_color = (*color, alpha)          # cor no modo sólido da viewport
    m.metallic = metal; m.roughness = rough
    MATS[name] = m
    return m


def image_from_array(name, arr, path=None):
    """Imagem do Blender a partir de um array (h, w, 3|4) em 0..1 (empacotada no .blend)."""
    h, w = arr.shape[:2]
    img = bpy.data.images.get(name)
    if img is None or img.size[0] != w or img.size[1] != h:
        if img: bpy.data.images.remove(img)
        img = bpy.data.images.new(name, w, h, alpha=arr.shape[2] == 4)
    a = arr if arr.shape[2] == 4 else np.dstack([arr, np.ones((h, w))])
    img.pixels.foreach_set(a[::-1].astype(np.float32).ravel())
    if path:
        img.filepath_raw = path; img.file_format = 'PNG'; img.save()
    img.pack()
    return img


def height_to_normal(hm, strength=2.0):
    gy, gx = np.gradient(hm)
    n = np.dstack([-gx * strength, gy * strength, np.ones_like(hm)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return n * 0.5 + 0.5


def fabric_normal(size=256):
    """Trama de tecido (banco): fios cruzados, mapa de normais periódico."""
    x = np.linspace(0, 2 * np.pi * 32, size, endpoint=False)
    X, Y = np.meshgrid(x, x)
    h = 0.5 * (np.sin(X) * (np.sin(Y / 2) > 0) + np.sin(Y) * (np.sin(Y / 2) <= 0))
    rng = np.random.default_rng(3)
    h += 0.15 * rng.standard_normal((size, size))
    return height_to_normal(h, 1.2)


def build_all(tex_dir=None):
    p = lambda n: (tex_dir + '/' + n) if tex_dir else None
    fab = image_from_array('Civic_Tecido_Normal', fabric_normal(), p('civic_tecido_normal.png'))
    # pintura prata metálica com verniz (a cor é a do carro das fotos; o jogo troca pela personalização)
    principled('Pintura_Carroceria', (0.60, 0.615, 0.635), rough=0.34, metal=0.55, coat=1.0, coat_rough=0.04)
    principled('Plastico_Preto', (0.018, 0.018, 0.02), rough=0.55)
    principled('Plastico_Texturizado', (0.03, 0.03, 0.032), rough=0.85)
    principled('Borracha', (0.012, 0.012, 0.012), rough=0.9)
    principled('Vidro', (0.035, 0.055, 0.05), rough=0.02, alpha=0.58, spec=1.0)      # verde-escuro (fotos: vidro escuro e espelhado)
    principled('Vidro_Faixa_Preta', (0.01, 0.01, 0.012), rough=0.25)
    principled('Cromado', (0.90, 0.90, 0.92), rough=0.07, metal=1.0)
    principled('Aluminio', (0.78, 0.79, 0.80), rough=0.28, metal=1.0)
    principled('Aco_Roda', (0.55, 0.56, 0.57), rough=0.45, metal=0.9)
    principled('Calota', (0.72, 0.73, 0.75), rough=0.25, metal=0.85, coat=0.6, coat_rough=0.08)
    principled('Pneu', (0.028, 0.028, 0.03), rough=0.88)
    principled('Pneu_Banda', (0.02, 0.02, 0.022), rough=0.95)
    principled('Lente_Farol', (0.92, 0.95, 0.97), rough=0.02, alpha=0.18, spec=0.9,
               emission=(1.0, 0.97, 0.9), emit_strength=0.0)
    principled('Refletor_Farol', (0.86, 0.87, 0.9), rough=0.12, metal=1.0)
    principled('Lampada', (1.0, 0.98, 0.92), rough=0.1, emission=(1.0, 0.95, 0.85), emit_strength=0.0)
    principled('Lente_Vermelha', (0.55, 0.015, 0.02), rough=0.08, alpha=0.88, emission=(1.0, 0.05, 0.03), emit_strength=0.0)
    principled('Lente_Ambar', (0.95, 0.38, 0.02), rough=0.08, alpha=0.88, emission=(1.0, 0.45, 0.05), emit_strength=0.0)
    principled('Lente_Re_Branca', (0.92, 0.92, 0.92), rough=0.06, alpha=0.6, emission=(1.0, 1.0, 1.0), emit_strength=0.0)
    principled('Refletor_Lanterna', (0.75, 0.75, 0.78), rough=0.2, metal=1.0)
    principled('Plastico_Interno', (0.045, 0.045, 0.05), rough=0.65)
    principled('Plastico_Interno_Claro', (0.11, 0.11, 0.115), rough=0.6)
    principled('Tecido_Banco', (0.10, 0.10, 0.11), rough=0.95, normal_tex=fab, normal_strength=0.6)
    principled('Carpete', (0.035, 0.035, 0.038), rough=1.0)
    principled('Metal_Interno', (0.35, 0.35, 0.37), rough=0.35, metal=0.8)
    principled('Painel_Instrumentos', (0.01, 0.01, 0.012), rough=0.3, emission=(1.0, 0.45, 0.1), emit_strength=0.0)
    principled('Placa', (0.02, 0.02, 0.022), rough=0.4)
    principled('Escapamento', (0.25, 0.24, 0.23), rough=0.35, metal=0.9)
    principled('Chassi', (0.03, 0.03, 0.03), rough=0.8)
    return MATS
