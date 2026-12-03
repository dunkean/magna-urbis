"""Shared orthographic specimens for the two vegetation media."""

from dataclasses import dataclass, field
from math import cos, sin, tau
from random import Random

import numpy as np


# Family, IDs, crown diameter (m), height (m).
FAMILIES = (
    ('broadleaf', range(0, 4), 12, 16),
    ('conifer', range(4, 8), 8, 18),
    ('palm', range(8, 10), 7, 12),
    ('savanna', range(10, 13), 12, 8),
    ('dead', range(13, 15), 5, 12),
    ('leafless', range(15, 17), 12, 16),
    ('shrub', range(17, 19), 3, 2),
    ('orchard', range(19, 21), 6, 5),
    ('grass', range(21, 24), 0.8, 0.5),
)

# First brush ID and material, then fork height, canopy centre and canopy depth as shares of tree height.
SPREADING_CROWNS = {
    'broadleaf': (0, 0, 0.35, 0.77, 0.27),
    'savanna': (10, 8, 0.41, 0.84, 0.15),
    'shrub': (17, 4, 0.11, 0.64, 0.34),
    'orchard': (19, 6, 0.31, 0.75, 0.27),
}


@dataclass
class Foliage:
    center: np.ndarray
    axes: np.ndarray
    material: int
    rotation: float = 0


@dataclass
class Limb:
    start: np.ndarray
    end: np.ndarray
    base: float
    tip: float


@dataclass
class Specimen:
    span: float
    foliage: list[Foliage] = field(default_factory=list)
    wood: list[Limb] = field(default_factory=list)

    def lobe(self, material, center, radii, turn=0, tilt=0):
        x, y = cos(turn), sin(turn)
        a, b, c = radii
        axes = np.array(((a * x, -b * y, 0), (a * y, b * x, 0), (tilt * a, 0, c)))
        self.foliage.append(Foliage(center, axes, material, 0.3 * sin(turn)))

    def blade(self, material, start, end, across):
        self.foliage.append(Foliage((start + end) / 2, np.column_stack(((end - start) / 2, across / 2)), material))

    def limb(self, start, end, base, tip):
        self.wood.append(Limb(start, end, base, tip))


def point(radius, angle, z):
    return np.array((radius * cos(angle), radius * sin(angle), z))


