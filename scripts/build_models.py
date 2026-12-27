import bpy
import bmesh
import math
import os
from mathutils import Vector, Matrix

OUT_DIR = "/workspace/assets/models"
os.makedirs(OUT_DIR, exist_ok=True)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'


def make_mat(name, color, roughness=0.55, metallic=0.0, emission=None, emission_strength=0.0):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*color, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if emission is not None and emission_strength > 0:
            bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def create_mesh_obj(name, bm, mat, location=(0, 0, 0), rotation=(0, 0, 0)):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    # Add clean box-projected UVs so every mesh has TEXCOORD_0
    uv_layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                loop[uv_layer].uv = (co.x * 0.5 + 0.5, co.y * 0.5 + 0.5)
            elif ax >= ay:
                loop[uv_layer].uv = (co.y * 0.5 + 0.5, co.z * 0.5 + 0.5)
            else:
                loop[uv_layer].uv = (co.x * 0.5 + 0.5, co.z * 0.5 + 0.5)

    # Add subtle height-based vertex AO in COLOR_0
    col_layer = bm.loops.layers.color.verify()
    min_z = min((v.co.z for v in bm.verts), default=0.0)
    max_z = max((v.co.z for v in bm.verts), default=1.0)
    span = max(max_z - min_z, 0.001)
    for face in bm.faces:
        for loop in face.loops:
            t = (loop.vert.co.z - min_z) / span
            ao = 0.78 + 0.22 * min(max(t, 0.0), 1.0)
            loop[col_layer] = (ao, ao, ao, 1.0)

    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = rotation
    obj.data.materials.append(mat)
    return obj


def box_bm(sx, sy, sz, cz=0.0, cx=0.0, cy=0.0, bevel=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co.x = v.co.x * sx + cx
        v.co.y = v.co.y * sy + cy
        v.co.z = (v.co.z + 0.5) * sz + cz
    if bevel > 0.0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=1, affect='EDGES')
    return bm


def cyl_bm(r1, r2, h, segs=12, cz=0.0, cx=0.0, cy=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=h)
    for v in bm.verts:
        v.co.x += cx
        v.co.y += cy
        v.co.z += cz + h * 0.5
    return bm


def roof_prism_bm(sx, sy, h, cz=0.0, cx=0.0, cy=0.0):
    bm = bmesh.new()
    hx, hy = sx * 0.5, sy * 0.5
    v0 = bm.verts.new((-hx + cx, -hy + cy, cz))
    v1 = bm.verts.new((hx + cx, -hy + cy, cz))
    v2 = bm.verts.new((hx + cx, hy + cy, cz))
    v3 = bm.verts.new((-hx + cx, hy + cy, cz))
    v4 = bm.verts.new((-hx + cx, cy, cz + h))
    v5 = bm.verts.new((hx + cx, cy, cz + h))
    bm.faces.new((v0, v1, v2, v3))
    bm.faces.new((v0, v1, v5, v4))
    bm.faces.new((v2, v3, v4, v5))
    bm.faces.new((v1, v2, v5))
    bm.faces.new((v3, v0, v4))
    return bm


def join_parts(group_name, parts):
    # Join all parts into a single multi-material mesh with origin at (0,0,0) and min_z = 0
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = group_name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    # Ground min_z to 0
    min_z = min(v.co.z for v in obj.data.vertices)
    if abs(min_z) > 1e-5:
        for v in obj.data.vertices:
            v.co.z -= min_z
    obj.location = (0, 0, 0)
    return obj


def export_glb(filepath):
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format='GLB',
        export_lights=False,
        export_cameras=False,
        export_image_format='WEBP',
        export_image_quality=85,
        export_yup=True,
    )
    print(f"Exported {filepath}")


