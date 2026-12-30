import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(root, "../apps/desktop/src-tauri/icons");
fs.mkdirSync(outDir, { recursive: true });

const py = `
from PIL import Image, ImageDraw
import os
out = r'''${outDir.replace(/\\/g, "/")}'''
os.makedirs(out, exist_ok=True)

def make(size):
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    m = max(1, size // 16)
    d.rounded_rectangle([m, m, size-m-1, size-m-1], radius=size//5, fill=(37, 99, 235, 255))
    # stylized J
    w = max(2, size // 12)
    d.arc([size*0.28, size*0.28, size*0.78, size*0.82], start=200, end=80, fill=(255,255,255,255), width=w)
    d.line([size*0.38, size*0.30, size*0.62, size*0.30], fill=(255,255,255,255), width=w)
    # compass needle
    d.polygon([(size*0.32, size*0.62), (size*0.70, size*0.38), (size*0.60, size*0.70)], fill=(255,255,255,255))
    r = max(2, size//22)
    d.ellipse([size*0.52-r, size*0.52-r, size*0.52+r, size*0.52+r], fill=(29, 78, 216, 255))
    return img

for name, size in [("32x32.png", 32), ("128x128.png", 128), ("icon.png", 512)]:
    make(size).save(os.path.join(out, name))
make(256).save(os.path.join(out, "icon.ico"), sizes=[(16,16),(32,32),(48,48),(256,256)])
print("wrote icons to", out)
`;

const result = spawnSync("python3", ["-c", py], { stdio: "inherit" });
if (result.status !== 0) process.exit(result.status ?? 1);
