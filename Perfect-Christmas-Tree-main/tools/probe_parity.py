# -*- coding: utf-8 -*-
"""Ground truth: render the ORIGINAL desktop pipeline off-screen at the final
camera state, so the WebGL port can be compared against it 1:1."""
import importlib.util, math, os, sys
import numpy as np
import pygame as pg
import moderngl
from PIL import Image

SRC = r"D:\python\其他的\圣诞树\_自制圣诞树\最终版\免安装\Perfect-Christmas-Tree-main\perfect_christmas_tree.py"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "shots")
os.makedirs(OUT, exist_ok=True)
W, H = 1280, 800
QUALITY = sys.argv[1] if len(sys.argv) > 1 else "medium"

spec = importlib.util.spec_from_file_location("tree", SRC)
tree = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tree)

pg.init()
pg.display.gl_set_attribute(pg.GL_CONTEXT_MAJOR_VERSION, 3)
pg.display.gl_set_attribute(pg.GL_CONTEXT_MINOR_VERSION, 3)
pg.display.gl_set_attribute(pg.GL_CONTEXT_PROFILE_MASK, pg.GL_CONTEXT_PROFILE_CORE)
pg.display.set_mode((W, H), pg.OPENGL | pg.DOUBLEBUF | pg.HIDDEN)
ctx = moderngl.create_context(require=330)
ctx.enable(moderngl.PROGRAM_POINT_SIZE | moderngl.BLEND)
ctx.disable(moderngl.DEPTH_TEST)
ctx.blend_func = (moderngl.ONE, moderngl.ONE)

print("building scene ...", flush=True)
scene_data = tree.build_scene(QUALITY)
print("particles", len(scene_data), flush=True)

particle_program = ctx.program(vertex_shader=tree.PARTICLE_VS, fragment_shader=tree.PARTICLE_FS)
particles = ctx.vertex_array(particle_program, [(
    ctx.buffer(scene_data.tobytes()), "3f 3f 1f 1f 1f 1f",
    "in_pos", "in_color", "in_size", "in_phase", "in_kind", "in_speed")])
particle_program["u_density_normalizer"].value = 1.0 / tree.QUALITY_SCALE[QUALITY]
particle_program["u_keep"].value = 1.0
if len(sys.argv) > 2 and sys.argv[2] == "extras":
    particle_program["u_gifts"].value = 1.0
    particle_program["u_bells"].value = 1.0

sky_program = ctx.program(vertex_shader=tree.SKY_VS, fragment_shader=tree.SKY_FS)
sky_vao = ctx.vertex_array(sky_program, [])

ribbon_program = ctx.program(vertex_shader=tree.RIBBON_VS, fragment_shader=tree.RIBBON_FS)
rd, ri = tree.build_silk_ribbon()
ribbon_vao = ctx.vertex_array(ribbon_program, [(
    ctx.buffer(rd.tobytes()), "3f 3f 1f 1f", "in_pos", "in_color", "in_edge", "in_progress")],
    ctx.buffer(ri.tobytes()))

pano_program = ctx.program(vertex_shader=tree.SKY_VS, fragment_shader=tree.PANO_FS)
pano_vao = ctx.vertex_array(pano_program, [])
pano_tex = ctx.texture((2048, 512), 4, dtype="f2")
pano_tex.filter = (moderngl.LINEAR, moderngl.LINEAR)
pano_fbo = ctx.framebuffer(color_attachments=[pano_tex])

cyl_program = ctx.program(vertex_shader=tree.CYL_VS, fragment_shader=tree.CYL_FS)
cd, ci = tree.build_aurora_cylinder()
cyl_vao = ctx.vertex_array(cyl_program, [(
    ctx.buffer(cd.tobytes()), "3f 2f", "in_pos", "in_uv")], ctx.buffer(ci.tobytes()))

quad_vbo = ctx.buffer(np.array([-1., -1., 1., -1., -1., 1., 1., 1.], dtype="f4").tobytes())
extract_program = ctx.program(vertex_shader=tree.QUAD_VS, fragment_shader=tree.EXTRACT_FS)
blur_program = ctx.program(vertex_shader=tree.QUAD_VS, fragment_shader=tree.BLUR_FS)
compose_program = ctx.program(vertex_shader=tree.QUAD_VS, fragment_shader=tree.COMPOSITE_FS)
extract_quad = ctx.vertex_array(extract_program, [(quad_vbo, "2f", "in_position")])
blur_quad = ctx.vertex_array(blur_program, [(quad_vbo, "2f", "in_position")])
compose_quad = ctx.vertex_array(compose_program, [(quad_vbo, "2f", "in_position")])
extract_program["u_scene"].value = 0
blur_program["u_tex"].value = 0
compose_program["u_scene"].value = 0
compose_program["u_bloom"].value = 1
compose_program["u_exposure"].value = tree.DEFAULT_EXPOSURE
compose_program["u_bloom_strength"].value = tree.DEFAULT_BLOOM
extract_program["u_threshold"].value = tree.BLOOM_THRESHOLD

