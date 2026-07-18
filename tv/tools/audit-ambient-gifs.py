#!/usr/bin/env python3
"""Decode and inspect every BeanHouseTV ambient GIF without mutating assets."""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFont


ASSETS = [
    "coco-sleeping.gif",
    "coco-zzz.gif",
    "panther-sleeping.gif",
    "panther-zzz.gif",
    "mushu-sleeping.gif",
    "mushu-zzz.gif",
    "coco-recent-climb.gif",
    "cats-wake.gif",
    "cats-red-dot.gif",
    "cats-playfight.gif",
    "cats-settle.gif",
    "panther-library-patrol.gif",
    "mushu-transfer-parcel.gif",
]

EXPECTED = {
    "coco-sleeping.gif": ((480, 220), 1600, 0),
    "coco-zzz.gif": ((120, 110), 1600, 0),
    "panther-sleeping.gif": ((480, 220), 2500, 0),
    "panther-zzz.gif": ((120, 110), 2400, 0),
    "mushu-sleeping.gif": ((480, 220), 2400, 0),
    "mushu-zzz.gif": ((120, 110), 2400, 0),
    "coco-recent-climb.gif": ((480, 220), 9300, 1),
    "cats-wake.gif": ((480, 220), 11460, 1),
    "cats-red-dot.gif": ((480, 220), 15380, 1),
    "cats-playfight.gif": ((480, 220), 12380, 1),
    "cats-settle.gif": ((480, 220), 13680, 1),
    "panther-library-patrol.gif": ((360, 150), 12000, 1),
    "mushu-transfer-parcel.gif": ((270, 190), 12000, 1),
}

EXPECTED_FRAMES = {
    "coco-recent-climb.gif": 42,
    "cats-wake.gif": 22,
    "cats-red-dot.gif": 39,
    "cats-playfight.gif": 39,
    "cats-settle.gif": 15,
}

HANDOFFS = [
    ("coco-sleeping.gif", "coco-recent-climb.gif"),
    ("coco-recent-climb.gif", "cats-wake.gif"),
    ("cats-wake.gif", "cats-red-dot.gif"),
    ("cats-red-dot.gif", "cats-playfight.gif"),
    ("cats-playfight.gif", "cats-settle.gif"),
    ("cats-settle.gif", "coco-sleeping.gif"),
]


def alpha_bbox(frame: Image.Image):
    return frame.getchannel("A").getbbox()


def alpha_count(frame: Image.Image) -> int:
    return sum(1 for value in frame.getchannel("A").getdata() if value)


def visual_frame(frame: Image.Image):
    """Discard irrelevant palette RGB stored beneath fully transparent pixels."""
    result = Image.new("RGBA", frame.size, (0, 0, 0, 0))
    result.alpha_composite(frame)
    return result


def difference_metrics(left: Image.Image, right: Image.Image):
    if left.size != right.size:
        return None, None
    left, right = visual_frame(left), visual_frame(right)
    difference = ImageChops.difference(left, right)
    channels = difference.split()
    difference_mask = ImageChops.lighter(ImageChops.lighter(channels[0], channels[1]), ImageChops.lighter(channels[2], channels[3]))
    bbox = difference_mask.getbbox()
    pixels = sum(1 for a, b in zip(left.getdata(), right.getdata()) if a != b)
    return bbox, pixels


def suspicious_fringe(frame: Image.Image) -> int:
    count = 0
    for red, green, blue, alpha in frame.getdata():
        if not 0 < alpha < 255:
            continue
        green_key = green > 150 and green > red * 1.55 and green > blue * 1.35
        magenta_key = red > 150 and blue > 150 and green * 1.6 < min(red, blue)
        if green_key or magenta_key:
            count += 1
    return count


