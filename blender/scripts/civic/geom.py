# Honda Civic G6 — ferramentas geométricas (curvas suaves, patches de Coons, malhas).
# Usado pelos outros módulos de blender/scripts/civic (ver build.py). Unidades: metros.
# Eixos do Blender: frente do carro em -Y, cima em +Z, lado do motorista (esquerdo) em +X
# (no glTF exportado: frente em +Z, como os outros carros do jogo).
import bpy, bmesh, math
import numpy as np
from mathutils import Vector, Matrix


# ---------------------------------------------------------------- curvas 1D
class Pchip:
    """Interpolação cúbica monotônica (sem "barriga" entre os pontos), vetorizada. Fora do
    intervalo, prolonga o valor da ponta."""

    def __init__(self, xs, ys):
        x = np.asarray(xs, float); y = np.asarray(ys, float)
        order = np.argsort(x); self.x = x[order]; self.y = y[order]
        h = np.diff(self.x); d = np.diff(self.y) / h
        m = np.zeros_like(self.y)
        if len(self.x) == 2:
            m[:] = d[0]
        else:
            for k in range(1, len(self.x) - 1):
                if d[k - 1] * d[k] <= 0: m[k] = 0.0
                else:
                    w1 = 2 * h[k] + h[k - 1]; w2 = h[k] + 2 * h[k - 1]
                    m[k] = (w1 + w2) / (w1 / d[k - 1] + w2 / d[k])
            m[0] = self._end(h[0], h[1], d[0], d[1]); m[-1] = self._end(h[-1], h[-2], d[-1], d[-2])
        self.m = m

    @staticmethod
    def _end(h0, h1, d0, d1):
        m = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1)
        if np.sign(m) != np.sign(d0): return 0.0
        if np.sign(d0) != np.sign(d1) and abs(m) > abs(3 * d0): return 3 * d0
        return m

    def __call__(self, xq):
        xq = np.asarray(xq, float); xc = np.clip(xq, self.x[0], self.x[-1])
        k = np.clip(np.searchsorted(self.x, xc) - 1, 0, len(self.x) - 2)
        h = self.x[k + 1] - self.x[k]; t = (xc - self.x[k]) / h
        h00 = 2 * t**3 - 3 * t**2 + 1; h10 = t**3 - 2 * t**2 + t; h01 = -2 * t**3 + 3 * t**2; h11 = t**3 - t**2
        return h00 * self.y[k] + h10 * h * self.m[k] + h01 * self.y[k + 1] + h11 * h * self.m[k + 1]


def smoothstep(t):
    t = np.clip(t, 0.0, 1.0)
    return t * t * (3 - 2 * t)


# ---------------------------------------------------------------- curvas 3D
def catmull(points, n_per=24):
    """Curva Catmull-Rom (centrípeta) pelos pontos; devolve uma polilinha densa (N, D)."""
    P = np.asarray(points, float)
    if len(P) < 3: return np.linspace(P[0], P[-1], n_per * (len(P) - 1) + 1)
    ext = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]])
    out = []
    for i in range(1, len(ext) - 2):
        p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
        def tj(ti, a, b): return ti + max(np.linalg.norm(b - a), 1e-9) ** 0.5
        t0 = 0.0; t1 = tj(t0, p0, p1); t2 = tj(t1, p1, p2); t3 = tj(t2, p2, p3)
        for t in np.linspace(t1, t2, n_per, endpoint=False):
            a1 = (t1 - t) / (t1 - t0) * p0 + (t - t0) / (t1 - t0) * p1
            a2 = (t2 - t) / (t2 - t1) * p1 + (t - t1) / (t2 - t1) * p2
            a3 = (t3 - t) / (t3 - t2) * p2 + (t - t2) / (t3 - t2) * p3
            b1 = (t2 - t) / (t2 - t0) * a1 + (t - t0) / (t2 - t0) * a2
            b2 = (t3 - t) / (t3 - t1) * a2 + (t - t1) / (t3 - t1) * a3
            out.append((t2 - t) / (t2 - t1) * b1 + (t - t1) / (t2 - t1) * b2)
    out.append(P[-1])
    return np.array(out)


def resample(P, n):
    """n pontos igualmente espaçados (comprimento de arco) ao longo da polilinha P."""
    P = np.asarray(P, float)
    seg = np.linalg.norm(np.diff(P, axis=0), axis=1)
    s = np.concatenate([[0], np.cumsum(seg)])
    if s[-1] < 1e-12: return np.repeat(P[:1], n, axis=0)
    q = np.linspace(0, s[-1], n)
    return np.stack([np.interp(q, s, P[:, k]) for k in range(P.shape[1])], axis=1)


def curve(points, n, n_per=32):
    """Atalho: Catmull-Rom pelos pontos e n amostras por comprimento de arco."""
    return resample(catmull(points, n_per), n)


def poly_len(P):
    return float(np.linalg.norm(np.diff(np.asarray(P, float), axis=0), axis=1).sum())


# ---------------------------------------------------------------- Coons
def coons(s0, s1, t0, t1, hs=None, ht=None):
    """Patch de Coons pelas 4 bordas: s0 (s=0, ao longo de t) e s1 (s=1) com nt pontos;
    t0 (t=0, ao longo de s) e t1 (t=1) com ns pontos. Cantos coincidentes. Devolve (ns, nt, D).
    hs/ht: funções de mistura (padrão linear) — ht(t)=t² deixa a borda t=0 sem quina (eixo de simetria)."""
    s0 = np.asarray(s0, float); s1 = np.asarray(s1, float); t0 = np.asarray(t0, float); t1 = np.asarray(t1, float)
    ns, nt = len(t0), len(s0)
    S = np.linspace(0, 1, ns)[:, None, None]; T = np.linspace(0, 1, nt)[None, :, None]
    bs = hs(S) if hs else S; bt = ht(T) if ht else T
    A = (1 - bs) * s0[None] + bs * s1[None]
    B = (1 - bt) * t0[:, None] + bt * t1[:, None]
    C = ((1 - bs) * (1 - bt) * s0[0] + (1 - bs) * bt * s0[-1] + bs * (1 - bt) * s1[0] + bs * bt * s1[-1])
    return A + B - C


