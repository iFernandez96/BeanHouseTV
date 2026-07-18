#!/usr/bin/env python3
"""Surgically rebuild BeanHouseTV ambient GIFs from audited clean source frames."""

from __future__ import annotations

import argparse
import math
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw


def decoded(path: Path):
    image = Image.open(path)
    frames, durations = [], []
    for index in range(image.n_frames):
        image.seek(index)
        frames.append(image.convert("RGBA").copy())
        durations.append(int(image.info.get("duration", 100)))
    return frames, durations


def shift(frame: Image.Image, x=0, y=0):
    result = Image.new("RGBA", frame.size, (0, 0, 0, 0))
    result.alpha_composite(frame, (round(x), round(y)))
    return result


def clean_edge_fragments(frame: Image.Image, maximum=700):
    alpha = frame.getchannel("A")
    width, height = frame.size
    pixels = alpha.load()
    seen = set()
    remove = []
    for y in range(height):
        for x in range(width):
            if not pixels[x, y] or (x, y) in seen:
                continue
            stack, component = [(x, y)], []
            seen.add((x, y))
            touches = False
            while stack:
                px, py = stack.pop()
                component.append((px, py))
                touches = touches or px in (0, width - 1) or py in (0, height - 1)
                for nx, ny in ((px - 1, py), (px + 1, py), (px, py - 1), (px, py + 1)):
                    if 0 <= nx < width and 0 <= ny < height and pixels[nx, ny] and (nx, ny) not in seen:
                        seen.add((nx, ny))
                        stack.append((nx, ny))
            if touches and len(component) <= maximum:
                remove.extend(component)
    if not remove:
        return frame.copy()
    result = frame.copy()
    data = result.load()
    for x, y in remove:
        data[x, y] = (0, 0, 0, 0)
    return result


def binary_alpha(frame: Image.Image, threshold=128):
    result = frame.copy()
    alpha = result.getchannel("A").point(lambda value: 255 if value >= threshold else 0)
    result.putalpha(alpha)
    return result


def component_layers(frame: Image.Image, minimum=1000):
    """Return significant, disconnected subjects as full-canvas RGBA layers."""
    frame = binary_alpha(frame)
    alpha = frame.getchannel("A")
    width, height = frame.size
    pixels = alpha.load()
    source = frame.load()
    seen = set()
    components = []
    for y in range(height):
        for x in range(width):
            if not pixels[x, y] or (x, y) in seen:
                continue
            stack, points = [(x, y)], []
            seen.add((x, y))
            while stack:
                px, py = stack.pop()
                points.append((px, py))
                for nx, ny in ((px - 1, py), (px + 1, py), (px, py - 1), (px, py + 1)):
                    if 0 <= nx < width and 0 <= ny < height and pixels[nx, ny] and (nx, ny) not in seen:
                        seen.add((nx, ny))
                        stack.append((nx, ny))
            if len(points) >= minimum:
                layer = Image.new("RGBA", frame.size, (0, 0, 0, 0))
                target = layer.load()
                for px, py in points:
                    target[px, py] = source[px, py]
                components.append(layer)
    return sorted(components, key=lambda layer: layer.getchannel("A").getbbox()[0])


def remove_small_components(frame: Image.Image, maximum=700):
    significant = component_layers(frame, maximum + 1)
    result = Image.new("RGBA", frame.size, (0, 0, 0, 0))
    for layer in significant:
        result.alpha_composite(layer)
    return result


def storyboard_cells(path: Path):
    """Crop the generated 3x4 TV storyboard with one fixed transform per cell."""
    sheet = Image.open(path).convert("RGBA")
    cell_width, cell_height = sheet.width // 3, sheet.height // 4
    cells = []
    for row in range(4):
        for column in range(3):
            cell = sheet.crop((column * cell_width, row * cell_height, (column + 1) * cell_width, (row + 1) * cell_height))
            cell = cell.resize((480, 203), Image.Resampling.LANCZOS)
            canvas = Image.new("RGBA", (480, 220), (0, 0, 0, 0))
            canvas.alpha_composite(binary_alpha(cell), (0, 8))
            cells.append(canvas)
    return cells