def checker(size):
    width, height = size
    result = Image.new("RGBA", size, (38, 38, 44, 255))
    draw = ImageDraw.Draw(result)
    block = 12
    for y in range(0, height, block):
        for x in range(0, width, block):
            if (x // block + y // block) % 2:
                draw.rectangle((x, y, x + block - 1, y + block - 1), fill=(64, 64, 72, 255))
    return result


def decode(path: Path):
    image = Image.open(path)
    frames = []
    metadata = []
    for index in range(getattr(image, "n_frames", 1)):
        image.seek(index)
        frame = image.convert("RGBA").copy()
        bbox = alpha_bbox(frame)
        duration = int(image.info.get("duration", 0))
        disposal = int(getattr(image, "disposal_method", 0) or 0)
        changed = None
        changed_pixels = None
        if frames:
            changed, changed_pixels = difference_metrics(frames[-1], frame)
        metadata.append(
            {
                "index": index,
                "duration_ms": duration,
                "disposal": disposal,
                "alpha_bbox": list(bbox) if bbox else None,
                "alpha_pixels": alpha_count(frame),
                "fringe_pixels": suspicious_fringe(frame),
                "change_bbox": list(changed) if changed else None,
                "changed_pixels": changed_pixels,
                "blank": bbox is None,
            }
        )
        frames.append(frame)
    return image.size, int(image.info.get("loop", 1)), frames, metadata


def contact_sheet(name: str, frames, metadata, output: Path):
    thumb_width = 240
    source_width, source_height = frames[0].size
    thumb_height = max(1, round(source_height * thumb_width / source_width))
    label_height = 38
    columns = 6
    rows = math.ceil(len(frames) / columns)
    sheet = Image.new("RGBA", (columns * thumb_width, rows * (thumb_height + label_height)), (20, 20, 24, 255))
    draw = ImageDraw.Draw(sheet)
    font = ImageFont.load_default()
    for index, frame in enumerate(frames):
        x = (index % columns) * thumb_width
        y = (index // columns) * (thumb_height + label_height)
        board = checker((thumb_width, thumb_height))
        scaled = frame.resize((thumb_width, thumb_height), Image.Resampling.NEAREST)
        board.alpha_composite(scaled)
        sheet.alpha_composite(board, (x, y))
        info = metadata[index]
        label = f"{index:03d}  {info['duration_ms']}ms  d{info['disposal']}  a{info['alpha_pixels']}"
        draw.rectangle((x, y + thumb_height, x + thumb_width, y + thumb_height + label_height), fill=(10, 10, 14, 255))
        draw.text((x + 5, y + thumb_height + 5), label, fill=(245, 245, 245, 255), font=font)
        draw.text((x + 5, y + thumb_height + 20), f"bbox={info['alpha_bbox']} fringe={info['fringe_pixels']}", fill=(190, 200, 210, 255), font=font)
    path = output / f"{Path(name).stem}-contact.png"
    sheet.convert("RGB").save(path, quality=95)
    return str(path)


def transition_sheet(decoded, output: Path):
    cell_width, cell_height = 480, 260
    sheet = Image.new("RGBA", (cell_width * 2, cell_height * len(HANDOFFS)), (18, 18, 22, 255))
    draw = ImageDraw.Draw(sheet)
    font = ImageFont.load_default()
    results = []
    for row, (left_name, right_name) in enumerate(HANDOFFS):
        left = decoded[left_name]["frames"][-1]
        right_label = f"{right_name} FIRST"
        if left_name == "cats-settle.gif" and right_name == "coco-sleeping.gif":
            right = Image.new("RGBA", left.size, (0, 0, 0, 0))
            for sleeper in ("coco-sleeping.gif", "panther-sleeping.gif", "mushu-sleeping.gif"):
                right.alpha_composite(decoded[sleeper]["frames"][0])
            right_label = "THREE DOM SLEEP LAYERS FIRST"
        elif left_name == "coco-recent-climb.gif" and right_name == "cats-wake.gif":
            left = left.copy()
            for sleeper in ("panther-sleeping.gif", "mushu-sleeping.gif"):
                left.alpha_composite(decoded[sleeper]["frames"][0])
            right = decoded[right_name]["frames"][0]
            right_label = "WAKE FIRST (WITH DOM SLEEPERS)"
        else:
            right = decoded[right_name]["frames"][0]
        for column, (label, frame) in enumerate(((f"{left_name} LAST", left), (right_label, right))):
            board = checker((cell_width, cell_height - 24))
            contained = frame.copy()
            contained.thumbnail(board.size, Image.Resampling.NEAREST)
            board.alpha_composite(contained, ((board.width - contained.width) // 2, (board.height - contained.height) // 2))
            x, y = column * cell_width, row * cell_height
            sheet.alpha_composite(board, (x, y))
            draw.rectangle((x, y + cell_height - 24, x + cell_width, y + cell_height), fill=(8, 8, 12, 255))
            draw.text((x + 6, y + cell_height - 19), label, fill=(245, 245, 245, 255), font=font)
        comparable = left.size == right.size
        difference, difference_pixels = difference_metrics(left, right)
        results.append({"from": left_name, "to": right_name, "same_canvas": comparable, "pixel_equal": comparable and difference is None, "difference_bbox": list(difference) if difference else None, "difference_pixels": difference_pixels})
    path = output / "handoffs-contact.png"
    sheet.convert("RGB").save(path, quality=95)
    return str(path), results


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--assets", type=Path, default=Path(__file__).resolve().parents[1] / "assets")
    parser.add_argument("--output", type=Path, default=Path("/tmp/beanhouse-gif-audit"))
    parser.add_argument("--verify", action="store_true", help="fail if any structural or handoff invariant is broken")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)

    decoded = {}
    report = {"assets": {}, "handoffs": []}
    for name in ASSETS:
        size, loop, frames, metadata = decode(args.assets / name)
        decoded[name] = {"frames": frames, "metadata": metadata}
        first_last_bbox, first_last_pixels = difference_metrics(frames[0], frames[-1])
        report["assets"][name] = {
            "canvas": list(size),
            "frames": len(frames),
            "loop": loop,
            "duration_ms": sum(item["duration_ms"] for item in metadata),
            "blank_frames": [item["index"] for item in metadata if item["blank"]],
            "fringe_frames": [item["index"] for item in metadata if item["fringe_pixels"]],
            "disposals": sorted(set(item["disposal"] for item in metadata)),
            "first_last_equal": first_last_bbox is None,
            "first_last_difference_bbox": list(first_last_bbox) if first_last_bbox else None,
            "first_last_difference_pixels": first_last_pixels,
            "contact_sheet": contact_sheet(name, frames, metadata, args.output),
            "frame_data": metadata,
        }
    report["handoff_sheet"], report["handoffs"] = transition_sheet(decoded, args.output)
    report_path = args.output / "report.json"
    report_path.write_text(json.dumps(report, indent=2) + "\n")
    print(report_path)
    if args.verify:
        failures = []
        for name, expected in EXPECTED.items():
            item = report["assets"][name]
            canvas, duration, loop = expected
            if tuple(item["canvas"]) != canvas:
                failures.append(f"{name}: canvas {item['canvas']} != {list(canvas)}")
            if item["duration_ms"] != duration:
                failures.append(f"{name}: duration {item['duration_ms']} != {duration}")
            if item["loop"] != loop:
                failures.append(f"{name}: loop {item['loop']} != {loop}")
            if item["blank_frames"]:
                failures.append(f"{name}: blank frames {item['blank_frames']}")
            if item["fringe_frames"]:
                failures.append(f"{name}: chroma fringe frames {item['fringe_frames']}")
            if item["disposals"] != [2]:
                failures.append(f"{name}: disposal methods {item['disposals']} != [2]")
            if name in EXPECTED_FRAMES and item["frames"] != EXPECTED_FRAMES[name]:
                failures.append(f"{name}: frames {item['frames']} != {EXPECTED_FRAMES[name]}")
            if loop == 0 and not item["first_last_equal"]:
                failures.append(f"{name}: infinite-loop seam differs by {item['first_last_difference_pixels']} pixels")
        handoffs = {(item["from"], item["to"]): item for item in report["handoffs"]}
        for pair in (("cats-red-dot.gif", "cats-playfight.gif"), ("cats-playfight.gif", "cats-settle.gif")):
            if not handoffs[pair]["pixel_equal"]:
                failures.append(f"{pair[0]} -> {pair[1]}: endpoint mismatch")
        wake_red = handoffs[("cats-wake.gif", "cats-red-dot.gif")]
        if wake_red["difference_pixels"] is None or wake_red["difference_pixels"] > 64:
            failures.append(f"cats-wake.gif -> cats-red-dot.gif: non-dot handoff differs by {wake_red['difference_pixels']} pixels")
        settle_sleep = handoffs[("cats-settle.gif", "coco-sleeping.gif")]
        if not settle_sleep["pixel_equal"]:
            failures.append(f"cats-settle.gif -> DOM sleep layers: endpoint differs by {settle_sleep['difference_pixels']} pixels")
        for pair in (("coco-sleeping.gif", "coco-recent-climb.gif"), ("coco-recent-climb.gif", "cats-wake.gif")):
            if not handoffs[pair]["pixel_equal"]:
                failures.append(f"{pair[0]} -> {pair[1]}: endpoint mismatch")
        for name in EXPECTED_FRAMES:
            motion = report["assets"][name]["frame_data"][:-1]
            for frame in motion:
                permitted = 600 if name == "coco-recent-climb.gif" and frame["index"] == 0 else (240 if name == "coco-recent-climb.gif" else 120)
                if frame["duration_ms"] > permitted:
                    failures.append(f"{name}: moving frame {frame['index']} holds {frame['duration_ms']}ms > {permitted}ms")
        report["verification_failures"] = failures
        report_path.write_text(json.dumps(report, indent=2) + "\n")
        if failures:
            raise SystemExit("\n".join(failures))


if __name__ == "__main__":
    main()