def build_buildings():
    reset_scene()

    # Palette materials
    m_stone = make_mat("StoneBase", (0.76, 0.78, 0.80), roughness=0.75)
    m_dark_stone = make_mat("DarkStone", (0.36, 0.40, 0.46), roughness=0.72)
    m_cream = make_mat("CreamWall", (0.94, 0.90, 0.82), roughness=0.65)
    m_white = make_mat("WhiteWall", (0.95, 0.96, 0.98), roughness=0.55)
    m_terracotta = make_mat("Terracotta", (0.82, 0.36, 0.24), roughness=0.62)
    m_blue_roof = make_mat("BlueRoof", (0.18, 0.42, 0.72), roughness=0.50)
    m_teal = make_mat("TealTrim", (0.14, 0.66, 0.68), roughness=0.42)
    m_gold = make_mat("GoldAccent", (0.95, 0.76, 0.22), roughness=0.28, metallic=0.75)
    m_glass = make_mat("WindowGlass", (0.32, 0.70, 0.92), roughness=0.18, metallic=0.25, emission=(0.25, 0.65, 0.95), emission_strength=0.35)
    m_warm_win = make_mat("WarmGlass", (0.98, 0.84, 0.46), roughness=0.22, emission=(0.98, 0.80, 0.35), emission_strength=0.45)
    m_steel = make_mat("Steel", (0.48, 0.54, 0.60), roughness=0.35, metallic=0.65)
    m_orange = make_mat("IndustrialOrange", (0.90, 0.48, 0.14), roughness=0.55)
    m_red_mil = make_mat("MilitaryRed", (0.76, 0.22, 0.22), roughness=0.52)
    m_olive = make_mat("MilitaryOlive", (0.32, 0.40, 0.28), roughness=0.68)
    m_solar = make_mat("SolarBlue", (0.08, 0.22, 0.56), roughness=0.18, metallic=0.45)
    m_grass = make_mat("ParkGrass", (0.24, 0.64, 0.26), roughness=0.82)
    m_foliage = make_mat("Foliage", (0.18, 0.56, 0.22), roughness=0.78)
    m_wood = make_mat("Wood", (0.48, 0.30, 0.16), roughness=0.76)
    m_water = make_mat("FountainWater", (0.20, 0.72, 0.94), roughness=0.12, emission=(0.15, 0.6, 0.85), emission_strength=0.25)
    m_yellow = make_mat("HazardYellow", (0.94, 0.74, 0.12), roughness=0.48)

    # 1. CityHall (2x2 footprint = ~3.4 x 3.4 units)
    parts = [
        create_mesh_obj("ch_plaza", box_bm(3.4, 3.4, 0.22, 0.0, bevel=0.04), m_stone),
        create_mesh_obj("ch_steps", box_bm(1.6, 0.55, 0.18, 0.08, 0, -1.45), m_white),
        create_mesh_obj("ch_main", box_bm(2.5, 2.2, 1.35, 0.22, bevel=0.05), m_white),
        create_mesh_obj("ch_wing_l", box_bm(0.75, 1.6, 1.0, 0.22, -1.35, 0, bevel=0.04), m_cream),
        create_mesh_obj("ch_wing_r", box_bm(0.75, 1.6, 1.0, 0.22, 1.35, 0, bevel=0.04), m_cream),
        create_mesh_obj("ch_cornice", box_bm(2.7, 2.4, 0.16, 1.55, bevel=0.03), m_blue_roof),
        create_mesh_obj("ch_drum", cyl_bm(0.82, 0.78, 0.55, 16, 1.71), m_cream),
        create_mesh_obj("ch_dome", cyl_bm(0.84, 0.18, 0.65, 16, 2.26), m_blue_roof),
        create_mesh_obj("ch_spire", cyl_bm(0.14, 0.03, 0.75, 10, 2.88), m_gold),
        create_mesh_obj("ch_win_f", box_bm(1.6, 0.08, 0.65, 0.68, 0, -1.11), m_glass),
        create_mesh_obj("ch_win_b", box_bm(1.6, 0.08, 0.65, 0.68, 0, 1.11), m_glass),
    ]
    for px in (-0.85, -0.35, 0.35, 0.85):
        parts.append(create_mesh_obj(f"ch_col_{px}", cyl_bm(0.09, 0.08, 1.25, 10, 0.22, px, -1.16), m_white))
    join_parts("CityHall", parts)

    # 2. Residential (1x1 footprint = ~1.65 x 1.65)
    parts = [
        create_mesh_obj("res_pad", box_bm(1.65, 1.65, 0.12, 0.0), m_grass),
        create_mesh_obj("res_body", box_bm(1.22, 1.12, 1.18, 0.12, 0, 0.05, bevel=0.04), m_cream),
        create_mesh_obj("res_roof", roof_prism_bm(1.36, 1.26, 0.55, 1.30, 0, 0.05), m_terracotta),
        create_mesh_obj("res_chim", box_bm(0.20, 0.20, 0.42, 1.52, 0.38, 0.20), m_dark_stone),
        create_mesh_obj("res_door", box_bm(0.28, 0.08, 0.44, 0.12, 0, -0.52), m_wood),
        create_mesh_obj("res_win1", box_bm(0.28, 0.06, 0.28, 0.80, -0.32, -0.52), m_warm_win),
        create_mesh_obj("res_win2", box_bm(0.28, 0.06, 0.28, 0.80, 0.32, -0.52), m_warm_win),
        create_mesh_obj("res_win3", box_bm(0.06, 0.34, 0.28, 0.78, 0.62, 0.05), m_warm_win),
        create_mesh_obj("res_balc", box_bm(0.70, 0.22, 0.14, 0.62, 0, -0.60), m_white),
    ]
    join_parts("Residential", parts)

    # 3. Commercial (1x1 stylized glass & teal shop/office tower)
    parts = [
        create_mesh_obj("com_pad", box_bm(1.68, 1.68, 0.12, 0.0), m_stone),
        create_mesh_obj("com_base", box_bm(1.42, 1.36, 0.68, 0.12, bevel=0.03), m_white),
        create_mesh_obj("com_awning", box_bm(1.48, 0.30, 0.12, 0.64, 0, -0.76), m_teal),
        create_mesh_obj("com_tower", box_bm(1.16, 1.12, 1.55, 0.80, bevel=0.04), m_teal),
        create_mesh_obj("com_glass_f", box_bm(0.96, 1.18, 1.28, 0.92), m_glass),
        create_mesh_obj("com_glass_s", box_bm(1.22, 0.92, 1.28, 0.92), m_glass),
        create_mesh_obj("com_crown", box_bm(1.26, 1.22, 0.14, 2.35, bevel=0.03), m_white),
        create_mesh_obj("com_sign", box_bm(0.68, 0.10, 0.26, 2.48, 0, -0.38), m_gold),
    ]
    join_parts("Commercial", parts)

    # 4. Industrial (1x1 factory with sawtooth roof & smokestack)
    parts = [
        create_mesh_obj("ind_pad", box_bm(1.70, 1.70, 0.12, 0.0), m_dark_stone),
        create_mesh_obj("ind_hall", box_bm(1.36, 1.18, 0.86, 0.12, -0.08, 0.05, bevel=0.03), m_steel),
        create_mesh_obj("ind_stripe", box_bm(1.40, 1.22, 0.14, 0.72, -0.08, 0.05), m_orange),
        create_mesh_obj("ind_saw1", roof_prism_bm(1.34, 0.56, 0.34, 0.98, -0.08, -0.22), m_dark_stone),
        create_mesh_obj("ind_saw2", roof_prism_bm(1.34, 0.56, 0.34, 0.98, -0.08, 0.34), m_dark_stone),
        create_mesh_obj("ind_stack", cyl_bm(0.18, 0.13, 1.75, 12, 0.12, 0.56, 0.44), m_dark_stone),
        create_mesh_obj("ind_stack_band", cyl_bm(0.16, 0.15, 0.20, 12, 1.48, 0.56, 0.44), m_orange),
        create_mesh_obj("ind_tank", cyl_bm(0.24, 0.24, 0.72, 12, 0.12, 0.52, -0.36), m_cream),
    ]
    join_parts("Industrial", parts)

    # 5. PowerPlant (solar & turbine energy station)
    parts = [
        create_mesh_obj("pwr_pad", box_bm(1.70, 1.70, 0.12, 0.0), m_stone),
        create_mesh_obj("pwr_core", box_bm(0.95, 0.85, 0.75, 0.12, -0.28, 0.25, bevel=0.03), m_white),
        create_mesh_obj("pwr_cool", cyl_bm(0.38, 0.26, 1.25, 14, 0.12, 0.40, 0.28), m_steel),
        create_mesh_obj("pwr_ring", cyl_bm(0.30, 0.30, 0.12, 14, 1.22, 0.40, 0.28), m_teal),
        create_mesh_obj("pwr_panel1", box_bm(1.35, 0.52, 0.08, 0.46, 0.0, -0.44), m_solar, rotation=(0.35, 0, 0)),
        create_mesh_obj("pwr_post1", cyl_bm(0.06, 0.06, 0.42, 8, 0.12, -0.42, -0.44), m_steel),
        create_mesh_obj("pwr_post2", cyl_bm(0.06, 0.06, 0.42, 8, 0.12, 0.42, -0.44), m_steel),
    ]
    join_parts("PowerPlant", parts)

    # 6. Farm (agri-greenhouse + grain silo)
    parts = [
        create_mesh_obj("frm_pad", box_bm(1.70, 1.70, 0.10, 0.0), m_grass),
        create_mesh_obj("frm_soil", box_bm(1.48, 0.62, 0.08, 0.08, 0, -0.42), m_wood),
        create_mesh_obj("frm_crop1", box_bm(1.32, 0.14, 0.14, 0.14, 0, -0.54), m_foliage),
        create_mesh_obj("frm_crop2", box_bm(1.32, 0.14, 0.14, 0.14, 0, -0.30), m_foliage),
        create_mesh_obj("frm_gh", box_bm(1.00, 0.72, 0.56, 0.10, -0.24, 0.32), m_glass),
        create_mesh_obj("frm_gh_roof", roof_prism_bm(1.04, 0.76, 0.32, 0.66, -0.24, 0.32), m_white),
        create_mesh_obj("frm_silo", cyl_bm(0.28, 0.28, 1.28, 14, 0.10, 0.52, 0.32), m_terracotta),
        create_mesh_obj("frm_silo_cap", cyl_bm(0.30, 0.04, 0.28, 14, 1.38, 0.52, 0.32), m_steel),
    ]
    join_parts("Farm", parts)

    # 7. Barracks (military training compound)
    parts = [
        create_mesh_obj("bar_pad", box_bm(1.72, 1.72, 0.14, 0.0), m_dark_stone),
        create_mesh_obj("bar_hq", box_bm(1.38, 1.05, 0.88, 0.14, 0, 0.18, bevel=0.04), m_olive),
        create_mesh_obj("bar_trim", box_bm(1.44, 1.12, 0.14, 0.96, 0, 0.18), m_red_mil),
        create_mesh_obj("bar_gate", box_bm(0.55, 0.12, 0.58, 0.14, 0, -0.36), m_steel),
        create_mesh_obj("bar_radar_p", cyl_bm(0.08, 0.06, 0.45, 8, 1.08, 0.42, 0.22), m_steel),
        create_mesh_obj("bar_radar_d", cyl_bm(0.32, 0.10, 0.16, 12, 1.48, 0.42, 0.22), m_white, rotation=(0.45, 0, 0.3)),
        create_mesh_obj("bar_flag_p", cyl_bm(0.04, 0.03, 1.35, 8, 0.14, -0.62, -0.58), m_steel),
        create_mesh_obj("bar_flag", box_bm(0.42, 0.04, 0.24, 1.20, -0.40, -0.58), m_red_mil),
    ]
    join_parts("Barracks", parts)

    # 8. DefenseTower (base + bunker; turret head built as DefenseTurret)
    parts = [
        create_mesh_obj("def_pad", box_bm(1.55, 1.55, 0.16, 0.0), m_dark_stone),
        create_mesh_obj("def_base", cyl_bm(0.66, 0.52, 1.15, 8, 0.16), m_stone),
        create_mesh_obj("def_ring", cyl_bm(0.58, 0.58, 0.18, 8, 1.24), m_red_mil),
        create_mesh_obj("def_turret", box_bm(0.68, 0.72, 0.42, 1.42, bevel=0.04), m_steel),
        create_mesh_obj("def_barrel1", cyl_bm(0.07, 0.06, 0.78, 8, -0.39), m_dark_stone, location=(-0.15, -0.58, 1.64), rotation=(math.pi * 0.5, 0, 0)),
        create_mesh_obj("def_barrel2", cyl_bm(0.07, 0.06, 0.78, 8, -0.39), m_dark_stone, location=(0.15, -0.58, 1.64), rotation=(math.pi * 0.5, 0, 0)),
        create_mesh_obj("def_visor", box_bm(0.42, 0.10, 0.14, 1.66, 0, -0.35), m_glass),
    ]
    join_parts("DefenseTower", parts)

    # 9. Wall (reinforced defensive barrier)
    parts = [
        create_mesh_obj("wal_base", box_bm(1.78, 0.52, 0.85, 0.0, bevel=0.04), m_stone),
        create_mesh_obj("wal_top", box_bm(1.82, 0.58, 0.16, 0.82, bevel=0.03), m_dark_stone),
        create_mesh_obj("wal_p1", box_bm(0.42, 0.62, 1.08, 0.0, -0.72, 0, bevel=0.03), m_dark_stone),
        create_mesh_obj("wal_p2", box_bm(0.42, 0.62, 1.08, 0.0, 0.72, 0, bevel=0.03), m_dark_stone),
    ]
    join_parts("Wall", parts)

    # 10. Park (green square with fountain and trees)
    parts = [
        create_mesh_obj("prk_pad", box_bm(1.74, 1.74, 0.10, 0.0), m_grass),
        create_mesh_obj("prk_path1", box_bm(1.74, 0.34, 0.12, 0.01), m_stone),
        create_mesh_obj("prk_path2", box_bm(0.34, 1.74, 0.12, 0.01), m_stone),
        create_mesh_obj("prk_rim", cyl_bm(0.42, 0.44, 0.22, 12, 0.10), m_white),
        create_mesh_obj("prk_wat", cyl_bm(0.34, 0.34, 0.18, 12, 0.14), m_water),
        create_mesh_obj("prk_tr1", cyl_bm(0.08, 0.06, 0.48, 8, 0.10, -0.56, -0.56), m_wood),
        create_mesh_obj("prk_fo1", cyl_bm(0.34, 0.06, 0.62, 8, 0.48, -0.56, -0.56), m_foliage),
        create_mesh_obj("prk_tr2", cyl_bm(0.08, 0.06, 0.48, 8, 0.10, 0.56, 0.56), m_wood),
        create_mesh_obj("prk_fo2", cyl_bm(0.34, 0.06, 0.62, 8, 0.48, 0.56, 0.56), m_foliage),
    ]
    join_parts("Park", parts)

    # 11. Monument (golden victory obelisk)
    parts = [
        create_mesh_obj("mon_pad", box_bm(1.72, 1.72, 0.18, 0.0, bevel=0.04), m_stone),
        create_mesh_obj("mon_ped", box_bm(1.06, 1.06, 0.52, 0.18, bevel=0.04), m_white),
        create_mesh_obj("mon_ob", cyl_bm(0.38, 0.16, 1.85, 4, 0.70), m_cream, rotation=(0, 0, math.pi * 0.25)),
        create_mesh_obj("mon_tip", cyl_bm(0.18, 0.01, 0.36, 4, 2.55), m_gold, rotation=(0, 0, math.pi * 0.25)),
        create_mesh_obj("mon_ring", cyl_bm(0.54, 0.54, 0.10, 12, 0.72), m_gold),
    ]
    join_parts("Monument", parts)

    # 12. ConstructionSite (scaffolding + hazard base)
    parts = [
        create_mesh_obj("cst_pad", box_bm(1.66, 1.66, 0.12, 0.0), m_dark_stone),
        create_mesh_obj("cst_bar", box_bm(1.50, 1.50, 0.14, 0.10), m_yellow),
        create_mesh_obj("cst_p1", box_bm(0.10, 0.10, 1.25, 0.12, -0.62, -0.62), m_steel),
        create_mesh_obj("cst_p2", box_bm(0.10, 0.10, 1.25, 0.12, 0.62, -0.62), m_steel),
        create_mesh_obj("cst_p3", box_bm(0.10, 0.10, 1.25, 0.12, 0.62, 0.62), m_steel),
        create_mesh_obj("cst_p4", box_bm(0.10, 0.10, 1.25, 0.12, -0.62, 0.62), m_steel),
        create_mesh_obj("cst_beam1", box_bm(1.32, 0.08, 0.08, 1.28, 0, -0.62), m_yellow),
        create_mesh_obj("cst_beam2", box_bm(1.32, 0.08, 0.08, 1.28, 0, 0.62), m_yellow),
    ]
    join_parts("ConstructionSite", parts)

    export_glb(os.path.join(OUT_DIR, "buildings.glb"))