scene = ctx.texture((W, H), 4, dtype="f2")
scene.filter = (moderngl.LINEAR, moderngl.LINEAR)
scene.repeat_x = scene.repeat_y = False
scene_fbo = ctx.framebuffer(color_attachments=[scene])
bw, bh = W // 4, H // 4
ta = ctx.texture((bw, bh), 4, dtype="f2")
tb = ctx.texture((bw, bh), 4, dtype="f2")
for tex in (ta, tb):
    tex.filter = (moderngl.LINEAR, moderngl.LINEAR)
    tex.repeat_x = tex.repeat_y = False
af = ctx.framebuffer(color_attachments=[ta])
bf = ctx.framebuffer(color_attachments=[tb])


def bind(fbo, size):
    fbo.use()
    ctx.viewport = (0, 0, int(size[0]), int(size[1]))


T = 20.0
u_intro = 1.0
u_fade = 1.0
u_flash = 0.0
yaw, pitch, dist = tree.CAM_YAW, tree.CAM_PITCH, tree.CAM_DIST
mvp, view = tree.camera_matrices(W / H, dist, yaw, pitch)
pixel_scale = H * .5 / math.tan(math.radians(47) / 2)

# panorama
pano_fbo.use()
ctx.viewport = (0, 0, 2048, 512)
ctx.disable(moderngl.BLEND)
pano_program["u_time"].value = T
pano_vao.render(moderngl.TRIANGLE_STRIP, vertices=4)

# scene
bind(scene_fbo, (W, H))
ctx.clear(0, 0, 0, 1)
ctx.disable(moderngl.BLEND)
sky_program["u_time"].value = T
sky_program["u_aspect"].value = W / H
sky_program["u_fade"].value = 0.45 + 0.45 * u_fade
sky_program["u_bg_mode"].value = 0.0
try:
    sky_program["u_pitch"].value = pitch
except KeyError:
    pass
sky_vao.render(moderngl.TRIANGLE_STRIP, vertices=4)

ctx.enable(moderngl.BLEND)
ctx.blend_func = (moderngl.ONE, moderngl.ONE)
particle_program["u_mvp"].write(mvp.T.astype("f4").tobytes())
particle_program["u_time"].value = T
particle_program["u_intro"].value = u_intro
particle_program["u_flash"].value = u_flash
particle_program["u_pixel_scale"].value = pixel_scale
particles.render(moderngl.POINTS)

ribbon_program["u_mvp"].write(mvp.T.astype("f4").tobytes())
ribbon_program["u_time"].value = T
ribbon_program["u_intro"].value = u_intro
ribbon_program["u_spin"].value = 0.065
ribbon_vao.render(moderngl.TRIANGLES)

cyl_program["u_res"].value = (float(W), float(H))
cyl_program["u_fade"].value = tree.smoothstep(0.20, 0.95, u_intro)
cyl_program["u_occ"].value = 0.88 * tree.smoothstep(0.60, 1.25, u_intro) ** 1.15
cyl_program["u_zone"].value = (0.0, 0.66, 0.02, 0.09)
cyl_program["u_zone2"].value = (0.30, 0.0, 0.0, 0.0)
pano_tex.use(0)
cyl_program["u_tex"].value = 0
cyl_program["u_mvp"].write(mvp.T.astype("f4").tobytes())
cyl_vao.render(moderngl.TRIANGLES)

# bloom
ctx.disable(moderngl.BLEND)
bind(af, (bw, bh))
ctx.clear(0, 0, 0, 1)
scene.use(location=0)
extract_quad.render(moderngl.TRIANGLE_STRIP)
bind(bf, (bw, bh))
ta.use(location=0)
blur_program["u_step"].value = (1 / bw, 0.0)
blur_quad.render(moderngl.TRIANGLE_STRIP)
bind(af, (bw, bh))
tb.use(location=0)
blur_program["u_step"].value = (0.0, 1 / bh)
blur_quad.render(moderngl.TRIANGLE_STRIP)

bind(ctx.screen, (W, H))
ctx.clear(0, 0, 0, 1)
scene.use(location=0)
ta.use(location=1)
compose_program["u_aspect"].value = W / H
compose_program["u_fade"].value = u_fade
compose_quad.render(moderngl.TRIANGLE_STRIP)

raw = ctx.screen.read(viewport=(0, 0, W, H), components=3, alignment=1)
img = Image.frombytes("RGB", (W, H), raw).transpose(Image.FLIP_TOP_BOTTOM)
name = f"truth_{QUALITY}{"_extras" if len(sys.argv) > 2 else ""}_{W}x{H}.png"
img.save(os.path.join(OUT, name))
print("saved", os.path.join(OUT, name))
pg.quit()
