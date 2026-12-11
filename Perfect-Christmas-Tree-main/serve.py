#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""在本机起一个局域网静态服务器，让同一 WiFi 下的手机可以直接打开圣诞树。

用法：双击「启动手机预览.bat」，或在本目录执行  python serve.py
"""
import http.server
import os
import socket
import sys
import threading
import webbrowser
from functools import partial

PORT = 8123
ROOT = os.path.dirname(os.path.abspath(__file__))

# 老式 Windows 控制台是 GBK，遇到 emoji 会直接抛异常，这里兜底
try:
    if "utf" not in (sys.stdout.encoding or "").lower():
        sys.stdout.reconfigure(errors="replace")
except Exception:
    pass


def lan_ip() -> str:
    """拿到本机在局域网里的地址（不会真的发包）。"""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))
        return s.getsockname()[0]
    except Exception:
        return "127.0.0.1"
    finally:
        s.close()


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        # 手机上改完文件立刻能看到，不用清缓存
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, fmt, *args):
        pass


def main() -> None:
    ip = lan_ip()
    handler = partial(Handler, directory=ROOT)
    try:
        httpd = http.server.ThreadingHTTPServer(("0.0.0.0", PORT), handler)
    except OSError:
        print(f"\n端口 {PORT} 已被占用：可能已经开着一个预览窗口。")
        print(f"直接在浏览器打开  http://127.0.0.1:{PORT}/  即可。\n")
        input("按回车退出…")
        return

    print("=" * 62)
    print("  🎄 完美圣诞树 · 手机预览服务已启动")
    print("=" * 62)
    print()
    print(f"  电脑本机：  http://127.0.0.1:{PORT}/")
    print(f"  手机打开：  http://{ip}:{PORT}/")
    print()
    print("  手机与电脑要连同一个 WiFi；在手机浏览器地址栏输入上面那行。")
    print("  如果打不开：Windows 防火墙弹窗请选「允许访问」，")
    print("  并且确认路由器没有开启「AP 隔离 / 客户端隔离」。")
    print()
    print("  关闭本窗口即停止服务。")
    print("=" * 62)

    threading.Timer(0.8, lambda: webbrowser.open(f"http://127.0.0.1:{PORT}/")).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
        print("\n已停止。")


if __name__ == "__main__":
    main()