def grid_cells(path: Path, columns: int, rows: int, width=480, height=220):
    """Crop a fixed generated storyboard grid into TV-native 480x220 cells."""
    sheet = Image.open(path).convert("RGBA")
    cell_width, cell_height = sheet.width // columns, sheet.height // rows
    cells = []
    for row in range(rows):
        for column in range(columns):
            cell = sheet.crop((column * cell_width, row * cell_height, (column + 1) * cell_width, (row + 1) * cell_height))
            cells.append(binary_alpha(cell.resize((width, height), Image.Resampling.LANCZOS)))
    return cells


def clustered_grid_cells(path: Path, x_breaks, y_breaks, width=480, height=220, scale=1.2, minimum=20):
    """Recover cells from an AI storyboard whose subjects overflow its implied grid.

    The generator often omits drawn gutters and lets tall cats overlap the next
    row. Cropping rectangles therefore cuts ears, paws, and tails. Instead, this
    assigns each connected alpha component by its centroid, then reconstructs
    every cell from complete components on a clean TV-sized canvas.
    """
    sheet = binary_alpha(Image.open(path).convert("RGBA"))
    alpha = sheet.getchannel("A")
    pixels = alpha.load()
    source = sheet.load()
    seen = set()
    groups = {(row, column): [] for row in range(len(y_breaks) - 1) for column in range(len(x_breaks) - 1)}

    def band(value, breaks):
        for index in range(len(breaks) - 1):
            if breaks[index] <= value < breaks[index + 1]:
                return index
        return len(breaks) - 2

    for y in range(sheet.height):
        for x in range(sheet.width):
            if not pixels[x, y] or (x, y) in seen:
                continue
            stack, points = [(x, y)], []
            seen.add((x, y))
            while stack:
                px, py = stack.pop()
                points.append((px, py))
                for nx, ny in ((px - 1, py), (px + 1, py), (px, py - 1), (px, py + 1)):
                    if 0 <= nx < sheet.width and 0 <= ny < sheet.height and pixels[nx, ny] and (nx, ny) not in seen:
                        seen.add((nx, ny))
                        stack.append((nx, ny))
            if len(points) < minimum:
                continue
            cx = sum(px for px, _ in points) / len(points)
            cy = sum(py for _, py in points) / len(points)
            if not (x_breaks[0] <= cx < x_breaks[-1] and y_breaks[0] <= cy < y_breaks[-1]):
                continue
            groups[band(cy, y_breaks), band(cx, x_breaks)].append(points)

    cells = []
    for row in range(len(y_breaks) - 1):
        for column in range(len(x_breaks) - 1):
            components = groups[row, column]
            assert components, f"empty storyboard cell {row},{column} in {path.name}"
            points = [point for component in components for point in component]
            x0 = min(px for px, _ in points)
            y0 = min(py for _, py in points)
            x1 = max(px for px, _ in points) + 1
            y1 = max(py for _, py in points) + 1
            layer = Image.new("RGBA", (x1 - x0, y1 - y0), (0, 0, 0, 0))
            target = layer.load()
            for component in components:
                for px, py in component:
                    target[px - x0, py - y0] = source[px, py]
            resized = layer.resize((round(layer.width * scale), round(layer.height * scale)), Image.Resampling.LANCZOS)
            resized = binary_alpha(resized)
            assert resized.width <= width and resized.height <= height, (
                f"storyboard cell {row},{column} exceeds {width}x{height}: {resized.size}"
            )
            canvas = Image.new("RGBA", (width, height), (0, 0, 0, 0))
            canvas.alpha_composite(resized, ((width - resized.width) // 2, height - resized.height - 5))
            cells.append(canvas)
    return cells


def compose(layers, offsets=None):
    result = Image.new("RGBA", layers[0].size, (0, 0, 0, 0))
    offsets = offsets or [(0, 0)] * len(layers)
    for layer, (x, y) in zip(layers, offsets):
        result.alpha_composite(layer, (round(x), round(y)))
    return result


def place_on_canvas(frame: Image.Image, size, offset):
    result = Image.new("RGBA", size, (0, 0, 0, 0))
    result.alpha_composite(frame, offset)
    return result


def breathing_frames(base, count, distance=2):
    frames = []
    for index in range(count):
        phase = math.sin(index / (count - 1) * math.pi * 2) if count > 1 else 0
        frames.append(shift(base, 0, round(-distance * max(0, phase))))
    frames[-1] = frames[0].copy()
    return frames


def palette_for(frames):
    samples = []
    for frame in frames:
        opaque = Image.new("RGB", frame.size, (0, 0, 0))
        opaque.paste(frame.convert("RGB"), mask=frame.getchannel("A"))
        opaque.thumbnail((160, 80), Image.Resampling.BILINEAR)
        samples.append(opaque)
    width = max(image.width for image in samples)
    atlas = Image.new("RGB", (width, sum(image.height for image in samples)), (0, 0, 0))
    y = 0
    for image in samples:
        atlas.paste(image, (0, y))
        y += image.height
    return atlas.quantize(colors=255, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)


def palettize(frame, palette):
    rgb = Image.new("RGB", frame.size, (0, 0, 0))
    rgb.paste(frame.convert("RGB"), mask=frame.getchannel("A"))
    result = rgb.quantize(palette=palette, dither=Image.Dither.NONE)
    alpha = frame.getchannel("A")
    values = bytearray(result.tobytes())
    mask = alpha.tobytes()
    for index, value in enumerate(mask):
        if value == 0:
            values[index] = 255
    result.frombytes(bytes(values))
    colors = result.getpalette()
    colors[255 * 3:255 * 3 + 3] = [0, 255, 0]
    result.putpalette(colors)
    result.info["transparency"] = 255
    return result


def save_gif(path, frames, durations, palette, infinite=False):
    assert len(frames) == len(durations)
    assert all(frame.getchannel("A").getbbox() for frame in frames), f"blank frame in {path.name}"
    indexed = [palettize(frame, palette) for frame in frames]
    options = dict(
        save_all=True,
        append_images=indexed[1:],
        duration=durations,
        disposal=2,
        transparency=255,
        optimize=False,
    )
    if infinite:
        options["loop"] = 0
    indexed[0].save(path, **options)


def save_fallback(path, frame):
    frame.save(path.with_suffix(".png"), optimize=True)


def ping_pong(base, count, distance=8):
    if count <= 1:
        return [base.copy()]
    phase = [math.sin(index / (count - 1) * math.pi * 2) for index in range(count)]
    frames = [shift(base, 0, round(-distance * (value + 1) / 2)) for value in phase]
    frames[-1] = frames[0].copy()
    return frames


def linearly(start, end, position):
    return start + (end - start) * position


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--assets", type=Path, default=Path(__file__).resolve().parents[1] / "assets")
    parser.add_argument("--storyboard", type=Path, default=Path(__file__).resolve().parents[1] / "visual" / "ambient-cat-wake-storyboard.png")
    parser.add_argument("--activity-storyboard", type=Path, default=Path(__file__).resolve().parents[1] / "visual" / "ambient-cat-activity-storyboard.png")
    parser.add_argument("--wake-30", type=Path, default=Path(__file__).resolve().parents[1] / "visual" / "ambient-cat-wake-30-storyboard.png")
    parser.add_argument("--red-30", type=Path, default=Path(__file__).resolve().parents[1] / "visual" / "ambient-cat-red-30-storyboard.png")
    parser.add_argument("--play-30", type=Path, default=Path(__file__).resolve().parents[1] / "visual" / "ambient-cat-play-30-storyboard.png")
    parser.add_argument("--climb-30", type=Path, default=Path(__file__).resolve().parents[1] / "visual" / "ambient-cat-climb-30-storyboard.png")
    args = parser.parse_args()

    originals = {}
    durations = {}
    for path in args.source.glob("*.gif"):
        originals[path.name], durations[path.name] = decoded(path)

    rebuilt = {}
    loops = {}

    # The generated action sheets contain 24 complete cells (4x6); the wake
    # sheet contains 28 complete cells (4x7) plus a clipped fifth column that is
    # intentionally discarded. Recover complete components rather than slicing
    # the overlapping, gutterless artwork.
    wake_cells = [remove_small_components(cell, 400) for cell in clustered_grid_cells(
        args.wake_30,
        [0, 400, 779, 1104, 1438],
        [0, 156, 275, 405, 546, 687, 825, 971],
    )]
    red_cells = clustered_grid_cells(
        args.red_30,
        [0, 386, 770, 1175, 1619],
        [0, 157, 312, 474, 636, 790, 971],
        minimum=20,
    )
    play_cells = [remove_small_components(cell, 400) for cell in clustered_grid_cells(
        args.play_30,
        [0, 403, 803, 1206, 1619],
        [0, 162, 314, 468, 630, 784, 971],
    )]
    climb_cells = [remove_small_components(cell, 40) for cell in clustered_grid_cells(
        args.climb_30,
        [0, 221, 430, 636, 847, 1057, 1254],
        [0, 228, 431, 634, 871, 1254],
        180,
        190,
        0.65,
    )]
    sleep_layers = component_layers(wake_cells[4], 1200)
    awake_layers = component_layers(red_cells[0], 1200)
    assert len(sleep_layers) == 3, f"expected three sleeping cats, got {len(sleep_layers)}"
    assert len(awake_layers) == 3, f"expected three awake cats, got {len(awake_layers)}"
    sleep_base = compose(sleep_layers)
    activity_base = compose(awake_layers)

    # Each sleeper is an isolated layer from the exact lifecycle sleep endpoint.
    # Their one-pixel asynchronous breathing loops reconstruct that endpoint
    # exactly when the three DOM layers restart after settle.
    sleeper_names = ("coco-sleeping.gif", "panther-sleeping.gif", "mushu-sleeping.gif")
    for name, layer in zip(sleeper_names, sleep_layers):
        rebuilt[name] = breathing_frames(layer, len(originals[name]))
        loops[name] = True

    # Replace topology-changing Z sequences with one intact glyph group drifting
    # on a seamless ping-pong path.
    z_sources = {"coco-zzz.gif": 7, "panther-zzz.gif": 0, "mushu-zzz.gif": 0}
    for name, source_index in z_sources.items():
        rebuilt[name] = ping_pong(originals[name][source_index], len(originals[name]), 9)
        loops[name] = True

    # Keep Coco in the same 480x220 Hero coordinate system throughout. She wakes
    # from the exact sleeper layer, lowers behind the Hero edge, climbs/perches,
    # then returns to the exact paw-contact pose used by wake. This removes the
    # former hundreds-of-pixels jump between unrelated DOM parents.
    placed_climb = [place_on_canvas(cell, (480, 220), (39, 22)) for cell in climb_cells]
    climb_frames = [shift(sleep_layers[0], 0, offset) for offset in (0, 16, 32, 48, 64, 80)]
    climb_frames.extend(frame.copy() for frame in placed_climb[:24])
    climb_frames.extend(placed_climb[index].copy() for index in range(11, -1, -1))
    climb_frames[-1] = placed_climb[0].copy()
    rebuilt["coco-recent-climb.gif"] = climb_frames
    durations["coco-recent-climb.gif"] = [600] + [120] * (len(climb_frames) - 2) + [9300 - 600 - 120 * (len(climb_frames) - 2)]

    # The 30-cell authored storyboard uses one fixed camera, ground line, and
    # character design. Panther and Mushu exactly match the visible sleep layers;
    # Coco rises in three bounded steps before the incremental wake poses begin.
    sleeping_pair = compose(sleep_layers[1:])
    wake_frames = [compose((placed_climb[0], sleeping_pair))]
    wake_frames.extend(compose((placed_climb[index], sleeping_pair)) for index in range(1, 12))
    wake_frames.append(compose((awake_layers[0], sleep_layers[1], sleep_layers[2])))
    wake_frames.extend(compose((awake_layers[0], component_layers(wake_cells[index], 1200)[1], sleep_layers[2])) for index in range(16, 20))
    wake_frames.extend(compose((awake_layers[0], awake_layers[1], component_layers(wake_cells[index], 1200)[2])) for index in range(20, 24))
    wake_frames.append(activity_base.copy())
    assert len(wake_frames) == 22
    rebuilt["cats-wake.gif"] = wake_frames
    durations["cats-wake.gif"] = [120] * 21 + [8940]

    # Frames 0..24 form the authored chase. Mirroring 23..0 creates a continuous
    # return to the neutral pose; only the final frame removes the dot.
    red_frames = [cell.copy() for cell in red_cells[:20]] + [red_cells[index].copy() for index in range(18, -1, -1)]
    red_frames[-1] = activity_base.copy()
    assert len(red_frames) == 39
    rebuilt["cats-red-dot.gif"] = red_frames
    durations["cats-red-dot.gif"] = [120] * 38 + [10820]

    # The first 25 authored cells gradually stage the pounces and swats. Mirroring
    # them returns every cat along the same natural poses without a reset cut.
    fight_frames = [activity_base.copy()] + [cell.copy() for cell in play_cells[1:20]]
    fight_frames.extend(play_cells[index].copy() for index in range(18, 0, -1))
    fight_frames.append(activity_base.copy())
    assert len(fight_frames) == 39
    rebuilt["cats-playfight.gif"] = fight_frames
    durations["cats-playfight.gif"] = [120] * 38 + [7820]

    # Reverse the incremental wake poses to settle each cat asynchronously. After
    # 5.6 seconds of motion, the exact DOM sleep composite holds safely.
    settle_frames = [activity_base.copy()]
    settle_frames.extend(compose((awake_layers[0], component_layers(wake_cells[index], 1200)[1], awake_layers[2])) for index in range(19, 15, -1))
    settle_frames.append(compose((awake_layers[0], sleep_layers[1], awake_layers[2])))
    settle_frames.extend(compose((awake_layers[0], sleep_layers[1], component_layers(wake_cells[index], 1200)[2])) for index in range(23, 19, -1))
    settle_frames.append(compose((awake_layers[0], sleep_layers[1], sleep_layers[2])))
    settle_frames.extend(compose((component_layers(wake_cells[index], 1200)[0], sleep_layers[1], sleep_layers[2])) for index in range(14, 11, -1))
    settle_frames.append(sleep_base.copy())
    assert len(settle_frames) == 15
    rebuilt["cats-settle.gif"] = settle_frames
    durations["cats-settle.gif"] = [120] * 14 + [12000]

    # Panther walks on and off without fully blank endpoints. Remove tiny detached
    # edge specks while retaining the intentional partial entry/exit silhouettes.
    patrol_source = [clean_edge_fragments(frame, 160) for frame in originals["panther-library-patrol.gif"]]
    patrol_source = [remove_small_components(frame, 160) if index >= 12 else frame for index, frame in enumerate(patrol_source)]
    patrol_map = list(range(1, 19)) + [18] * 12
    rebuilt["panther-library-patrol.gif"] = [patrol_source[index].copy() for index in patrol_map]
    durations["panther-library-patrol.gif"] = [120] * 18 + [820] * 12

    # Mushu begins fully rendered and keeps the correct white tail tip. Only the
    # stable post-fade poses are used; the malformed dark morph and blank are gone.
    mushu_route = originals["mushu-transfer-parcel.gif"]
    mushu_map = [4, 4, 5, 6, 7, 8, 9, 10, 11, 12, 11, 12, 12]
    rebuilt["mushu-transfer-parcel.gif"] = [mushu_route[index].copy() for index in mushu_map]

    lifecycle_names = ["cats-wake.gif", "cats-red-dot.gif", "cats-playfight.gif", "cats-settle.gif"]
    lifecycle_palette = palette_for([frame for name in lifecycle_names for frame in rebuilt[name]])

    for name, frames in rebuilt.items():
        palette = lifecycle_palette if name in lifecycle_names or name in sleeper_names or name == "coco-recent-climb.gif" else palette_for(frames)
        save_gif(args.assets / name, frames, durations[name], palette, infinite=loops.get(name, False))
        fallback_index = {
            "coco-zzz.gif": len(frames) // 2,
            "panther-zzz.gif": len(frames) // 2,
            "mushu-zzz.gif": len(frames) // 2,
            "coco-recent-climb.gif": 5,
            "cats-wake.gif": 0,
            "cats-red-dot.gif": len(frames) - 1,
            "cats-playfight.gif": 10,
            "cats-settle.gif": len(frames) - 1,
            "panther-library-patrol.gif": len(frames) // 2,
            "mushu-transfer-parcel.gif": len(frames) - 1,
        }.get(name, 0)
        save_fallback(args.assets / name, frames[fallback_index])

    print(f"Rebuilt {len(rebuilt)} ambient GIFs in {args.assets}")


if __name__ == "__main__":
    main()