def build_units():
    reset_scene()
    m_blue = make_mat("UnitBlue", (0.16, 0.48, 0.88), roughness=0.45)
    m_dark = make_mat("UnitDark", (0.20, 0.24, 0.28), roughness=0.55)
    m_steel = make_mat("UnitSteel", (0.58, 0.64, 0.70), roughness=0.35, metallic=0.65)
    m_skin = make_mat("UnitSkin", (0.92, 0.76, 0.62), roughness=0.65)
    m_visor = make_mat("UnitVisor", (0.28, 0.90, 1.0), roughness=0.15, emission=(0.25, 0.85, 1.0), emission_strength=0.9)
    m_gold = make_mat("UnitGold", (0.95, 0.75, 0.20), roughness=0.3, metallic=0.6)

    # 1. Infantry (stylized armored rifle trooper, ~0.85 tall)
    parts = [
        create_mesh_obj("inf_lleg", box_bm(0.14, 0.16, 0.30, 0.0, -0.10, 0), m_dark),
        create_mesh_obj("inf_rleg", box_bm(0.14, 0.16, 0.30, 0.0, 0.10, 0), m_dark),
        create_mesh_obj("inf_torso", box_bm(0.36, 0.24, 0.34, 0.30, 0, 0, bevel=0.03), m_blue),
        create_mesh_obj("inf_pack", box_bm(0.24, 0.14, 0.26, 0.34, 0, 0.16), m_steel),
        create_mesh_obj("inf_head", cyl_bm(0.15, 0.14, 0.24, 10, 0.64), m_skin),
        create_mesh_obj("inf_helm", cyl_bm(0.17, 0.14, 0.14, 10, 0.76), m_blue),
        create_mesh_obj("inf_visor", box_bm(0.20, 0.08, 0.08, 0.72, 0, -0.14), m_visor),
        create_mesh_obj("inf_gun", box_bm(0.08, 0.42, 0.10, 0.42, 0.22, -0.16), m_dark),
    ]
    join_parts("Infantry", parts)

    # 2. HeavyTank (miniature stylized armored tank)
    parts = [
        create_mesh_obj("tnk_tl", box_bm(0.22, 1.02, 0.26, 0.0, -0.40, 0, bevel=0.03), m_dark),
        create_mesh_obj("tnk_tr", box_bm(0.22, 1.02, 0.26, 0.0, 0.40, 0, bevel=0.03), m_dark),
        create_mesh_obj("tnk_hull", box_bm(0.76, 0.94, 0.32, 0.14, 0, 0, bevel=0.04), m_blue),
        create_mesh_obj("tnk_turret", box_bm(0.54, 0.56, 0.28, 0.46, 0, 0.04, bevel=0.04), m_steel),
        create_mesh_obj("tnk_barrel", cyl_bm(0.06, 0.05, 0.72, 8, -0.36), m_dark, location=(0, -0.52, 0.60), rotation=(math.pi * 0.5, 0, 0)),
        create_mesh_obj("tnk_hatch", cyl_bm(0.14, 0.14, 0.08, 8, 0.74, 0, 0.08), m_gold),
    ]
    join_parts("HeavyTank", parts)

    # 3. Drone (hovering strike drone)
    parts = [
        create_mesh_obj("drn_core", cyl_bm(0.28, 0.22, 0.22, 12, 0.0), m_steel),
        create_mesh_obj("drn_eye", box_bm(0.20, 0.12, 0.10, 0.06, 0, -0.24), m_visor),
        create_mesh_obj("drn_arm_l", box_bm(0.46, 0.08, 0.06, 0.10, -0.32, 0), m_blue),
        create_mesh_obj("drn_arm_r", box_bm(0.46, 0.08, 0.06, 0.10, 0.32, 0), m_blue),
        create_mesh_obj("drn_rot_l", cyl_bm(0.22, 0.22, 0.05, 12, 0.16, -0.52, 0), m_dark),
        create_mesh_obj("drn_rot_r", cyl_bm(0.22, 0.22, 0.05, 12, 0.16, 0.52, 0), m_dark),
    ]
    join_parts("Drone", parts)

    export_glb(os.path.join(OUT_DIR, "units.glb"))