def spreading_tree(tree, brush, radius, height, rng, family):
    shrub = family == 'shrub'
    acacia = family == 'savanna'
    angles = 7 if brush in (0, 2, 11) else 6
    rotation = rng.uniform(0, tau)
    trunk_radius = height * (0.018 if shrub else 0.023)
    family_start, material_start, fork_height, crown_center, crown_depth = SPREADING_CROWNS[family]
    variant = (brush - family_start) % 2 if acacia else brush - family_start
    material = material_start + variant
    fork = point(radius * 0.12, rotation, height * fork_height)
    heart = point(radius * 0.08, rotation + 2.4, height * (0.46 if shrub else 0.65))
    tree.limb(point(0, 0, 0), fork, trunk_radius, trunk_radius * 0.67)
    tree.limb(fork, heart, trunk_radius * 0.67, trunk_radius * 0.23)
    tree.limb(heart, point(radius * 0.06, rotation, height * (0.75 if shrub else 0.92)), trunk_radius * 0.23, trunk_radius * 0.035)
    tree.lobe(material, point(radius * 0.10, rotation, crown_center * height), (radius * 0.58, radius * 0.55, height * crown_depth * 0.78), rotation)

    for i in range(angles):
        angle = rotation + (i + rng.uniform(-0.15, 0.15)) * tau / angles
        height_shift = rng.uniform(-0.07, 0.05)
        arm_root = fork * (1 - 0.52 * (i % 3) / 2) + heart * 0.52 * (i % 3) / 2
        elbow = point(radius * rng.uniform(0.30, 0.44), angle - 0.13, height * (fork_height + rng.uniform(0.12, 0.25)))
        if shrub:
            arm_root = point(radius * 0.11, angle, height * 0.04)
        if acacia:
            elbow[2] += height * 0.06
            if brush == 12 and i % 3 == 0:
                height_shift -= 0.15
        branch_radius = trunk_radius * rng.uniform(0.29, 0.51)
        tip = point(radius * rng.uniform(0.58, 0.73), angle, height * (crown_center - crown_depth * 0.45 + height_shift))
        tree.limb(arm_root, elbow, branch_radius, branch_radius * 0.70)
        tree.limb(elbow, tip, branch_radius * 0.70, branch_radius * 0.23)
        spread = rng.uniform(0.29, 0.38)
        pad_center = tip + point(radius * 0.04, angle, height * crown_depth * 0.24)
        tree.lobe(material, pad_center, (radius * spread, radius * spread * rng.uniform(0.74, 1.16), height * crown_depth * rng.uniform(0.55, 0.91)), angle)
        upper_tip = point(radius * rng.uniform(0.28, 0.46), angle + 0.28, height * ((0.79 if shrub else 0.89) + height_shift))
        tree.limb(elbow, upper_tip, branch_radius * 0.45, branch_radius * 0.11)
        tree.lobe(material, upper_tip, (radius * 0.25, radius * 0.23, height * crown_depth * 0.43), angle + 0.4)
        if shrub and i % 2 == 0:
            outer = point(radius * 0.61, angle - 0.43, height * (0.31 + height_shift))
            tree.limb(elbow, outer, branch_radius * 0.42, branch_radius * 0.10)
            tree.lobe(material, outer, (radius * 0.32, radius * 0.28, height * 0.18), angle - 0.43)
        for node in (tip, upper_tip):
            for j in (-1, 1):
                turn = angle + j * rng.uniform(0.40, 0.92)
                split = node + point(radius * rng.uniform(0.09, 0.18), turn, height * rng.uniform(0.025, 0.069))
                tree.limb(node, split, branch_radius * 0.20, branch_radius * 0.075)
                for k in (-1, 1):
                    end = split + point(radius * rng.uniform(0.08, 0.16), turn + 0.53 * k, height * rng.uniform(0.012, 0.056))
                    tree.limb(split, end, branch_radius * 0.081, branch_radius * 0.018)


def needle_tree(tree, brush, radius, height, rng):
    variant = brush - 4
    whorls = (7, 6, 6, 8)[variant]
    root = point(0, 0, 0)
    trunk_radius = 0.017 * height
    tree.limb(root, point(radius * 0.055, 2, height * 0.96), trunk_radius, height * 0.0015)
    for rung in range(whorls):
        t = rung / whorls
        z = height * ((0.22, 0.21, 0.26, 0.17)[variant] * (1 - t) + 0.97 * t)
        spread = radius * (1 - t) ** (0.92, 0.76, 1.13, 0.83)[variant]
        rotation = rng.uniform(0, tau)
        for i in range(5):
            angle = rotation + (i + rng.uniform(-0.12, 0.12)) * tau / 5
            tip = point(spread * 0.72, angle, z - height * (0.038, 0.022, 0.053, 0.026)[variant])
            tree.limb(point(radius * 0.055 * z / height, 2, z), tip, trunk_radius * (0.38 - 0.28 * t), trunk_radius * 0.045)
            center = 0.78 * tip + 0.22 * point(0, 0, z)
            tree.lobe(10 + variant % 2, center, (spread * rng.uniform(0.35, 0.45), spread * 0.32, height * (0.075 - 0.022 * t)), angle, -0.46)
        tree.lobe(11, point(0, 0, z + height * 0.037), (spread * 0.49, spread * 0.48, height * 0.078))
    tree.lobe(10, point(radius * 0.055, 2, height * 0.925), (radius * 0.18, radius * 0.17, height * 0.075), 2)


