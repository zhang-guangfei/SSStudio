"""Original swept hair and plum blossom comb. Coordinates are X, forward, up."""
from math import sin, cos, pi, exp, floor, sqrt
import bpy
from mathutils import Vector


def _point(p):
    return Vector((p[0], -p[1], p[2]))


def _rgb(code):
    def channel(n):
        x = n / 255
        return x / 12.92 if x < .04045 else ((x + .055) / 1.055) ** 2.4
    return Vector([channel((code >> n) & 255) for n in (16, 8, 0)])


def _ease(x):
    v = min(1., max(0., x))
    return v * v * (3 - 2 * v)


def _bell(x):
    return exp(-x*x)


def _spline(points, t):
    x = t * (len(points) - 1)
    i = min(floor(x), len(points) - 2)
    s = x - i
    a,b,c,d = (points[min(len(points)-1, max(0, j))] for j in range(i-1,i+3))
    return b + .5*s*((c-a)+s*((2*a-5*b+4*c-d)+s*(3*(b-c)+d-a)))


class _Part:
    def __init__(self, title, color, rough=.4, metal=0, tint=False):
        self.title = title
        self.vertices = []
        self.faces = []
        self.colors = []
        self.tint = tint
        mat = bpy.data.materials.new(title)
        mat.use_nodes = True
        mat.diffuse_color = (*_rgb(color), 1)
        shader = mat.node_tree.nodes.get("Principled BSDF")
        shader.inputs["Base Color"].default_value = mat.diffuse_color
        shader.inputs["Roughness"].default_value = rough
        shader.inputs["Metallic"].default_value = metal
        if not metal:
            shader.inputs["IOR"].default_value = 1.35 if tint else 1.46
        if tint:
            source = mat.node_tree.nodes.new("ShaderNodeVertexColor")
            source.layer_name = "HairTint"
            source.location = (shader.location.x - 230, shader.location.y)
            mat.node_tree.links.new(source.outputs["Color"], shader.inputs["Base Color"])
        self.material = mat

    def vertex(self, p, color=None):
        self.vertices.append(tuple(p*.11))
        if self.tint:
            self.colors.extend((*color,1))
        return len(self.vertices)-1

    def link(self, start, count, sides):
        for row in range(count):
            first = start + row*sides
            for i in range(sides):
                a,b = first+i, first+(i+1)%sides
                self.faces.append((a,b,b+sides,a+sides))
        self.faces.append(tuple(reversed(range(start,start+sides))))
        end = start + count*sides
        self.faces.append(tuple(range(end,end+sides)))

    def finish(self):
        mesh = bpy.data.meshes.new(self.title)
        mesh.from_pydata(self.vertices, [], self.faces)
        mesh.materials.append(self.material)
        if self.tint:
            paint = mesh.color_attributes.new("HairTint","FLOAT_COLOR","POINT")
            paint.data.foreach_set("color", self.colors)
            mesh.color_attributes.active_color = paint
        mesh.polygons.foreach_set("use_smooth", [True]*len(mesh.polygons))
        mesh.update()
        obj = bpy.data.objects.new(self.title,mesh)
        bpy.data.collections["04 Hair"].objects.link(obj)
        return obj


def _tube(part, rows, axis, depth, sides, paint=None):
    """A closed, flattened lock with a transported major axis around bends."""
    start = len(part.vertices)
    frames = [_point(p) for p in rows]
    last = None
    for j,p in enumerate(frames):
        t = j / (len(frames)-1)
        tangent = (frames[min(j+1,len(frames)-1)]-frames[max(0,j-1)]).normalized()
        normal = _point(axis(t,p) if callable(axis) else axis)
        normal -= tangent * tangent.dot(normal)
        if normal.length < 1e-5:
            normal = tangent.orthogonal()
        normal.normalize()
        wide = tangent.cross(normal).normalized()
        if last is not None and last.dot(wide)<0:
            wide.negate()
            normal.negate()
        last = wide
        r = max(.00024,rows[j][3])
        for k in range(sides):
            a = k*2*pi/sides
            q,b = sin(a),cos(a)
            v = p+wide*(r*q)+normal*(b*r*depth)
            part.vertex(v, paint(t,v,q,b) if paint else None)
    part.link(start,len(rows)-1,sides)