# ---------------------------------------------------------------- malhas
def collection(name, parent=None):
    c = bpy.data.collections.get(name)
    if c is None:
        c = bpy.data.collections.new(name)
        (parent or bpy.context.scene.collection).children.link(c)
    return c


def grid_faces(ns, nt, close_t=False):
    f = []
    tt = nt if close_t else nt - 1
    for i in range(ns - 1):
        for j in range(tt):
            j2 = (j + 1) % nt
            f.append((i * nt + j, i * nt + j2, (i + 1) * nt + j2, (i + 1) * nt + j))
    return f


def mesh_from(name, verts, faces, mat=None, smooth=True, coll=None, parent=None, auto_smooth=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(map(float, v)) for v in verts], [], [tuple(f) for f in faces])
    me.validate(clean_customdata=False)
    if smooth: me.shade_smooth()
    ob = bpy.data.objects.new(name, me)
    (coll or bpy.context.scene.collection).objects.link(ob)
    if mat is not None: me.materials.append(mat)
    if parent is not None: ob.parent = parent
    if auto_smooth is not None: set_auto_smooth(ob, auto_smooth)
    return ob


def grid_mesh(name, G, mat=None, flip=False, close_t=False, **kw):
    """Malha de quadriláteros a partir de uma grade (ns, nt, 3). flip inverte as normais."""
    ns, nt = G.shape[:2]
    faces = grid_faces(ns, nt, close_t)
    if flip: faces = [f[::-1] for f in faces]
    return mesh_from(name, G.reshape(-1, 3), faces, mat, **kw)


def set_auto_smooth(ob, angle_deg=35):
    """Normais suaves com quinas acima do ângulo (Blender 4.1+: modificador 'Smooth by Angle')."""
    try:
        with bpy.context.temp_override(object=ob, active_object=ob, selected_objects=[ob], selected_editable_objects=[ob]):
            bpy.ops.object.shade_smooth_by_angle(angle=math.radians(angle_deg), keep_sharp_edges=True)
    except Exception:
        ob.data.shade_smooth()


def mirror_grid_x(G):
    """Espelha uma grade da metade esquerda (x>=0, borda t=0 no eixo) e junta: devolve a grade inteira."""
    R = G[:, ::-1].copy(); R[..., 0] *= -1
    return np.concatenate([R[:, :-1], G], axis=1)


def mirror_object(ob, name, coll=None):
    """Cópia espelhada em X (lado direito), com a malha já espelhada (escala positiva para o glTF)."""
    me = ob.data.copy(); me.name = name
    me.transform(Matrix.Scale(-1, 4, (1, 0, 0)))
    me.flip_normals()
    cp = bpy.data.objects.new(name, me)
    (coll or ob.users_collection[0]).objects.link(cp)
    cp.matrix_world = ob.matrix_world.copy()
    if ob.parent is not None and ob.parent.name.endswith('_L'):
        right = bpy.data.objects.get(ob.parent.name[:-2] + '_R')
        cp.parent = right or ob.parent
    elif ob.parent is not None:
        cp.parent = ob.parent
    cp.matrix_parent_inverse = ob.matrix_parent_inverse.copy()
    for m in ob.modifiers:
        pass
    return cp


def join(objs, name):
    """Junta objetos numa malha só (mantém materiais)."""
    objs = [o for o in objs if o is not None]
    if not objs: return None
    base = objs[0]
    with bpy.context.temp_override(active_object=base, object=base, selected_objects=objs, selected_editable_objects=objs):
        bpy.ops.object.join()
    base.name = name; base.data.name = name
    return base


def solidify(ob, thickness, offset=-1.0, rim=True):
    m = ob.modifiers.new('Espessura', 'SOLIDIFY')
    m.thickness = thickness; m.offset = offset; m.use_rim = rim; m.use_even_offset = True
    return m


def apply_modifiers(ob):
    with bpy.context.temp_override(object=ob, active_object=ob, selected_objects=[ob], selected_editable_objects=[ob]):
        for m in list(ob.modifiers):
            bpy.ops.object.modifier_apply(modifier=m.name)


def flange(G, depth, closed=False):
    """Dobra a borda de um painel para dentro (lado oposto à normal), como a chapa virada nas frestas:
    devolve uma faixa (2 linhas) ao longo do contorno da grade G (ns, nt, 3)."""
    ns, nt = G.shape[:2]
    loop = np.concatenate([G[0, :], G[1:, -1], G[-1, -2::-1], G[-2:0:-1, 0]])
    # normal aproximada de cada ponto do contorno pela grade
    N = grid_normals(G)
    nloop = np.concatenate([N[0, :], N[1:, -1], N[-1, -2::-1], N[-2:0:-1, 0]])
    inner = loop - nloop * depth
    return loop, inner


def grid_normals(G):
    du = np.gradient(G, axis=0); dv = np.gradient(G, axis=1)
    n = np.cross(du, dv)
    l = np.linalg.norm(n, axis=-1, keepdims=True); l[l < 1e-12] = 1
    return n / l