def palm(tree, brush, radius, height, rng):
    lean = rng.uniform(0, tau)
    root = point(0, 0, 0)
    bend = point(radius * (0.14 if brush == 8 else 0.04), lean, height * 0.43)
    shoulder = point(radius * (0.23 if brush == 8 else 0.08), lean + 0.2, height * 0.75)
    crown = point(radius * (0.19 if brush == 8 else 0.05), lean + 0.4, height * (0.84 if brush == 8 else 0.79))
    trunk_radius = height * (0.018 if brush == 8 else 0.026)
    tree.limb(root, bend, trunk_radius, 0.83 * trunk_radius)
    tree.limb(bend, shoulder, 0.83 * trunk_radius, 0.61 * trunk_radius)
    tree.limb(shoulder, crown, 0.61 * trunk_radius, 0.82 * trunk_radius)
    count = 11 if brush == 8 else 15
    for i in range(count):
        angle = lean + (i + rng.uniform(-0.26, 0.26)) * tau / count
        spread = rng.uniform(0.70, 0.94) * radius
        climb = height * rng.uniform(-0.18, 0.15) if brush == 8 else height * rng.uniform(-0.07, 0.21)
        tip = crown + point(spread, angle, climb)
        across = point(radius * rng.uniform(0.24, 0.39), angle + tau / 4, height * rng.uniform(0.08, 0.16))
        tree.blade(12 + brush - 8, crown, tip, across)
    if brush == 8:
        for i in range(3):
            angle = lean + i * tau / 3
            end = crown + point(radius * 0.44, angle, -height * 0.24)
            tree.blade(12, crown, end, point(radius * 0.26, angle + tau / 4, height * 0.10))


def snag(tree, brush, radius, height, rng):
    turn = rng.uniform(0, tau)
    foot = point(0, 0, 0)
    knee = point(radius * 0.19, turn + 2, height * 0.31)
    fork = point(radius * 0.23, turn, height * 0.62)
    broke = point(radius * 0.17, turn + 2.5, height * 0.98)
    trunk = height * 0.027
    tree.limb(foot, knee, trunk, trunk * 0.76)
    tree.limb(knee, fork, trunk * 0.76, trunk * 0.58)
    tree.limb(fork, broke, trunk * 0.58, trunk * (0.16 if brush == 13 else 0.24))
    for i in range(4 if brush == 13 else 6):
        angle = turn + i * 2.4
        root = (1 - i / 7) * knee + i / 7 * fork
        bend = point(radius * rng.uniform(0.43, 0.60), angle - 0.26, root[2] + height * 0.10)
        tip = point(radius * rng.uniform(0.68, 0.97), angle, root[2] + height * rng.uniform(0.15, 0.26))
        tree.limb(root, bend, trunk * 0.32, trunk * 0.18)
        tree.limb(bend, tip, trunk * 0.18, trunk * 0.045)
        n = bend + point(radius * 0.28, angle + 0.62, height * 0.16)
        tree.limb(bend, n, trunk * 0.13, trunk * 0.036)


def grasses(tree, brush, radius, height, rng):
    turn = rng.uniform(0, tau)
    count = (13, 18, 15)[brush - 21]
    for i in range(count):
        angle = turn + i * 2.4
        start = point(radius * rng.uniform(0, 0.22), angle, 0)
        end = point(radius * rng.uniform(0.32, 0.94), angle, height * rng.uniform(0.37, 0.91))
        seedhead = brush == 23 and i % 6 == 0
        if seedhead:
            end[2] = height * rng.uniform(0.89, 1)
        fold = -1 if i % 3 == 0 else 1
        across = point(radius * rng.uniform(0.08, 0.22), angle + fold * tau / 4, height * rng.uniform(0.025, 0.085))
        tree.blade(15 if seedhead else 14, start, end, across)


def specimens():
    for family, ids, diameter, height in FAMILIES:
        for brush in ids:
            tree = Specimen(max(diameter, height))
            design = {15: 0, 16: 3}.get(brush, brush)
            rng = Random(83981 + design * 157)
            radius = diameter / 2
            if family == 'conifer':
                needle_tree(tree, brush, radius, height, rng)
            elif family == 'palm':
                palm(tree, brush, radius, height, rng)
            elif family == 'dead':
                snag(tree, brush, radius, height, rng)
            elif family == 'grass':
                grasses(tree, brush, radius, height, rng)
            else:
                spreading_tree(tree, design, radius, height, rng, 'broadleaf' if family == 'leafless' else family)
                if family == 'leafless':
                    tree.foliage.clear()
            yield tree