def _path(part, controls, axis, depth, sides, steps, paint=None):
    keys = [Vector(k) for k in controls]
    _tube(part, [_spline(keys,j/steps) for j in range(steps+1)],axis,depth,sides,paint)


def _color(index, tone=1):
    # Pigment along each lock. Split the cool sheen into unequal brush strokes
    # and darken the folded edge. All of it is ordinary linear vertex color.
    shade = _rgb(0x21132c)
    plum = _rgb(0x522541)
    berry = _rgb(0x753855)
    violet = _rgb(0xb099e2)
    seed = sin(index*23.82)
    dye = plum.lerp(berry,.23+.17*seed) * tone
    def ink(t,p,q,b):
        z = p.z
        warmth = .35*_bell((z+.51)*2.4)+.55*_bell((z+1.87)*2.8)
        wash = .38+.51*max(0,b)+.09*sin(7*q+index)+.07*seed
        base = shade.lerp(dye,wash)
        base = base.lerp(berry, warmth*max(b,0)*.37)
        mid = .56+.052*seed+.076*q*q+.048*sin(11*q+index)+.06*p.x
        shine = .16*_bell((z-mid)*4.3)+.25*_bell((z-mid)*17)
        shine += .095*_bell((z+.53+.24*q)*6)+.06*_bell((z+1.88-.21*q)*9)
        shine *= .57+.36*sin(9*q+index)+.11*seed
        base = base.lerp(violet,max(0,b)*shine*tone)
        return base*(.78+.22*_ease(t/.19))*(1-.28*_ease((abs(q)-.80)/.18))
    return ink


def _mantle(base, hair):
    # The lining follows the skull and ends under the fringe.
    rows = 13
    sides = 48
    for j in range(rows+1):
        for i in range(sides):
            a = 2*pi*i/sides
            v = .007+(1.17+.52*_ease((.80-cos(a))/.77))*j/rows
            center = cos(v)**2
            base.vertex(_point((.154*center+.813*sin(a)*sin(v),
                                -.047+.873*cos(a)*sin(v), .074+1.02*cos(v))))
    base.link(0,rows,sides)

    # Broad overlapping mantle locks. Each falls behind the shoulder plane
    # before the collar. Split the ends into loose, slightly curling points.
    for i in range(17):
        a = 1.055+(2*pi-2.11)*i/16
        seed = sin(i*2.371)
        rows = []
        for j in range(33):
            t = j/32
            h = min(1,t/.44)
            arc = h*pi*.5
            fall = max(0,(t-.44)/.56)
            length = 2.74+.29*seed+.13*cos(i*1.23)
            curl = sin(7*fall+2*i)*fall
            turn = a+.059*seed*sin(pi*h)+.10*curl
            s = sin(arc)
            x = .165*(1-s*s)+sin(turn)*(.854+.105*fall+.058*curl)*s
            d = -.043+cos(turn)*(.898+.041*seed)*s
            d -= _ease(fall/.48)*(.601+.448*cos(turn))
            z = .095+1.041*cos(arc)-length*fall+.026*seed*s
            w = (.188+.024*seed)*(.083+.917*s)*(1+.17*fall)
            w *= 1-.998*_ease((fall-.53)/.47)**1.35
            rows.append((x,d,z,w))
        def outward(t,p):
            return sin(a),cos(a),.82*max(0,1-t/.38)
        _tube(hair,rows,outward,.385,10,_color(i,.83))


