#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""把 src/ 下的分片合成一个可离线分发的单文件 index.html"""
import pathlib, re, sys

here = pathlib.Path(__file__).resolve().parent
src = here / "src"

def read(name):
    return src.joinpath(name).read_text(encoding="utf-8")

html = read("index.html")
parts = {
    "/*__STYLE__*/": read("style.css"),
    "/*__GREETING__*/": read("greeting.js"),
    "/*__SCENE__*/": read("scene.js"),
    "/*__SHADERS__*/": read("shaders.js"),
    "/*__APP__*/": read("app.js"),
}
for token, payload in parts.items():
    if token not in html:
        sys.exit("缺少占位符: " + token)
    html = html.replace(token, payload)

out = here / "index.html"
out.write_text(html, encoding="utf-8")
kb = out.stat().st_size / 1024
print(f"built {out}  ({kb:.1f} KB)")