def build_environment():
    reset_scene()
    m_wood = make_mat("EnvWood", (0.46, 0.29, 0.16), roughness=0.82)
    m_pine = make_mat("EnvPine", (0.14, 0.46, 0.22), roughness=0.78)
    m_oak = make_mat("EnvOak", (0.24, 0.60, 0.24), roughness=0.75)
    m_rock = make_mat("EnvRock", (0.56, 0.58, 0.60), roughness=0.84)
    m_boat = make_mat("EnvBoat", (0.94, 0.94, 0.96), roughness=0.45)
    m_boat_trim = make_mat("EnvBoatTrim", (0.86, 0.26, 0.24), roughness=0.48)

    # PineTree
    parts = [
        create_mesh_obj("pt_tr", cyl_bm(0.14, 0.10, 0.72, 8, 0.0), m_wood),
        create_mesh_obj("pt_c1", cyl_bm(0.62, 0.16, 0.85, 8, 0.55), m_pine),
        create_mesh_obj("pt_c2", cyl_bm(0.46, 0.04, 0.78, 8, 1.18), m_pine),
    ]
    join_parts("PineTree", parts)

    # OakTree
    parts = [
        create_mesh_obj("ot_tr", cyl_bm(0.15, 0.11, 0.80, 8, 0.0), m_wood),
        create_mesh_obj("ot_c1", cyl_bm(0.55, 0.46, 0.68, 10, 0.72), m_oak),
        create_mesh_obj("ot_c2", cyl_bm(0.38, 0.22, 0.45, 10, 1.25), m_oak),
    ]
    join_parts("OakTree", parts)

    # Rock
    parts = [
        create_mesh_obj("rk_1", cyl_bm(0.55, 0.34, 0.45, 7, 0.0), m_rock),
    ]
    join_parts("Rock", parts)

    # Boat
    parts = [
        create_mesh_obj("bt_hull", box_bm(0.68, 1.48, 0.32, 0.0, bevel=0.06), m_boat),
        create_mesh_obj("bt_trim", box_bm(0.72, 1.50, 0.10, 0.26), m_boat_trim),
        create_mesh_obj("bt_cab", box_bm(0.46, 0.58, 0.32, 0.32, 0, 0.12), m_boat),
    ]
    join_parts("Boat", parts)

    export_glb(os.path.join(OUT_DIR, "environment.glb"))


if __name__ == "__main__":
    build_buildings()
    build_units()
    build_environment()