def _fringe(hair):
    # Guide keys are x, anterior depth, height and half-width. The offset
    # part sweeps left. The shorter return arcs over the right temple.
    def crown(t,p):
        return p.x,-p.y+.048,max(.014,p.z-.05)
    guides = [
        [(.19,.015,1.079,.026),(.025,.301,1.105,.138),(-.217,.605,.941,.203),
         (-.411,.741,.692,.22),(-.536,.710,.393,.204),(-.573,.656,.124,.138),(-.612,.555,-.157,.002)],
        [(.206,.108,1.088,.041),(.100,.440,1.067,.145),(-.047,.724,.888,.207),
         (-.164,.863,.656,.221),(-.281,.875,.451,.164),(-.449,.779,.269,.08),(-.531,.710,.084,.002)],
        [(.215,.172,1.061,.027),(.192,.512,1.02,.139),(.116,.792,.812,.169),
         (.080,.913,.638,.15),(.007,.924,.454,.134),(-.135,.879,.266,.091),(-.303,.821,.125,.001)],
        [(.204,.375,.995,.015),(.251,.638,.895,.096),(.259,.816,.715,.133),
         (.197,.892,.483,.125),(.091,.868,.237,.086),(-.016,.826,.047,.002)],
        [(.219,.112,1.06,.046),(.421,.364,1.004,.156),(.536,.563,.806,.189),
         (.590,.656,.565,.203),(.625,.633,.302,.151),(.608,.569,-.018,.002)],
        [(.209,.180,1.073,.031),(.346,.498,.995,.122),(.379,.725,.816,.169),
         (.393,.836,.599,.167),(.449,.819,.389,.138),(.538,.743,.204,.073),(.592,.651,.044,.001)],
        [(.227,.379,.982,.021),(.266,.636,.88,.082),(.298,.802,.69,.10),
         (.311,.853,.492,.089),(.344,.853,.338,.05),(.440,.795,.189,.001)]
    ]
    for i,keys in enumerate(guides):
        _path(hair,keys,crown,.37,14,26,_color(i+26,1.07))
        # Thin displaced locks follow the parent arc partway and drift at the tip.
        s = -1 if i<4 else 1
        fly = [(x+s*w*.61,d+w*.31+.014,z+.015,w*.12+.0012) for x,d,z,w in keys]
        x,d,z,_ = fly[-1]
        fly[-1] = (x+s*.031,d+.012,z-.05,.0006)
        _path(hair,fly,crown,.53,6,22,_color(i+51,1.24))
    # Soft little irregularities on the skyline.
    for i in range(3):
        s = (-1,1,-1)[i]
        y = .122+i*.032
        _path(hair,[(.176,.06,1.061,.007),(.19+s*.18,y,1.162+i*.005,.011),
                    (.16+s*.44,y+.058,1.119-i*.034,.008),
                    (.10+s*.62,.32,.806,.0004)],(0,1,0),.67,6,18,_color(i+60,1.05))


def _temples(hair):
    for sign in (-1,1):
        def normal(t,p):
            return (.72*sign,.78,max(.0,p.z))
        def add(keys,i,ratio=.37,edges=12):
            mirrored=[(x*sign,d,z,w) for x,d,z,w in keys]
            _path(hair,mirrored,normal,ratio,edges,35 if len(keys)>7 else 23,_color(i*sign+17))
        bias = .12*sign
        add([(.16*sign,.02,1.074,.046),(.488,.104,.992,.216),(.762,.255,.661,.226),
             (.835,.259,.304,.209),(.883,.222,-.148,.192),(.939,.156,-.57,.19),
             (1.023,.03,-.964,.192),(.959,-.34,-1.236,.166),
             (.969,-.683,-1.54,.176),(1.17,-.793,-1.95,.155),
             (1.127,-.797,-2.327,.083),(.898,-.836,-2.611+bias,.001)],2)
        add([(.244*sign,.128,1.07,.032),(.571,.286,.894,.172),(.742,.448,.537,.199),
             (.786,.437,.181,.176),(.765,.457,-.155,.146),(.741,.552,-.535,.122),
             (.783,.694,-.862,.145),(.849,.786,-1.214,.173),
             (.809,.854,-1.533,.166),(.674,.914,-1.903,.138),
             (.73,.927,-2.286,.103),(.898,.909,-2.516+bias,.001)],3)
        add([(.289*sign,.186,1.052,.065),(.568,.422,.836,.147),(.681,.599,.512,.163),
             (.704,.605,.112,.115),(.679,.605,-.196,.09),(.67,.636,-.511,.087),
             (.611,.679,-.723,.056),(.509,.618,-.889-.06*sign,.002)],4,.38)
        add([(.652,.44,.574,.038),(.779,.537,.29,.065),(.806,.503,-.076,.061),
             (.861,.462,-.499,.071),(.988,.355,-.864,.086),(1.008,.105,-1.103,.054),
             (.993,-.254,-1.273,.036),(.86,-.683,-1.613,.001)],5,.43,8)
        add([(.735,.515,-.276,.022),(.725,.647,-.576,.042),(.764,.764,-.869,.064),
             (.779,.87,-1.18,.081),(.717,.926,-1.504,.083),(.546,.979,-1.836,.046),
             (.576,.932,-2.109,.001)],6,.42,8)
        thin=[
            [(.667,.551,.425),(.624,.676,.182),(.613,.634,-.155),(.607,.642,-.458),(.487,.55,-.73)],
            [(.706,.483,.687),(.808,.552,.285),(.792,.558,-.103),(.751,.609,-.447),(.829,.628,-.712)],
            [(.777,.493,-.229),(.872,.581,-.709),(.954,.689,-1.07),(.99,.776,-1.421),(.845,.87,-1.918)],
            [(.63,.187,.778),(.885,.304,.479),(.968,.226,.024),(.97,.278,-.514),(1.078,.172,-.947)],
            [(.827,.701,-1.004),(.938,.842,-1.316),(.887,.931,-1.75),(.779,.943,-2.246),(.993,.89,-2.587)],
        ]
        for k,path in enumerate(thin):
            add([(*p,w) for p,w in zip(path,[.008,.014,.013,.008,.0005])],k+8,.56,6)


