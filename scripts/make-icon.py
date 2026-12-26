#!/usr/bin/env python3
"""生成 assets/icon.ico:青绿圆角方块 + 白色下载箭头。"""
import os
from PIL import Image, ImageDraw

S = 512
img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
d.rounded_rectangle([16, 16, S - 16, S - 16], radius=96, fill=(15, 118, 110, 255))
# 箭头杆
d.rectangle([S // 2 - 34, 110, S // 2 + 34, 300], fill=(255, 255, 255, 255))
# 箭头头
d.polygon([(S // 2 - 110, 280), (S // 2 + 110, 280), (S // 2, 400)], fill=(255, 255, 255, 255))
# 托盘线
d.rounded_rectangle([120, 424, S - 120, 456], radius=16, fill=(255, 255, 255, 255))

out_dir = os.path.join(os.path.dirname(__file__), '..', 'assets')
os.makedirs(out_dir, exist_ok=True)
img.save(os.path.join(out_dir, 'icon.png'))
img.save(os.path.join(out_dir, 'icon.ico'),
         sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print('icon written')