def _comb(gold,ivory,jewel):
    # A curved gold spray with open centres and five individually cupped petals.
    n = Vector((.66,.75,.075)).normalized()
    u = Vector((n.y,-n.x,0)).normalized()
    v = u.cross(n).normalized()
    origin = Vector((.709,.674,.375))
    def local(x,y,d):
        return origin + x*u+y*v+d*n
    def thread(keys,r):
        _path(gold,[(*local(*p),r) for p in keys],n,1.,6,10)
    def bud(part,pt,r):
        keys=[(*(pt+v*r*z),r*w) for z,w in [(-.99,.065),(-.74,.66),(0,1),(.74,.66),(.99,.065)]]
        _path(part,keys,n,1,8,6)
    def bloom(x,y,d,r,offset):
        center=local(x,y,d)
        for i in range(5):
            a=offset+i*2*pi/5
            direction=u*sin(a)+v*cos(a)
            keys=[(*(center+r*direction*t+n*r*z),r*w) for t,z,w in
                  [(.03,.05,.052),(.43,.01,.214),(.815,.14,.283),(.987,.263,.042)]]
            _path(ivory,keys,n,.37,8,7)
        bud(gold,center+n*.016,.29*r)
        bud(jewel,center+n*(.016+.18*r),.165*r)
    thread([(-.078,.017,-.095),(.017,.01,-.034),(.166,.142,-.033),(.277,.157,-.065)],.012)
    thread([(.004,-.112,-.117),(.019,.01,-.004),(.161,-.078,-.017),(.29,-.157,-.054)],.007)
    for i in range(4):
        a=i*.065+.106
        bud(gold,local(a,.06+a*.37,-.026),.015 if i%2==0 else .010)
    bloom(.003,.012,.014,.136,.227)
    bloom(.153,-.084,.001,.079,.741)
    bloom(.198,.132,-.033,.058,.548)
    for x,length in [(.024,.39),(.102,.283)]:
        thread([(x,-.03,-.016),(x+.036,-.158,.016),(x+.046,-length,.04)],.004)
        tip=local(x+.046,-length,.04)
        bud(gold,tip,.017)
        bud(ivory,local(x+.045,-length*.72,.035),.014)
        _path(jewel,[(*(tip-v*z),w) for z,w in [(.011,.005),(.043,.022),(.075,.024),(.101,.002)]],
              n,.80,8,7)


def build():
    """Create baked portrait-space meshes in the caller's hideable collection."""
    base = _Part("Hair | Shadow lining",0x26152e,.56)
    hair = _Part("Hair | Mulberry silk",0x542640,.405,tint=True)
    gold = _Part("Hair | Brushed gold",0xf2b968,.29,.76)
    ivory = _Part("Hair | Porcelain blossoms",0xffe3d1,.34,.035)
    gem = _Part("Hair | Garnet",0xac264b,.24,.29)
    _mantle(base,hair)
    _fringe(hair)
    _temples(hair)
    _comb(gold,ivory,gem)
    return [part.finish() for part in [base,hair,gold,ivory,gem]]
